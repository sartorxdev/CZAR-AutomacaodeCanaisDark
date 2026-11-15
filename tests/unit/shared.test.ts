import { describe, expect, it } from 'vitest'
import {
  BUILTIN_PRESETS, EditingProfileSchema, IPC_CHANNELS, IpcContract, JOB_STATES, PIPELINE_STEPS,
  STEP_TO_STATE, TimelineSchema, redact, redactAny
} from '@czar/shared'

describe('estados e pipeline', () => {
  it('define os 16 estados exigidos', () => {
    expect(JOB_STATES).toHaveLength(16)
    for (const s of ['PENDING', 'RESEARCHING', 'SCRIPTING', 'GENERATING_AUDIO', 'GENERATING_ASSETS', 'EDITING', 'RENDERING', 'QUALITY_CHECK', 'READY_FOR_REVIEW', 'APPROVED', 'READY_FOR_AUDIO', 'READY_FOR_ASSETS', 'UPLOADING', 'PUBLISHED', 'FAILED', 'CANCELLED']) {
      expect(JOB_STATES).toContain(s)
    }
  })
  it('toda etapa do pipeline mapeia para um estado válido', () => {
    for (const step of PIPELINE_STEPS) expect(JOB_STATES).toContain(STEP_TO_STATE[step])
  })
})

describe('presets de edição', () => {
  it('existem os 9 estilos pedidos, com chaves únicas', () => {
    expect(BUILTIN_PRESETS).toHaveLength(9)
    expect(new Set(BUILTIN_PRESETS.map((p) => p.key)).size).toBe(9)
    expect(BUILTIN_PRESETS.map((p) => p.name)).toEqual([
      'Documentário cinematográfico', 'Documentário dinâmico', 'Notícias', 'Curiosidades', 'História',
      'Top 10', 'Shorts', 'Minimalista', 'Apresentação visual'
    ])
  })
  it.each(BUILTIN_PRESETS.map((p) => [p.key, p] as const))('%s valida no schema', (_k, preset) => {
    expect(EditingProfileSchema.safeParse(preset.profile).success).toBe(true)
  })
  it('min <= avg <= max nas cenas e Shorts é vertical', () => {
    for (const p of BUILTIN_PRESETS) {
      const { minSceneSec, avgSceneSec, maxSceneSec } = p.profile.pacing
      expect(minSceneSec).toBeLessThanOrEqual(avgSceneSec)
      expect(avgSceneSec).toBeLessThanOrEqual(maxSceneSec)
    }
    const shorts = BUILTIN_PRESETS.find((p) => p.key === 'shorts')!
    expect(shorts.resolution).toBe('1080x1920')
    expect(shorts.profile.visuals.aspectRatio).toBe('9:16')
  })
})

describe('timeline schema', () => {
  it('rejeita timeline sem cenas', () => {
    expect(TimelineSchema.safeParse({ fps: 30, width: 1920, height: 1080, durationSec: 5, scenes: [] }).success).toBe(false)
  })
})

describe('redact', () => {
  it('remove chaves Anthropic, Bearer, cabeçalhos e query strings', () => {
    const t = 'k=sk-ant-api03-ABCDEFGHIJKLMNOP Authorization: Bearer abcdef123456789 url?key=SECRET123456&x=1 {"xi-api-key":"abcdef123456"}'
    const r = redact(t)
    expect(r).not.toMatch(/ABCDEFGHIJKLMNOP|abcdef123456789|SECRET123456|abcdef123456"/)
    expect(r).toContain('[REDACTED]')
    expect(r).toContain('x=1')
  })
  it('redactAny trata Error e objetos', () => {
    expect(redactAny(new Error('falhou com sk-ant-xxxxxxxxxxxx'))).not.toContain('xxxxxxxxxxxx')
    expect(redactAny({ api_key: 'supersecretvalue' })).not.toContain('supersecretvalue')
  })
})

describe('contrato IPC', () => {
  it('todo canal da lista branca tem contrato e vice-versa', () => {
    expect(Object.keys(IpcContract).sort()).toEqual([...IPC_CHANNELS].sort())
  })
})
