import { z } from 'zod'

// ───────────── Perfil de edição (molde) ─────────────
export const MotionType = z.enum([
  'none', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down'
])
export const TransitionType = z.enum(['cut', 'fade', 'slide_left', 'slide_right', 'zoom', 'wipe', 'dip_to_black'])

export const EditingProfileSchema = z.object({
  pacing: z.object({
    avgSceneSec: z.number().min(0.8).max(60),
    minSceneSec: z.number().min(0.5).max(30),
    maxSceneSec: z.number().min(1).max(90),
    cutsPerMinute: z.number().min(1).max(80)
  }),
  transitions: z.object({
    primary: TransitionType,
    allowed: z.array(TransitionType).min(1),
    durationSec: z.number().min(0).max(2),
    frequency: z.enum(['low', 'medium', 'high'])
  }),
  camera: z.object({
    defaultMotion: MotionType,
    zoomIntensity: z.number().min(0).max(0.5),
    useKenBurns: z.boolean()
  }),
  captions: z.object({
    enabled: z.boolean(),
    position: z.enum(['top', 'center', 'bottom']),
    fontFamily: z.string(),
    fontSize: z.number().min(16).max(160),
    color: z.string(),
    highlightColor: z.string(),
    strokeColor: z.string(),
    uppercase: z.boolean(),
    wordsPerLine: z.number().int().min(1).max(10),
    animation: z.enum(['none', 'fade', 'pop', 'karaoke'])
  }),
  visuals: z.object({
    preferVideo: z.number().min(0).max(1),
    palette: z.array(z.string()).max(8),
    colorGrade: z.enum(['none', 'cinematic', 'warm', 'cold', 'desaturated', 'vivid']),
    overlays: z.array(z.string()).max(8),
    aspectRatio: z.enum(['16:9', '9:16', '1:1'])
  }),
  audio: z.object({
    musicStyle: z.string(),
    musicVolume: z.number().min(0).max(1),
    duckingDb: z.number().min(-30).max(0),
    sfxDensity: z.enum(['none', 'low', 'medium', 'high']),
    narrationPace: z.enum(['slow', 'normal', 'fast'])
  }),
  narrative: z.object({
    structure: z.array(z.string()).min(1).max(12),
    hookStyle: z.string(),
    tone: z.string(),
    ctaStyle: z.string()
  }),
  notes: z.string().default('')
})
export type EditingProfile = z.infer<typeof EditingProfileSchema>

// ───────────── Roteiro e cenas ─────────────
export const ScriptSchema = z.object({
  title: z.string().min(3),
  hook: z.string().min(3),
  sections: z.array(z.object({ heading: z.string(), text: z.string().min(1) })).min(1),
  outro: z.string(),
  estimatedWords: z.number().int().nonnegative()
})
export type Script = z.infer<typeof ScriptSchema>

export const ScenePlanSchema = z.object({
  scenes: z.array(z.object({
    index: z.number().int().nonnegative(),
    narration: z.string().min(1),
    approxDurationSec: z.number().min(0.8).max(90),
    onScreenText: z.string().optional(),
    mood: z.string().optional()
  })).min(1)
})
export type ScenePlan = z.infer<typeof ScenePlanSchema>

export const VisualPlanSchema = z.object({
  scenes: z.array(z.object({
    index: z.number().int().nonnegative(),
    visualIntent: z.string().min(8),
    mediaKind: z.enum(['image', 'video']),
    queriesPt: z.array(z.string().min(2)).min(1).max(4),
    queriesEn: z.array(z.string()).min(1).max(4),
    motion: MotionType,
    transitionIn: TransitionType,
    captionPosition: z.enum(['top', 'center', 'bottom']).optional(),
    sfx: z.string().optional()
  })).min(1)
})
export type VisualPlan = z.infer<typeof VisualPlanSchema>

export const AssetEvaluationSchema = z.object({
  pickIndex: z.number().int().min(-1),
  reason: z.string()
})

// ───────────── Timeline ─────────────
export const TimelineVisualSchema = z.object({
  assetId: z.number().int().nullable(),
  kind: z.enum(['image', 'video']),
  path: z.string(),
  startSec: z.number().min(0),
  durationSec: z.number().positive(),
  sourceDurationSec: z.number().positive().nullable().optional(),
  loop: z.boolean().default(false),
  motion: MotionType,
  motionIntensity: z.number().min(0).max(0.5)
})
export const TimelineSceneSchema = z.object({
  index: z.number().int().nonnegative(),
  startSec: z.number().min(0),
  durationSec: z.number().positive(),
  narrationText: z.string(),
  audioPath: z.string().nullable(),
  visuals: z.array(TimelineVisualSchema).min(1),
  captionWords: z.array(z.object({ text: z.string(), startSec: z.number(), endSec: z.number() })),
  transitionIn: z.object({ type: TransitionType, durationSec: z.number().min(0).max(2) }),
  sfx: z.array(z.object({ path: z.string(), atSec: z.number().min(0), volume: z.number().min(0).max(1) })).default([])
})
export const TimelineSchema = z.object({
  fps: z.number().int().min(12).max(60),
  width: z.number().int().min(320),
  height: z.number().int().min(320),
  durationSec: z.number().positive(),
  scenes: z.array(TimelineSceneSchema).min(1),
  captions: EditingProfileSchema.shape.captions,
  colorGrade: EditingProfileSchema.shape.visuals.shape.colorGrade,
  music: z.object({ path: z.string().nullable(), volume: z.number().min(0).max(1), duckingDb: z.number() })
})
export type Timeline = z.infer<typeof TimelineSchema>
export type TimelineScene = z.infer<typeof TimelineSceneSchema>

// ───────────── SEO, thumbnail, QA ─────────────
export const SeoSchema = z.object({
  title: z.string().min(3).max(100),
  description: z.string().min(10).max(5000),
  tags: z.array(z.string()).max(30),
  keywords: z.array(z.string()).max(20),
  hashtags: z.array(z.string()).max(5),
  categoryId: z.string(),
  language: z.string(),
  suggestions: z.array(z.string()).default([])
})
export type Seo = z.infer<typeof SeoSchema>

export const ThumbnailConceptSchema = z.object({
  concepts: z.array(z.object({
    headline: z.string().max(40),
    imagePrompt: z.string(),
    composition: z.string(),
    textPosition: z.enum(['left', 'right', 'center', 'bottom']),
    colors: z.array(z.string()).max(4)
  })).min(1).max(5)
})
export type ThumbnailConcept = z.infer<typeof ThumbnailConceptSchema>

export const QaReportSchema = z.object({
  approved: z.boolean(),
  score: z.number().min(0).max(100),
  issues: z.array(z.object({
    severity: z.enum(['info', 'warning', 'error']),
    step: z.enum(['script', 'scenes', 'visual_plan', 'audio', 'assets', 'timeline', 'render', 'thumbnail', 'seo']),
    message: z.string(),
    sceneIndex: z.number().int().optional()
  }))
})
export type QaReport = z.infer<typeof QaReportSchema>

// ───────────── Entradas de produção ─────────────
const ProductionProviderSchema = z.string().regex(/^(openai|anthropic|deepseek|openrouter|local|custom_[0-9a-f-]{36})$/i)
const ProductionProviderSelectionSchema = z.object({
  provider: ProductionProviderSchema,
  label: z.string().trim().min(1).max(120),
  model: z.string().trim().min(1).max(200),
  checkedAt: z.string().datetime().optional(),
  tested: z.array(z.object({ provider: ProductionProviderSchema, ok: z.boolean(), model: z.string().nullable(), message: z.string().max(500) })).default([]),
  manual: z.boolean().default(false),
  localAgentId: z.string().uuid().optional()
}).strict()

export const ProductionInputSchema = z.object({
  channelId: z.number().int().positive(),
  moldId: z.number().int().positive(),
  voiceId: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/).optional(),
  topic: z.string().min(3).max(500),
  targetMinutes: z.number().min(0.25).max(60).default(8),
  language: z.string().default('pt-BR'),
  extraInstructions: z.string().max(2000).optional(),
  ideaId: z.number().int().positive().optional(),
  provider: ProductionProviderSchema,
  providerModel: z.string().trim().min(3).max(160).optional(),
  providerSelection: ProductionProviderSelectionSchema.optional(),
  autoMode: z.boolean().default(false)
})
export type ProductionInput = z.infer<typeof ProductionInputSchema>

export const HunterQuerySchema = z.object({
  keyword: z.string().min(2),
  language: z.string().optional(),
  regionCode: z.string().length(2).optional(),
  publishedAfterDays: z.number().int().min(1).max(3650).default(90),
  maxResults: z.number().int().min(5).max(100).default(25),
  kind: z.enum(['long', 'short', 'any']).default('any'),
  minViews: z.number().int().min(0).default(0)
})
export type HunterQuery = z.infer<typeof HunterQuerySchema>
