import { createReadStream, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { and, desc, eq } from 'drizzle-orm'
import { channels, publications, thumbnails, type CzarDb } from '@czar/database'

type OAuth = { getAccessTokenForChannel(channelId:string):Promise<string> }
type Vault = { save(provider:string,value:string):Promise<void>; read(provider:string):Promise<string|null>; remove(provider:string):Promise<void> }
type Production = (id:number)=>any
type Privacy = 'private'|'unlisted'|'public'
type PublicationInput = { productionId:number; privacy:Privacy }

function inside(root:string,file:string):string {
  const realRoot=realpathSync(root), actual=realpathSync(file), rel=relative(realRoot,actual)
  if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)) throw new Error('Arquivo de publicação fora da pasta autorizada do CZAR.')
  return actual
}
function uploadedRange(range:string|null):number|null {
  const match=range? /bytes=0-(\d+)/.exec(range):null
  return match?Number(match[1])+1:null
}
function boundedTags(value:unknown):string[]{
  if(!Array.isArray(value))return []
  const result:string[]=[];let used=0
  for(const item of value){
    const tag=String(item).trim().slice(0,100)
    if(!tag)continue
    const cost=tag.length+(result.length?1:0)
    if(used+cost>500)break
    result.push(tag);used+=cost
  }
  return result
}

export function createYouTubePublishingService(db:CzarDb,oauth:OAuth,getProduction:Production,outputRoot:string,vault:Vault,fetcher:typeof fetch=fetch){
  const sessionKey=(id:number)=>'youtube-upload-session:'+id
  db.update(publications).set({status:'failed',error:'O envio foi interrompido ao fechar o CZAR. Tente novamente para retomar a sessão.',updatedAt:new Date()}).where(eq(publications.status,'uploading')).run()
  function selectedAssets(productionId:number){
    const selected=db.select().from(thumbnails).where(and(eq(thumbnails.productionId,productionId),eq(thumbnails.selected,true))).limit(1).get()
    if(!selected?.path)throw new Error('Selecione e renderize uma thumbnail antes de publicar.')
    return selected
  }
  function list(){
    return db.select().from(publications).orderBy(desc(publications.createdAt)).limit(100).all().map(({uploadSessionUri,...safe})=>safe)
  }
  function create(input:PublicationInput){
    const production=getProduction(input.productionId)
    if(!production.videoPath)throw new Error('Renderize o vídeo final MP4 antes de criar a publicação.')
    if(!production.seo)throw new Error('Gere o pacote SEO antes de criar a publicação.')
    const channel=db.select().from(channels).where(eq(channels.id,production.channelId)).get()
    if(!channel?.youtubeChannelId)throw new Error('Conecte um canal do YouTube a esta produção.')
    selectedAssets(input.productionId)
    inside(outputRoot,production.videoPath)
    const [created]=db.insert(publications).values({
      productionId:input.productionId,channelId:production.channelId,
      title:String(production.seo.title).slice(0,100),description:String(production.seo.description??'').slice(0,5000),
      tags:boundedTags(production.seo.tags),
      categoryId:/^\d{1,3}$/.test(String(production.seo.categoryId??'22'))?String(production.seo.categoryId??'22'):'22',
      privacy:input.privacy,status:'draft'
    }).returning().all()
    return created
  }
  async function upload(publicationId:number,scheduledAt?:Date){
    const publication=db.select().from(publications).where(eq(publications.id,publicationId)).get()
    if(!publication)throw new Error('Publicação não encontrada.')
    const effectiveSchedule=scheduledAt??(publication.scheduledAt?new Date(publication.scheduledAt):undefined)
    if(!['draft','approved','failed'].includes(publication.status))throw new Error('Esta publicação não está disponível para envio.')
    const channel=db.select().from(channels).where(eq(channels.id,publication.channelId)).get()
    if(!channel?.youtubeChannelId)throw new Error('O canal do YouTube não está conectado.')
    const production=getProduction(publication.productionId)
    if(!production.videoPath)throw new Error('O arquivo final da produção não foi encontrado.')
    const thumbnail=selectedAssets(publication.productionId)
    const videoPath=inside(outputRoot,production.videoPath)
    const thumbnailPath=inside(outputRoot,thumbnail.path!)
    const videoSize=statSync(videoPath).size,thumbnailSize=statSync(thumbnailPath).size
    if(videoSize<=0||thumbnailSize<=0)throw new Error('O vídeo ou a thumbnail está vazio.')
    if(effectiveSchedule){
      if(!Number.isFinite(effectiveSchedule.getTime()))throw new Error('Informe uma data e horário válidos.')
      if(!publication.uploadSessionUri&&!publication.youtubeVideoId&&effectiveSchedule.getTime()<Date.now()+15*60*1000)throw new Error('O agendamento do YouTube precisa ser pelo menos 15 minutos no futuro.')
      if(publication.privacy!=='private')throw new Error('O YouTube exige privacidade privada para vídeos agendados.')
    }
    const accessToken=await oauth.getAccessTokenForChannel(channel.youtubeChannelId)
    db.update(publications).set({status:'uploading',error:null,attempts:publication.attempts+1,updatedAt:new Date()}).where(eq(publications.id,publicationId)).run()
    let videoId=publication.youtubeVideoId??''
    let sessionUri=publication.uploadSessionUri==='vault'?await vault.read(sessionKey(publicationId)):null
    let offset=Math.min(publication.bytesUploaded,videoSize)
    try{
      if(!videoId){
        const metadata={snippet:{title:publication.title,description:publication.description,tags:publication.tags??[],categoryId:publication.categoryId},status:{privacyStatus:effectiveSchedule?'private':publication.privacy,...(effectiveSchedule?{publishAt:effectiveSchedule.toISOString()}:{})}}
        if(sessionUri){
          const probe=await fetcher(sessionUri,{method:'PUT',headers:{authorization:'Bearer '+accessToken,'content-length':'0','content-range':`bytes */${videoSize}`}})
          if(probe.status===308){offset=uploadedRange(probe.headers.get('range'))??0}
          else if(probe.ok){
            const completed=await probe.json().catch(()=>({})) as {id?:string}
            if(completed.id){videoId=completed.id;offset=videoSize}else sessionUri=null
          }else sessionUri=null
        }
        if(!sessionUri){
          if(effectiveSchedule&&effectiveSchedule.getTime()<Date.now()+15*60*1000)throw new Error('A sessão de upload expirou e o horário ficou próximo demais. Escolha um novo horário com 15 minutos ou mais de antecedência.')
          await vault.remove(sessionKey(publicationId))
          const init=await fetcher('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet%2Cstatus',{
            method:'POST',headers:{authorization:'Bearer '+accessToken,'content-type':'application/json; charset=UTF-8','x-upload-content-length':String(videoSize),'x-upload-content-type':'video/mp4'},body:JSON.stringify(metadata)
          })
          if(!init.ok)throw new Error(init.status===403?'O Google recusou a permissão de upload ou a cota do projeto foi atingida.':`Não foi possível iniciar o upload (HTTP ${init.status}).`)
          sessionUri=init.headers.get('location')
          if(!sessionUri||!sessionUri.startsWith('https://www.googleapis.com/upload/'))throw new Error('O YouTube não retornou uma sessão de upload válida.')
          await vault.save(sessionKey(publicationId),sessionUri)
          offset=0
          db.update(publications).set({uploadSessionUri:'vault',bytesUploaded:0,updatedAt:new Date()}).where(eq(publications.id,publicationId)).run()
        }
        const chunkSize=8*1024*1024
        let noProgressRetries=0
        while(!videoId&&offset<videoSize){
          const end=Math.min(offset+chunkSize,videoSize)-1
          const response=await fetcher(sessionUri!,{method:'PUT',headers:{authorization:'Bearer '+accessToken,'content-length':String(end-offset+1),'content-range':`bytes ${offset}-${end}/${videoSize}`,'content-type':'video/mp4'},body:createReadStream(videoPath,{start:offset,end}) as unknown as BodyInit,duplex:'half'} as RequestInit)
          if(response.status===308){
            const next=uploadedRange(response.headers.get('range'))??0
            if(!Number.isSafeInteger(next)||next<0||next>videoSize)throw new Error('O YouTube retornou uma posição de upload inválida.')
            if(next===offset){if(++noProgressRetries>2)throw new Error('O YouTube não confirmou o avanço do upload. A sessão foi preservada para retomada.');continue}
            noProgressRetries=0;offset=next
            db.update(publications).set({bytesUploaded:offset,updatedAt:new Date()}).where(eq(publications.id,publicationId)).run()
            continue
          }
          if(!response.ok)throw new Error(`Falha no envio do vídeo (HTTP ${response.status}).`)
          const uploaded=await response.json() as {id?:string}
          if(!uploaded.id)throw new Error('O YouTube concluiu o upload sem retornar o ID do vídeo.')
          videoId=uploaded.id;offset=videoSize
          db.update(publications).set({bytesUploaded:offset,updatedAt:new Date()}).where(eq(publications.id,publicationId)).run()
        }
        if(!videoId)throw new Error('O upload terminou sem confirmação do YouTube.')
        try{await vault.remove(sessionKey(publicationId))}catch{/* a remoção do segredo não deve invalidar o vídeo já enviado */}
        db.update(publications).set({youtubeVideoId:videoId,uploadSessionUri:null,bytesUploaded:videoSize,updatedAt:new Date()}).where(eq(publications.id,publicationId)).run()
      }
      const thumbResponse=await fetcher(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`,{
        method:'POST',headers:{authorization:'Bearer '+accessToken,'content-type':'image/jpeg','content-length':String(thumbnailSize)},body:createReadStream(thumbnailPath) as unknown as BodyInit,duplex:'half'
      } as RequestInit)
      if(!thumbResponse.ok)throw new Error(`Vídeo enviado, mas a thumbnail não foi aceita (HTTP ${thumbResponse.status}). O vídeo permanece no YouTube.`)
      const status=effectiveSchedule?'scheduled':'published'
      const [updated]=db.update(publications).set({youtubeVideoId:videoId,status,scheduledAt:effectiveSchedule??null,publishedAt:effectiveSchedule?null:new Date(),uploadSessionUri:null,error:null,updatedAt:new Date()}).where(eq(publications.id,publicationId)).returning().all()
      return updated
    }catch(error){
      const message=error instanceof Error?error.message:'Falha desconhecida no upload.'
      if(videoId){try{await vault.remove(sessionKey(publicationId))}catch{/* mantém a recuperação da publicação */}}
      db.update(publications).set({status:'failed',youtubeVideoId:videoId||publication.youtubeVideoId,publishedAt:videoId&&!effectiveSchedule?new Date():publication.publishedAt??null,scheduledAt:effectiveSchedule??publication.scheduledAt??null,bytesUploaded:offset,uploadSessionUri:videoId?null:sessionUri?'vault':null,error:message.slice(0,500),updatedAt:new Date()}).where(eq(publications.id,publicationId)).run()
      throw error
    }
  }
  async function publishNow(id:number){return upload(id)}
  async function schedule(id:number,when:string){
    const date=new Date(when)
    if(!when||!Number.isFinite(date.getTime()))throw new Error('Informe uma data e horário válidos.')
    return upload(id,date)
  }
  return {list,create,publishNow,schedule}
}
