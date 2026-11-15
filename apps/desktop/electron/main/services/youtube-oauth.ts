import { createServer, type Server } from 'node:http'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { channels, settings, type CzarDb } from '@czar/database'

type Vault = { save(provider: string, value: string): Promise<void>; read(provider: string): Promise<string | null>; remove(provider: string): Promise<void> }
type Fetcher = typeof fetch
type OAuthConfig = { clientId: string; clientSecret: string }
type OAuthConfigStatus = { configured: boolean; clientIdHint: string | null; source: 'built-in' | 'custom' | 'missing' }
type Account = { googleSub: string; email: string; channelId: string; channelTitle: string; handle: string | null; avatarUrl:string|null; connectedAt: string }
type TokenSet = { accessToken: string; refreshToken: string; expiresAt: number; scope: string }

const CONFIG_KEY = 'youtube.oauth.clientId'
const ACCOUNTS_KEY = 'youtube.oauth.accounts'
const TOKEN_PREFIX = 'youtube-oauth:'
const SCOPES = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly']

function b64url(value: Buffer): string { return value.toString('base64url') }
export function createPkcePair() {
  const verifier = b64url(randomBytes(48))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a), right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
function asObject(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {} }
function parseToken(value: string | null): TokenSet | null {
  if (!value) return null
  try {
    const item = JSON.parse(value) as TokenSet
    if (typeof item.accessToken !== 'string' || typeof item.refreshToken !== 'string' || typeof item.expiresAt !== 'number') return null
    return item
  } catch { return null }
}

export function createYouTubeOAuthService(db: CzarDb, vault: Vault, openExternal: (url: string) => Promise<unknown>, fetcher: Fetcher = fetch) {
  async function config(): Promise<OAuthConfig> {
    const [row] = await db.select().from(settings).where(eq(settings.key, CONFIG_KEY)).limit(1)
    const savedClientId = typeof row?.value === 'string' ? row.value.trim() : ''
    const savedClientSecret = await vault.read('youtube-oauth-client-secret')
    const builtInClientId = process.env['CZAR_GOOGLE_CLIENT_ID']?.trim() || ''
    const builtInClientSecret = process.env['CZAR_GOOGLE_CLIENT_SECRET']?.trim() || ''
    if (savedClientId && savedClientSecret) return { clientId: savedClientId, clientSecret: savedClientSecret }
    if (builtInClientId && builtInClientSecret) return { clientId: builtInClientId, clientSecret: builtInClientSecret }
    throw new Error('A conexão do YouTube ainda não foi preparada pelo CZAR. Configure as credenciais Google uma única vez nas Configurações.')
  }
  async function accounts(): Promise<Account[]> {
    const [row] = await db.select().from(settings).where(eq(settings.key, ACCOUNTS_KEY)).limit(1)
    return Array.isArray(row?.value) ? row.value as Account[] : []
  }
  async function saveAccounts(items: Account[]) {
    await db.insert(settings).values({ key: ACCOUNTS_KEY, value: items }).onConflictDoUpdate({ target: settings.key, set: { value: items, updatedAt: new Date() } })
  }
  async function exchange(code: string, redirectUri: string, cfg: OAuthConfig, verifier: string): Promise<Record<string, unknown>> {
    const response = await fetcher('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier })
    })
    const data = asObject(await response.json().catch(() => ({})))
    if (!response.ok || typeof data.access_token !== 'string') throw new Error('O Google recusou a autorização. Confira as credenciais OAuth e tente novamente.')
    return data
  }
  async function apiJson(url: string, accessToken: string): Promise<Record<string, unknown>> {
    const response = await fetcher(url, { headers: { authorization: 'Bearer ' + accessToken } })
    const data = asObject(await response.json().catch(() => ({})))
    if (!response.ok) throw new Error(response.status === 403 ? 'A conta não concedeu as permissões necessárias do YouTube.' : 'Falha ao consultar a conta Google/YouTube.')
    return data
  }
  async function connect(): Promise<{ account: Account; connected: true }> {
    const cfg = await config()
    const state = b64url(randomBytes(32))
    const { verifier, challenge } = createPkcePair()
    const server: Server = createServer()
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string') { server.close(); throw new Error('Não foi possível iniciar o retorno local OAuth.') }
    const redirectUri = `http://127.0.0.1:${address.port}/oauth2callback`
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    authUrl.search = new URLSearchParams({
      client_id: cfg.clientId, redirect_uri: redirectUri, response_type: 'code',
      scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent',
      include_granted_scopes: 'true', state, code_challenge: challenge, code_challenge_method: 'S256'
    }).toString()
    let authorizationTimeout: ReturnType<typeof setTimeout> | null = null
    try {
      const codePromise = new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Tempo limite da autorização Google excedido.')), 5 * 60 * 1000)
        authorizationTimeout = timeout
        timeout.unref()
        server.on('request', (req, res) => {
          const url = new URL(req.url ?? '/', redirectUri)
          if (req.method !== 'GET' || url.pathname !== '/oauth2callback') { res.writeHead(404).end('Not found'); return }
          const returnedState = url.searchParams.get('state') ?? ''
          if (!safeEqual(state, returnedState)) { res.writeHead(400).end('State inválido. Você pode fechar esta janela.'); clearTimeout(timeout); reject(new Error('A validação de segurança OAuth falhou.')); return }
          const error = url.searchParams.get('error')
          if (error) { res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }).end('<h2>Autorização cancelada</h2><p>Você pode fechar esta janela e voltar ao CZAR.</p>'); clearTimeout(timeout); reject(new Error('A autorização Google foi cancelada ou negada.')); return }
          const authCode = url.searchParams.get('code')
          if (!authCode) { res.writeHead(400).end('Código de autorização ausente.'); clearTimeout(timeout); reject(new Error('O Google não retornou o código de autorização.')); return }
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end('<!doctype html><meta charset="utf-8"><title>CZAR</title><h2>Conta conectada</h2><p>Volte ao aplicativo CZAR. Esta janela pode ser fechada.</p>')
          clearTimeout(timeout)
          resolve(authCode)
        })
      })
      await openExternal(authUrl.toString())
      const code = await codePromise
      const tokenData = await exchange(code, redirectUri, cfg, verifier)
      if(typeof tokenData.scope==='string'){
        const granted=new Set(tokenData.scope.split(/\s+/))
        const required=['https://www.googleapis.com/auth/youtube.upload','https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/yt-analytics.readonly']
        if(required.some(scope=>!granted.has(scope)))throw new Error('O Google não concedeu todas as permissões de publicação, leitura e Analytics solicitadas.')
      }
      const accessToken = String(tokenData.access_token)
      const user = await apiJson('https://openidconnect.googleapis.com/v1/userinfo', accessToken)
      const googleSub = typeof user.sub === 'string' ? user.sub : ''
      const email = typeof user.email === 'string' ? user.email : ''
      if (!googleSub || !email) throw new Error('O Google não retornou a identificação da conta.')
      const channelData = await apiJson('https://www.googleapis.com/youtube/v3/channels?part=snippet%2Cid&mine=true&maxResults=50', accessToken)
      const items = Array.isArray(channelData.items) ? channelData.items as Array<Record<string, unknown>> : []
      const connectedAt = new Date().toISOString()
      const channelAccounts:Account[] = items.map(channel => {
        const snippet = asObject(channel.snippet)
        const thumbnails=asObject(snippet.thumbnails)
        const avatar=['maxres','high','medium','default'].map(key=>asObject(thumbnails[key])).find(item=>typeof item.url==='string'&&item.url.trim())??{}
        return {
          googleSub,email,
          channelId:typeof channel.id==='string'?channel.id:'',
          channelTitle:typeof snippet.title==='string'?snippet.title:'',
          handle:typeof snippet.customUrl==='string'?snippet.customUrl:null,
          avatarUrl:typeof avatar.url==='string'?avatar.url:null,
          connectedAt
        }
      }).filter(account=>account.channelId&&account.channelTitle)
      if (!channelAccounts.length) throw new Error('Nenhum canal do YouTube foi encontrado nesta conta Google.')
      const previous = parseToken(await vault.read(TOKEN_PREFIX + googleSub))
      const refreshToken = typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : previous?.refreshToken
      if (!refreshToken) throw new Error('O Google não forneceu refresh token. Remova a permissão antiga da conta Google e conecte novamente.')
      const tokenSet: TokenSet = {
        accessToken, refreshToken,
        expiresAt: Date.now() + Number(tokenData.expires_in ?? 3600) * 1000,
        scope: typeof tokenData.scope === 'string' ? tokenData.scope : SCOPES.join(' ')
      }
      await vault.save(TOKEN_PREFIX + googleSub, JSON.stringify(tokenSet))
      const channelIds = new Set(channelAccounts.map(account=>account.channelId))
      const existingAccounts = (await accounts()).filter(item => item.googleSub !== googleSub && !channelIds.has(item.channelId))
      await saveAccounts([...existingAccounts, ...channelAccounts])
      for(const account of channelAccounts){
        const [existingChannel] = await db.select().from(channels).where(eq(channels.youtubeChannelId, account.channelId)).limit(1)
        if (existingChannel) {
          await db.update(channels).set({ name: account.channelTitle, connectedAccount: email, handle: account.handle, productionSettings:{...(existingChannel.productionSettings??{}),avatarUrl:account.avatarUrl}, updatedAt: new Date() }).where(eq(channels.id, existingChannel.id))
        } else {
          await db.insert(channels).values({ name: account.channelTitle, youtubeChannelId: account.channelId, connectedAccount: email, handle: account.handle, language: 'pt-BR', country: 'BR', niche: '', productionSettings:{avatarUrl:account.avatarUrl} })
        }
      }
      return { account:channelAccounts[0], connected: true }
    } finally {
      if(authorizationTimeout)clearTimeout(authorizationTimeout)
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
  async function getAccessToken(googleSub: string, requireAnalyticsScope = true): Promise<string> {
    const current = parseToken(await vault.read(TOKEN_PREFIX + googleSub))
    if (!current) throw new Error('Conta YouTube desconectada. Autorize novamente em Configurações.')
    const grantedScopes=new Set(current.scope.split(/\s+/).filter(Boolean))
    const analyticsScopes=['https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/yt-analytics.readonly']
    if(requireAnalyticsScope&&analyticsScopes.some(scope=>!grantedScopes.has(scope)))throw new Error('A conta foi conectada sem todas as permissões necessárias para o Analytics. Desconecte e conecte o YouTube novamente em Configurações para atualizar a autorização.')
    if (current.expiresAt > Date.now() + 90_000) return current.accessToken
    const cfg = await config()
    const response = await fetcher('https://oauth2.googleapis.com/token', {
      method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,refresh_token:current.refreshToken,grant_type:'refresh_token'})
    })
    const data = asObject(await response.json().catch(()=>({})))
    if (!response.ok || typeof data.access_token !== 'string') throw new Error('A autorização do YouTube expirou. Reconecte a conta Google em Configurações.')
    const refreshed:TokenSet = {
      accessToken:data.access_token, refreshToken:current.refreshToken,
      expiresAt:Date.now()+Number(data.expires_in??3600)*1000,
      scope:typeof data.scope==='string'?data.scope:current.scope
    }
    await vault.save(TOKEN_PREFIX+googleSub,JSON.stringify(refreshed))
    return refreshed.accessToken
  }
  async function getAccessTokenForChannel(channelId:string,requireAnalyticsScope=true):Promise<string>{
    const account=(await accounts()).find(item=>item.channelId===channelId)
    if(!account)throw new Error('Conecte este canal ao Google em Configurações antes de publicar.')
    return getAccessToken(account.googleSub,requireAnalyticsScope)
  }
  async function disconnect(googleSub: string): Promise<{ disconnected: true }> {
    if (!/^[\w.-]{3,200}$/.test(googleSub)) throw new Error('Conta Google inválida.')
    const current = await accounts()
    const targets = current.filter(item => item.googleSub === googleSub)
    if (!targets.length) throw new Error('Conta Google não encontrada.')
    const tokenSet=parseToken(await vault.read(TOKEN_PREFIX+googleSub))
    if(tokenSet?.refreshToken){
      try{
        await fetcher('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:tokenSet.refreshToken}),signal:AbortSignal.timeout(8000)})
      }catch{/* a remoção local continua mesmo sem conexão */}
    }
    await vault.remove(TOKEN_PREFIX + googleSub)
    await saveAccounts(current.filter(item => item.googleSub !== googleSub))
    for(const target of targets) await db.update(channels).set({ connectedAccount: null, updatedAt: new Date() }).where(eq(channels.youtubeChannelId, target.channelId))
    return { disconnected: true }
  }
  async function listAccounts(): Promise<Account[]> { return accounts() }
  async function saveConfig(input: { clientId: string; clientSecret: string }): Promise<{ saved: true }> {
    const clientId = input.clientId.trim()
    const clientSecret = input.clientSecret.trim()
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error('Client ID Google inválido. Use o ID do tipo aplicativo para computador.')
    if (clientSecret.length < 8 || clientSecret.length > 4096) throw new Error('Client Secret OAuth inválido.')
    await vault.save('youtube-oauth-client-secret', clientSecret)
    await db.insert(settings).values({ key: CONFIG_KEY, value: clientId }).onConflictDoUpdate({ target: settings.key, set: { value: clientId, updatedAt: new Date() } })
    return { saved: true }
  }
  async function configStatus(): Promise<OAuthConfigStatus> {
    const [row] = await db.select().from(settings).where(eq(settings.key, CONFIG_KEY)).limit(1)
    const savedClientId = typeof row?.value === 'string' ? row.value.trim() : ''
    const savedClientSecret = await vault.read('youtube-oauth-client-secret')
    const builtInClientId = process.env['CZAR_GOOGLE_CLIENT_ID']?.trim() || ''
    const builtInClientSecret = process.env['CZAR_GOOGLE_CLIENT_SECRET']?.trim() || ''
    const hasCustom = Boolean(savedClientId && savedClientSecret)
    const hasBuiltIn = Boolean(builtInClientId && builtInClientSecret)
    const clientId = savedClientId || builtInClientId
    const source = hasCustom ? 'custom' : hasBuiltIn ? 'built-in' : 'missing'
    return { configured: source !== 'missing', clientIdHint: source === 'built-in' ? 'Credenciais integradas ao CZAR' : clientId ? clientId.slice(0, 18) + '…' : null, source }
  }
  return { connect, disconnect, listAccounts, saveConfig, configStatus, getAccessToken, getAccessTokenForChannel }
}
