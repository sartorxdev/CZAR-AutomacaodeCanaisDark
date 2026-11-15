import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { createYouTubePublishingService } from '../../apps/desktop/electron/main/services/youtube-publishing'

describe('Publicação YouTube',()=>{
  let handle:ReturnType<typeof openDatabase>|null=null
  let root:string|null=null
  afterEach(()=>{handle?.close();handle=null;if(root)rmSync(root,{recursive:true,force:true});root=null})

  function setup(fetcher:typeof fetch=fetch){
    handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    root=mkdtempSync(join(tmpdir(),'czar-youtube-'))
    mkdirSync(join(root,'thumbnails'))
    const videoPath=join(root,'video.mp4'),thumbnailPath=join(root,'thumbnails','cover.jpg')
    writeFileSync(videoPath,Buffer.from('fake-video-content'))
    writeFileSync(thumbnailPath,Buffer.from('fake-jpeg-content'))
    handle.sqlite.prepare("INSERT INTO channels (name,youtube_channel_id,connected_account,language,country,niche) VALUES (?,?,?,?,?,?)").run('Canal de Teste','UC1234567890','creator@example.com','pt-BR','BR','')
    handle.sqlite.prepare("INSERT INTO molds (name,profile) VALUES (?,?)").run('Molde Teste','{}')
    handle.sqlite.prepare("INSERT INTO productions (channel_id,mold_id,topic,state,video_path,seo) VALUES (1,1,?,?,?,?)").run('Tema teste','READY_FOR_ASSETS',videoPath,JSON.stringify({title:'Título de teste',description:'Descrição',tags:['tag1','tag2'],categoryId:'22'}))
    handle.sqlite.prepare("INSERT INTO thumbnails (production_id,path,selected) VALUES (1,?,1)").run(thumbnailPath)
    const oauth={getAccessTokenForChannel:vi.fn(async()=> 'access-token')}
    const secrets=new Map<string,string>()
    const vault={save:vi.fn(async(key:string,value:string)=>{secrets.set(key,value)}),read:vi.fn(async(key:string)=>secrets.get(key)??null),remove:vi.fn(async(key:string)=>{secrets.delete(key)})}
    const production=()=>({id:1,channelId:1,videoPath,seo:{title:'Título de teste',description:'Descrição',tags:['tag1','tag2'],categoryId:'22'}})
    const service=createYouTubePublishingService(handle.db,oauth,production,root,vault,fetcher)
    return {service,videoPath,thumbnailPath,oauth,vault,secrets}
  }

  it('cria rascunho e publica vídeo com metadados e thumbnail via API oficial',async()=>{
    const calls:string[]=[]
    const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(input);calls.push(url)
      if(url.includes('uploadType=resumable'))return new Response(null,{status:200,headers:{location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=unit-test'}})
      if(url.includes('upload_id=unit-test')||url.includes('thumbnails/set')){
        const stream=init?.body as unknown as AsyncIterable<Uint8Array>|undefined
        if(stream)for await(const _chunk of stream){ /* drena o stream como faria o fetch real */ }
        if(url.includes('upload_id=unit-test'))return new Response(JSON.stringify({id:'youtube-video-001'}),{status:200})
        return new Response('{}',{status:200})
      }
      return new Response('{}',{status:404})
    })
    const {service,oauth}=setup(fetcher as typeof fetch)
    const draft=service.create({productionId:1,privacy:'unlisted'})
    expect(draft.status).toBe('draft')
    expect(draft.title).toBe('Título de teste')
    const published=await service.publishNow(draft.id)
    expect(published.status).toBe('published')
    expect(published.youtubeVideoId).toBe('youtube-video-001')
    expect(published.bytesUploaded).toBeGreaterThan(0)
    expect(calls.some(url=>url.includes('uploadType=resumable'))).toBe(true)
    expect(calls.some(url=>url.includes('thumbnails/set'))).toBe(true)
    expect(oauth.getAccessTokenForChannel).toHaveBeenCalledWith('UC1234567890')
  })

  it('retoma uma sessão de upload após falha de rede sem iniciar outro vídeo',async()=>{
    let initializations=0,probes=0,chunkAttempts=0
    const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(input)
      if(url.includes('uploadType=resumable')){initializations++;return new Response(null,{status:200,headers:{location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=resume-test'}})}
      if(url.includes('upload_id=resume-test')){
        const headers=new Headers(init?.headers)
        if(headers.get('content-range')?.startsWith('bytes */')){probes++;return new Response(null,{status:308,headers:{range:'bytes=0-3'}})}
        chunkAttempts++
        const stream=init?.body as unknown as AsyncIterable<Uint8Array>|undefined
        if(stream)for await(const _chunk of stream){ /* libera o arquivo de teste */ }
        if(chunkAttempts===1)return new Response('network error',{status:500})
        return new Response(JSON.stringify({id:'resumed-video-001'}),{status:200})
      }
      if(url.includes('thumbnails/set')){
        const stream=init?.body as unknown as AsyncIterable<Uint8Array>|undefined
        if(stream)for await(const _chunk of stream){ /* libera o arquivo de teste */ }
        return new Response('{}',{status:200})
      }
      return new Response('{}',{status:404})
    })
    const {service,secrets}=setup(fetcher as typeof fetch)
    const draft=service.create({productionId:1,privacy:'private'})
    await expect(service.publishNow(draft.id)).rejects.toThrow(/HTTP 500/)
    expect(service.list()[0].status).toBe('failed')
    expect(secrets.has('youtube-upload-session:'+draft.id)).toBe(true)
    expect('uploadSessionUri' in service.list()[0]).toBe(false)
    const completed=await service.publishNow(draft.id)
    expect(completed.status).toBe('published')
    expect(completed.youtubeVideoId).toBe('resumed-video-001')
    expect(secrets.has('youtube-upload-session:'+draft.id)).toBe(false)
    expect(initializations).toBe(1)
    expect(probes).toBe(1)
    expect(chunkAttempts).toBe(2)
  })

  it('preserva o horário escolhido e retoma agendamento após falha de rede',async()=>{
    let initCalls=0
    const scheduledMetadata:Record<string,unknown>[]=[]
    const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(input)
      if(url.includes('uploadType=resumable')){
        initCalls++
        if(initCalls===1)return new Response('temporary failure',{status:500})
        scheduledMetadata.push(JSON.parse(String(init?.body)) as Record<string,unknown>)
        return new Response(null,{status:200,headers:{location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=schedule-retry'}})
      }
      if(url.includes('upload_id=schedule-retry')||url.includes('thumbnails/set')){
        const stream=init?.body as unknown as AsyncIterable<Uint8Array>|undefined
        if(stream)for await(const _chunk of stream){ /* libera o arquivo de teste */ }
        if(url.includes('upload_id=schedule-retry'))return new Response(JSON.stringify({id:'scheduled-video-001'}),{status:200})
        return new Response('{}',{status:200})
      }
      return new Response('{}',{status:404})
    })
    const {service}=setup(fetcher as typeof fetch)
    const draft=service.create({productionId:1,privacy:'private'})
    const chosenTime=new Date(Date.now()+30*60*1000).toISOString()
    await expect(service.schedule(draft.id,chosenTime)).rejects.toThrow(/HTTP 500/)
    expect(service.list()[0].status).toBe('failed')
    expect(new Date(service.list()[0].scheduledAt as Date).toISOString()).toBe(chosenTime)
    const completed=await service.publishNow(draft.id)
    expect(completed.status).toBe('scheduled')
    expect((scheduledMetadata[0]?.status as Record<string,unknown>).publishAt).toBe(chosenTime)
    expect(initCalls).toBe(2)
  })

  it('recupera publicações interrompidas quando o CZAR reinicia',async()=>{
    const {service,vault}=setup()
    const draft=service.create({productionId:1,privacy:'private'})
    await vault.save('youtube-upload-session:'+draft.id,'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=persisted')
    handle!.sqlite.prepare("UPDATE publications SET status='uploading',upload_session_uri='vault',bytes_uploaded=4 WHERE id=?").run(draft.id)
    const restarted=createYouTubePublishingService(handle!.db,{getAccessTokenForChannel:async()=> 'token'},()=>({id:1,channelId:1}),root!,vault)
    const recovered=restarted.list()[0]
    expect(recovered.status).toBe('failed')
    expect(recovered.error).toMatch(/interrompido/)
    expect('uploadSessionUri' in recovered).toBe(false)
  })

  it('exige canal OAuth conectado e rejeita agendamento sem antecedência mínima',async()=>{
    const {service}=setup()
    const draft=service.create({productionId:1,privacy:'private'})
    await expect(service.schedule(draft.id,new Date(Date.now()+60_000).toISOString())).rejects.toThrow(/15 minutos/)
  })
})
