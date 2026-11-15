import Anthropic from '@anthropic-ai/sdk'
import { EditingProfileSchema, type EditingProfile } from '@czar/shared'
import { aiFetch } from './http'
export { aiFetch } from './http'

export interface AiConfig {
  apiKey: string
  model: string
  maxTokens?: number
  openaiApiKey?: string | null
  deepseekApiKey?: string | null
  openrouterApiKey?: string | null
  openrouterModel?: string
}
export interface MoldAnalysisInput {
  moldName: string
  moldDescription: string
  currentProfile: EditingProfile
  references: Array<{ title: string; channelTitle: string; url: string; notes: string }>
  extraInstructions?: string
}
export interface AiUsage { model: string; inputTokens: number; outputTokens: number }
export interface AiResult<T> { data: T; usage: AiUsage }

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^\uFEFF/, '')
  const fenced = trimmed.match(/^\`\`\`(?:json)?\\s*([\\s\\S]*?)\\s*\`\`\`$/i)
  const candidate = fenced?.[1] ?? trimmed
  try { return JSON.parse(candidate) } catch {
    const start = candidate.indexOf('{'), end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1))
    throw new Error('A IA não retornou um JSON válido.')
  }
}
function profileFrom(raw: string, provider: string): EditingProfile {
  const parsed = EditingProfileSchema.safeParse(extractJson(raw))
  if (!parsed.success) throw new Error('Perfil inválido: ' + parsed.error.issues.slice(0, 5).map(issue => issue.path.join('.') + ' ' + issue.message).join('; '))
  return parsed.data
}

const PROFILE_SYSTEM = 'Você é diretor técnico de pós-produção e especialista em formatos de vídeo. Responda somente com um objeto JSON válido, sem Markdown, comentários ou texto fora do JSON. O JSON deve corresponder exatamente ao EditingProfile: pacing(avgSceneSec,minSceneSec,maxSceneSec,cutsPerMinute); transitions(primary,allowed,durationSec,frequency); camera(defaultMotion,zoomIntensity,useKenBurns); captions(enabled,position,fontFamily,fontSize,color,highlightColor,strokeColor,uppercase,wordsPerLine,animation); visuals(preferVideo,palette,colorGrade,overlays,aspectRatio); audio(musicStyle,musicVolume,duckingDb,sfxDensity,narrationPace); narrative(structure,hookStyle,tone,ctaStyle); notes.'

export async function createMoldProfileWithAI(config:AiConfig,input:{moldName:string;moldDescription:string;baseProfile:EditingProfile;creativeBrief:string}):Promise<AiResult<EditingProfile>> {
  return analyzeMoldWithAI(config, {
    moldName: input.moldName,
    moldDescription: input.moldDescription,
    currentProfile: input.baseProfile,
    references: [],
    extraInstructions: 'BRIEF CRIATIVO DO USUÁRIO: ' + input.creativeBrief + '\\nCrie um perfil completo, original e profissional. Preencha todos os campos obrigatórios, mantenha parâmetros realistas, evite textos enormes na tela e priorize variedade visual e cortes coerentes.'
  })
}

export async function analyzeMoldWithAI(config: AiConfig, input: MoldAnalysisInput): Promise<AiResult<EditingProfile>> {
  const prompt = {
    task: 'Crie um perfil técnico de edição para vídeos do YouTube, em JSON estritamente compatível com o schema fornecido.',
    mold: { name: input.moldName, description: input.moldDescription },
    currentProfile: input.currentProfile,
    references: input.references,
    extraInstructions: input.extraInstructions ?? '',
    limitations: [
      'Você recebeu apenas metadados, URLs e anotações textuais das referências; não afirme ter assistido aos vídeos.',
      'Use as anotações como evidência principal. Metadados e títulos são contexto, não prova de ritmo ou estética.',
      'Não copie roteiros, cenas, identidade visual exclusiva, marca ou conteúdo protegido de terceiros.',
      'Preserve todos os campos obrigatórios do perfil. Use valores tecnicamente plausíveis e explique incertezas em notes.'
    ]
  }
  const user = JSON.stringify(prompt)
  const failures: string[] = []

  if (config.apiKey.trim()) {
    try {
      const client = new Anthropic({ apiKey: config.apiKey, maxRetries: 0, timeout: 24 * 60 * 60 * 1000, fetch: aiFetch })
      const response = await client.messages.create({ model: config.model, max_tokens: config.maxTokens ?? 5000, system: PROFILE_SYSTEM, messages: [{ role: 'user', content: user }] })
      const block = response.content.find(item => item.type === 'text')
      if (!block || block.type !== 'text') throw new Error('resposta vazia')
      return { data: profileFrom(block.text, 'Claude'), usage: { model: response.model, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } }
    } catch (error) {
      failures.push('Anthropic: ' + (error instanceof Error ? error.message : String(error)))
    }
  } else failures.push('Anthropic: chave não configurada')

  if (config.openaiApiKey?.trim()) {
    try {
      const response = await aiFetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.openaiApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-4.1', temperature: 0.25, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: PROFILE_SYSTEM }, { role: 'user', content: user }] })
      })
      if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + (await response.text()).slice(0, 240))
      const body = await response.json() as { choices?: Array<{ message?: { content?: string | null } }>; model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } }
      const raw = body.choices?.[0]?.message?.content
      if (!raw) throw new Error('resposta vazia')
      return { data: profileFrom(raw, 'GPT'), usage: { model: body.model ?? 'gpt-4.1', inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 } }
    } catch (error) {
      failures.push('OpenAI: ' + (error instanceof Error ? error.message : String(error)))
    }
  } else failures.push('OpenAI: chave não configurada')

  if (config.openrouterApiKey?.trim()) {
    try {
      const model = config.openrouterModel || 'openrouter/free'
      const response = await aiFetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.openrouterApiKey, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://czar.app', 'X-Title': 'CZAR' },
        body: JSON.stringify({ model, temperature: 0.25, messages: [{ role: 'system', content: PROFILE_SYSTEM }, { role: 'user', content: user }] })
      })
      if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + (await response.text()).slice(0, 240))
      const body = await response.json() as { choices?: Array<{ message?: { content?: string | null } }>; model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } }
      const raw = body.choices?.[0]?.message?.content
      if (!raw) throw new Error('resposta vazia')
      return { data: profileFrom(raw, 'OpenRouter · ' + model), usage: { model: body.model ?? model, inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 } }
    } catch (error) {
      failures.push('OpenRouter: ' + (error instanceof Error ? error.message : String(error)))
    }
  } else failures.push('OpenRouter: chave não configurada')

  if (config.deepseekApiKey?.trim()) {
    try {
      const response = await aiFetch('https://api.deepseek.com/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + config.deepseekApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'deepseek-flash', thinking: { type: 'disabled' }, temperature: 0.25, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: PROFILE_SYSTEM }, { role: 'user', content: user }] })
      })
      if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + (await response.text()).slice(0, 240))
      const body = await response.json() as { choices?: Array<{ message?: { content?: string | null } }>; model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } }
      const raw = body.choices?.[0]?.message?.content
      if (!raw) throw new Error('resposta vazia')
      return { data: profileFrom(raw, 'DeepSeek V4.1 Flash'), usage: { model: body.model ?? 'deepseek-flash', inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 } }
    } catch (error) {
      failures.push('DeepSeek: ' + (error instanceof Error ? error.message : String(error)))
    }
  } else failures.push('DeepSeek: chave não configurada')

  throw new Error('Nenhum dos provedores Claude, OpenAI, OpenRouter ou DeepSeek conseguiu criar o molde. ' + failures.join(' | '))
}
