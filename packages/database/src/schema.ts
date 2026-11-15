import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
// Imports relativos de propósito: o drizzle-kit não resolve aliases @czar/*.
import { JOB_STATES } from '../../shared/src/states'
import type { EditingProfile, Seo, Script, Timeline, QaReport } from '../../shared/src/schemas'

const ts = (name: string) => integer(name, { mode: 'timestamp_ms' })
const createdAt = () => ts('created_at').notNull().default(sql`(unixepoch() * 1000)`)
const updatedAt = () => ts('updated_at').notNull().default(sql`(unixepoch() * 1000)`)

export const STEP_STATUSES = ['pending', 'running', 'done', 'failed', 'skipped'] as const
export const ASSET_KINDS = ['image', 'video', 'audio', 'narration', 'music', 'sfx', 'thumbnail', 'render'] as const
export const IDEA_STATUSES = ['new', 'queued', 'in_production', 'done', 'discarded'] as const
export const PUBLICATION_STATUSES = ['draft', 'awaiting_approval', 'approved', 'uploading', 'scheduled', 'published', 'failed'] as const
export const PRIVACY = ['private', 'unlisted', 'public'] as const

// ───────────── Configuração e credenciais ─────────────
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull().$type<unknown>(),
  updatedAt: updatedAt()
})

/** Somente texto cifrado (Electron safeStorage). A chave em claro nunca é gravada. */
export const providerSecrets = sqliteTable('provider_secrets', {
  provider: text('provider').primaryKey(),
  ciphertext: text('ciphertext').notNull(), // base64
  encryption: text('encryption', { enum: ['safeStorage', 'plain-dev'] }).notNull().default('safeStorage'),
  hint: text('hint').notNull().default(''), // últimos 4 caracteres, para a UI
  lastTestedAt: ts('last_tested_at'),
  lastTestOk: integer('last_test_ok', { mode: 'boolean' }),
  lastTestMessage: text('last_test_message'),
  updatedAt: updatedAt()
})

// ───────────── Moldes ─────────────
export const molds = sqliteTable('molds', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  emoji: text('emoji').notNull().default('🎬'),
  presetKey: text('preset_key'),
  profile: text('profile', { mode: 'json' }).notNull().$type<EditingProfile>(),
  resolution: text('resolution', { enum: ['1920x1080', '1080x1920'] }).notNull().default('1920x1080'),
  fps: integer('fps').notNull().default(30),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (t) => [uniqueIndex('molds_preset_key_uq').on(t.presetKey)])

export const moldReferences = sqliteTable('mold_references', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  moldId: integer('mold_id').notNull().references(() => molds.id, { onDelete: 'cascade' }),
  youtubeVideoId: text('youtube_video_id').notNull(),
  title: text('title').notNull(),
  channelTitle: text('channel_title').notNull().default(''),
  url: text('url').notNull(),
  analysis: text('analysis', { mode: 'json' }).$type<unknown>(),
  createdAt: createdAt()
}, (t) => [index('mold_refs_mold_idx').on(t.moldId), uniqueIndex('mold_refs_uq').on(t.moldId, t.youtubeVideoId)])

export const moldHistory = sqliteTable('mold_history', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  moldId: integer('mold_id').notNull().references(() => molds.id, { onDelete: 'cascade' }),
  profile: text('profile', { mode: 'json' }).notNull().$type<EditingProfile>(),
  note: text('note').notNull().default(''),
  createdAt: createdAt()
}, (t) => [index('mold_history_mold_idx').on(t.moldId)])

// ───────────── Canais ─────────────
export const channels = sqliteTable('channels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  youtubeChannelId: text('youtube_channel_id'),
  handle: text('handle'),
  connectedAccount: text('connected_account'),
  language: text('language').notNull().default('pt-BR'),
  country: text('country').notNull().default('BR'),
  niche: text('niche').notNull().default(''),
  defaultMoldId: integer('default_mold_id').references(() => molds.id, { onDelete: 'set null' }),
  defaultVoiceId: text('default_voice_id'),
  voiceSettings: text('voice_settings', { mode: 'json' }).$type<{ stability?: number; similarity?: number; style?: number; modelId?: string }>(),
  productionSettings: text('production_settings', { mode: 'json' }).$type<Record<string, unknown>>(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (t) => [uniqueIndex('channels_yt_uq').on(t.youtubeChannelId)])

// ───────────── Caçador e ideias ─────────────
export const savedVideos = sqliteTable('saved_videos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  youtubeVideoId: text('youtube_video_id').notNull(),
  youtubeChannelId: text('youtube_channel_id').notNull(),
  title: text('title').notNull(),
  channelTitle: text('channel_title').notNull().default(''),
  publishedAt: ts('published_at'),
  views: integer('views').notNull().default(0),
  likes: integer('likes'),
  comments: integer('comments'),
  durationSec: integer('duration_sec'),
  isShort: integer('is_short', { mode: 'boolean' }).notNull().default(false),
  channelAvgViews: real('channel_avg_views'),
  performanceIndex: real('performance_index'),
  thumbnailUrl: text('thumbnail_url'),
  query: text('query'),
  savedAt: createdAt()
}, (t) => [uniqueIndex('saved_videos_yt_uq').on(t.youtubeVideoId)])

/** Snapshots periódicos: a API não fornece histórico, então registramos o que observamos. */
export const videoSnapshots = sqliteTable('video_snapshots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  youtubeVideoId: text('youtube_video_id').notNull(),
  views: integer('views').notNull(),
  likes: integer('likes'),
  comments: integer('comments'),
  capturedAt: ts('captured_at').notNull().default(sql`(unixepoch() * 1000)`)
}, (t) => [index('video_snap_idx').on(t.youtubeVideoId, t.capturedAt)])

export const ideas = sqliteTable('ideas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  sourceVideoId: text('source_video_id'),
  channelId: integer('channel_id').references(() => channels.id, { onDelete: 'set null' }),
  status: text('status', { enum: IDEA_STATUSES }).notNull().default('new'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (t) => [index('ideas_status_idx').on(t.status)])

// ───────────── Produções (orquestrador) ─────────────
export const productions = sqliteTable('productions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  channelId: integer('channel_id').notNull().references(() => channels.id, { onDelete: 'restrict' }),
  moldId: integer('mold_id').notNull().references(() => molds.id, { onDelete: 'restrict' }),
  ideaId: integer('idea_id').references(() => ideas.id, { onDelete: 'set null' }),
  topic: text('topic').notNull(),
  targetMinutes: real('target_minutes').notNull().default(8),
  language: text('language').notNull().default('pt-BR'),
  extraInstructions: text('extra_instructions'),
  state: text('state', { enum: JOB_STATES }).notNull().default('PENDING'),
  paused: integer('paused', { mode: 'boolean' }).notNull().default(false),
  currentStep: text('current_step'),
  progress: real('progress').notNull().default(0),
  error: text('error'),
  outputDir: text('output_dir'),
  script: text('script', { mode: 'json' }).$type<Script>(),
  seo: text('seo', { mode: 'json' }).$type<Seo>(),
  timeline: text('timeline', { mode: 'json' }).$type<Timeline>(),
  qaReport: text('qa_report', { mode: 'json' }).$type<QaReport>(),
  videoPath: text('video_path'),
  previewPath: text('preview_path'),
  approvedAt: ts('approved_at'),
  publishedAt: ts('published_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (t) => [index('productions_state_idx').on(t.state), index('productions_channel_idx').on(t.channelId)])

export const productionSteps = sqliteTable('production_steps', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productionId: integer('production_id').notNull().references(() => productions.id, { onDelete: 'cascade' }),
  step: text('step').notNull(),
  status: text('status', { enum: STEP_STATUSES }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  startedAt: ts('started_at'),
  finishedAt: ts('finished_at'),
  error: text('error'),
  output: text('output', { mode: 'json' }).$type<unknown>()
}, (t) => [uniqueIndex('production_steps_uq').on(t.productionId, t.step)])

export const productionLogs = sqliteTable('production_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productionId: integer('production_id').notNull().references(() => productions.id, { onDelete: 'cascade' }),
  level: text('level', { enum: ['info', 'warn', 'error'] }).notNull().default('info'),
  step: text('step'),
  message: text('message').notNull(),
  createdAt: createdAt()
}, (t) => [index('production_logs_idx').on(t.productionId, t.id)])

// ───────────── Biblioteca de recursos ─────────────
export const assets = sqliteTable('assets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: ASSET_KINDS }).notNull(),
  path: text('path').notNull(),
  thumbPath: text('thumb_path'),
  sha256: text('sha256').notNull(),
  mime: text('mime'),
  sizeBytes: integer('size_bytes'),
  width: integer('width'),
  height: integer('height'),
  durationSec: real('duration_sec'),
  provider: text('provider').notNull().default('local'),
  providerAssetId: text('provider_asset_id'),
  sourceUrl: text('source_url'),
  author: text('author'),
  authorUrl: text('author_url'),
  license: text('license'),
  licenseUrl: text('license_url'),
  attribution: text('attribution'),
  attributionRequired: integer('attribution_required', { mode: 'boolean' }).notNull().default(false),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  createdAt: createdAt()
}, (t) => [
  uniqueIndex('assets_sha_kind_uq').on(t.sha256, t.kind),
  uniqueIndex('assets_provider_uq').on(t.provider, t.providerAssetId, t.kind),
  index('assets_kind_idx').on(t.kind)
])

export const sceneAssets = sqliteTable('scene_assets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productionId: integer('production_id').notNull().references(() => productions.id, { onDelete: 'cascade' }),
  sceneIndex: integer('scene_index').notNull(),
  assetId: integer('asset_id').notNull().references(() => assets.id, { onDelete: 'restrict' }),
  role: text('role', { enum: ['visual', 'narration', 'sfx', 'music'] }).notNull().default('visual'),
  query: text('query'),
  manual: integer('manual', { mode: 'boolean' }).notNull().default(false)
}, (t) => [index('scene_assets_idx').on(t.productionId, t.sceneIndex)])

// ───────────── Thumbnails, publicação, custos ─────────────
export const thumbnails = sqliteTable('thumbnails', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productionId: integer('production_id').notNull().references(() => productions.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  concept: text('concept', { mode: 'json' }).$type<unknown>(),
  headline: text('headline'),
  path: text('path'),
  selected: integer('selected', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt()
}, (t) => [index('thumbnails_prod_idx').on(t.productionId)])

export const publications = sqliteTable('publications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productionId: integer('production_id').notNull().references(() => productions.id, { onDelete: 'cascade' }),
  channelId: integer('channel_id').notNull().references(() => channels.id, { onDelete: 'restrict' }),
  youtubeVideoId: text('youtube_video_id'),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  categoryId: text('category_id').notNull().default('22'),
  privacy: text('privacy', { enum: PRIVACY }).notNull().default('private'),
  scheduledAt: ts('scheduled_at'),
  status: text('status', { enum: PUBLICATION_STATUSES }).notNull().default('draft'),
  uploadSessionUri: text('upload_session_uri'),
  bytesUploaded: integer('bytes_uploaded').notNull().default(0),
  attempts: integer('attempts').notNull().default(0),
  error: text('error'),
  approvedAt: ts('approved_at'),
  publishedAt: ts('published_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (t) => [index('publications_status_idx').on(t.status)])

export const apiUsage = sqliteTable('api_usage', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider').notNull(),
  model: text('model'),
  operation: text('operation'),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  units: real('units'), // ex.: caracteres (ElevenLabs), unidades de cota (YouTube)
  costUsd: real('cost_usd'),
  productionId: integer('production_id').references(() => productions.id, { onDelete: 'set null' }),
  createdAt: createdAt()
}, (t) => [index('api_usage_provider_idx').on(t.provider, t.createdAt)])
