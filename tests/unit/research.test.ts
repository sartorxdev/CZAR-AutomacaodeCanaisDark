import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { openDatabase, channels } from '@czar/database'
import { searchYouTubeVideos, createResearchService } from '@czar/research-engine'

afterEach(() => vi.restoreAllMocks())

describe('Caçador e Ideias', () => {
  it('consulta pesquisa e estatísticas e calcula índice relativo por canal', async () => {
    const fetchMock=vi.spyOn(globalThis,'fetch')
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:{videoId:'abcdefghijk'},snippet:{title:'Vídeo A',channelId:'channel001',channelTitle:'Canal',publishedAt:'2026-01-01T00:00:00Z'}},
      {id:{videoId:'abcdefghijl'},snippet:{title:'Vídeo B',channelId:'channel001',channelTitle:'Canal',publishedAt:'2026-01-02T00:00:00Z'}}
    ]}),{status:200}))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:'abcdefghijk',contentDetails:{duration:'PT10M'},statistics:{viewCount:'3000',likeCount:'100'},snippet:{title:'Vídeo A',description:'Este é um vídeo sobre história para você',defaultLanguage:'pt-BR',channelId:'channel001',channelTitle:'Canal',thumbnails:{high:{url:'https://i.ytimg.com/vi/abcdefghijk/hq720.jpg'}}}},
      {id:'abcdefghijl',contentDetails:{duration:'PT45S'},statistics:{viewCount:'1000'},snippet:{title:'Vídeo B',description:'Este é um vídeo sobre história para você',defaultAudioLanguage:'pt-BR',channelId:'channel001',channelTitle:'Canal'}}
    ]}),{status:200}))
    const result=await searchYouTubeVideos('youtube-test-key',{keyword:'história',language:'pt',maxResults:10,publishedAfterDays:30,kind:'any',minViews:0})
    expect(result).toHaveLength(2)
    expect(result.find(v=>v.youtubeVideoId==='abcdefghijk')?.performanceIndex).toBe(1.5)
    expect(result.find(v=>v.youtubeVideoId==='abcdefghijl')?.isShort).toBe(true)
    expect(result.find(v=>v.youtubeVideoId==='abcdefghijk')?.thumbnailUrl).toBe('https://i.ytimg.com/vi/abcdefghijk/hq720.jpg')
    expect(result.find(v=>v.youtubeVideoId==='abcdefghijl')?.thumbnailUrl).toBe('https://i.ytimg.com/vi/abcdefghijl/hqdefault.jpg')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0][0])).toContain('youtube.googleapis.com')
  })

  it('aplica o idioma escolhido e considera Shorts de até três minutos', async () => {
    const fetchMock=vi.spyOn(globalThis,'fetch')
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:{videoId:'abcdefghijk'}},{id:{videoId:'abcdefghijl'}},{id:{videoId:'abcdefghijm'}}
    ]}),{status:200}))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:'abcdefghijk',contentDetails:{duration:'PT2M30S'},statistics:{viewCount:'5000'},snippet:{title:'Curiosidades do Brasil',defaultLanguage:'pt-BR',channelId:'canal-pt',channelTitle:'Português'}},
      {id:'abcdefghijl',contentDetails:{duration:'PT2M30S'},statistics:{viewCount:'9000'},snippet:{title:'Amazing facts about space',defaultLanguage:'en',channelId:'canal-en',channelTitle:'English'}},
      {id:'abcdefghijm',contentDetails:{duration:'PT4M'},statistics:{viewCount:'8000'},snippet:{title:'História do Brasil',defaultLanguage:'pt',channelId:'canal-pt2',channelTitle:'Português'}}
    ]}),{status:200}))
    const result=await searchYouTubeVideos('youtube-test-key',{keyword:'curiosidades',language:'pt',kind:'short',minViews:0})
    expect(result.map(video=>video.youtubeVideoId)).toEqual(['abcdefghijk'])
    expect(result[0].isShort).toBe(true)
  })

  it('detecta o idioma pelo texto quando o vídeo não declara idioma', async () => {
    const fetchMock=vi.spyOn(globalThis,'fetch')
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:{videoId:'abcdefghijk'}},{id:{videoId:'abcdefghijl'}}
    ]}),{status:200}))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:'abcdefghijk',contentDetails:{duration:'PT5M'},statistics:{viewCount:'4000'},snippet:{title:'Como fazer uma receita simples para você',description:'Este é um guia completo sobre o preparo',channelId:'canal-pt',channelTitle:'Português'}},
      {id:'abcdefghijl',contentDetails:{duration:'PT5M'},statistics:{viewCount:'5000'},snippet:{title:'Amazing facts about the universe',description:'The best guide to space and science',channelId:'canal-en',channelTitle:'English'}}
    ]}),{status:200}))
    const result=await searchYouTubeVideos('youtube-test-key',{keyword:'receita',language:'pt',kind:'long',minViews:0})
    expect(result.map(video=>video.youtubeVideoId)).toEqual(['abcdefghijk'])
    expect(result[0].isShort).toBe(false)
  })

  it('não descarta vídeos sem idioma declarado quando o texto é inconclusivo', async () => {
    const fetchMock=vi.spyOn(globalThis,'fetch')
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[{id:{videoId:'abcdefghijk'}}]}),{status:200}))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({items:[
      {id:'abcdefghijk',contentDetails:{duration:'PT8M'},statistics:{viewCount:'350'},snippet:{title:'Como funciona o motor',description:'Explicação e demonstração visual',channelId:'canal-unknown',channelTitle:'Canal'}}
    ]}),{status:200}))
    const result=await searchYouTubeVideos('youtube-test-key',{keyword:'motor',language:'pt',kind:'any',minViews:0})
    expect(result).toHaveLength(1)
    const searchUrl=new URL(String(fetchMock.mock.calls[0][0]))
    expect(searchUrl.searchParams.get('order')).toBe('relevance')
    expect(searchUrl.searchParams.get('maxResults')).toBe('50')
    expect(searchUrl.searchParams.get('relevanceLanguage')).toBe('pt')
  })

  it('rejeita ausência de chave e trata quota excedida', async () => {
    await expect(searchYouTubeVideos('',{keyword:'história'})).rejects.toThrow(/Configure a chave/)
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({error:{errors:[{reason:'quotaExceeded'}]}}),{status:403}))
    await expect(searchYouTubeVideos('valid-key-123',{keyword:'história'})).rejects.toThrow(/cota diária/)
  })

  it('cria, atualiza e exclui ideias sem uma lista paralela de referências', async () => {
    const handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    try {
      const service=createResearchService(handle.db,async()=>null)
      const idea=await service.createIdea({title:'Pauta original',sourceVideoId:'abcdefghijk'})
      const [channelA]=handle.db.insert(channels).values({name:'Canal A'}).returning().all()
      const [channelB]=handle.db.insert(channels).values({name:'Canal B'}).returning().all()
      const ideaA=await service.createIdea({title:'Pauta do canal A',channelId:channelA.id})
      const ideaB=await service.createIdea({title:'Pauta do canal B',channelId:channelB.id})
      expect((await service.listIdeas())).toHaveLength(3)
      expect((await service.listIdeas(channelA.id)).map(item=>item.id)).toEqual(expect.arrayContaining([idea.id,ideaA.id]))
      expect((await service.listIdeas(channelA.id)).map(item=>item.id)).not.toContain(ideaB.id)
      expect((await service.updateIdeaStatus(idea.id,'queued')).status).toBe('queued')
      await service.deleteIdea(idea.id)
      expect((await service.listIdeas(channelA.id)).map(item=>item.id)).not.toContain(idea.id)
    } finally {handle.close()}
  })
})
