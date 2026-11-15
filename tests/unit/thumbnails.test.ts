import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import ffmpegStatic from 'ffmpeg-static'
import { openDatabase, assets, productionSteps, productions, sceneAssets, thumbnails } from '@czar/database'
import { BUILTIN_PRESETS } from '@czar/shared'
import { createMoldService } from '@czar/mold-engine'
import { createProductionService } from '../../apps/desktop/electron/main/services/production'
import { createThumbnailService } from '../../apps/desktop/electron/main/services/thumbnails'

describe('Geração local de thumbnails', () => {
  let handle: ReturnType<typeof openDatabase> | null = null
  let root: string | null = null
  afterEach(() => {
    handle?.close()
    handle = null
    if (root) rmSync(root, { recursive: true, force: true })
    root = null
  })

  it('renderiza JPG 1280×720 a partir da mídia da produção e permite selecionar a capa', async () => {
    if (!ffmpegStatic) throw new Error('FFmpeg de teste indisponível.')
    root = mkdtempSync(join(tmpdir(), 'czar-thumbnail-'))
    const assetsDir = join(root, 'assets')
    const outputDir = join(root, 'outputs')
    const { mkdirSync } = await import('node:fs')
    mkdirSync(assetsDir, { recursive: true })
    const source = join(assetsDir, 'source.png')
    execFileSync(ffmpegStatic, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=#304050:s=1600x900', '-frames:v', '1', '-y', source])

    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const molds = createMoldService(handle.db, async () => { throw new Error('Não deve chamar Claude.') })
    const mold = await molds.createFromPreset(BUILTIN_PRESETS[0].key)
    const productionService = createProductionService(handle.db, async () => ({ openai: null, anthropic: null }), async () => { throw new Error('Sem narração.') }, async () => [], async () => { throw new Error('Sem download.') })
    const channel = productionService.createChannel({ name: 'Canal thumbnail' })
    const production = productionService.create({ channelId: channel.id, moldId: mold.id, voiceId: 'voice-test-123', topic: 'Teste de capa local', provider: 'openai' })
    const [asset] = handle.db.insert(assets).values({ kind: 'image', path: source, sha256: 'a'.repeat(64), mime: 'image/png', sizeBytes: 1024, provider: 'local' }).returning().all()
    handle.db.insert(sceneAssets).values({ productionId: production.id, sceneIndex: 0, assetId: asset.id, role: 'visual', manual: true }).run()
    const [thumbnail, alternate] = handle.db.insert(thumbnails).values([
      { productionId: production.id, version: 1, headline: 'O SEGREDO DAS CIDADES', concept: { headline: 'O SEGREDO DAS CIDADES', textPosition: 'left', colors: ['preto', 'dourado'] }, selected: false },
      { productionId: production.id, version: 1, headline: 'A HISTÓRIA OCULTA', concept: { headline: 'A HISTÓRIA OCULTA', textPosition: 'right', colors: ['azul', 'branco'] }, selected: false }
    ]).returning().all()

    const service = createThumbnailService(handle.db, assetsDir, outputDir)
    const edited = service.updateConcept({ productionId: production.id, thumbnailId: thumbnail.id, headline: 'CAPA PERSONALIZADA', textPosition: 'right', accentColor: '#E2B84B' })
    expect(edited.find(item => item.id === thumbnail.id)?.headline).toBe('CAPA PERSONALIZADA')
    expect(edited.find(item => item.id === thumbnail.id)?.path).toBeNull()
    expect((edited.find(item => item.id === thumbnail.id)?.concept as {textPosition:string;colors:string[]}).textPosition).toBe('right')
    const generated = await service.generate(production.id, thumbnail.id)
    expect(generated.width).toBe(1280)
    expect(generated.height).toBe(720)
    expect(generated.sizeBytes).toBeGreaterThan(1024)
    expect(existsSync(generated.path)).toBe(true)
    expect(handle.db.select().from(productionSteps).where((await import('drizzle-orm')).eq(productionSteps.productionId, production.id)).all().find(step => step.step === 'thumbnail')?.status).toBe('running')
    const alternateGenerated = await service.generate(production.id, alternate.id)
    expect(existsSync(alternateGenerated.path)).toBe(true)
    expect(handle.db.select().from(productionSteps).where((await import('drizzle-orm')).eq(productionSteps.productionId, production.id)).all().find(step => step.step === 'thumbnail')?.status).toBe('done')
    service.select(production.id, thumbnail.id)
    const selected = service.select(production.id, alternate.id)
    expect(selected.find(item => item.id === thumbnail.id)?.selected).toBe(false)
    expect(selected.find(item => item.id === alternate.id)?.selected).toBe(true)
    expect(selected.find(item => item.id === alternate.id)?.path).toBe(alternateGenerated.path)

    const video = join(outputDir, 'final.mp4')
    execFileSync(ffmpegStatic, ['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=#203040:s=1280x720:d=1','-c:v','libx264','-pix_fmt','yuv420p','-y',video])
    handle.db.update(productions).set({ videoPath: video, seo: { title: 'Título final', description: 'Descrição pronta', tags: ['teste','czar'], keywords: ['automação'], hashtags: ['#CZAR'], categoryId: '22', language: 'pt-BR', suggestions: [] } }).where((await import('drizzle-orm')).eq(productions.id, production.id)).run()
    const exported = await service.exportPackage(production.id)
    expect(exported.files).toHaveLength(6)
    expect(existsSync(join(exported.directory, 'video-final.mp4'))).toBe(true)
    expect(existsSync(join(exported.directory, 'thumbnail.jpg'))).toBe(true)
    expect(JSON.parse(readFileSync(join(exported.directory, 'metadata.json'), 'utf8')).title).toBe('Título final')
    expect(readFileSync(join(exported.directory, 'tags.txt'), 'utf8')).toBe('teste, czar')
  })
})
