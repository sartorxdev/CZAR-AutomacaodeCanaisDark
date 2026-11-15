import { afterEach, describe, expect, it, vi } from 'vitest'
import { PROVIDERS, testProvider } from '@czar/providers'

afterEach(() => vi.restoreAllMocks())

describe('provedores externos', () => {
  it('expõe os oito provedores planejados', () => {
    expect(PROVIDERS.map((provider) => provider.id)).toEqual(['anthropic', 'openai', 'deepseek', 'openrouter', 'elevenlabs', 'pexels', 'pixabay', 'youtube'])
  })

  it('testa DeepSeek pelo endpoint oficial de modelos', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'deepseek-flash' }] }), { status: 200 }))
    const result = await testProvider('deepseek', 'sk-deepseek-test-credential-123')
    expect(result.ok).toBe(true)
    expect(result.message).toContain('DeepSeek')
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.deepseek.com/models')
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe('Bearer sk-deepseek-test-credential-123')
  })

  it('testa OpenRouter pela API de modelos usando autenticação Bearer', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: { label: 'CZAR key', usage: 0 } }), { status: 200 }))
    const result = await testProvider('openrouter', 'sk-or-v1-test-credential-123456')
    expect(result.ok).toBe(true)
    expect(result.message).toContain('OpenRouter')
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://openrouter.ai/api/v1/auth/key')
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-v1-test-credential-123456')
  })

  it('valida uma resposta HTTP de sucesso sem depender de rede real', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    const result = await testProvider('anthropic', 'sk-ant-test-credential-123')
    expect(result.ok).toBe(true)
    expect(result.message).toContain('Anthropic')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toContain('/v1/models')
  })

  it('não inclui a chave em mensagens de erro e identifica chave sem permissão', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: { message: 'unauthorized' } }), { status: 401 }))
    const result = await testProvider('elevenlabs', 'elevenlabs-secret-123')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('Chave inválida')
    expect(result.message).not.toContain('elevenlabs-secret-123')
  })

  it('trata rate limit e timeout com mensagens claras', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 429 }))
    const limited = await testProvider('pexels', 'pexels-test-key-123456')
    expect(limited.message).toContain('Limite')
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    const timeout = await testProvider('pixabay', 'pixabay-test-key-123456')
    expect(timeout.message).toContain('Tempo limite')
  })
})
