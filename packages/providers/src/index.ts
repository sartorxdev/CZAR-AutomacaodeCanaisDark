export type ProviderId = 'anthropic' | 'openai' | 'deepseek' | 'openrouter' | 'elevenlabs' | 'pexels' | 'pixabay' | 'youtube'

export interface ProviderTestResult {
  ok: boolean
  message: string
  checkedAt: string
}

export interface ProviderAdapter {
  id: ProviderId
  label: string
  test(apiKey: string): Promise<ProviderTestResult>
}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  // Não limpar o prazo quando chegam os headers: o corpo JSON também pode travar.
  const timeoutSignal = AbortSignal.timeout(12_000)
  const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal
  return fetch(url, { ...init, signal })
}

async function result(response: Response, success: string): Promise<ProviderTestResult> {
  const checkedAt = new Date().toISOString()
  if (response.ok) return { ok: true, message: success, checkedAt }
  let message = `O provedor respondeu com HTTP ${response.status}.`
  try {
    const body = await response.json() as { error?: { message?: string }; message?: string }
    if (response.status === 401 || response.status === 403) message = 'Chave inválida ou sem permissão para este serviço.'
    else if (response.status === 429) message = 'Limite de requisições atingido. Tente novamente mais tarde.'
    else if (body.error?.message || body.message) message = String(body.error?.message ?? body.message).slice(0, 180)
  } catch { /* resposta sem JSON */ }
  return { ok: false, message, checkedAt }
}

export const PROVIDERS: readonly { id: ProviderId; label: string; credentialLabel: string }[] = [
  { id: 'anthropic', label: 'Claude (Anthropic)', credentialLabel: 'API Key' },
  { id: 'openai', label: 'ChatGPT (OpenAI)', credentialLabel: 'API Key' },
  { id: 'deepseek', label: 'DeepSeek V4.1 Flash', credentialLabel: 'API Key' },
  { id: 'openrouter', label: 'OpenRouter', credentialLabel: 'API Key' },
  { id: 'elevenlabs', label: 'ElevenLabs', credentialLabel: 'API Key' },
  { id: 'pexels', label: 'Pexels', credentialLabel: 'API Key' },
  { id: 'pixabay', label: 'Pixabay', credentialLabel: 'API Key' },
  { id: 'youtube', label: 'YouTube Data API', credentialLabel: 'API Key' }
]

export async function testProvider(id: ProviderId, apiKey: string): Promise<ProviderTestResult> {
  const key = apiKey.trim()
  if (key.length < 8) return { ok: false, message: 'Informe uma chave válida.', checkedAt: new Date().toISOString() }
  try {
    switch (id) {
      case 'anthropic':
        return await result(await request('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } }), 'Conexão com Anthropic validada.')
      case 'openai':
        return await result(await request('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }), 'Conexão com OpenAI validada.')
      case 'deepseek':
        return await result(await request('https://api.deepseek.com/models', { headers: { Authorization: `Bearer ${key}` } }), 'Conexão com DeepSeek validada.')
      case 'openrouter':
        return await result(await request('https://openrouter.ai/api/v1/auth/key', { headers: { Authorization: `Bearer ${key}`, 'HTTP-Referer': 'https://czar.app', 'X-Title': 'CZAR' } }), 'Conexão com OpenRouter validada. Modelos disponíveis consultados.')
      case 'elevenlabs':
        return await result(await request('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': key } }), 'Conexão com ElevenLabs validada.')
      case 'pexels':
        return await result(await request('https://api.pexels.com/v1/search?query=nature&per_page=1', { headers: { Authorization: key } }), 'Conexão com Pexels validada.')
      case 'pixabay': {
        const url = new URL('https://pixabay.com/api/')
        url.searchParams.set('key', key)
        url.searchParams.set('q', 'nature')
        url.searchParams.set('per_page', '3')
        return await result(await request(url.toString()), 'Conexão com Pixabay validada.')
      }
      case 'youtube': {
        const url = new URL('https://youtube.googleapis.com/youtube/v3/i18nRegions')
        url.searchParams.set('part', 'snippet')
        url.searchParams.set('hl', 'pt_BR')
        url.searchParams.set('key', key)
        return await result(await request(url.toString()), 'Conexão com YouTube Data API validada.')
      }
    }
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError' ? 'Tempo limite ao conectar com o provedor.' : 'Não foi possível conectar. Verifique a internet e tente novamente.'
    return { ok: false, message, checkedAt: new Date().toISOString() }
  }
}
