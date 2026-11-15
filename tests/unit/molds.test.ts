import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { BUILTIN_PRESETS } from '@czar/shared'
import { createMoldService, extractYouTubeVideoId } from '@czar/mold-engine'

describe('Moldes e referências', () => {
  let handle: ReturnType<typeof openDatabase> | null = null
  afterEach(() => { handle?.close(); handle = null })
  function service() {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    return createMoldService(handle.db, async () => { throw new Error('Claude não deve ser chamado neste teste.') })
  }

  it('extrai IDs de URLs comuns do YouTube e rejeita domínios falsos', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=abcdefghijk')).toBe('abcdefghijk')
    expect(extractYouTubeVideoId('https://youtu.be/abcdefghijk?t=10')).toBe('abcdefghijk')
    expect(extractYouTubeVideoId('https://youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk')
    expect(() => extractYouTubeVideoId('https://youtube.com.evil.test/watch?v=abcdefghijk')).toThrow(/YouTube/)
    expect(() => extractYouTubeVideoId('https://example.com/watch?v=abcdefghijk')).toThrow(/YouTube/)
  })

  it('importa presets uma única vez e cria histórico persistente', async () => {
    const molds = service()
    const preset = BUILTIN_PRESETS[0]
    const first = await molds.createFromPreset(preset.key)
    const second = await molds.createFromPreset(preset.key)
    expect(first.id).toBe(second.id)
    const detail = await molds.get(first.id)
    expect(detail.name).toBe(preset.name)
    expect(detail.emoji).toBeTruthy()
    expect(detail.history).toHaveLength(1)
    expect(detail.profile.visuals.aspectRatio).toBe('16:9')
  })

  it('cria, edita e exclui molde customizado com validação de perfil', async () => {
    const molds = service()
    const preset = BUILTIN_PRESETS[0]
    const created = await molds.create({ name: 'Meu estilo', description: 'Teste', emoji:'🧪', profile: preset.profile })
    expect(created.name).toBe('Meu estilo')
    expect(created.emoji).toBe('🧪')
    const updated = await molds.update(created.id, { name: 'Meu estilo 2', emoji:'🎬', profile: { ...preset.profile, notes: 'ajuste manual' } })
    expect(updated.name).toBe('Meu estilo 2')
    expect(updated.emoji).toBe('🎬')
    expect((await molds.get(created.id)).history).toHaveLength(2)
    await molds.remove(created.id)
    await expect(molds.get(created.id)).rejects.toThrow(/não encontrado/)
  })

  it('adiciona e remove referência sem duplicar vídeos no mesmo molde', async () => {
    const molds = service()
    const created = await molds.create({ name: 'Referências', profile: BUILTIN_PRESETS[0].profile })
    const first = await molds.addReference(created.id, { url: 'https://youtu.be/abcdefghijk', title: 'Vídeo exemplo', notes: 'Cortes rápidos e zooms.' })
    const second = await molds.addReference(created.id, { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Título atualizado', notes: 'Legenda cinética.' })
    expect(first.id).toBe(second.id)
    const detail = await molds.get(created.id)
    expect(detail.references).toHaveLength(1)
    expect(detail.references[0].title).toBe('Título atualizado')
    await molds.removeReference(created.id, first.id)
    expect((await molds.get(created.id)).references).toHaveLength(0)
  })

  it('rejeita criar um molde com referências que não pertencem ao molde de origem', async () => {
    const molds=service()
    const source=await molds.create({name:'Origem',profile:BUILTIN_PRESETS[0].profile})
    await expect(molds.createFromReferences({sourceMoldId:source.id,referenceIds:[999],name:'Novo molde',emoji:'🎥'})).rejects.toThrow(/referências válidas/)
  })

  it('não chama Claude sem referências', async () => {
    const molds = service()
    const created = await molds.create({ name: 'Sem referências', profile: BUILTIN_PRESETS[0].profile })
    await expect(molds.analyze(created.id)).rejects.toThrow(/Adicione pelo menos/)
  })
})
