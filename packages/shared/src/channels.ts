/** Lista de canais IPC permitidos. Sem dependências para uso no preload sandbox. */
export const IPC_CHANNELS = [
  'app:info', 'settings:providers', 'settings:save-credential', 'settings:remove-credential',
  'settings:test-provider', 'ai:custom-api-list', 'ai:custom-api-save', 'ai:custom-api-discover', 'ai:custom-api-test', 'ai:custom-api-select-models', 'ai:custom-api-remove', 'settings:backup-create', 'settings:backup-list', 'settings:cleanup-scan', 'settings:cleanup-run',
  'youtube:oauth-config-save', 'youtube:oauth-config-status', 'youtube:oauth-connect', 'youtube:oauth-accounts', 'youtube:oauth-disconnect',
  'publications:list', 'publications:create', 'publications:publish', 'publications:schedule', 'analytics:youtube',
  'ai:local-discover', 'ai:local-list', 'ai:local-add', 'ai:local-toggle', 'ai:local-rename', 'ai:local-remove', 'ai:local-test',
  'narration:voices', 'narration:usage', 'narration:generate', 'narration:list', 'narration:read', 'narration:remove',
  'production:channels', 'production:channel-create', 'production:channel-update', 'production:molds', 'production:ideas',
  'production:list', 'production:get', 'production:create', 'production:delete', 'production:start', 'production:auto-start', 'production:pause',
  'production:resume', 'production:cancel', 'production:retry', 'production:approve-script', 'production:seo-generate', 'production:thumbnail-render', 'production:thumbnail-select', 'production:thumbnail-update', 'production:package-export', 'production:asset-generate-image', 'production:asset-assign', 'production:asset-remove', 'production:asset-move', 'production:visual-duration', 'production:timeline-build', 'production:render', 'production:preview-render', 'production:open-preview', 'production:open-video',
  'molds:list', 'molds:get', 'molds:create', 'molds:create-ai', 'molds:create-preset', 'molds:create-from-references', 'molds:update', 'molds:remove',
  'molds:add-reference', 'molds:remove-reference', 'molds:analyze',
  'hunter:search',
  'ideas:list', 'ideas:create', 'ideas:update-status', 'ideas:delete',
  'assets:search', 'assets:download', 'assets:import-local', 'assets:list', 'assets:remove'
] as const
export const IPC_EVENTS = ['job:updated', 'job:log', 'notify'] as const
export type IpcChannelName = (typeof IPC_CHANNELS)[number]
export type IpcEventName = (typeof IPC_EVENTS)[number]
