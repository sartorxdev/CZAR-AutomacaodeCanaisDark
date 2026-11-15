import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@czar/database'
import { createLocalAiService } from '../../apps/desktop/electron/main/services/local-ai'

function createTestService() {
  const sqlite = new Database(':memory:')
  sqlite.exec("CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0)")
  const db = drizzle(sqlite, { schema })
  return { service: createLocalAiService(db), close: () => sqlite.close() }
}

afterEach(() => vi.restoreAllMocks())

describe('IAs locais', () => {
  it('descobre modelos disponíveis no Ollama, LM Studio e Jan', async () => {
    const { service, close } = createTestService()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes(':11434')) return new Response(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 1900000000, details: { parameter_size: '8B' } }] }))
      if (url.includes(':1234')) return new Response(JSON.stringify({ data: [{ id: 'llama-3.1-8b' }] }))
      if (url.includes(':1337')) return new Response(JSON.stringify({ data: [{ id: 'jan-model' }] }))
      return new Response('{}', { status: 404 })
    })
    try {
      const found = await service.discover()
      expect(found.map((item) => item.engine)).toEqual(['Ollama', 'LM Studio', 'Jan'])
      expect(found[0].modelId).toBe('qwen3:8b')
      expect(found[0].sizeLabel).toBe('8B')
    } finally { close() }
  })

  it('salva, ativa/desativa, renomeia e remove agentes sem apagar o modelo original', () => {
    const { service, close } = createTestService()
    try {
      const candidate = { candidateId:'ollama::qwen3', name:'Meu Qwen', engine:'Ollama' as const, baseUrl:'http://127.0.0.1:11434/v1', modelId:'qwen3:8b', modelName:'qwen3:8b' }
      const added = service.add(candidate)
      expect(added).toHaveLength(1)
      expect(added[0].enabled).toBe(true)
      const id = added[0].id
      expect(service.setEnabled(id, false)[0].enabled).toBe(false)
      expect(service.setEnabled(id, true)[0].enabled).toBe(true)
      expect(service.rename(id, 'Agente principal')[0].name).toBe('Agente principal')
      expect(service.remove(id)).toEqual([])
    } finally { close() }
  })

  it('recusa endereços externos ao cadastrar um modelo', () => {
    const { service, close } = createTestService()
    try {
      expect(() => service.add({ candidateId:'x', name:'Agente teste', engine:'Ollama', baseUrl:'http://192.168.1.5:11434/v1', modelId:'model', modelName:'Model' })).toThrow(/localhost/)
    } finally { close() }
  })

  it('testa a geração real no endpoint local OpenAI compatível', async () => {
    const { service, close } = createTestService()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices:[{ message:{ content:'OK' } }] }), { status:200 }))
    try {
      const [agent] = service.add({ candidateId:'x', name:'Agente local', engine:'Ollama', baseUrl:'http://127.0.0.1:11434/v1', modelId:'qwen3:8b', modelName:'qwen3:8b' })
      const result = await service.test(agent.id)
      expect(result.ok).toBe(true)
      expect(result.message).toContain('respondeu')
      expect(String(fetchMock.mock.calls[0][0])).toBe('http://127.0.0.1:11434/v1/chat/completions')
      expect(service.list()[0].lastTestOk).toBe(true)
    } finally { close() }
  })
})
