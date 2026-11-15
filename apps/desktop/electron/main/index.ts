// @ts-nocheck
import { app, BrowserWindow, dialog, protocol, session, shell } from 'electron'
import { createReadStream, mkdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path'

protocol.registerSchemesAsPrivileged([{ scheme: 'czar-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }])
import { registerIpc } from '../ipc/registry'
import { isTrustedUrl } from '../ipc/trust'
import type { Handlers } from '../ipc/invoker'
import { log } from './logger'
import { initializeDatabase, getDatabaseHandle, createDatabaseBackup, getDatabaseBackups, closeDatabase } from './services/database'
import { createCredentialVault } from './services/credential-vault'
import { PROVIDERS, testProvider, type ProviderId } from '@czar/providers'
import { createMoldService } from '@czar/mold-engine'
import { createResearchService } from '@czar/research-engine'
import { createAssetsService } from './services/assets'
import { createNarrationService } from './services/narration'
import { createProductionService } from './services/production'
import { createVideoRenderService } from './services/video-render'
import { createThumbnailService } from './services/thumbnails'
import { createYouTubeOAuthService } from './services/youtube-oauth'
import { createYouTubePublishingService } from './services/youtube-publishing'
import { createYouTubeAnalyticsService } from './services/youtube-analytics'
import { createStorageCleanupService } from './services/storage-cleanup'
import { createLocalAiService } from './services/local-ai'
import { createVisualGenerationService } from './services/visual-generation'
import { createCustomAiProvidersService } from './services/custom-ai-providers'

if (process.env['CZAR_USER_DATA']) app.setPath('userData', process.env['CZAR_USER_DATA'])

const SMOKE = process.env['CZAR_SMOKE_TEST'] === '1'
let mainWindow: BrowserWindow | null = null
let vault: ReturnType<typeof createCredentialVault> | null = null
let production: ReturnType<typeof createProductionService> | null = null
let videoRenderer: ReturnType<typeof createVideoRenderService> | null = null
let thumbnailRenderer: ReturnType<typeof createThumbnailService> | null = null
let youtubeOAuth: ReturnType<typeof createYouTubeOAuthService> | null = null
let youtubePublishing: ReturnType<typeof createYouTubePublishingService> | null = null
let youtubeAnalytics: ReturnType<typeof createYouTubeAnalyticsService> | null = null
let customAiProviders: ReturnType<typeof createCustomAiProvidersService> | null = null
function customApis(){ if(!customAiProviders) customAiProviders=createCustomAiProvidersService(getDatabaseHandle().db,credentials()); return customAiProviders }
const automaticProductionWorkers = new Set<number>()
let finalQuitStarted = false

function credentials() {
  if (!vault) throw new Error('Cofre de credenciais não inicializado.')
  return vault
}

function moldService() {
  return createMoldService(getDatabaseHandle().db, async () => {
    const [apiKey, openaiApiKey, deepseekApiKey, openrouterApiKey] = await Promise.all([
      credentials().read('anthropic'),
      credentials().read('openai'),
      credentials().read('deepseek'),
      credentials().read('openrouter')
    ])
    return {
      apiKey: apiKey ?? '',
      openaiApiKey,
      deepseekApiKey,
      openrouterApiKey,
      openrouterModel: process.env['CZAR_OPENROUTER_MODEL'] || 'openrouter/free',
      model: process.env['CZAR_CLAUDE_MODEL'] || 'claude-sonnet-4-5',
      maxTokens: 5000
    }
  })
}

function researchService() {
  return createResearchService(getDatabaseHandle().db, () => credentials().read('youtube'))
}

function assetsService() {
  return createAssetsService(getDatabaseHandle().db, (provider) => credentials().read(provider), join(app.getPath('userData'), 'assets'))
}

function narrationService() {
  return createNarrationService(getDatabaseHandle().db, () => credentials().read('elevenlabs'), join(app.getPath('userData'), 'assets'))
}

function localAiService() {
  return createLocalAiService(getDatabaseHandle().db)
}

function productionService() {
  process.env.CZAR_ASSETS_DIR = join(app.getPath('userData'),'assets')
  process.env.CZAR_OUTPUT_DIR = join(app.getPath('videos'),'CZAR')
  if (!production) production = createProductionService(getDatabaseHandle().db, async () => ({
    openai: await credentials().read('openai'),
    anthropic: await credentials().read('anthropic'),
    deepseek: await credentials().read('deepseek'),
    openrouter: await credentials().read('openrouter'),
    customProviders: await Promise.all(customApis().list().map(async (item) => ({ ...item, apiKey: await credentials().read('custom_' + item.id) }))),
    localAgents: localAiService().list().filter((agent) => agent.enabled)
  }), (input) => narrationService().generate(input), (input) => assetsService().search(input), (item) => assetsService().download(item), () => narrationService().listVoices())
  return production
}

function videoRenderService() {
  if (!videoRenderer) videoRenderer = createVideoRenderService(getDatabaseHandle().db, app.getAppPath(), join(app.getPath('userData'),'assets'), join(app.getPath('videos'),'CZAR'))
  return videoRenderer
}

function thumbnailService() {
  if (!thumbnailRenderer) thumbnailRenderer = createThumbnailService(getDatabaseHandle().db, join(app.getPath('userData'),'assets'), join(app.getPath('videos'),'CZAR'))
  return thumbnailRenderer
}

async function runAutomaticProduction(id: number) {
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  try {
    let ready = false
    for (let attempt = 0; attempt < 5400; attempt++) {
      const current = productionService().get(id)
      if (current.state === 'READY_FOR_ASSETS') { ready = true; break }
      if (current.state === 'FAILED' || current.state === 'CANCELLED' || (current.state === 'PENDING' && current.paused)) {
        throw new Error(current.error || 'A produção foi pausada, cancelada ou falhou antes da montagem.')
      }
      await delay(1000)
    }
    if (!ready) throw new Error('A etapa audiovisual excedeu o limite de espera. A produção foi preservada para retomada manual.')
    await productionService().buildTimeline(id)
    await videoRenderService().render(id)

    // O vídeo final não deve ser perdido se SEO/thumbnail falharem por indisponibilidade do provedor.
    try {
      await productionService().generateSeoPackage(id)
      const current = productionService().get(id)
      const version = Math.max(0, ...current.thumbnails.map((item: { version: number }) => item.version))
      const concepts = current.thumbnails.filter((item: { version: number }) => item.version === version)
      const generated: number[] = []
      for (const item of concepts) {
        try {
          await thumbnailService().generate(id, item.id)
          generated.push(item.id)
        } catch (error) {
          log('warn', 'Produção automática: uma opção de thumbnail não pôde ser gerada: ' + (error instanceof Error ? error.message : String(error)))
        }
      }
      if (generated.length) await thumbnailService().select(id, generated[0])
    } catch (error) {
      log('warn', 'Vídeo renderizado; pacote SEO/thumbnail ficou pendente: ' + (error instanceof Error ? error.message : String(error)))
    }

    const finished = productionService().get(id)
    if (finished.ideaId) await researchService().updateIdeaStatus(finished.ideaId, 'done').catch(() => undefined)
    log('info', 'Produção automática concluída para a produção #' + id + '.')
  } catch (error) {
    log('error', 'Produção automática #' + id + ': ' + (error instanceof Error ? error.message : String(error)))
  } finally {
    automaticProductionWorkers.delete(id)
  }
}

function youtubeOAuthService() {
  if (!youtubeOAuth) youtubeOAuth = createYouTubeOAuthService(getDatabaseHandle().db, credentials(), (url) => shell.openExternal(url))
  return youtubeOAuth
}

function youtubePublishingService() {
  if (!youtubePublishing) youtubePublishing = createYouTubePublishingService(getDatabaseHandle().db, youtubeOAuthService(), (id) => productionService().get(id), join(app.getPath('videos'),'CZAR'), credentials())
  return youtubePublishing
}

function youtubeAnalyticsService() {
  if (!youtubeAnalytics) youtubeAnalytics = createYouTubeAnalyticsService(getDatabaseHandle().db, youtubeOAuthService())
  return youtubeAnalytics
}

function registerMediaProtocol() {
  protocol.handle('czar-media', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname === 'thumbnail') {
        const match = /^\/(\d+)$/.exec(url.pathname)
        if (!match) return new Response('Not found', { status: 404 })
        const filePath = thumbnailService().resolveImage(Number(match[1]))
        if (!filePath) return new Response('Not found', { status: 404 })
        const rootPath = join(app.getPath('videos'), 'CZAR', 'thumbnails')
        mkdirSync(rootPath, { recursive: true })
        const root = realpathSync(rootPath), actual = realpathSync(filePath), rel = relative(root, actual)
        if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return new Response('Forbidden', { status: 403 })
        const info = statSync(actual)
        if (!info.isFile() || extname(actual).toLowerCase() !== '.jpg') return new Response('Not found', { status: 404 })
        return new Response(Readable.toWeb(createReadStream(actual)) as ReadableStream, { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(info.size), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
      }
      if (url.hostname !== 'production') return new Response('Not found', { status: 404 })
      const match = /^\/(\d+)\/(preview|final)$/.exec(url.pathname)
      if (!match) return new Response('Not found', { status: 404 })
      const id = Number(match[1])
      if (!Number.isSafeInteger(id) || id < 1) return new Response('Not found', { status: 404 })
      const item = productionService().get(id)
      const storedPath = match[2] === 'preview' ? item.previewPath : item.videoPath
      if (!storedPath || !isAbsolute(storedPath)) return new Response('Not found', { status: 404 })
      const rootPath = join(app.getPath('videos'), 'CZAR')
      mkdirSync(rootPath, { recursive: true })
      const root = realpathSync(rootPath)
      const filePath = realpathSync(storedPath)
      const rel = relative(root, filePath)
      if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return new Response('Forbidden', { status: 403 })
      const info = statSync(filePath)
      if (!info.isFile() || extname(filePath).toLowerCase() !== '.mp4') return new Response('Not found', { status: 404 })
      const size = info.size
      const range = request.headers.get('range')
      const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      let start = 0
      let end = size - 1
      let status = 200
      if (range) {
        const parsed = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (!parsed || (!parsed[1] && !parsed[2])) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
        if (!parsed[1]) {
          const suffix = Number(parsed[2])
          if (!Number.isSafeInteger(suffix) || suffix <= 0) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
          start = Math.max(0, size - suffix)
        } else {
          start = Number(parsed[1])
          if (parsed[2]) end = Math.min(size - 1, Number(parsed[2]))
        }
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
        status = 206
        headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
      }
      headers.set('Content-Length', String(end - start + 1))
      const stream = createReadStream(filePath, { start, end })
      return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers })
    } catch (error) {
      log('warn', `Falha ao servir mídia interna: ${error instanceof Error ? error.message : String(error)}`)
      return new Response('Not found', { status: 404 })
    }
  })
}

const handlers: Handlers = {
  'app:info': () => ({
    name: app.getName(), version: app.getVersion(), electron: process.versions.electron,
    chrome: process.versions.chrome, node: process.versions.node, platform: process.platform,
    arch: process.arch, dataDir: app.getPath('userData')
  }),
  'settings:providers': async () => {
    const stored = await credentials().list()
    const byId = new Map(stored.map((item) => [item.provider, item]))
    return PROVIDERS.map((provider) => {
      const saved = byId.get(provider.id)
      return {
        ...provider, configured: Boolean(saved), hint: saved?.hint ?? null,
        lastTestedAt: saved?.lastTestedAt?.toISOString() ?? null,
        lastTestOk: saved?.lastTestOk ?? null, lastTestMessage: saved?.lastTestMessage ?? null
      }
    })
  },
  'settings:save-credential': async ({ provider, apiKey }) => {
    await credentials().save(provider, apiKey)
    log('info', `Credencial de ${provider} salva no cofre seguro.`)
    return { saved: true as const }
  },
  'settings:remove-credential': async ({ provider }) => {
    await credentials().remove(provider)
    log('info', `Credencial de ${provider} removida.`)
    return { removed: true as const }
  },
  'settings:test-provider': async ({ provider }) => {
    const apiKey = await credentials().read(provider)
    if (!apiKey) return { ok: false, message: 'Configure e salve a chave antes de testar.', checkedAt: new Date().toISOString() }
    const tested = await testProvider(provider as ProviderId, apiKey)
    await credentials().recordTest(provider, tested.ok, tested.message)
    log(tested.ok ? 'info' : 'warn', `Teste de conexão ${provider}: ${tested.ok ? 'aprovado' : 'falhou'}.`)
    return tested
  },
  'ai:custom-api-list': async () => Promise.all(customApis().list().map(async item => ({ ...item, credentialConfigured: Boolean(await credentials().read('custom_' + item.id)) }))),
  'ai:custom-api-save': (input) => customApis().save(input),
  'ai:custom-api-discover': ({id}) => customApis().discover(id),
  'ai:custom-api-test': ({id}) => customApis().test(id),
  'ai:custom-api-select-models': ({id,selectedIds,defaultModel}) => customApis().selectModels(id,selectedIds,defaultModel),
  'ai:custom-api-remove': ({id}) => customApis().remove(id),
  'settings:backup-create': async () => {
    const backup = await createDatabaseBackup()
    log('info', `Backup criado: ${backup.name}`)
    return { name: backup.name, sizeBytes: backup.sizeBytes }
  },
  'settings:backup-list': () => getDatabaseBackups(),
  'settings:cleanup-scan': () => createStorageCleanupService(getDatabaseHandle().db,app.getPath('userData'),join(app.getPath('videos'),'CZAR')).scan(),
  'settings:cleanup-run': () => createStorageCleanupService(getDatabaseHandle().db,app.getPath('userData'),join(app.getPath('videos'),'CZAR')).clean(),
  'youtube:oauth-config-save': (input) => youtubeOAuthService().saveConfig(input),
  'youtube:oauth-config-status': () => youtubeOAuthService().configStatus(),
  'youtube:oauth-connect': () => youtubeOAuthService().connect(),
  'youtube:oauth-accounts': () => youtubeOAuthService().listAccounts(),
  'youtube:oauth-disconnect': ({ googleSub }) => youtubeOAuthService().disconnect(googleSub),
  'publications:list': () => youtubePublishingService().list(),
  'publications:create': (input) => youtubePublishingService().create(input),
  'publications:publish': ({ id }) => youtubePublishingService().publishNow(id),
  'publications:schedule': ({ id, scheduledAt }) => youtubePublishingService().schedule(id, scheduledAt),
  'analytics:youtube': ({ channelId, days }) => youtubeAnalyticsService().get(channelId, days),
  'ai:local-discover': () => localAiService().discover(),
  'ai:local-list': () => localAiService().list(),
  'ai:local-add': (input) => ({ agents: localAiService().add(input) }),
  'ai:local-toggle': ({ id, enabled }) => ({ agents: localAiService().setEnabled(id, enabled) }),
  'ai:local-rename': ({ id, name }) => ({ agents: localAiService().rename(id, name) }),
  'ai:local-remove': ({ id }) => ({ agents: localAiService().remove(id) }),
  'ai:local-test': ({ id }) => localAiService().test(id),
  'narration:voices': () => narrationService().listVoices(),
  'narration:usage': () => narrationService().usage(),
  'narration:generate': (input) => narrationService().generate(input),
  'narration:list': () => narrationService().list(),
  'narration:read': ({ id }) => narrationService().read(id),
  'narration:remove': ({ id }) => narrationService().remove(id),
  'production:channels': () => productionService().listChannels(),
  'production:channel-create': (input) => productionService().createChannel(input),
  'production:channel-update': (input) => productionService().updateChannel(input),
  'production:molds': () => productionService().listMolds(),
  'production:ideas': ({channelId}) => productionService().listIdeas(channelId),
  'production:list': () => productionService().list(),
  'production:get': ({ id }) => productionService().get(id),
  'production:create': (input) => productionService().create(input),
  'production:delete': ({ id }) => productionService().delete(id),
  'production:start': ({ id }) => productionService().start(id),
  'production:auto-start': ({ id }) => {
    if (automaticProductionWorkers.has(id)) return { accepted: true as const, productionId: id }
    const result = productionService().start(id)
    automaticProductionWorkers.add(id)
    void runAutomaticProduction(id)
    return result
  },
  'production:pause': ({ id }) => productionService().pause(id),
  'production:resume': ({ id }) => productionService().resume(id),
  'production:cancel': ({ id }) => productionService().cancel(id),
  'production:retry': ({ id }) => productionService().retry(id),
  'production:approve-script': ({ id }) => productionService().approveScript(id),
  'production:seo-generate': ({ id }) => productionService().generateSeoPackage(id),
  'production:thumbnail-render': ({ productionId, thumbnailId }) => thumbnailService().generate(productionId, thumbnailId),
  'production:thumbnail-select': ({ productionId, thumbnailId }) => thumbnailService().select(productionId, thumbnailId),
  'production:thumbnail-update': (input) => thumbnailService().updateConcept(input),
  'production:package-export': async ({ id }) => {
    const result = await thumbnailService().exportPackage(id)
    const error = await shell.openPath(result.directory)
    if (error) throw new Error('Pacote criado, mas não foi possível abrir a pasta: ' + error)
    return { directory: result.directory, files: result.files, sizeBytes: result.sizeBytes }
  },
  'production:asset-generate-image': (input) => createVisualGenerationService(getDatabaseHandle().db,()=>credentials().read('openai'),join(app.getPath('userData'),'assets')).generateImage(input),
  'production:asset-assign': (input) => productionService().assignVisualAsset(input),
  'production:asset-remove': (input) => productionService().removeVisualAsset(input),
  'production:asset-move': (input) => productionService().moveVisualAsset(input),
  'production:visual-duration': (input) => productionService().adjustVisualDuration(input),
  'production:timeline-build': ({ id }) => productionService().buildTimeline(id),
  'production:render': ({ id }) => videoRenderService().render(id),
  'production:preview-render': ({ id }) => videoRenderService().render(id,true),
  'production:open-preview': async ({ id }) => {
    const item = productionService().get(id)
    if (!item.previewPath) throw new Error('Esta produção ainda não possui uma prévia renderizada.')
    const result = await shell.openPath(item.previewPath)
    if (result) throw new Error(result)
    return { opened: true as const }
  },
  'production:open-video': async ({ id }) => {
    const item = productionService().get(id)
    if (!item.videoPath) throw new Error('Esta produção ainda não possui um vídeo renderizado.')
    const result = await shell.openPath(item.videoPath)
    if (result) throw new Error(result)
    return { opened: true as const }
  },
  'molds:list': () => moldService().list(),
  'molds:get': ({ id }) => moldService().get(id),
  'molds:create': (input) => moldService().create(input),
  'molds:create-ai': (input) => moldService().createWithAI(input),
  'molds:create-from-references': (input) => moldService().createFromReferences(input),
  'molds:create-preset': ({ key }) => moldService().createFromPreset(key),
  'molds:update': ({ id, ...input }) => moldService().update(id, input),
  'molds:remove': ({ id }) => moldService().remove(id),
  'molds:add-reference': ({ moldId, ...input }) => moldService().addReference(moldId, input),
  'molds:remove-reference': ({ moldId, referenceId }) => moldService().removeReference(moldId, referenceId),
  'molds:analyze': ({ id, extraInstructions }) => moldService().analyze(id, extraInstructions),
  'hunter:search': (input) => researchService().search(input),
  'ideas:list': ({channelId}) => researchService().listIdeas(channelId),
  'ideas:create': (input) => researchService().createIdea(input),
  'ideas:update-status': ({ id, status }) => researchService().updateIdeaStatus(id, status),
  'ideas:delete': ({ id }) => researchService().deleteIdea(id),
  'assets:search': (input) => assetsService().search({ ...input, provider: input.provider ?? 'all', kind: input.kind ?? 'all', page: input.page ?? 1, perPage: input.perPage ?? 24 }),
  'assets:download': (input) => assetsService().download(input),
  'assets:import-local': async () => {
    if (!mainWindow) throw new Error('Janela principal indisponível.')
    const selected = await dialog.showOpenDialog(mainWindow, { title: 'Importar mídia para a Biblioteca', properties: ['openFile'], filters: [{ name: 'Imagens e vídeos', extensions: ['jpg','jpeg','png','webp','gif','mp4','mov','webm','m4v'] }] })
    if (selected.canceled || !selected.filePaths[0]) throw new Error('Importação cancelada.')
    return assetsService().importLocal(selected.filePaths[0])
  },
  'assets:list': () => assetsService().list(),
  'assets:remove': ({ id }) => assetsService().remove(id)
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1100, minHeight: 700,
    show: SMOKE, backgroundColor: '#000000', title: 'CZAR',
    icon: join(app.getAppPath(), 'resources/assets/czar-logo.png'),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, spellcheck: false
    }
  })
  mainWindow = win
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!isTrustedUrl(url)) {
      e.preventDefault()
      log('warn', `Navegação bloqueada: ${url.split('?')[0]}`)
    }
  })
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  if (SMOKE) win.webContents.once('did-finish-load', () => void runSmokeTest(win))
  win.on('closed', () => (mainWindow = null))
}

async function runSmokeTest(win: BrowserWindow): Promise<void> {
  const out: Record<string, unknown> = {}
  try {
    await new Promise((r) => setTimeout(r, 1200))
    const probe = await win.webContents.executeJavaScript(`(async () => {
      await new Promise(r => setTimeout(r, 350))
      const channelPickerUi=document.body.innerText.includes('Escolha seu') && Boolean(document.querySelector('[data-testid="add-channel"]'))
      const existingProfile=document.querySelector('[data-testid="channel-profile"]')
      if(existingProfile) existingProfile.click()
      else {
        document.querySelector('[data-testid="add-channel"]')?.click()
        await new Promise(r=>setTimeout(r,150))
        const input=document.querySelector('input[placeholder="Ex.: Curiosidades do Mundo"]')
        if(input){
          const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set
          setter?.call(input,'Canal Smoke')
          input.dispatchEvent(new Event('input',{bubbles:true}))
          const create=[...document.querySelectorAll('button')].find(button=>button.textContent?.includes('Criar canal'))
          create?.click()
          await new Promise(r=>setTimeout(r,450))
        }
      }
      await new Promise(r=>setTimeout(r,250))
      return ({
      channelPickerUi,
      title: document.title,
      hasApi: typeof window.czar === 'object' && typeof window.czar.invoke === 'function',
      nodeLeak: typeof require !== 'undefined' || typeof process !== 'undefined' || typeof module !== 'undefined',
      brand: document.querySelector('[data-testid="brand"]')?.textContent ?? null,
      nav: [...document.querySelectorAll('[data-nav]')].map(e => e.textContent.trim()),
      appInfo: window.czar ? await window.czar.invoke('app:info', {}) : null,
      unknownChannel: window.czar ? await window.czar.invoke('shell:exec', { cmd: 'ls' }).catch(e => 'rejected:' + e.message) : null,
      providerCount: window.czar ? await window.czar.invoke('settings:providers', {}) : null,
      localAiList: window.czar ? await window.czar.invoke('ai:local-list', {}) : null,
      localAiDiscover: window.czar ? await window.czar.invoke('ai:local-discover', {}) : null,
      presetImport: window.czar ? await window.czar.invoke('molds:create-preset', { key: 'doc_cinematic' }) : null,
      moldList: window.czar ? await window.czar.invoke('molds:list', {}) : null,
      ideasList: window.czar ? await window.czar.invoke('ideas:list', {}) : null,
      assetsList: window.czar ? await window.czar.invoke('assets:list', {}) : null,
      narrationList: window.czar ? await window.czar.invoke('narration:list', {}) : null,
      productionChannels: window.czar ? await window.czar.invoke('production:channels', {}) : null,
      productionMolds: window.czar ? await window.czar.invoke('production:molds', {}) : null,
      productionList: window.czar ? await window.czar.invoke('production:list', {}) : null,
      youtubeOAuthConfig: window.czar ? await window.czar.invoke('youtube:oauth-config-status', {}) : null,
      youtubeOAuthAccounts: window.czar ? await window.czar.invoke('youtube:oauth-accounts', {}) : null,
      publicationsList: window.czar ? await window.czar.invoke('publications:list', {}) : null
      })
    })()`)
    const narrationUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/narracao'; await new Promise(r => setTimeout(r, 400)); return document.body.innerText.toLowerCase().includes('criar narração') })()`)
    const thumbnailsUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/thumbnails'; await new Promise(r => setTimeout(r, 500)); return document.body.innerText.toLowerCase().includes('capas e conceitos do canal') })()`)
    const productionUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/producoes'; await new Promise(r => setTimeout(r, 500)); return document.body.innerText.toLowerCase().includes('nova produção') })()`)
    const logsUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/logs'; await new Promise(r => setTimeout(r, 500)); return document.body.innerText.toLowerCase().includes('histórico de eventos') })()` )
    const publicationUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/publicacoes'; await new Promise(r => setTimeout(r, 500)); return document.body.innerText.toLowerCase().includes('preparar publicação') })()`)
    const analyticsUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/analytics'; await new Promise(r => setTimeout(r, 500)); return document.body.innerText.toLowerCase().includes('conecte um canal') })()`)
    const localAiUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/central-ia'; await new Promise(r => setTimeout(r, 450)); const text=document.body.innerText.toLowerCase(); return text.includes('ias locais do computador') && text.includes('procurar ias no computador') && text.includes('ias locais cadastradas') && text.includes('apis de terceiros') && text.includes('adicionar api') })()`)
    const settingsUi = await win.webContents.executeJavaScript(`(async () => { window.location.hash = '#/configuracoes'; await new Promise(r => setTimeout(r, 500)); return document.body.innerText.toLowerCase().includes('conexão oauth do youtube') })()`)
    const channelSwitchUi = await win.webContents.executeJavaScript(`(async () => { const button=[...document.querySelectorAll('button')].find(item=>item.textContent.includes('Trocar de canal')); button?.click(); await new Promise(r=>setTimeout(r,500)); const picker=document.body.innerText.includes('Escolha seu'); const profile=document.querySelector('[data-testid="channel-profile"]'); const profileExists=Boolean(profile); profile?.click(); await new Promise(r=>setTimeout(r,500)); return picker && profileExists && document.querySelectorAll('[data-nav]').length===13 })()`)
    Object.assign(out, probe, { windowVisible: win.isVisible(), bounds: win.getBounds(), narrationUi, thumbnailsUi, productionUi, publicationUi, analyticsUi, localAiUi, settingsUi, channelSwitchUi, logsUi })
    const shot = process.env['CZAR_SMOKE_SHOT']
    if (shot) {
      mkdirSync(dirname(shot), { recursive: true })
      writeFileSync(shot, (await win.webContents.capturePage()).toPNG())
      out['screenshot'] = shot
    }
    out['ok'] = true
  } catch (err) {
    out['ok'] = false
    out['error'] = String(err)
  }
  process.stdout.write('SMOKE_RESULT:' + JSON.stringify(out) + '\n')
  app.exit(out['ok'] ? 0 : 1)
}

if (!app.requestSingleInstanceLock() && !SMOKE) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
  void app.whenReady().then(async () => {
    try {
      session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
      if (process.platform === 'darwin' && app.dock) app.dock.setIcon(join(app.getAppPath(), 'resources/assets/czar-logo.png'))
      const dbInfo = initializeDatabase()
      vault = createCredentialVault(getDatabaseHandle().db)
      await credentials().remove('gemini')
      registerMediaProtocol()
      productionService().recoverInterrupted()
      registerIpc(handlers, log)
      log('info', `Banco local inicializado: ${dbInfo.path}`)
      if (dbInfo.recovered) log('warn', 'Banco recuperado de backup; cópia corrompida foi preservada.')
      log('info', `CZAR ${app.getVersion()} iniciado (${process.platform}/${process.arch})`)
      createWindow()
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow()
      })
    } catch (error) {
      log('error', `Falha na inicialização: ${error instanceof Error ? error.message : String(error)}`)
      app.quit()
    }
  })
  app.on('before-quit', () => { closeDatabase() })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
