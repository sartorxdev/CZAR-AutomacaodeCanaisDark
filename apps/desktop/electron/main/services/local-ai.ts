import { eq } from 'drizzle-orm'
import { settings, type CzarDb } from '@czar/database'

const STORAGE_KEY = 'local_ai_agents'
const REQUEST_TIMEOUT_MS = 1800

export type LocalAiAgent = {
  id: string
  name: string
  engine: 'Ollama' | 'LM Studio' | 'Jan' | 'llama.cpp' | 'OpenAI-compatible'
  baseUrl: string
  modelId: string
  modelName: string
  enabled: boolean
  addedAt: string
  lastTestedAt: string | null
  lastTestOk: boolean | null
  lastTestMessage: string | null
}

export type LocalAiCandidate = {
  id: string
  engine: LocalAiAgent['engine']
  baseUrl: string
  modelId: string
  modelName: string
  sizeLabel: string | null
  status: 'available'
}

type StoredAgent = LocalAiAgent

function isLoopbackUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      !url.username && !url.password && !url.search && !url.hash
  } catch { return false }
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!isLoopbackUrl(trimmed)) throw new Error('Por segurança, IAs locais só podem usar endereços HTTP de localhost.')
  return trimmed
}

async function fetchJson(url: string): Promise<any | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    if (!response.ok) return null
    return await response.json()
  } catch { return null }
}

function formatModelSize(bytes: number | undefined): string | null {
  if (!Number.isFinite(bytes) || !bytes || bytes <= 0) return null
  return bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : Math.round(bytes / 1024 ** 2) + ' MB'
}

function makeCandidate(engine: LocalAiCandidate['engine'], baseUrl: string, modelId: string, modelName?: string, sizeLabel: string | null = null): LocalAiCandidate {
  return { id: [engine, baseUrl, modelId].join('::'), engine, baseUrl, modelId, modelName: modelName || modelId, sizeLabel, status: 'available' }
}

export function createLocalAiService(db: CzarDb) {
  function read(): StoredAgent[] {
    const row = db.select().from(settings).where(eq(settings.key, STORAGE_KEY)).get()
    return Array.isArray(row?.value) ? row.value as StoredAgent[] : []
  }

  function save(items: StoredAgent[]): void {
    db.insert(settings).values({ key: STORAGE_KEY, value: items }).onConflictDoUpdate({
      target: settings.key, set: { value: items, updatedAt: new Date() }
    }).run()
  }

  async function discover(): Promise<LocalAiCandidate[]> {
    const candidates: LocalAiCandidate[] = []
    const checks = await Promise.all([
      fetchJson('http://127.0.0.1:11434/api/tags').then((data) => {
        for (const model of Array.isArray(data?.models) ? data.models : []) {
          if (typeof model?.name === 'string') candidates.push(makeCandidate('Ollama', 'http://127.0.0.1:11434/v1', model.name, model.name, model.details?.parameter_size || formatModelSize(model.size)))
        }
      }),
      fetchJson('http://127.0.0.1:1234/v1/models').then((data) => {
        for (const model of Array.isArray(data?.data) ? data.data : []) {
          if (typeof model?.id === 'string') candidates.push(makeCandidate('LM Studio', 'http://127.0.0.1:1234/v1', model.id, model.name || model.id))
        }
      }),
      fetchJson('http://127.0.0.1:1337/v1/models').then((data) => {
        for (const model of Array.isArray(data?.data) ? data.data : []) {
          if (typeof model?.id === 'string') candidates.push(makeCandidate('Jan', 'http://127.0.0.1:1337/v1', model.id, model.name || model.id))
        }
      }),
      fetchJson('http://127.0.0.1:8080/v1/models').then((data) => {
        for (const model of Array.isArray(data?.data) ? data.data : []) {
          if (typeof model?.id === 'string') candidates.push(makeCandidate('llama.cpp', 'http://127.0.0.1:8080/v1', model.id, model.name || model.id))
        }
      })
    ])
    void checks
    const seen = new Set<string>()
    return candidates.filter((item) => {
      if (seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  }

  function list(): LocalAiAgent[] { return read() }

  function add(input: { candidateId: string; name: string; engine: LocalAiAgent['engine']; baseUrl: string; modelId: string; modelName: string }): LocalAiAgent[] {
    const name = input.name.trim()
    if (name.length < 2 || name.length > 60) throw new Error('O nome deve ter entre 2 e 60 caracteres.')
    const baseUrl = normalizeBaseUrl(input.baseUrl)
    if (!input.modelId.trim() || input.modelId.length > 200) throw new Error('Identificador de modelo inválido.')
    const items = read()
    if (items.some((item) => item.engine === input.engine && item.baseUrl === baseUrl && item.modelId === input.modelId)) {
      throw new Error('Esse modelo já foi adicionado ao CZAR.')
    }
    const agent: LocalAiAgent = {
      id: crypto.randomUUID(), name, engine: input.engine, baseUrl, modelId: input.modelId,
      modelName: input.modelName, enabled: true, addedAt: new Date().toISOString(),
      lastTestedAt: null, lastTestOk: null, lastTestMessage: null
    }
    save([...items, agent])
    return read()
  }

  function setEnabled(id: string, enabled: boolean): LocalAiAgent[] {
    const items = read()
    if (!items.some((item) => item.id === id)) throw new Error('IA local não encontrada.')
    save(items.map((item) => item.id === id ? { ...item, enabled } : item))
    return read()
  }

  function rename(id: string, name: string): LocalAiAgent[] {
    const clean = name.trim()
    if (clean.length < 2 || clean.length > 60) throw new Error('O nome deve ter entre 2 e 60 caracteres.')
    const items = read()
    if (!items.some((item) => item.id === id)) throw new Error('IA local não encontrada.')
    save(items.map((item) => item.id === id ? { ...item, name: clean } : item))
    return read()
  }

  function remove(id: string): LocalAiAgent[] {
    const items = read()
    if (!items.some((item) => item.id === id)) throw new Error('IA local não encontrada.')
    save(items.filter((item) => item.id !== id))
    return read()
  }

  async function test(id: string): Promise<{ ok: boolean; message: string; checkedAt: string }> {
    const items = read()
    const agent = items.find((item) => item.id === id)
    if (!agent) throw new Error('IA local não encontrada.')
    const checkedAt = new Date().toISOString()
    let ok = false
    let message = ''
    try {
      const response = await fetch(agent.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: agent.modelId,
          messages: [{ role: 'user', content: 'Responda somente: OK' }],
          max_tokens: 16,
          temperature: 0
        }),
        signal: AbortSignal.timeout(15000)
      })
      if (!response.ok) {
        message = response.status === 404
          ? 'Servidor encontrado, mas o endpoint OpenAI compatível não está disponível.'
          : response.status === 400
            ? 'Servidor respondeu, mas não aceitou o modelo. Verifique se ele está carregado.'
            : 'O servidor local respondeu com HTTP ' + response.status + '.'
      } else {
        const payload = await response.json()
        ok = typeof payload?.choices?.[0]?.message?.content === 'string'
        message = ok ? 'Conexão validada. O modelo respondeu ao teste.' : 'O servidor respondeu, mas não retornou uma resposta de chat válida.'
      }
    } catch (error) {
      message = error instanceof Error && error.name === 'TimeoutError'
        ? 'O modelo demorou mais de 15 segundos para responder.'
        : 'Não foi possível acessar o modelo. Verifique se o aplicativo local está aberto e o modelo carregado.'
    }
    save(items.map((item) => item.id === id ? { ...item, lastTestedAt: checkedAt, lastTestOk: ok, lastTestMessage: message } : item))
    return { ok, message, checkedAt }
  }

  return { discover, list, add, setEnabled, rename, remove, test }
}
