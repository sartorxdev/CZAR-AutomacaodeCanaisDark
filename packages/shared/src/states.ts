export const JOB_STATES = [
  'PENDING',
  'RESEARCHING',
  'SCRIPTING',
  'GENERATING_AUDIO',
  'GENERATING_ASSETS',
  'EDITING',
  'RENDERING',
  'QUALITY_CHECK',
  'READY_FOR_REVIEW',
  'APPROVED',
  'READY_FOR_AUDIO',
  'READY_FOR_ASSETS',
  'UPLOADING',
  'PUBLISHED',
  'FAILED',
  'CANCELLED'
] as const
export type JobState = (typeof JOB_STATES)[number]

/** Etapas do pipeline, em ordem. Cada etapa é persistida e pode ser reexecutada isoladamente. */
export const PIPELINE_STEPS = [
  'research',
  'script',
  'scenes',
  'visual_plan',
  'audio',
  'assets',
  'timeline',
  'render',
  'thumbnail',
  'seo',
  'quality'
] as const
export type PipelineStep = (typeof PIPELINE_STEPS)[number]

export const STEP_TO_STATE: Record<PipelineStep, JobState> = {
  research: 'RESEARCHING',
  script: 'SCRIPTING',
  scenes: 'SCRIPTING',
  visual_plan: 'SCRIPTING',
  audio: 'GENERATING_AUDIO',
  assets: 'GENERATING_ASSETS',
  timeline: 'EDITING',
  render: 'RENDERING',
  thumbnail: 'RENDERING',
  seo: 'QUALITY_CHECK',
  quality: 'QUALITY_CHECK'
}

export const STEP_LABEL: Record<PipelineStep, string> = {
  research: 'Pesquisa de referências',
  script: 'Roteiro',
  scenes: 'Divisão em cenas',
  visual_plan: 'Plano visual',
  audio: 'Narração',
  assets: 'Imagens e vídeos',
  timeline: 'Timeline e legendas',
  render: 'Renderização',
  thumbnail: 'Thumbnail',
  seo: 'Título, descrição e SEO',
  quality: 'Controle de qualidade'
}

export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export const TERMINAL_STATES: JobState[] = ['PUBLISHED', 'FAILED', 'CANCELLED']

export const PROVIDER_IDS = [
  'anthropic',
  'elevenlabs',
  'pexels',
  'pixabay',
  'image_provider',
  'youtube_oauth'
] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]
