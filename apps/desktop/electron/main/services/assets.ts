import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { extname, join, resolve, relative, isAbsolute } from 'node:path'
import { eq, desc } from 'drizzle-orm'
import { assets, sceneAssets, settings, type CzarDb } from '@czar/database'
import { AppError } from '@czar/shared'

export type AssetProvider = 'pexels' | 'pixabay' | 'wikimedia'
export type AssetMediaKind = 'image' | 'video'
export interface AssetSearchInput { query: string; provider: AssetProvider | 'all'; kind: AssetMediaKind | 'all'; orientation?: 'landscape' | 'portrait' | 'square'; page?: number; perPage?: number }
export interface AssetSearchResult {
  provider: AssetProvider; providerAssetId: string; kind: AssetMediaKind; title: string; previewUrl: string;
  downloadUrl: string; sourceUrl: string; author: string; authorUrl: string | null; license: string;
  licenseUrl: string | null; attribution: string; attributionRequired: boolean; width: number | null;
  height: number | null; durationSec: number | null; mime: string | null; tags: string[]
}
const MAX_BYTES = 180 * 1024 * 1024
const ALLOWED_MEDIA_HOSTS = ['images.pexels.com','videos.pexels.com','pixabay.com','cdn.pixabay.com','i.vimeocdn.com','upload.wikimedia.org','commons.wikimedia.org']
const timeoutFetch = async (url: string, init: RequestInit = {}, timeoutMs = 20000) => {
  // O prazo precisa continuar ativo durante a leitura do body, não apenas até os headers.
  // AbortSignal.timeout permanece associado à Response e interrompe também downloads lentos.
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal
  return fetch(url, { ...init, signal, redirect: 'follow' })
}
const safeUrl = (raw: string): URL => {
  let url: URL
  try { url = new URL(raw) } catch { throw new AppError('INVALID_MEDIA_URL', 'O provedor retornou um endereço inválido.') }
  if (url.protocol !== 'https:' || !ALLOWED_MEDIA_HOSTS.includes(url.hostname)) throw new AppError('MEDIA_HOST_BLOCKED', 'O endereço de mídia não pertence a um domínio autorizado.')
  return url
}
const num = (v: unknown): number | null => v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null
const text = (v: unknown, fallback = ''): string => typeof v === 'string' ? v : fallback
const cleanQuery = (q: string) => q.trim().slice(0, 100)

async function searchPexels(key: string, input: AssetSearchInput): Promise<AssetSearchResult[]> {
  const kinds: AssetMediaKind[] = input.kind === 'all' ? ['image','video'] : [input.kind]
  const output: AssetSearchResult[] = []
  for (const kind of kinds) {
    const url = new URL(kind === 'image' ? 'https://api.pexels.com/v1/search' : 'https://api.pexels.com/v1/videos/search')
    url.searchParams.set('query', cleanQuery(input.query)); url.searchParams.set('per_page', String(input.perPage ?? 24)); url.searchParams.set('page', String(input.page ?? 1))
    if (input.orientation) url.searchParams.set('orientation', input.orientation)
    const res = await timeoutFetch(url.toString(), { headers: { Authorization: key } })
    if (!res.ok) throw new AppError(res.status === 429 ? 'PEXELS_RATE_LIMIT' : 'PEXELS_ERROR', res.status === 401 || res.status === 403 ? 'Chave Pexels inválida ou sem permissão.' : `Pexels respondeu HTTP ${res.status}.`)
    const data = await res.json() as any
    if (kind === 'image') for (const p of data.photos ?? []) output.push({
      provider:'pexels', providerAssetId:String(p.id), kind, title:text(p.alt,'Imagem do Pexels'), previewUrl:text(p.src?.medium,p.src?.large), downloadUrl:text(p.src?.original,p.src?.large2),
      sourceUrl:text(p.url), author:text(p.photographer,'Autor não informado'), authorUrl:text(p.photographer_url)||null,
      license:'Pexels License', licenseUrl:'https://www.pexels.com/license/', attribution:`Photo by ${text(p.photographer,'Unknown')} on Pexels`, attributionRequired:false,
      width:num(p.width),height:num(p.height),durationSec:null,mime:'image/jpeg',tags:[cleanQuery(input.query)]
    })
    if (kind === 'video') for (const v of data.videos ?? []) {
      const files = (v.video_files ?? []).filter((f:any)=>typeof f.link==='string').sort((a:any,b:any)=>(b.width??0)-(a.width??0))
      const file = files.find((f:any)=>f.quality==='hd') ?? files[0]
      if (!file) continue
      output.push({provider:'pexels',providerAssetId:String(v.id),kind,title:'Vídeo do Pexels',previewUrl:text(v.image),downloadUrl:text(file.link),sourceUrl:text(v.url),
        author:text(v.user?.name,'Autor não informado'),authorUrl:text(v.user?.url)||null,license:'Pexels License',licenseUrl:'https://www.pexels.com/license/',
        attribution:`Video by ${text(v.user?.name,'Unknown')} on Pexels`,attributionRequired:false,width:num(file.width),height:num(file.height),durationSec:num(v.duration),mime:text(file.file_type)||'video/mp4',tags:[cleanQuery(input.query)]})
    }
  }
  return output
}
async function searchPixabay(key: string, input: AssetSearchInput): Promise<AssetSearchResult[]> {
  const kinds: AssetMediaKind[] = input.kind === 'all' ? ['image','video'] : [input.kind]
  const output: AssetSearchResult[] = []
  for (const kind of kinds) {
    const url = new URL(kind === 'image' ? 'https://pixabay.com/api/' : 'https://pixabay.com/api/videos/')
    url.searchParams.set('key',key); url.searchParams.set('q',cleanQuery(input.query)); url.searchParams.set('per_page',String(input.perPage??24)); url.searchParams.set('page',String(input.page??1)); url.searchParams.set('lang','pt')
    if (input.orientation) url.searchParams.set('orientation',input.orientation==='landscape'?'horizontal':input.orientation==='portrait'?'vertical':'all')
    const res=await timeoutFetch(url.toString())
    if(!res.ok) throw new AppError(res.status===429?'PIXABAY_RATE_LIMIT':'PIXABAY_ERROR',`Pixabay respondeu HTTP ${res.status}.`)
    const data=await res.json() as any
    if(kind==='image') for(const p of data.hits??[]) output.push({provider:'pixabay',providerAssetId:String(p.id),kind,title:text(p.tags,'Imagem Pixabay'),previewUrl:text(p.webformatURL,p.previewURL),downloadUrl:text(p.largeImageURL,p.webformatURL),sourceUrl:text(p.pageURL),author:text(p.user,'Autor não informado'),authorUrl:null,license:'Pixabay Content License',licenseUrl:'https://pixabay.com/service/license/',attribution:`by ${text(p.user,'Unknown')} via Pixabay`,attributionRequired:false,width:num(p.imageWidth),height:num(p.imageHeight),durationSec:null,mime:'image/jpeg',tags:text(p.tags).split(',').map((s:string)=>s.trim()).filter(Boolean).slice(0,12)})
    if(kind==='video') for(const v of data.hits??[]) {
      const file=v.videos?.large??v.videos?.medium??v.videos?.small
      if(!file?.url) continue
      output.push({provider:'pixabay',providerAssetId:String(v.id),kind,title:text(v.tags,'Vídeo Pixabay'),previewUrl:text(v.userImageURL),downloadUrl:text(file.url),sourceUrl:text(v.pageURL),author:text(v.user,'Autor não informado'),authorUrl:null,license:'Pixabay Content License',licenseUrl:'https://pixabay.com/service/license/',attribution:`by ${text(v.user,'Unknown')} via Pixabay`,attributionRequired:false,width:num(file.width),height:num(file.height),durationSec:num(v.duration),mime:'video/mp4',tags:text(v.tags).split(',').map((s:string)=>s.trim()).filter(Boolean).slice(0,12)})
    }
  }
  return output
}
async function searchWikimedia(input: AssetSearchInput): Promise<AssetSearchResult[]> {
  if(input.kind==='video') return []
  const url=new URL('https://commons.wikimedia.org/w/api.php')
  url.searchParams.set('action','query');url.searchParams.set('format','json');url.searchParams.set('formatversion','2');url.searchParams.set('generator','search')
  url.searchParams.set('gsrsearch',`filetype:bitmap ${cleanQuery(input.query)}`);url.searchParams.set('gsrnamespace','6');url.searchParams.set('gsrlimit',String(input.perPage??24));url.searchParams.set('gsroffset',String(((input.page??1)-1)*(input.perPage??24)))
  url.searchParams.set('prop','imageinfo');url.searchParams.set('iiprop','url|extmetadata|size|mime');url.searchParams.set('iiurlwidth','640')
  const res=await timeoutFetch(url.toString(),{headers:{'User-Agent':'CZARDesktop/0.1 (desktop media research application)'}})
  if(!res.ok) throw new AppError('WIKIMEDIA_ERROR',`Wikimedia respondeu HTTP ${res.status}.`)
  const data=await res.json() as any
  return (data.query?.pages??[]).flatMap((p:any)=>{
    const info=p.imageinfo?.[0];if(!info?.url)return[]
    const meta=info.extmetadata??{}
    const raw=(k:string)=>text(meta[k]?.value)
    const strip=(s:string)=>s.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()
    const license=strip(raw('LicenseShortName'))||'Licença não identificada — verificar página do arquivo'
    const licenseUrl=raw('LicenseUrl')||null
    const author=strip(raw('Artist'))||strip(raw('Credit'))||'Autor não identificado'
    const pageUrl=`https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title).replace(/%3A/g,':').replace(/%20/g,'_')}`
    const required=raw('AttributionRequired').toLowerCase()==='true'||/CC BY|CC BY-SA/i.test(license)
    return [{provider:'wikimedia' as const,providerAssetId:String(p.pageid),kind:'image' as const,title:text(p.title).replace(/^File:/,''),previewUrl:text(info.thumburl,info.url),downloadUrl:text(info.url),sourceUrl:pageUrl,author,authorUrl:null,license,licenseUrl,attribution:`${author} — ${license} — ${pageUrl}`,attributionRequired:required,width:num(info.width),height:num(info.height),durationSec:null,mime:text(info.mime),tags:[cleanQuery(input.query)]}]
  })
}
export function createAssetsService(db:CzarDb, getKey:(provider:'pexels'|'pixabay')=>Promise<string|null>, assetsDir:string) {
  return {
    async search(input:AssetSearchInput):Promise<AssetSearchResult[]> {
      const providers:AssetProvider[]=input.provider==='all'?['pexels','pixabay','wikimedia']:[input.provider]
      const all:AssetSearchResult[]=[]
      for(const provider of providers) {
        try {
          const cacheIdentity=JSON.stringify({provider,query:cleanQuery(input.query),kind:input.kind,orientation:input.orientation,page:input.page??1,perPage:input.perPage??24})
          const cacheKey=`asset-search-cache:${createHash('sha256').update(cacheIdentity).digest('hex')}`
          const [cached]=await db.select().from(settings).where(eq(settings.key,cacheKey)).limit(1)
          const cachedValue=cached?.value as {expiresAt?:number;results?:AssetSearchResult[]}|undefined
          if(cachedValue?.expiresAt && cachedValue.expiresAt>Date.now() && Array.isArray(cachedValue.results)) {
            all.push(...cachedValue.results)
            continue
          }
          let results:AssetSearchResult[]=[]
          if(provider==='pexels'){const key=await getKey('pexels');if(!key)continue;results=await searchPexels(key,input)}
          else if(provider==='pixabay'){const key=await getKey('pixabay');if(!key)continue;results=await searchPixabay(key,input)}
          else results=await searchWikimedia(input)
          await db.insert(settings).values({key:cacheKey,value:{expiresAt:Date.now()+24*60*60*1000,results}}).onConflictDoUpdate({
            target:settings.key,set:{value:{expiresAt:Date.now()+24*60*60*1000,results},updatedAt:new Date()}
          })
          all.push(...results)
        } catch(error) {
          if(providers.length===1) throw error
          // Falha isolada de um provedor não bloqueia resultados dos demais.
        }
      }
      return all
    },
    async download(item:AssetSearchResult) {
      const [existing]=await db.select().from(assets).where(eq(assets.providerAssetId,item.providerAssetId)).limit(1)
      if(existing&&existing.provider===item.provider) return {asset:existing,duplicate:true}
      const url=safeUrl(item.downloadUrl)
      const response=await timeoutFetch(url.toString(),{},60000)
      if(response.url) safeUrl(response.url)
      if(!response.ok||!response.body) throw new AppError('ASSET_DOWNLOAD_FAILED',`Download falhou (HTTP ${response.status}).`)
      const responseMime=response.headers.get('content-type')||''
      if(!responseMime.startsWith(item.kind==='video'?'video/':'image/')) throw new AppError('ASSET_INVALID_MIME','O arquivo recebido não corresponde ao tipo de mídia selecionado.')
      const declared=Number(response.headers.get('content-length')??0)
      if(declared>MAX_BYTES) throw new AppError('ASSET_TOO_LARGE','Arquivo excede o limite de 180 MB.')
      const ext=extname(url.pathname).slice(0,10)|| (item.kind==='video'?'.mp4':'.jpg')
      const dir=join(assetsDir,item.kind);await mkdir(dir,{recursive:true})
      const chunks:Buffer[]=[];let total=0
      const reader=response.body.getReader()
      try {
        while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES)throw new AppError('ASSET_TOO_LARGE','Arquivo excede o limite de 180 MB.');chunks.push(Buffer.from(value))}
      } catch(error){await reader.cancel().catch(()=>{});throw error}
      const buffer=Buffer.concat(chunks);const sha256=createHash('sha256').update(buffer).digest('hex')
      const [same]=await db.select().from(assets).where(eq(assets.sha256,sha256)).limit(1)
      if(same){return {asset:same,duplicate:true}}
      const safeName=`${item.provider}-${item.providerAssetId.replace(/[^a-zA-Z0-9_-]/g,'')}-${sha256.slice(0,12)}${ext}`
      const path=join(dir,safeName)
      await writeFile(path,buffer,{flag:'wx'})
      const mime=responseMime||item.mime||null
      const [asset]=await db.insert(assets).values({kind:item.kind,path,thumbPath:item.previewUrl,sha256,mime,sizeBytes:buffer.length,width:item.width,height:item.height,durationSec:item.durationSec,provider:item.provider,providerAssetId:item.providerAssetId,sourceUrl:item.sourceUrl,author:item.author,authorUrl:item.authorUrl,license:item.license,licenseUrl:item.licenseUrl,attribution:item.attribution,attributionRequired:item.attributionRequired,tags:item.tags}).returning()
      return {asset,duplicate:false}
    },
    async importLocal(sourcePath:string) {
      const ext=extname(sourcePath).toLowerCase()
      const imageExt=['.jpg','.jpeg','.png','.webp','.gif']
      const videoExt=['.mp4','.mov','.webm','.m4v']
      const kind=imageExt.includes(ext)?'image':videoExt.includes(ext)?'video':null
      if(!kind) throw new AppError('UNSUPPORTED_LOCAL_MEDIA','Formato não suportado para importação.')
      const info=await stat(sourcePath)
      if(!info.isFile()||info.size>MAX_BYTES) throw new AppError('ASSET_TOO_LARGE','Arquivo inválido ou maior que 180 MB.')
      const buffer=await readFile(sourcePath);const sha256=createHash('sha256').update(buffer).digest('hex')
      const [same]=await db.select().from(assets).where(eq(assets.sha256,sha256)).limit(1)
      if(same) return {asset:same,duplicate:true}
      const dir=join(assetsDir,kind);await mkdir(dir,{recursive:true})
      const path=join(dir,`local-${sha256.slice(0,20)}${ext}`)
      await writeFile(path,buffer,{flag:'wx'})
      const mimeMap:Record<string,string>={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.m4v':'video/x-m4v'}
      const [asset]=await db.insert(assets).values({kind,path,sha256,mime:mimeMap[ext],sizeBytes:buffer.length,provider:'local',sourceUrl:null,author:'Importado pelo usuário',license:'Origem/licença não verificada',attribution:'Verifique os direitos de uso e os créditos antes de publicar.',attributionRequired:true,tags:[ext.slice(1).toUpperCase()]}).returning()
      return {asset,duplicate:false}
    },
    async list() { return db.select().from(assets).orderBy(desc(assets.createdAt)).limit(500) },
    async remove(id:number) {
      const [asset]=await db.select().from(assets).where(eq(assets.id,id)).limit(1)
      if(!asset)throw new AppError('ASSET_NOT_FOUND','Recurso não encontrado.')
      const [usage]=await db.select({id:sceneAssets.id}).from(sceneAssets).where(eq(sceneAssets.assetId,id)).limit(1)
      if(usage)throw new AppError('ASSET_IN_USE','Este recurso está vinculado a uma produção e não pode ser excluído.')
      const root=resolve(assetsDir);const file=resolve(asset.path);const rel=relative(root,file)
      if(rel.startsWith('..')||isAbsolute(rel)) throw new AppError('ASSET_PATH_BLOCKED','O caminho do arquivo está fora da pasta da Biblioteca.')
      const {existsSync}=await import('node:fs')
      if(existsSync(file)) await unlink(file)
      await db.delete(assets).where(eq(assets.id,id))
      return {removed:true as const}
    }
  }
}
