import { desc, eq, isNull, or } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, HunterQuerySchema } from '@czar/shared'
import { ideas, type CzarDb } from '@czar/database'

export interface HunterVideo {
  youtubeVideoId: string; youtubeChannelId: string; title: string; channelTitle: string
  publishedAt: string | null; views: number; likes: number | null; comments: number | null
  durationSec: number; isShort: boolean; channelAvgViews: number; performanceIndex: number
  thumbnailUrl: string | null; query: string
}

function isoDaysAgo(days: number): string { return new Date(Date.now() - days * 86400000).toISOString() }
function durationSeconds(value: string): number {
  const m = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (!m) return 0
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}
function safeNumber(value: unknown): number { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0 }

const LANGUAGE_MARKERS: Record<string, Set<string>> = {
  pt: new Set('de do da dos das um uma para por com não que os as no na nos nas é em ao aos como mais seu sua seus suas você vídeo sobre entre também muito'.split(' ')),
  en: new Set('the and of to in is for with on that this are how what your from video you was have has'.split(' ')),
  es: new Set('el la los las de del y para por con no que es en un una como más sus este esta video'.split(' ')),
  fr: new Set('le la les de des du et pour par avec pas que est une un dans sur votre cette vidéo'.split(' ')),
  de: new Set('der die das den dem und für mit nicht ein eine ist auf von zu im wie video'.split(' '))
}
function normalizeLanguage(value: string | undefined): string | null {
  if (!value) return null
  const base = value.trim().toLowerCase().replace('_', '-').split('-')[0]
  return base || null
}
function detectTextLanguage(text: string): string | null {
  const words = (text.toLocaleLowerCase().match(/[\p{L}]{2,}/gu) ?? [])
  const scores = Object.entries(LANGUAGE_MARKERS).map(([language, markers]) => ({
    language, score: words.reduce((sum, word) => sum + (markers.has(word) ? 1 : 0), 0)
  })).sort((a, b) => b.score - a.score)
  return scores[0]?.score >= 2 && scores[0].score > (scores[1]?.score ?? 0) ? scores[0].language : null
}
function matchesLanguage(requested: string | undefined, snippet: { defaultLanguage?: string; defaultAudioLanguage?: string; title?: string; description?: string } | undefined): boolean {
  const target = normalizeLanguage(requested)
  if (!target) return true
  const declared = normalizeLanguage(snippet?.defaultAudioLanguage) ?? normalizeLanguage(snippet?.defaultLanguage)
  if (declared) return declared === target
  // Muitos criadores não preenchem defaultLanguage no YouTube. Se o texto não
  // contém evidência suficiente para detectar outro idioma, não descarte o vídeo.
  const detected = detectTextLanguage([snippet?.title ?? '', snippet?.description ?? ''].join(' '))
  return detected === null || detected === target
}

async function youtubeGet<T>(endpoint: string, key: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`https://youtube.googleapis.com/youtube/v3/${endpoint}`)
  for (const [k,v] of Object.entries(params)) url.searchParams.set(k,v)
  url.searchParams.set('key',key)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 18000)
  try {
    const response = await fetch(url, { signal: controller.signal })
    const body = await response.json().catch(() => ({})) as { error?: { message?: string; errors?: Array<{ reason?: string }> } }
    if (!response.ok) {
      const reason = body.error?.errors?.[0]?.reason
      if (response.status === 403 && reason === 'quotaExceeded') throw new AppError('YOUTUBE_QUOTA', 'A cota diária da YouTube Data API foi atingida.')
      if (response.status === 400) throw new AppError('YOUTUBE_QUERY', body.error?.message ?? 'Parâmetros de pesquisa inválidos.')
      if (response.status === 401 || response.status === 403) throw new AppError('YOUTUBE_AUTH', 'A chave do YouTube é inválida ou não tem permissão para esta API.')
      throw new AppError('YOUTUBE_HTTP', `YouTube respondeu com HTTP ${response.status}.`)
    }
    return body as T
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof Error && error.name === 'AbortError') throw new AppError('YOUTUBE_TIMEOUT', 'A pesquisa no YouTube excedeu o tempo limite.')
    throw new AppError('YOUTUBE_NETWORK', 'Não foi possível acessar o YouTube. Verifique a conexão.')
  } finally { clearTimeout(timer) }
}

interface SearchResponse { items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; description?: string; channelId?: string; channelTitle?: string; publishedAt?: string } }> }
interface VideosResponse { items?: Array<{ id: string; contentDetails?: { duration?: string }; statistics?: { viewCount?: string; likeCount?: string; commentCount?: string }; snippet?: { title?: string; description?: string; defaultLanguage?: string; defaultAudioLanguage?: string; channelId?: string; channelTitle?: string; publishedAt?: string; thumbnails?: { maxres?: { url?: string }; standard?: { url?: string }; high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } } } }> }

export async function searchYouTubeVideos(apiKey: string, rawQuery: z.input<typeof HunterQuerySchema>): Promise<HunterVideo[]> {
  const query = HunterQuerySchema.parse(rawQuery)
  if (!apiKey.trim()) throw new AppError('YOUTUBE_KEY_MISSING', 'Configure a chave do YouTube Data API em Configurações.')
  const searchParams: Record<string,string> = {
    part:'snippet', q:query.keyword, type:'video', order:'relevance', maxResults:'50',
    publishedAfter:isoDaysAgo(query.publishedAfterDays), regionCode:query.regionCode ?? 'BR',
    relevanceLanguage:(query.language ?? 'pt').slice(0,2)
  }
  const search = await youtubeGet<SearchResponse>('search',apiKey,searchParams)
  const ids = [...new Set((search.items ?? []).map((x) => x.id?.videoId).filter((x): x is string => Boolean(x)))]
  if (!ids.length) return []
  const details = await youtubeGet<VideosResponse>('videos',apiKey,{ part:'snippet,statistics,contentDetails', id:ids.join(','), maxResults:String(ids.length) })
  const raw = (details.items ?? []).map((item) => {
    const durationSec = durationSeconds(item.contentDetails?.duration ?? '')
    const views = safeNumber(item.statistics?.viewCount)
    return {
      youtubeVideoId:item.id, youtubeChannelId:item.snippet?.channelId ?? '', title:item.snippet?.title ?? 'Sem título',
      channelTitle:item.snippet?.channelTitle ?? 'Canal desconhecido', publishedAt:item.snippet?.publishedAt ?? null,
      views, likes:item.statistics?.likeCount == null ? null : safeNumber(item.statistics.likeCount),
      comments:item.statistics?.commentCount == null ? null : safeNumber(item.statistics.commentCount), durationSec,
      // Desde 15/10/2024, Shorts podem ter até 3 minutos. A API não expõe a proporção do vídeo;
      // portanto, vídeos de até 180s são classificados como candidatos a Shorts.
      isShort:durationSec > 0 && durationSec <= 180,
      languageMatch:matchesLanguage(query.language,item.snippet),
      thumbnailUrl:item.snippet?.thumbnails?.maxres?.url ?? item.snippet?.thumbnails?.standard?.url ?? item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      query:query.keyword
    }
  }).filter((v) => v.youtubeChannelId && v.views >= query.minViews && v.languageMatch && (query.kind === 'any' || (v.durationSec > 0 && (query.kind === 'short' ? v.isShort : !v.isShort))))
  const channelViews = new Map<string,number[]>()
  for (const video of raw) channelViews.set(video.youtubeChannelId,[...(channelViews.get(video.youtubeChannelId) ?? []),video.views])
  return raw.map((video) => {
    const values = channelViews.get(video.youtubeChannelId) ?? [video.views]
    const avg = values.reduce((sum,n) => sum+n,0) / Math.max(values.length,1)
    const { languageMatch: _languageMatch, ...result } = video
    return { ...result, channelAvgViews:avg, performanceIndex:avg > 0 ? video.views / avg : 0 }
  }).sort((a,b) => b.performanceIndex-a.performanceIndex).slice(0,query.maxResults)
}

export function createResearchService(db: CzarDb, getYouTubeKey: () => Promise<string | null>) {
  return {
    async search(input: z.input<typeof HunterQuerySchema>) { return searchYouTubeVideos((await getYouTubeKey()) ?? '',input) },
    async createIdea(input: { title:string; description?:string; sourceVideoId?:string|null; channelId?:number }) {
      const title=input.title.trim()
      if (title.length<3 || title.length>200) throw new AppError('INVALID_IDEA','O título da ideia deve ter entre 3 e 200 caracteres.')
      const [created]=await db.insert(ideas).values({ title, description:(input.description??'').trim().slice(0,3000), sourceVideoId:input.sourceVideoId??null, channelId:input.channelId??null }).returning()
      return created
    },
    async listIdeas(channelId?:number) { return db.select().from(ideas).where(channelId?or(eq(ideas.channelId,channelId),isNull(ideas.channelId)):undefined).orderBy(desc(ideas.updatedAt)).limit(300) },
    async updateIdeaStatus(id:number,status:'new'|'queued'|'in_production'|'done'|'discarded') {
      const [updated]=await db.update(ideas).set({ status,updatedAt:new Date() }).where(eq(ideas.id,id)).returning()
      if (!updated) throw new AppError('IDEA_NOT_FOUND','Ideia não encontrada.')
      return updated
    },
    async deleteIdea(id:number) { const result=await db.delete(ideas).where(eq(ideas.id,id)).returning({id:ideas.id}); if (!result.length) throw new AppError('IDEA_NOT_FOUND','Ideia não encontrada.'); return {removed:true as const} }
  }
}
