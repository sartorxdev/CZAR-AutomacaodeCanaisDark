import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { extname, join, relative, resolve, isAbsolute } from 'node:path'
import { eq, and, desc } from 'drizzle-orm'
import { apiUsage, assets, sceneAssets, type CzarDb } from '@czar/database'
import { AppError } from '@czar/shared'
import { aiFetch } from '@czar/ai-engine'

const MAX_AUDIO_BYTES = 50 * 1024 * 1024
const MODELS = ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5'] as const
export type NarrationModel = typeof MODELS[number]
export interface VoiceSettings { stability: number; similarityBoost: number; style: number; speakerBoost: boolean }
export interface NarrationInput { text: string; voiceId: string; modelId: NarrationModel; settings: VoiceSettings; productionId?: number; signal?: AbortSignal }

const timeoutFetch = async (url: string, init: RequestInit = {}, timeoutMs: number | null = 60_000, externalSignal?: AbortSignal) => {
  const controller = new AbortController()
  const timer = timeoutMs === null ? null : setTimeout(() => controller.abort(), timeoutMs)
  const signal = externalSignal ? (timeoutMs === null ? externalSignal : AbortSignal.any([controller.signal, externalSignal])) : controller.signal
  try { return await aiFetch(url, { ...init, signal }) }
  finally { if (timer) clearTimeout(timer) }
}
function safeMessage(status: number): string {
  if (status === 401 || status === 403) return 'Chave ElevenLabs inválida ou sem permissão.'
  if (status === 429) return 'Limite de uso da ElevenLabs atingido. Verifique sua cota e tente novamente.'
  if (status === 422) return 'A ElevenLabs recusou os parâmetros ou o texto informado.'
  return `A ElevenLabs respondeu com HTTP ${status}.`
}
function validate(input: NarrationInput): void {
  if (input.text.trim().length < 1 || input.text.length > 5000) throw new AppError('INVALID_NARRATION_TEXT', 'O texto deve conter entre 1 e 5.000 caracteres.')
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(input.voiceId)) throw new AppError('INVALID_VOICE_ID', 'Identificador de voz inválido.')
  if (!MODELS.includes(input.modelId)) throw new AppError('INVALID_VOICE_MODEL', 'Modelo de narração não permitido.')
  for (const [key,value] of Object.entries(input.settings)) {
    if (key === 'speakerBoost') continue
    if (typeof value !== 'number' || value < 0 || value > 1) throw new AppError('INVALID_VOICE_SETTINGS', 'As configurações da voz devem estar entre 0 e 1.')
  }
}

export function createNarrationService(db: CzarDb, getKey: () => Promise<string | null>, assetsDir: string) {
  async function apiKey(): Promise<string> {
    const key = await getKey()
    if (!key) throw new AppError('ELEVENLABS_NOT_CONFIGURED', 'Configure a chave ElevenLabs em Configurações antes de gerar narrações.')
    return key
  }
  return {
    async listVoices() {
      const key = await apiKey()
      const response = await timeoutFetch('https://api.elevenlabs.io/v2/voices?page_size=100', { headers: { 'xi-api-key': key } }, 20_000)
      if (!response.ok) throw new AppError('ELEVENLABS_VOICES_FAILED', safeMessage(response.status))
      const [body, subscription] = await Promise.all([
        response.json() as Promise<{ voices?: Array<{ voice_id?: string; name?: string; category?: string; labels?: Record<string,string>; preview_url?: string; description?: string; available_for_tiers?: string[]; sharing?: { free_users_allowed?: boolean } }> }>,
        this.usage()
      ])
      const tier = (subscription.tier ?? '').toLowerCase()
      return (body.voices ?? []).filter((v) => typeof v.voice_id === 'string' && typeof v.name === 'string').map((v) => {
        const availableForTiers = Array.isArray(v.available_for_tiers) ? v.available_for_tiers.map((item) => item.toLowerCase()) : []
        const freeAllowed = v.sharing?.free_users_allowed === true
        const isFree = tier === 'free'
        const eligible = isFree
          ? (availableForTiers.length > 0
              ? (availableForTiers.includes('free') || freeAllowed)
              : (v.category === 'premade' || freeAllowed))
          : (availableForTiers.length === 0 || availableForTiers.includes(tier))
        return {
          voiceId: v.voice_id!, name: v.name!, category: v.category ?? 'community',
          labels: v.labels ?? {}, previewUrl: v.preview_url ?? null,
          description: v.description ?? '',
          availableForTiers,
          freeUsersAllowed: freeAllowed,
          eligible,
          eligibilityReason: eligible ? null : (isFree ? 'Esta voz exige um plano pago ou não permite uso por contas gratuitas.' : 'Esta voz não está liberada para o plano ' + (tier || 'atual') + '.'),
          accountTier: tier || null
        }
      }).filter((voice) => voice.eligible)
    },
    async usage() {
      const key = await apiKey()
      const response = await timeoutFetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key } }, 20_000)
      if (!response.ok) throw new AppError('ELEVENLABS_USAGE_FAILED', safeMessage(response.status))
      const body = await response.json() as { character_count?: number; character_limit?: number; next_character_count_reset_unix?: number; tier?: string }
      return {
        characterCount: Number(body.character_count ?? 0),
        characterLimit: Number(body.character_limit ?? 0),
        resetAt: Number.isFinite(body.next_character_count_reset_unix) ? new Date(body.next_character_count_reset_unix! * 1000).toISOString() : null,
        tier: typeof body.tier === 'string' ? body.tier : null
      }
    },
    async generate(input: NarrationInput) {
      validate(input)
      const key = await apiKey()
      const response = await timeoutFetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(input.voiceId)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({
          text: input.text,
          model_id: input.modelId,
          voice_settings: {
            stability: input.settings.stability,
            similarity_boost: input.settings.similarityBoost,
            style: input.settings.style,
            use_speaker_boost: input.settings.speakerBoost
          }
        })
      }, null, input.signal)
      if (!response.ok) throw new AppError('ELEVENLABS_GENERATION_FAILED', safeMessage(response.status))
      const mime = (response.headers.get('content-type') ?? 'audio/mpeg').split(';')[0].trim()
      if (!mime.startsWith('audio/') && mime !== 'application/octet-stream') throw new AppError('INVALID_AUDIO_RESPONSE', 'O provedor não retornou um arquivo de áudio válido.')
      const declared = Number(response.headers.get('content-length') ?? 0)
      if (declared > MAX_AUDIO_BYTES) throw new AppError('AUDIO_TOO_LARGE', 'A narração excedeu o limite de 50 MB.')
      const buffer = Buffer.from(await response.arrayBuffer())
      if (!buffer.length || buffer.length > MAX_AUDIO_BYTES) throw new AppError('AUDIO_TOO_LARGE', 'O áudio retornado está vazio ou excede 50 MB.')
      const sha256 = createHash('sha256').update(buffer).digest('hex')
      const [existing] = await db.select().from(assets).where(and(eq(assets.sha256, sha256), eq(assets.kind, 'narration'))).limit(1)
      if (existing) return { asset: existing, duplicate: true, characters: input.text.length }
      const dir = join(assetsDir, 'narration')
      await mkdir(dir, { recursive: true })
      const path = join(dir, `elevenlabs-${randomUUID()}.mp3`)
      await writeFile(path, buffer, { flag: 'wx' })
      try {
        const [asset] = await db.insert(assets).values({
          kind: 'narration', path, sha256, mime: 'audio/mpeg', sizeBytes: buffer.length,
          provider: 'elevenlabs', providerAssetId: `tts-${randomUUID()}`,
          author: 'ElevenLabs', license: 'Gerado na conta do usuário',
          attribution: 'Áudio gerado pelo usuário via ElevenLabs.', attributionRequired: false,
          tags: ['narração', input.modelId, input.voiceId]
        }).returning()
        await db.insert(apiUsage).values({
          provider: 'elevenlabs', model: input.modelId, operation: 'text-to-speech',
          units: input.text.length, productionId: input.productionId ?? null
        })
        return { asset, duplicate: false, characters: input.text.length }
      } catch (error) {
        await unlink(path).catch(() => {})
        throw error
      }
    },
    async list() {
      return db.select().from(assets).where(eq(assets.kind, 'narration')).orderBy(desc(assets.createdAt)).limit(200)
    },
    async read(id: number) {
      const [asset] = await db.select().from(assets).where(and(eq(assets.id, id), eq(assets.kind, 'narration'))).limit(1)
      if (!asset) throw new AppError('NARRATION_NOT_FOUND', 'Narração não encontrada.')
      const root = resolve(join(assetsDir, 'narration'))
      const file = resolve(asset.path)
      const rel = relative(root, file)
      if (rel.startsWith('..') || isAbsolute(rel) || extname(file).toLowerCase() !== '.mp3') throw new AppError('NARRATION_PATH_BLOCKED', 'O arquivo está fora da pasta de narrações.')
      const buffer = await readFile(file)
      if (buffer.length > MAX_AUDIO_BYTES) throw new AppError('AUDIO_TOO_LARGE', 'O arquivo excede o limite de leitura.')
      return { mime: asset.mime ?? 'audio/mpeg', base64: buffer.toString('base64') }
    },
    async remove(id: number) {
      const [asset] = await db.select().from(assets).where(and(eq(assets.id, id), eq(assets.kind, 'narration'))).limit(1)
      if (!asset) throw new AppError('NARRATION_NOT_FOUND', 'Narração não encontrada.')
      const [usage] = await db.select({ id: sceneAssets.id }).from(sceneAssets).where(eq(sceneAssets.assetId, id)).limit(1)
      if (usage) throw new AppError('ASSET_IN_USE', 'Esta narração está vinculada a uma produção e não pode ser excluída.')
      const root = resolve(join(assetsDir, 'narration'))
      const file = resolve(asset.path)
      const rel = relative(root, file)
      if (rel.startsWith('..') || isAbsolute(rel)) throw new AppError('NARRATION_PATH_BLOCKED', 'O arquivo está fora da pasta de narrações.')
      await unlink(file).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error })
      await db.delete(assets).where(eq(assets.id, id))
      return { removed: true as const }
    }
  }
}
