import { describe, expect, it, vi } from 'vitest'
import { AppError } from '@czar/shared'
import { createInvoker, type Handlers } from '../../apps/desktop/electron/ipc/invoker'
import { isTrustedUrl } from '../../apps/desktop/electron/ipc/trust'

const info = { name: 'czar', version: '1', electron: '1', chrome: '1', node: '1', platform: 'x', arch: 'y', dataDir: '/tmp' }

describe('createInvoker', () => {
  it('executa canal válido e devolve ok', async () => {
    const invoke = createInvoker({ 'app:info': () => info } as Handlers)
    expect(await invoke('app:info', {})).toEqual({ ok: true, data: info })
  })
  it('aceita entrada ausente como objeto vazio', async () => {
    const invoke = createInvoker({ 'app:info': () => info } as Handlers)
    expect((await invoke('app:info', undefined)).ok).toBe(true)
  })
  it('rejeita canal desconhecido e nomes herdados do protótipo', async () => {
    const invoke = createInvoker({ 'app:info': () => info } as Handlers)
    for (const ch of ['shell:exec', '__proto__', 'constructor', 42, null]) {
      const r = await invoke(ch, {})
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error.code).toBe('UNKNOWN_CHANNEL')
    }
  })
  it('rejeita entrada com campos extras (strict) sem chamar o handler', async () => {
    const handler = vi.fn(() => info)
    const invoke = createInvoker({ 'app:info': handler } as Handlers)
    const r = await invoke('app:info', { cmd: 'rm -rf /' })
    expect(r.ok).toBe(false)
    expect(handler).not.toHaveBeenCalled()
  })
  it('bloqueia saída fora do contrato', async () => {
    const invoke = createInvoker({ 'app:info': () => ({ nope: 1 }) } as unknown as Handlers)
    const r = await invoke('app:info', {})
    expect(r.ok).toBe(false)
  })
  it('não vaza stack nem segredos em erros internos', async () => {
    const logs: string[] = []
    const invoke = createInvoker({ 'app:info': () => { throw new Error('boom sk-ant-api03-SEGREDOSEGREDO') } } as Handlers, (_l, m) => logs.push(m))
    const r = await invoke('app:info', {})
    expect(r).toEqual({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Consulte os logs.' } })
    expect(logs.join('\n')).not.toContain('SEGREDOSEGREDO')
  })
  it('propaga AppError com código, redigindo segredos', async () => {
    const invoke = createInvoker({ 'app:info': () => { throw new AppError('NOT_CONFIGURED', 'Configure a chave sk-ant-abcdefghijkl') } } as Handlers)
    const r = await invoke('app:info', {})
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.code).toBe('NOT_CONFIGURED')
      expect(r.error.message).not.toContain('abcdefghijkl')
    }
  })
})

describe('isTrustedUrl', () => {
  it('aceita o renderer empacotado e o dev server configurado', () => {
    expect(isTrustedUrl('file:///Users/x/CZAR/out/renderer/index.html#/moldes', undefined)).toBe(true)
    expect(isTrustedUrl('http://localhost:5173/#/x', 'http://localhost:5173')).toBe(true)
  })
  it('rejeita origens externas, inclusive as que imitam o caminho', () => {
    expect(isTrustedUrl('https://evil.com/renderer/index.html', undefined)).toBe(false)
    expect(isTrustedUrl('https://evil.com', 'http://localhost:5173')).toBe(false)
    expect(isTrustedUrl('file:///etc/passwd', undefined)).toBe(false)
    expect(isTrustedUrl(undefined, undefined)).toBe(false)
  })
})
