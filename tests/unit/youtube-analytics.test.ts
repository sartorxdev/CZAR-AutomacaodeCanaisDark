import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { createYouTubeAnalyticsService } from '../../apps/desktop/electron/main/services/youtube-analytics'

describe('YouTube Analytics',()=>{
  let handle:ReturnType<typeof openDatabase>|null=null
  afterEach(()=>{handle?.close();handle=null})
  it('agrega métricas diárias, estatísticas atuais e vídeos principais',async()=>{
    handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    handle.sqlite.prepare("INSERT INTO channels (name,youtube_channel_id,connected_account,language,country,niche) VALUES (?,?,?,?,?,?)").run('Canal','UC1234567890','creator@example.com','pt-BR','BR','')
    const oauth={getAccessTokenForChannel:vi.fn(async()=> 'token')}
    const fetcher=vi.fn(async(input:RequestInfo|URL)=>{
      const url=String(input)
      if(url.includes('youtubeanalytics.googleapis.com')&&url.includes('dimensions=day'))return new Response(JSON.stringify({columnHeaders:[{name:'day'},{name:'views'},{name:'estimatedMinutesWatched'},{name:'subscribersGained'},{name:'subscribersLost'},{name:'likes'},{name:'comments'},{name:'shares'}],rows:[['2026-11-12',100,50,4,1,8,2,1],['2026-11-13',200,120,6,2,12,3,2]]}),{status:200})
      if(url.includes('youtubeanalytics.googleapis.com')&&url.includes('dimensions=video'))return new Response(JSON.stringify({columnHeaders:[{name:'video'},{name:'views'},{name:'estimatedMinutesWatched'},{name:'averageViewDuration'},{name:'likes'},{name:'comments'},{name:'shares'}],rows:[['abcdefghijk',300,170,34,20,5,2]]}),{status:200})
      if(url.includes('/youtube/v3/channels'))return new Response(JSON.stringify({items:[{snippet:{title:'Canal Real'},statistics:{subscriberCount:'1234',viewCount:'98765',videoCount:'42'}}]}),{status:200})
      if(url.includes('/youtube/v3/videos'))return new Response(JSON.stringify({items:[{id:'abcdefghijk',snippet:{title:'Vídeo principal'}}]}),{status:200})
      return new Response('{}',{status:404})
    })
    const service=createYouTubeAnalyticsService(handle.db,oauth,fetcher as typeof fetch)
    const result=await service.get(1,7)
    expect(result.channel.title).toBe('Canal Real')
    expect(result.channel.subscriberCount).toBe(1234)
    expect(result.summary.views).toBe(300)
    expect(result.summary.watchMinutes).toBe(170)
    expect(result.summary.netSubscribers).toBe(7)
    expect(result.videos[0].title).toBe('Vídeo principal')
    expect(oauth.getAccessTokenForChannel).toHaveBeenCalledWith('UC1234567890',false)
  })
  it('mantém o painel utilizável com canal sem vídeos/dados analíticos',async()=>{
    handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    handle.sqlite.prepare("INSERT INTO channels (name,youtube_channel_id,connected_account,language,country,niche) VALUES (?,?,?,?,?,?)").run('Canal novo','UC1234567890','creator@example.com','pt-BR','BR','')
    const oauth={getAccessTokenForChannel:vi.fn(async()=> 'token')}
    const fetcher=vi.fn(async(input:RequestInfo|URL)=>{
      const url=String(input)
      if(url.includes('/youtube/v3/channels'))return new Response(JSON.stringify({items:[{snippet:{title:'Canal novo'},statistics:{subscriberCount:'0',viewCount:'0',videoCount:'0'}}]}),{status:200})
      if(url.includes('youtubeanalytics.googleapis.com'))return new Response(JSON.stringify({error:{message:'YouTube Analytics API has not been used in project or it is disabled.',errors:[{reason:'accessNotConfigured'}]}}),{status:403})
      return new Response('{}',{status:404})
    })
    const service=createYouTubeAnalyticsService(handle.db,oauth,fetcher as typeof fetch)
    const result=await service.get(1,7)
    expect(result.channel.title).toBe('Canal novo')
    expect(result.channel.videoCount).toBe(0)
    expect(result.summary.views).toBe(0)
    expect(result.daily).toHaveLength(7)
    expect(result.daily.every(day=>day.views===0)).toBe(true)
    expect(result.videos).toHaveLength(0)
    expect(result.notice).toMatch(/desativada/)
    expect(oauth.getAccessTokenForChannel).toHaveBeenCalledWith('UC1234567890',false)
  })
  it('rejeita período fora da faixa permitida',async()=>{
    handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    const service=createYouTubeAnalyticsService(handle.db,{getAccessTokenForChannel:async()=> 'token'})
    await expect(service.get(1,400)).rejects.toThrow(/7 e 365 dias/)
  })
})
