import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '@czar/database'
import { createPkcePair, createYouTubeOAuthService } from '../../apps/desktop/electron/main/services/youtube-oauth'

describe('OAuth do YouTube', () => {
  let handle: ReturnType<typeof openDatabase> | null = null
  afterEach(() => { handle?.close(); handle = null })

  it('gera PKCE com verifier e challenge S256', () => {
    const pair = createPkcePair()
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{64}$/)
    expect(pair.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(pair.challenge).not.toBe(pair.verifier)
  })

  it('autoriza com state, PKCE, guarda tokens cifrados e registra o canal', async () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const secrets = new Map<string, string>()
    const vault = {
      save: vi.fn(async (key:string,value:string) => { secrets.set(key,value) }),
      read: vi.fn(async (key:string) => secrets.get(key) ?? null),
      remove: vi.fn(async (key:string) => { secrets.delete(key) })
    }
    const fetcher = vi.fn(async (input:RequestInfo|URL, _init?:RequestInit):Promise<Response> => {
      const url = String(input)
      if(url.includes('/token')) return new Response(JSON.stringify({access_token:'access-token-value',refresh_token:'refresh-token-value',expires_in:3600,scope:'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly'}),{status:200})
      if(url.includes('userinfo')) return new Response(JSON.stringify({sub:'google-user-123',email:'creator@example.com'}),{status:200})
      if(url.includes('/youtube/v3/channels')) return new Response(JSON.stringify({items:[{id:'UC1234567890',snippet:{title:'Canal de Teste',customUrl:'@canaldeteste'}},{id:'UC0987654321',snippet:{title:'Canal Secundário',customUrl:'@canalsecundario'}}]}),{status:200})
      return new Response('{}',{status:404})
    })
    const openExternal = vi.fn(async (authUrl:string) => {
      const auth = new URL(authUrl)
      const redirect = auth.searchParams.get('redirect_uri')!
      const callback = new URL(redirect)
      callback.searchParams.set('state',auth.searchParams.get('state')!)
      callback.searchParams.set('code','authorization-code')
      const response = await fetch(callback)
      expect(response.status).toBe(200)
    })
    const service = createYouTubeOAuthService(handle.db,vault,openExternal,fetcher as typeof fetch)
    await service.saveConfig({clientId:'desktop-client.apps.googleusercontent.com',clientSecret:'google-client-secret-123'})
    expect((await service.configStatus()).configured).toBe(true)
    const result = await service.connect()
    expect(result.connected).toBe(true)
    expect(result.account.email).toBe('creator@example.com')
    expect(result.account.channelId).toBe('UC1234567890')
    expect(await service.listAccounts()).toHaveLength(2)
    expect((await service.listAccounts())[1].channelTitle).toBe('Canal Secundário')
    expect(secrets.get('youtube-oauth:google-user-123')).toContain('refresh-token-value')
    const channel = handle.sqlite.prepare('SELECT name, youtube_channel_id, connected_account FROM channels').get() as {name:string;youtube_channel_id:string;connected_account:string}
    expect(channel).toEqual({name:'Canal de Teste',youtube_channel_id:'UC1234567890',connected_account:'creator@example.com'})
    expect(openExternal).toHaveBeenCalledOnce()
    await service.disconnect('google-user-123')
    expect(await service.listAccounts()).toHaveLength(0)
    expect(secrets.has('youtube-oauth:google-user-123')).toBe(false)
    expect((handle.sqlite.prepare('SELECT count(*) AS n FROM channels WHERE connected_account IS NULL').get() as {n:number}).n).toBe(2)
  })

  it('renova tokens expirados usando o refresh token cifrado',async()=>{
    handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
    const secrets=new Map<string,string>()
    const vault={save:vi.fn(async(key:string,value:string)=>{secrets.set(key,value)}),read:vi.fn(async(key:string)=>secrets.get(key)??null),remove:vi.fn(async(key:string)=>{secrets.delete(key)})}
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({access_token:'fresh-access-token',expires_in:3600}),{status:200}))
    const service=createYouTubeOAuthService(handle.db,vault,async()=>{},fetcher as typeof fetch)
    await service.saveConfig({clientId:'desktop-client.apps.googleusercontent.com',clientSecret:'google-client-secret-123'})
    secrets.set('youtube-oauth:google-user-123',JSON.stringify({accessToken:'expired-token',refreshToken:'refresh-token-value',expiresAt:Date.now()-1000,scope:'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly'}))
    await expect(service.getAccessToken('google-user-123')).resolves.toBe('fresh-access-token')
    expect(JSON.parse(secrets.get('youtube-oauth:google-user-123')!).accessToken).toBe('fresh-access-token')
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('detecta credenciais Google integradas ao aplicativo sem pedir configuração ao usuário', async () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const vault = { save:vi.fn(async()=>{}), read:vi.fn(async()=>null), remove:vi.fn(async()=>{}) }
    vi.stubEnv('CZAR_GOOGLE_CLIENT_ID', 'czar-desktop.apps.googleusercontent.com')
    vi.stubEnv('CZAR_GOOGLE_CLIENT_SECRET', 'czar-built-in-client-secret')
    try {
      const service = createYouTubeOAuthService(handle.db,vault,async()=>{})
      await expect(service.configStatus()).resolves.toEqual({configured:true,clientIdHint:'Credenciais integradas ao CZAR',source:'built-in'})
    } finally { vi.unstubAllEnvs() }
  })

  it('rejeita Client ID que não seja de um aplicativo OAuth Google', async () => {
    handle = openDatabase(':memory:', join(process.cwd(), 'packages/database/drizzle'))
    const vault = { save:vi.fn(async()=>{}), read:vi.fn(async()=>null), remove:vi.fn(async()=>{}) }
    const service = createYouTubeOAuthService(handle.db,vault,async()=>{})
    await expect(service.saveConfig({clientId:'not-a-google-client',clientSecret:'client-secret-123'})).rejects.toThrow(/Client ID Google inválido/)
  })
})
