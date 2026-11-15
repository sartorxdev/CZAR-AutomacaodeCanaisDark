import { resolve } from 'node:path'

const root = process.cwd()

export const PACKAGES = [
  'shared', 'database', 'providers', 'ai-engine', 'video-engine', 'audio-engine',
  'thumbnail-engine', 'youtube-integration', 'research-engine', 'mold-engine', 'production-orchestrator'
] as const

/** Aliases @czar/* → código-fonte dos pacotes (sem etapa de build separada). */
export const czarAlias: Record<string, string> = {
  '@czar/shared/channels': resolve(root, 'packages/shared/src/channels.ts'),
  ...Object.fromEntries(PACKAGES.map((p) => [`@czar/${p}`, resolve(root, `packages/${p}/src/index.ts`)])),
  '@renderer': resolve(root, 'apps/desktop/renderer')
}
