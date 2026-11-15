import { z } from 'zod'
import { EditingProfileSchema, HunterQuerySchema } from './schemas'
import type { IpcChannelName } from './channels'

const Empty = z.object({}).strict()
const ProviderId = z.enum(['anthropic', 'openai', 'deepseek', 'openrouter', 'elevenlabs', 'pexels', 'pixabay', 'youtube'])
const MoldInput = z.object({ name: z.string().min(2).max(80), description: z.string().max(500).optional(), emoji:z.string().trim().min(1).max(12).default('🎬'), profile: EditingProfileSchema, resolution: z.enum(['1920x1080', '1080x1920']).optional(), fps: z.number().int().min(24).max(60).optional() }).strict()
const Id = z.object({ id: z.number().int().positive() }).strict()
const HunterVideo = z.object({ youtubeVideoId:z.string().length(11), youtubeChannelId:z.string().min(1), title:z.string().min(1).max(500), channelTitle:z.string().max(300), publishedAt:z.string().nullable(), views:z.number().int().nonnegative(), likes:z.number().int().nonnegative().nullable(), comments:z.number().int().nonnegative().nullable(), durationSec:z.number().nonnegative(), isShort:z.boolean(), channelAvgViews:z.number().nonnegative(), performanceIndex:z.number().nonnegative(), thumbnailUrl:z.string().url().nullable(), query:z.string().max(200) }).strict()
const NarrationModel = z.enum(['eleven_multilingual_v2','eleven_turbo_v2_5','eleven_flash_v2_5'])
const NarrationSettings = z.object({ stability:z.number().min(0).max(1), similarityBoost:z.number().min(0).max(1), style:z.number().min(0).max(1), speakerBoost:z.boolean() }).strict()
const NarrationInput = z.object({ text:z.string().trim().min(1).max(5000), voiceId:z.string().regex(/^[A-Za-z0-9_-]{6,64}$/), modelId:NarrationModel, settings:NarrationSettings }).strict()
const ProductionProvider = z.string().regex(/^(openai|anthropic|deepseek|openrouter|local|custom_[0-9a-f-]{36})$/i)
const ProductionProviderSelection = z.object({ provider:ProductionProvider, label:z.string().trim().min(1).max(120), model:z.string().trim().min(1).max(200), checkedAt:z.string().datetime().optional(), tested:z.array(z.object({provider:ProductionProvider,ok:z.boolean(),model:z.string().nullable(),message:z.string().max(500)})).default([]), manual:z.boolean().default(false), localAgentId:z.string().uuid().optional() }).strict()
const ProductionInput = z.object({ channelId:z.number().int().positive(), moldId:z.number().int().positive(), voiceId:z.string().regex(/^[A-Za-z0-9_-]{6,64}$/).optional(), topic:z.string().trim().min(3).max(500), targetMinutes:z.number().min(0.25).max(60).default(8), language:z.string().min(2).max(20).default('pt-BR'), extraInstructions:z.string().max(2000).optional(), ideaId:z.number().int().positive().optional(), provider:ProductionProvider, providerModel:z.string().trim().min(3).max(160).optional(), providerSelection:ProductionProviderSelection.optional(), autoMode:z.boolean().default(false) }).strict()
const ProductionId = Id
const ProductionAssetAssign = z.object({productionId:z.number().int().positive(),sceneIndex:z.number().int().nonnegative(),assetId:z.number().int().positive(),query:z.string().max(100).optional(),mode:z.enum(['replace','append']).default('replace')}).strict()
const ChannelInput = z.object({ name:z.string().trim().min(2).max(100), niche:z.string().max(200).default(''), language:z.string().min(2).max(20).default('pt-BR'), country:z.string().length(2).default('BR'), defaultMoldId:z.number().int().positive().nullable().default(null) }).strict()
const ProductionChannel = z.object({ id:z.number(),name:z.string(),niche:z.string(),language:z.string(),country:z.string(),defaultMoldId:z.number().nullable(),youtubeChannelId:z.string().nullable(),handle:z.string().nullable(),connectedAccount:z.string().nullable(),productionSettings:z.record(z.string(),z.unknown()).nullable().optional() }).passthrough()
const ProductionMold = z.object({ id:z.number(),name:z.string(),description:z.string(),resolution:z.string(),fps:z.number() }).passthrough()
const ProductionIdea = z.object({ id:z.number(),title:z.string(),status:z.string() }).passthrough()
const NarrationAsset = z.object({ id:z.number(), kind:z.enum(['image','video','audio','narration','music','sfx','thumbnail','render']), path:z.string(), thumbPath:z.string().nullable(), sha256:z.string(), mime:z.string().nullable(), sizeBytes:z.number().nullable(), width:z.number().nullable(), height:z.number().nullable(), durationSec:z.number().nullable(), provider:z.string(), providerAssetId:z.string().nullable(), sourceUrl:z.string().nullable(), author:z.string().nullable(), authorUrl:z.string().nullable(), license:z.string().nullable(), licenseUrl:z.string().nullable(), attribution:z.string().nullable(), attributionRequired:z.boolean(), tags:z.array(z.string()).nullable(), createdAt:z.date() }).passthrough()
const AssetProvider = z.enum(['pexels','pixabay','wikimedia'])
const AssetKind = z.enum(['image','video'])
const AssetSearchInput = z.object({ query:z.string().min(2).max(100), provider:z.enum(['pexels','pixabay','wikimedia','all']).default('all'), kind:z.enum(['image','video','all']).default('all'), orientation:z.enum(['landscape','portrait','square']).optional(), page:z.number().int().min(1).max(100).default(1), perPage:z.number().int().min(5).max(40).default(24) }).strict()
const AssetSearchResult = z.object({
  provider:AssetProvider,providerAssetId:z.string().min(1).max(100),kind:AssetKind,title:z.string().max(500),previewUrl:z.string().url(),downloadUrl:z.string().url(),sourceUrl:z.string().url(),
  author:z.string().max(500),authorUrl:z.string().url().nullable(),license:z.string().max(300),licenseUrl:z.string().url().nullable(),attribution:z.string().max(1500),
  attributionRequired:z.boolean(),width:z.number().nullable(),height:z.number().nullable(),durationSec:z.number().nullable(),mime:z.string().nullable(),tags:z.array(z.string().max(100)).max(20)
}).strict()
const AssetRow = z.object({ id:z.number(),kind:z.enum(['image','video','audio','narration','music','sfx','thumbnail','render']),path:z.string(),thumbPath:z.string().nullable(),sha256:z.string(),mime:z.string().nullable(),sizeBytes:z.number().nullable(),width:z.number().nullable(),height:z.number().nullable(),durationSec:z.number().nullable(),provider:z.string(),providerAssetId:z.string().nullable(),sourceUrl:z.string().nullable(),author:z.string().nullable(),authorUrl:z.string().nullable(),license:z.string().nullable(),licenseUrl:z.string().nullable(),attribution:z.string().nullable(),attributionRequired:z.boolean(),tags:z.array(z.string()).nullable(),createdAt:z.date() }).passthrough()
export const AppInfoSchema = z.object({ name: z.string(), version: z.string(), electron: z.string(), chrome: z.string(), node: z.string(), platform: z.string(), arch: z.string(), dataDir: z.string() })
export type AppInfo = z.infer<typeof AppInfoSchema>
export const ProviderStatusSchema = z.object({ id: ProviderId, label: z.string(), credentialLabel: z.string(), configured: z.boolean(), hint: z.string().nullable(), lastTestedAt: z.string().nullable(), lastTestOk: z.boolean().nullable(), lastTestMessage: z.string().nullable() })
export const IpcContract = {
  'app:info': { input: Empty, output: AppInfoSchema },
  'settings:providers': { input: Empty, output: z.array(ProviderStatusSchema) },
  'settings:save-credential': { input: z.object({ provider: ProviderId, apiKey: z.string().min(8).max(4096) }).strict(), output: z.object({ saved: z.literal(true) }) },
  'settings:remove-credential': { input: z.object({ provider: ProviderId }).strict(), output: z.object({ removed: z.literal(true) }) },
  'settings:test-provider': { input: z.object({ provider: ProviderId }).strict(), output: z.object({ ok: z.boolean(), message: z.string(), checkedAt: z.string() }) },
  'ai:custom-api-list': { input: Empty, output: z.array(z.any()) },
  'ai:custom-api-save': { input: z.object({id:z.string().uuid().optional(),name:z.string().trim().min(2).max(80),baseUrl:z.string().url().max(500),apiKey:z.string().max(4096),apiFormat:z.enum(['openai','anthropic','gemini','custom']),requestUrl:z.string().url().max(1000).optional(),requestMethod:z.enum(['POST','PUT','PATCH']).optional(),headersTemplate:z.string().max(12000).optional(),bodyTemplate:z.string().max(30000).optional(),responsePath:z.string().max(300).optional(),modelsUrl:z.string().url().max(1000).optional().or(z.literal('')),modelsPath:z.string().max(300).optional(),modelIdPath:z.string().max(300).optional(),manualModels:z.string().max(12000).optional(),defaultModel:z.string().max(200).optional()}).strict(), output:z.any() },
  'ai:custom-api-discover': { input:z.object({id:z.string().uuid()}).strict(), output:z.any() },
  'ai:custom-api-test': { input:z.object({id:z.string().uuid()}).strict(), output:z.object({ok:z.boolean(),message:z.string(),checkedAt:z.string()}) },
  'ai:custom-api-select-models': { input:z.object({id:z.string().uuid(),selectedIds:z.array(z.string().min(1).max(200)).max(500),defaultModel:z.string().max(200).nullable()}).strict(), output:z.any() },
  'ai:custom-api-remove': { input:z.object({id:z.string().uuid()}).strict(), output:z.object({removed:z.literal(true)}) },
  'ai:local-discover': { input: Empty, output: z.array(z.object({ id:z.string(), engine:z.enum(['Ollama','LM Studio','Jan','llama.cpp','OpenAI-compatible']), baseUrl:z.string(), modelId:z.string(), modelName:z.string(), sizeLabel:z.string().nullable(), status:z.literal('available') })) },
  'ai:local-list': { input: Empty, output: z.array(z.object({ id:z.string(), name:z.string(), engine:z.enum(['Ollama','LM Studio','Jan','llama.cpp','OpenAI-compatible']), baseUrl:z.string(), modelId:z.string(), modelName:z.string(), enabled:z.boolean(), addedAt:z.string(), lastTestedAt:z.string().nullable(), lastTestOk:z.boolean().nullable(), lastTestMessage:z.string().nullable() })) },
  'ai:local-add': { input:z.object({candidateId:z.string().min(1).max(600),name:z.string().trim().min(2).max(60),engine:z.enum(['Ollama','LM Studio','Jan','llama.cpp','OpenAI-compatible']),baseUrl:z.string().url(),modelId:z.string().min(1).max(200),modelName:z.string().min(1).max(200)}).strict(), output:z.object({agents:z.array(z.any())}) },
  'ai:local-toggle': { input:z.object({id:z.string().uuid(),enabled:z.boolean()}).strict(), output:z.object({agents:z.array(z.any())}) },
  'ai:local-rename': { input:z.object({id:z.string().uuid(),name:z.string().trim().min(2).max(60)}).strict(), output:z.object({agents:z.array(z.any())}) },
  'ai:local-remove': { input:z.object({id:z.string().uuid()}).strict(), output:z.object({agents:z.array(z.any())}) },
  'ai:local-test': { input:z.object({id:z.string().uuid()}).strict(), output:z.object({ok:z.boolean(),message:z.string(),checkedAt:z.string()}) },
  'settings:backup-create': { input: Empty, output: z.object({ name: z.string(), sizeBytes: z.number().nonnegative() }) },
  'settings:backup-list': { input: Empty, output: z.array(z.object({ name: z.string(), sizeBytes: z.number().nonnegative(), mtimeMs: z.number() })) },
  'settings:cleanup-scan': { input: Empty, output: z.object({items:z.array(z.object({name:z.string(),category:z.enum(['temp','orphan-asset','orphan-output']),sizeBytes:z.number(),modifiedAt:z.number()})),totalBytes:z.number(),count:z.number()}) },
  'settings:cleanup-run': { input: Empty, output: z.object({removed:z.number(),freedBytes:z.number(),remaining:z.number()}) },
  'youtube:oauth-config-save': { input: z.object({ clientId:z.string().trim().min(20).max(300), clientSecret:z.string().trim().min(8).max(4096) }).strict(), output:z.object({ saved:z.literal(true) }) },
  'youtube:oauth-config-status': { input: Empty, output:z.object({ configured:z.boolean(), clientIdHint:z.string().nullable(), source:z.enum(['built-in','custom','missing']) }) },
  'youtube:oauth-connect': { input: Empty, output:z.object({ connected:z.literal(true), account:z.object({ googleSub:z.string(), email:z.string(), channelId:z.string(), channelTitle:z.string(), handle:z.string().nullable(), avatarUrl:z.string().url().nullable().optional(), connectedAt:z.string() }) }) },
  'youtube:oauth-accounts': { input: Empty, output:z.array(z.object({ googleSub:z.string(), email:z.string(), channelId:z.string(), channelTitle:z.string(), handle:z.string().nullable(), avatarUrl:z.string().url().nullable().optional(), connectedAt:z.string() })) },
  'youtube:oauth-disconnect': { input:z.object({ googleSub:z.string().min(3).max(200) }).strict(), output:z.object({ disconnected:z.literal(true) }) },
  'publications:list': { input:Empty, output:z.array(z.any()) },
  'publications:create': { input:z.object({productionId:z.number().int().positive(),privacy:z.enum(['private','unlisted','public'])}).strict(), output:z.any() },
  'publications:publish': { input:Id, output:z.any() },
  'publications:schedule': { input:z.object({id:z.number().int().positive(),scheduledAt:z.string().min(1).max(40)}).strict(), output:z.any() },
  'analytics:youtube': { input:z.object({channelId:z.number().int().positive(),days:z.number().int().min(7).max(365)}).strict(), output:z.any() },
  'narration:voices': { input: Empty, output: z.array(z.object({ voiceId:z.string(), name:z.string(), category:z.string(), labels:z.record(z.string(),z.string()), previewUrl:z.string().url().nullable(), description:z.string(), availableForTiers:z.array(z.string()), freeUsersAllowed:z.boolean(), eligible:z.boolean(), eligibilityReason:z.string().nullable(), accountTier:z.string().nullable() })) },
  'narration:usage': { input: Empty, output: z.object({ characterCount:z.number().nonnegative(), characterLimit:z.number().nonnegative(), resetAt:z.string().nullable(), tier:z.string().nullable() }) },
  'narration:generate': { input: NarrationInput, output: z.object({ asset:NarrationAsset, duplicate:z.boolean(), characters:z.number().int().nonnegative() }) },
  'narration:list': { input: Empty, output: z.array(NarrationAsset) },
  'narration:read': { input: Id, output: z.object({ mime:z.string(), base64:z.string() }) },
  'narration:remove': { input: Id, output: z.object({ removed:z.literal(true) }) },
  'production:channels': { input: Empty, output: z.array(ProductionChannel) },
  'production:channel-create': { input: ChannelInput, output: ProductionChannel },
  'production:channel-update': { input: z.object({id:z.number().int().positive(),avatarDataUrl:z.string().max(1500000).nullable()}).strict(), output: ProductionChannel },
  'production:molds': { input: Empty, output: z.array(ProductionMold) },
  'production:ideas': { input: z.object({channelId:z.number().int().positive().optional()}).strict(), output: z.array(ProductionIdea) },
  'production:list': { input: Empty, output: z.array(z.any()) },
  'production:get': { input: ProductionId, output: z.any() },
  'production:create': { input: ProductionInput, output: z.any() },
  'production:delete': { input: ProductionId, output: z.object({ removed:z.literal(true) }) },
  'production:start': { input: ProductionId, output: z.object({ accepted:z.literal(true),productionId:z.number() }) },
  'production:auto-start': { input: ProductionId, output: z.object({ accepted:z.literal(true),productionId:z.number() }) },
  'production:pause': { input: ProductionId, output: z.any() },
  'production:resume': { input: ProductionId, output: z.any() },
  'production:cancel': { input: ProductionId, output: z.any() },
  'production:retry': { input: ProductionId, output: z.object({ accepted:z.literal(true),productionId:z.number() }) },
  'production:approve-script': { input: ProductionId, output: z.any() },
  'production:seo-generate': { input: ProductionId, output: z.any() },
  'production:thumbnail-render': { input: z.object({productionId:z.number().int().positive(),thumbnailId:z.number().int().positive()}).strict(), output: z.object({productionId:z.number(),thumbnailId:z.number(),path:z.string(),sizeBytes:z.number(),width:z.literal(1280),height:z.literal(720)}) },
  'production:thumbnail-select': { input: z.object({productionId:z.number().int().positive(),thumbnailId:z.number().int().positive()}).strict(), output: z.array(z.any()) },
  'production:thumbnail-update': { input: z.object({productionId:z.number().int().positive(),thumbnailId:z.number().int().positive(),headline:z.string().trim().min(2).max(40),textPosition:z.enum(['left','right','center','bottom']),accentColor:z.string().regex(/^#[0-9a-fA-F]{6}$/)}).strict(), output: z.array(z.any()) },
  'production:package-export': { input: ProductionId, output: z.object({directory:z.string(),files:z.array(z.string()),sizeBytes:z.number()}) },
  'production:asset-generate-image': { input:z.object({productionId:z.number().int().positive(),sceneIndex:z.number().int().nonnegative(),prompt:z.string().trim().min(8).max(1800)}).strict(), output:z.object({assetId:z.number(),path:z.string(),sizeBytes:z.number(),sceneIndex:z.number()}) },
  'production:asset-assign': { input: ProductionAssetAssign, output: z.any() },
  'production:asset-remove': { input: z.object({productionId:z.number().int().positive(),sceneIndex:z.number().int().nonnegative(),assetId:z.number().int().positive()}).strict(), output:z.any() },
  'production:asset-move': { input: z.object({productionId:z.number().int().positive(),sceneIndex:z.number().int().nonnegative(),assetId:z.number().int().positive(),direction:z.enum(['up','down'])}).strict(), output:z.any() },
  'production:visual-duration': { input: z.object({productionId:z.number().int().positive(),sceneIndex:z.number().int().nonnegative(),visualIndex:z.number().int().nonnegative(),deltaSec:z.number().min(-5).max(5)}).strict(), output:z.any() },
  'production:timeline-build': { input: ProductionId, output: z.any() },
  'production:render': { input: ProductionId, output: z.object({productionId:z.number(),path:z.string(),name:z.string(),sizeBytes:z.number(),durationSec:z.number(),width:z.number(),height:z.number(),fps:z.number()}) },
  'production:preview-render': { input: ProductionId, output: z.object({productionId:z.number(),path:z.string(),name:z.string(),sizeBytes:z.number(),durationSec:z.number(),width:z.number(),height:z.number(),fps:z.number()}) },
  'production:open-preview': { input: ProductionId, output: z.object({opened:z.literal(true)}) },
  'production:open-video': { input: ProductionId, output: z.object({opened:z.literal(true)}) },
  'molds:list': { input: Empty, output: z.array(z.any()) }, 'molds:get': { input: Id, output: z.any() }, 'molds:create': { input: MoldInput, output: z.any() },
  'molds:create-ai': { input:z.object({name:z.string().trim().min(2).max(80),description:z.string().max(500).optional(),emoji:z.string().trim().min(1).max(12).default('🎬'),creativeBrief:z.string().trim().min(12).max(3000),basePresetKey:z.string().max(80).optional()}).strict(), output:z.any() },
  'molds:create-from-references': { input:z.object({sourceMoldId:z.number().int().positive(),referenceIds:z.array(z.number().int().positive()).min(1).max(30),name:z.string().trim().min(2).max(80),description:z.string().max(500).optional(),emoji:z.string().trim().min(1).max(12).default('🎬'),extraInstructions:z.string().max(2000).optional()}).strict(),output:z.any() },
  'molds:create-preset': { input: z.object({ key: z.string().min(1).max(80) }).strict(), output: z.any() }, 'molds:update': { input: Id.extend({ ...MoldInput.shape }), output: z.any() },
  'molds:remove': { input: Id, output: z.object({ removed: z.literal(true) }) },
  'molds:add-reference': { input: z.object({ moldId: z.number().int().positive(), url: z.string().url().max(500), title: z.string().min(2).max(200), channelTitle: z.string().max(160).optional(), notes: z.string().max(3000).optional() }).strict(), output: z.any() },
  'molds:remove-reference': { input: z.object({ moldId: z.number().int().positive(), referenceId: z.number().int().positive() }).strict(), output: z.object({ removed: z.literal(true) }) },
  'molds:analyze': { input: z.object({ id: z.number().int().positive(), extraInstructions: z.string().max(2000).optional() }).strict(), output: z.any() },
  'hunter:search': { input: HunterQuerySchema, output: z.array(HunterVideo) },
  'ideas:list': { input: z.object({channelId:z.number().int().positive().optional()}).strict(), output: z.array(z.any()) },
  'ideas:create': { input: z.object({ title:z.string().min(3).max(200), description:z.string().max(3000).optional(), sourceVideoId:z.string().length(11).nullable().optional(), channelId:z.number().int().positive().optional() }).strict(), output: z.any() },
  'ideas:update-status': { input: z.object({ id:z.number().int().positive(), status:z.enum(['new','queued','in_production','done','discarded']) }).strict(), output: z.any() },
  'ideas:delete': { input: Id, output: z.object({ removed:z.literal(true) }) },
  'assets:search': { input: AssetSearchInput, output: z.array(AssetSearchResult) },
  'assets:download': { input: AssetSearchResult, output: z.object({ asset:AssetRow, duplicate:z.boolean() }) },
  'assets:import-local': { input: Empty, output: z.object({ asset:AssetRow, duplicate:z.boolean() }) },
  'assets:list': { input: Empty, output: z.array(AssetRow) },
  'assets:remove': { input: Id, output: z.object({ removed:z.literal(true) }) }
} as const satisfies Record<IpcChannelName, { input: z.ZodTypeAny; output: z.ZodTypeAny }>
export type IpcInput<C extends IpcChannelName> = z.input<(typeof IpcContract)[C]['input']>
export type IpcOutput<C extends IpcChannelName> = z.infer<(typeof IpcContract)[C]['output']>
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } }
