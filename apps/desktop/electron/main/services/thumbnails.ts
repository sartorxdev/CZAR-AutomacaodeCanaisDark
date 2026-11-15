import { existsSync } from 'node:fs'
import { copyFile, mkdir, realpath, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import { and, eq } from 'drizzle-orm'
import { assets, productions, productionLogs, productionSteps, sceneAssets, thumbnails, type CzarDb } from '@czar/database'

const execFileAsync = promisify(execFile)
function resolveFont() {
  const candidates = process.platform === 'win32'
    ? ['C:/Windows/Fonts/arialbd.ttf', 'C:/Windows/Fonts/Arial.ttf']
    : process.platform === 'darwin'
      ? ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/System/Library/Fonts/Arial.ttf']
      : ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf']
  const found = candidates.find(path => existsSync(path))
  if (!found) throw new Error('Nenhuma fonte compatível foi encontrada para compor a thumbnail.')
  return found
}

function escapeFilterPath(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,').replace(/\[/g, '\\[').replace(/\]/g, '\\]')
}
function headlineLines(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? line + ' ' + word : word
    if (next.length > 19 && line) { lines.push(line); line = word }
    else line = next
  }
  if (line) lines.push(line)
  return lines.slice(0, 3).join('\n')
}
function resolveAccent(colors: string[] | undefined) {
  const palette: Record<string, string> = {
    dourado: '0xD6A84F', ouro: '0xD6A84F', amarelo: '0xEACB4B', vermelho: '0xD94B4B',
    azul: '0x397FC1', verde: '0x45A56B', laranja: '0xE78A35', roxo: '0x8858B5',
    marrom: '0x8B5A3C', âmbar: '0xD88A2D', amber: '0xD88A2D', ciano: '0x42B9C5',
    rosa: '0xD96A9B', prata: '0xBFC5CC', branco: '0xFFFFFF', preto: '0x202020'
  }
  for (const color of colors ?? []) {
    const key = color.trim().toLocaleLowerCase('pt-BR')
    if (palette[key]) return palette[key]
    if (/^#[0-9a-f]{6}$/i.test(key)) return '0x' + key.slice(1)
  }
  return '0xD6A84F'
}
function assertInside(root: string, file: string) {
  const rel = relative(root, file)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('Arquivo de mídia fora da pasta autorizada do CZAR.')
}

export function createThumbnailService(db: CzarDb, assetsDir: string, outputDir: string) {
  const log = (productionId: number, message: string, level: 'info' | 'warn' | 'error' = 'info') =>
    db.insert(productionLogs).values({ productionId, level, step: 'thumbnail', message }).run()

  async function generate(productionId: number, thumbnailId: number) {
    try {
    if (!ffmpegStatic || !ffprobeStatic.path) throw new Error('FFmpeg/FFprobe não estão disponíveis nesta instalação.')
    const production = db.select().from(productions).where(eq(productions.id, productionId)).get()
    if (!production) throw new Error('Produção não encontrada.')
    const item = db.select().from(thumbnails).where(and(eq(thumbnails.id, thumbnailId), eq(thumbnails.productionId, productionId))).get()
    if (!item) throw new Error('Conceito de thumbnail não encontrado nesta produção.')
    const concept = item.concept as { headline?: string; imagePrompt?:string; composition?:string; textPosition?: string; colors?: string[] } | null
    const headline = (item.headline || concept?.headline || '').trim()
    if (!headline) throw new Error('O conceito não possui uma chamada para a capa.')

    const root = await realpath(assetsDir)
    const sourceRows = db.select({ path: assets.path, kind: assets.kind, query:sceneAssets.query }).from(assets)
      .innerJoin(sceneAssets, eq(sceneAssets.assetId, assets.id))
      .where(and(eq(sceneAssets.productionId, productionId), eq(sceneAssets.role, 'visual')))
      .all()
    if (!sourceRows.length) throw new Error('Adicione pelo menos uma imagem ou vídeo às cenas antes de gerar a thumbnail.')
    const promptWords=new Set(((concept?.imagePrompt??'')+' '+(concept?.composition??'')+' '+headline).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]{4,}/g)??[])
    const ranked=[...sourceRows].sort((a,b)=>{
      const score=(row:typeof sourceRows[number])=>{
        const words=(row.query??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]{4,}/g)??[]
        const overlap=new Set(words.filter(word=>promptWords.has(word))).size
        return overlap*10+(row.kind==='video'?2:0)
      }
      return score(b)-score(a)
    })
    // Cada conceito usa a fonte semanticamente mais próxima do próprio prompt.
    // O ID da thumbnail não é critério editorial e não deve rotacionar fontes aleatoriamente.
    const sourceChoice=ranked[0]
    const relevance=(sourceChoice.query??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]{4,}/g)??[]
    const relevantMatches=relevance.filter(word=>promptWords.has(word)).length
    if(relevantMatches===0 && sourceRows.length>1) throw new Error('Não há uma cena visual suficientemente relacionada a este conceito. Revise a direção visual ou gere uma mídia específica antes de criar a capa.')
    const source = await realpath(sourceChoice.path)
    assertInside(root, source)
    const sourceInfo = await stat(source)
    if (!sourceInfo.isFile() || sourceInfo.size < 1) throw new Error('A mídia selecionada está vazia ou inválida.')

    const targetDir = join(outputDir, 'thumbnails', String(productionId))
    await mkdir(targetDir, { recursive: true })
    const target = join(targetDir, 'thumbnail-' + thumbnailId + '-v' + item.version + '.jpg')
    const textFile = join(targetDir, 'headline-' + thumbnailId + '.txt')
    await writeFile(textFile, headlineLines(headline), 'utf8')
    const position = concept?.textPosition ?? 'left'
    const lines=headlineLines(headline)
    const longestLine=Math.max(...lines.split('\n').map(line=>line.length),1)
    const fontSize=Math.max(42,Math.min(68,Math.floor(1120/(longestLine*.62))))
    const x = position === 'right' ? 'w-tw-80' : position === 'center' ? '(w-tw)/2' : '80'
    const y = position === 'top' ? '70' : position === 'center' ? '(h-th)/2' : 'h-th-95'
    const font = resolveFont()
    const accent = resolveAccent(concept?.colors)
    const filter = [
      'scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos',
      'crop=1280:720',
      'eq=brightness=-0.08:saturation=1.12:contrast=1.08',
      "drawbox=x=0:y=470:w=1280:h=250:color=black@0.48:t=fill",
      "drawbox=x=80:y=625:w=150:h=8:color=" + accent + "@0.98:t=fill",
      "drawtext=fontfile='" + escapeFilterPath(font) + "':textfile='" + escapeFilterPath(textFile) + "':fontcolor=white:fontsize=" + fontSize + ":line_spacing=8:borderw=3:bordercolor=black@0.85:shadowcolor=black@0.65:shadowx=3:shadowy=3:x=" + x + ':y=' + y
    ].join(',')
    const args = ['-hide_banner', '-loglevel', 'error', '-y']
    if (sourceChoice.kind === 'video') args.push('-ss', '0.2')
    args.push('-i', source, '-frames:v', '1', '-vf', filter, '-q:v', '2', target)
      await execFileAsync(ffmpegStatic, args, { timeout: 120000, maxBuffer: 4 * 1024 * 1024 })
      const info = await stat(target)
      if (!info.isFile() || info.size < 1024) throw new Error('FFmpeg produziu uma imagem vazia ou inválida.')
      const { stdout } = await execFileAsync(ffprobeStatic.path, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', target], { timeout: 15000, maxBuffer: 1024 * 1024 })
      const probe = JSON.parse(stdout.toString()) as { streams?: Array<{ width?: number; height?: number }> }
      if (probe.streams?.[0]?.width !== 1280 || probe.streams?.[0]?.height !== 720) throw new Error('A thumbnail gerada não está em 1280×720.')
      db.update(thumbnails).set({ path: target }).where(eq(thumbnails.id, thumbnailId)).run()
      const latest = db.select().from(thumbnails).where(and(eq(thumbnails.productionId, productionId), eq(thumbnails.version, item.version))).all()
      const complete = latest.length > 0 && latest.every(row => row.id === thumbnailId || Boolean(row.path))
      db.update(productionSteps).set({ status: complete ? 'done' : 'running', output: { version: item.version, generated: latest.filter(row => row.id === thumbnailId || Boolean(row.path)).length, total: latest.length }, finishedAt: complete ? new Date() : null, error: null }).where(and(eq(productionSteps.productionId, productionId), eq(productionSteps.step, 'thumbnail'))).run()
      log(productionId, 'Thumbnail ' + thumbnailId + ' gerada em 1280×720 (' + Math.round(info.size / 1024) + ' KB).')
      return { productionId, thumbnailId, path: target, sizeBytes: info.size, width: 1280 as const, height: 720 as const }
    } catch (error) {
      const message=error instanceof Error?error.message:String(error)
      db.update(productionSteps).set({status:'failed',error:message,finishedAt:new Date()}).where(and(eq(productionSteps.productionId,productionId),eq(productionSteps.step,'thumbnail'))).run()
      log(productionId, 'Falha ao gerar thumbnail: ' + message, 'error')
      throw error
    }
  }

  function updateConcept(input: { productionId: number; thumbnailId: number; headline: string; textPosition: 'left'|'right'|'center'|'bottom'; accentColor: string }) {
    const item = db.select().from(thumbnails).where(and(eq(thumbnails.id, input.thumbnailId), eq(thumbnails.productionId, input.productionId))).get()
    if (!item) throw new Error('Conceito de thumbnail não encontrado nesta produção.')
    const headline = input.headline.trim().replace(/\s+/g, ' ')
    if (headline.length < 2 || headline.length > 40) throw new Error('A chamada deve ter entre 2 e 40 caracteres.')
    if (!['left','right','center','bottom'].includes(input.textPosition)) throw new Error('Posição de texto inválida.')
    if (!/^#[0-9a-f]{6}$/i.test(input.accentColor)) throw new Error('A cor de destaque deve estar no formato hexadecimal.')
    const previous = item.concept && typeof item.concept === 'object' ? item.concept as Record<string, unknown> : {}
    const concept = { ...previous, headline, textPosition: input.textPosition, colors: [input.accentColor] }
    db.update(thumbnails).set({ headline, concept, path: null, selected: false }).where(eq(thumbnails.id, input.thumbnailId)).run()
    db.update(productionSteps).set({ status: 'running', finishedAt: null, error: null }).where(and(eq(productionSteps.productionId, input.productionId), eq(productionSteps.step, 'thumbnail'))).run()
    log(input.productionId, 'Conceito ' + input.thumbnailId + ' editado; gere novamente a imagem para aplicar as alterações.')
    return db.select().from(thumbnails).where(eq(thumbnails.productionId, input.productionId)).all().sort((a,b)=>b.version-a.version)
  }

  async function exportPackage(productionId: number) {
    const production = db.select().from(productions).where(eq(productions.id, productionId)).get()
    if (!production) throw new Error('Produção não encontrada.')
    if (!production.seo || typeof production.seo !== 'object') throw new Error('Gere o pacote SEO antes de exportar.')
    if (!production.videoPath) throw new Error('Renderize o vídeo final antes de exportar o pacote.')
    const selected = db.select().from(thumbnails).where(and(eq(thumbnails.productionId, productionId), eq(thumbnails.selected, true))).get()
    if (!selected?.path) throw new Error('Gere e selecione uma thumbnail antes de exportar.')
    const outputRoot = await realpath(outputDir)
    const video = await realpath(production.videoPath)
    const cover = await realpath(selected.path)
    assertInside(outputRoot, video)
    assertInside(outputRoot, cover)
    const videoInfo = await stat(video), coverInfo = await stat(cover)
    if (!videoInfo.isFile() || videoInfo.size < 1024) throw new Error('O vídeo final não está disponível ou está inválido.')
    if (!coverInfo.isFile() || coverInfo.size < 1024) throw new Error('A thumbnail selecionada não está disponível ou está inválida.')
    const seo = production.seo as { title: string; description: string; tags: string[]; keywords: string[]; hashtags: string[]; categoryId: string; language: string }
    const directory = join(outputDir, 'publication-packages', String(productionId))
    await mkdir(directory, { recursive: true })
    const title = seo.title.trim().slice(0, 100)
    await Promise.all([
      copyFile(video, join(directory, 'video-final.mp4')),
      copyFile(cover, join(directory, 'thumbnail.jpg')),
      writeFile(join(directory, 'metadata.json'), JSON.stringify({ title, description: seo.description, tags: seo.tags, keywords: seo.keywords, hashtags: seo.hashtags, categoryId: seo.categoryId, language: seo.language, productionId, thumbnailVersion: selected.version }, null, 2), 'utf8'),
      writeFile(join(directory, 'description.txt'), seo.description + (seo.hashtags.length ? '\n\n' + seo.hashtags.join(' ') : ''), 'utf8'),
      writeFile(join(directory, 'tags.txt'), seo.tags.join(', '), 'utf8'),
      writeFile(join(directory, 'upload-checklist.txt'), ['CZAR · PACOTE DE PUBLICAÇÃO','', '1. Envie video-final.mp4 como vídeo do YouTube.','2. Use metadata.json para título, descrição, tags, categoria e idioma.','3. Envie thumbnail.jpg como miniatura.','4. Revise visibilidade, público e agendamento antes de publicar.','', 'Este pacote não publica automaticamente nem substitui a autorização OAuth.'].join('\n'), 'utf8')
    ])
    log(productionId, 'Pacote de publicação exportado com vídeo, thumbnail selecionada e metadados SEO.')
    return { directory, files: ['video-final.mp4','thumbnail.jpg','metadata.json','description.txt','tags.txt','upload-checklist.txt'], sizeBytes: videoInfo.size + coverInfo.size }
  }

  function select(productionId: number, thumbnailId: number) {
    const item = db.select().from(thumbnails).where(and(eq(thumbnails.id, thumbnailId), eq(thumbnails.productionId, productionId))).get()
    if (!item || !item.path) throw new Error('Gere a imagem desta thumbnail antes de selecioná-la.')
    db.transaction(() => {
      db.update(thumbnails).set({ selected: false }).where(eq(thumbnails.productionId, productionId)).run()
      db.update(thumbnails).set({ selected: true }).where(eq(thumbnails.id, thumbnailId)).run()
    })
    log(productionId, 'Thumbnail ' + thumbnailId + ' definida como capa selecionada.')
    return db.select().from(thumbnails).where(eq(thumbnails.productionId, productionId)).all().sort((a, b) => b.version - a.version)
  }

  function resolveImage(thumbnailId: number) {
    const item = db.select().from(thumbnails).where(eq(thumbnails.id, thumbnailId)).get()
    if (!item?.path || !isAbsolute(item.path)) return null
    return item.path
  }

  return { generate, select, updateConcept, exportPackage, resolveImage }
}
