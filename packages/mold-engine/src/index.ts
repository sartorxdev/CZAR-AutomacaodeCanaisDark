import { and, desc, eq, inArray } from 'drizzle-orm'
import { AppError, BUILTIN_PRESETS, EditingProfileSchema, type EditingProfile } from '@czar/shared'
import { moldHistory, moldReferences, molds, type CzarDb } from '@czar/database'
import { analyzeMoldWithAI, createMoldProfileWithAI, type AiConfig } from '@czar/ai-engine'

export interface MoldInput { name: string; description?: string; emoji?:string; profile: Omit<EditingProfile, 'notes'> & { notes?: string }; resolution?: '1920x1080' | '1080x1920'; fps?: number }
export interface ReferenceInput { url: string; title: string; channelTitle?: string; notes?: string }

export function extractYouTubeVideoId(raw: string): string {
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw new AppError('INVALID_REFERENCE_URL', 'Informe uma URL válida do YouTube.') }
  let id = ''
  if (url.hostname === 'youtu.be' || url.hostname === 'www.youtu.be') id = url.pathname.split('/').filter(Boolean)[0] ?? ''
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v') ?? ''
    else if (/^\/(shorts|embed|live)\//.test(url.pathname)) id = url.pathname.split('/')[2] ?? ''
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new AppError('INVALID_REFERENCE_URL', 'Não consegui identificar um ID de vídeo válido nessa URL do YouTube.')
  return id
}

export function createMoldService(db: CzarDb, getAiConfig: () => Promise<AiConfig>) {
  return {
    async list() {
      const rows = await db.select().from(molds).orderBy(desc(molds.updatedAt))
      return Promise.all(rows.map(async (mold) => {
        const refs = await db.select({ id: moldReferences.id }).from(moldReferences).where(eq(moldReferences.moldId, mold.id))
        return { ...mold, referenceCount: refs.length }
      }))
    },
    async get(id: number) {
      const [mold] = await db.select().from(molds).where(eq(molds.id, id)).limit(1)
      if (!mold) throw new AppError('MOLD_NOT_FOUND', 'Molde não encontrado.')
      const references = await db.select().from(moldReferences).where(eq(moldReferences.moldId, id)).orderBy(desc(moldReferences.createdAt))
      const history = await db.select().from(moldHistory).where(eq(moldHistory.moldId, id)).orderBy(desc(moldHistory.createdAt)).limit(20)
      return { ...mold, references, history }
    },
    async create(input: MoldInput) {
      const name = input.name.trim()
      if (name.length < 2 || name.length > 80) throw new AppError('INVALID_MOLD', 'O nome do molde deve ter entre 2 e 80 caracteres.')
      const profile = EditingProfileSchema.parse(input.profile)
      const [created] = await db.insert(molds).values({ name, description: (input.description ?? '').trim().slice(0, 500), emoji:(input.emoji??'🎬').trim().slice(0,12)||'🎬', profile, resolution: input.resolution ?? (profile.visuals.aspectRatio === '9:16' ? '1080x1920' : '1920x1080'), fps: input.fps ?? 30 }).returning()
      await db.insert(moldHistory).values({ moldId: created.id, profile, note: 'Molde criado.' })
      return created
    },
    async createWithAI(input:{name:string;description?:string;emoji?:string;creativeBrief:string;basePresetKey?:string}) {
      const name=input.name.trim()
      const creativeBrief=input.creativeBrief.trim()
      if(name.length<2||name.length>80)throw new AppError('INVALID_MOLD','O nome do molde deve ter entre 2 e 80 caracteres.')
      if(creativeBrief.length<12||creativeBrief.length>3000)throw new AppError('INVALID_MOLD_BRIEF','Descreva o estilo desejado com pelo menos 12 caracteres.')
      const preset=BUILTIN_PRESETS.find((item)=>item.key===input.basePresetKey)??BUILTIN_PRESETS[0]
      const generated=await createMoldProfileWithAI(await getAiConfig(),{moldName:name,moldDescription:(input.description??'').trim(),baseProfile:preset.profile,creativeBrief})
      const [created]=await db.insert(molds).values({name,description:(input.description??'').trim().slice(0,500),emoji:(input.emoji??'🎬').trim().slice(0,12)||'🎬',profile:generated.data,resolution:generated.data.visuals.aspectRatio==='9:16'?'1080x1920':'1920x1080',fps:30}).returning()
      await db.insert(moldHistory).values({moldId:created.id,profile:generated.data,note:`Molde criado com IA · ${generated.usage.model} · ${generated.usage.inputTokens+generated.usage.outputTokens} tokens.`})
      return {mold:created,usage:generated.usage}
    },
    async createFromReferences(input:{sourceMoldId:number;referenceIds:number[];name:string;description?:string;emoji?:string;extraInstructions?:string}) {
      const name=input.name.trim()
      if(name.length<2||name.length>80)throw new AppError('INVALID_MOLD','O nome do molde deve ter entre 2 e 80 caracteres.')
      const [source]=await db.select().from(molds).where(eq(molds.id,input.sourceMoldId)).limit(1)
      if(!source)throw new AppError('MOLD_NOT_FOUND','Molde de origem não encontrado.')
      const uniqueIds=[...new Set(input.referenceIds)]
      const references=await db.select().from(moldReferences).where(and(eq(moldReferences.moldId,input.sourceMoldId),inArray(moldReferences.id,uniqueIds))).orderBy(desc(moldReferences.createdAt))
      if(!references.length||references.length!==uniqueIds.length)throw new AppError('INVALID_REFERENCES','Selecione referências válidas deste molde.')
      const result=await analyzeMoldWithAI(await getAiConfig(),{
        moldName:name,moldDescription:(input.description??'').trim(),currentProfile:source.profile,
        references:references.map(ref=>({title:ref.title,channelTitle:ref.channelTitle,url:ref.url,notes:typeof ref.analysis==='object'&&ref.analysis&&'notes' in ref.analysis?String((ref.analysis as {notes?:unknown}).notes??''):''})),
        extraInstructions:`Crie um molde novo baseado exclusivamente no estilo demonstrado nos vídeos selecionados. Preserve decisões consistentes entre as referências, mas não copie conteúdo, roteiro ou identidade de marca. ${input.extraInstructions??''}`
      })
      const profile=EditingProfileSchema.parse(result.data)
      const [created]=await db.insert(molds).values({name,description:(input.description??'').trim().slice(0,500),emoji:(input.emoji??'🎬').trim().slice(0,12)||'🎬',profile,resolution:profile.visuals.aspectRatio==='9:16'?'1080x1920':'1920x1080',fps:30}).returning()
      await db.insert(moldReferences).values(references.map(ref=>({moldId:created.id,youtubeVideoId:ref.youtubeVideoId,title:ref.title,channelTitle:ref.channelTitle,url:ref.url,analysis:ref.analysis})))
      await db.insert(moldHistory).values({moldId:created.id,profile,note:`Criado a partir de ${references.length} vídeo(s) de referência · ${result.usage.model}.`})
      return {mold:created,referenceCount:references.length,usage:result.usage}
    },
    async createFromPreset(key: string) {
      const preset = BUILTIN_PRESETS.find((item) => item.key === key)
      if (!preset) throw new AppError('PRESET_NOT_FOUND', 'Preset não encontrado.')
      const [existing] = await db.select().from(molds).where(eq(molds.presetKey, key)).limit(1)
      if (existing) return existing
      const presetEmoji=key.toLowerCase().includes('history')?'🏛️':key.toLowerCase().includes('science')?'🔬':key.toLowerCase().includes('mystery')?'👁️':key.toLowerCase().includes('gaming')?'🎮':key.toLowerCase().includes('documentary')?'🎬':'✨'
      const [created] = await db.insert(molds).values({ name: preset.name, description: preset.description, emoji:presetEmoji, presetKey: key, profile: preset.profile, resolution: preset.resolution, fps: 30 }).returning()
      await db.insert(moldHistory).values({ moldId: created.id, profile: preset.profile, note: 'Preset inicial importado.' })
      return created
    },
    async update(id: number, input: MoldInput) {
      const [current] = await db.select().from(molds).where(eq(molds.id, id)).limit(1)
      if (!current) throw new AppError('MOLD_NOT_FOUND', 'Molde não encontrado.')
      const profile = EditingProfileSchema.parse(input.profile)
      const name = input.name.trim()
      if (name.length < 2 || name.length > 80) throw new AppError('INVALID_MOLD', 'O nome do molde deve ter entre 2 e 80 caracteres.')
      const [updated] = await db.update(molds).set({ name, description: (input.description ?? '').trim().slice(0, 500), emoji:(input.emoji??current.emoji??'🎬').trim().slice(0,12)||'🎬', profile, resolution: input.resolution ?? (profile.visuals.aspectRatio === '9:16' ? '1080x1920' : '1920x1080'), fps: input.fps ?? current.fps, updatedAt: new Date() }).where(eq(molds.id, id)).returning()
      await db.insert(moldHistory).values({ moldId: id, profile, note: 'Perfil editado manualmente.' })
      return updated
    },
    async remove(id: number) {
      const [existing] = await db.select().from(molds).where(eq(molds.id, id)).limit(1)
      if (!existing) throw new AppError('MOLD_NOT_FOUND', 'Molde não encontrado.')
      await db.delete(molds).where(eq(molds.id, id))
      return { removed: true as const }
    },
    async addReference(moldId: number, input: ReferenceInput) {
      const [mold] = await db.select({ id: molds.id }).from(molds).where(eq(molds.id, moldId)).limit(1)
      if (!mold) throw new AppError('MOLD_NOT_FOUND', 'Molde não encontrado.')
      const youtubeVideoId = extractYouTubeVideoId(input.url)
      const [reference] = await db.insert(moldReferences).values({ moldId, youtubeVideoId, title: input.title.trim().slice(0, 200), channelTitle: (input.channelTitle ?? '').trim().slice(0, 160), url: `https://www.youtube.com/watch?v=${youtubeVideoId}`, analysis: { notes: (input.notes ?? '').trim().slice(0, 3000), status: 'pending' } }).onConflictDoUpdate({ target: [moldReferences.moldId, moldReferences.youtubeVideoId], set: { title: input.title.trim().slice(0, 200), channelTitle: (input.channelTitle ?? '').trim().slice(0, 160), analysis: { notes: (input.notes ?? '').trim().slice(0, 3000), status: 'pending' } } }).returning()
      return reference
    },
    async removeReference(moldId: number, referenceId: number) {
      await db.delete(moldReferences).where(and(eq(moldReferences.id, referenceId), eq(moldReferences.moldId, moldId)))
      return { removed: true as const }
    },
    async analyze(id: number, extraInstructions = '') {
      const [mold] = await db.select().from(molds).where(eq(molds.id, id)).limit(1)
      if (!mold) throw new AppError('MOLD_NOT_FOUND', 'Molde não encontrado.')
      const references = await db.select().from(moldReferences).where(eq(moldReferences.moldId, id))
      if (!references.length) throw new AppError('NO_REFERENCES', 'Adicione pelo menos um vídeo de referência e anotações antes de analisar.')
      const result = await analyzeMoldWithAI(await getAiConfig(), {
        moldName: mold.name, moldDescription: mold.description, currentProfile: mold.profile,
        references: references.map((ref) => ({ title: ref.title, channelTitle: ref.channelTitle, url: ref.url, notes: typeof ref.analysis === 'object' && ref.analysis && 'notes' in ref.analysis ? String((ref.analysis as { notes?: unknown }).notes ?? '') : '' })),
        extraInstructions
      })
      await db.insert(moldHistory).values({ moldId: id, profile: result.data, note: `Análise Claude · ${result.usage.model} · ${result.usage.inputTokens} tokens entrada / ${result.usage.outputTokens} saída.` })
      const [updated] = await db.update(molds).set({ profile: result.data, updatedAt: new Date() }).where(eq(molds.id, id)).returning()
      return { mold: updated, usage: result.usage }
    }
  }
}
