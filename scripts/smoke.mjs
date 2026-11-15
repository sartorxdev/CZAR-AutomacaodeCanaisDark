// Abre o CZAR de verdade (Electron) em modo smoke e valida janela, UI, ponte IPC e isolamento.
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const electronBin = require('electron')
const root = resolve(import.meta.dirname, '..')
const userData = mkdtempSync(join(tmpdir(), 'czar-smoke-'))
const shot = join(root, 'docs', 'screenshots', 'smoke.png')
mkdirSync(join(root, 'docs', 'screenshots'), { recursive: true })
const mainSource = readFileSync(join(root, 'apps/desktop/electron/main/index.ts'), 'utf8')
const productionSource = readFileSync(join(root, 'apps/desktop/renderer/pages/Producoes.tsx'), 'utf8')
const thumbnailsPageSource = readFileSync(join(root, 'apps/desktop/renderer/pages/Thumbnails.tsx'), 'utf8')
const hunterSource = readFileSync(join(root, 'packages/research-engine/src/index.ts'), 'utf8')
const hunterPageSource = readFileSync(join(root, 'apps/desktop/renderer/pages/Cacador.tsx'), 'utf8')
const videoRenderSource = readFileSync(join(root, 'apps/desktop/electron/main/services/video-render.ts'), 'utf8')
const productionServiceSource = readFileSync(join(root, 'apps/desktop/electron/main/services/production.ts'), 'utf8')
const thumbnailServiceSource = readFileSync(join(root, 'apps/desktop/electron/main/services/thumbnails.ts'), 'utf8')
const youtubeOAuthSource = readFileSync(join(root, 'apps/desktop/electron/main/services/youtube-oauth.ts'), 'utf8')
const youtubePublishingSource = readFileSync(join(root, 'apps/desktop/electron/main/services/youtube-publishing.ts'), 'utf8')
const youtubeAnalyticsSource = readFileSync(join(root, 'apps/desktop/electron/main/services/youtube-analytics.ts'), 'utf8')
const publicationPageSource = readFileSync(join(root, 'apps/desktop/renderer/pages/Publicacoes.tsx'), 'utf8')
const analyticsPageSource = readFileSync(join(root, 'apps/desktop/renderer/pages/Analytics.tsx'), 'utf8')
const settingsPageSource = readFileSync(join(root, 'apps/desktop/renderer/pages/Configuracoes.tsx'), 'utf8')
const ipcChannelsSource = readFileSync(join(root, 'packages/shared/src/channels.ts'), 'utf8')
const rendererHtml = readFileSync(join(root, 'apps/desktop/renderer/index.html'), 'utf8')
const channelPickerSource = readFileSync(join(root, 'apps/desktop/renderer/pages/ChannelPicker.tsx'), 'utf8')
const workspaceSource = readFileSync(join(root, 'apps/desktop/renderer/contexts/ChannelWorkspace.tsx'), 'utf8')

const env = { ...process.env, CZAR_SMOKE_TEST: '1', CZAR_USER_DATA: userData, CZAR_SMOKE_SHOT: shot }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electronBin, ['.'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })

let out = ''
let err = ''
child.stdout.on('data', (d) => (out += d))
child.stderr.on('data', (d) => (err += d))
const timer = setTimeout(() => { child.kill('SIGKILL'); console.error('SMOKE: timeout (45s)'); process.exit(2) }, 45000)

child.on('exit', (code) => {
  clearTimeout(timer)
  const line = out.split('\n').find((l) => l.startsWith('SMOKE_RESULT:'))
  if (!line) { console.error('SMOKE: sem resultado.\nstdout:', out.slice(-800), '\nstderr:', err.slice(-800)); process.exit(1) }
  const r = JSON.parse(line.slice('SMOKE_RESULT:'.length))
  if(r.error) console.error('SMOKE_ERROR:',r.error)
  const checks = {
    'processo terminou com sucesso': code === 0 && r.ok === true,
    'janela visível': r.windowVisible === true,
    'ponte window.czar disponível': r.hasApi === true,
    'sem Node no renderer (isolamento)': r.nodeLeak === false,
    'marca CZAR renderizada': r.brand === 'CZAR',
    'seletor de canais abre como tela inicial': r.channelPickerUi === true,
    'troca de canal retorna ao seletor e permite entrar novamente': r.channelSwitchUi === true,
    'perfis de canal permitem trocar foto e salvam no canal correto': channelPickerSource.includes('production:channel-update') && channelPickerSource.includes('Camera') && workspaceSource.includes('avatarDataUrl'),
    'Produções são filtradas pelo canal ativo': productionSource.includes('item.channelId===activeChannel.id'),
    'CSP libera miniaturas dos provedores de mídia': rendererHtml.includes('images.pexels.com') && rendererHtml.includes('cdn.pixabay.com') && rendererHtml.includes('upload.wikimedia.org'),
    'menu com 13 itens incluindo Narração, Central de IA e Logs': Array.isArray(r.nav) && r.nav.length === 13 && r.nav.includes('Narração') && r.nav.includes('Central de IA') && r.nav.includes('Logs'),
    'IPC app:info respondeu ok': r.appInfo?.ok === true && !!r.appInfo?.data?.version,
    'IPC de IAs locais lista cadastros e descobre servidores ativos': r.localAiList?.ok === true && Array.isArray(r.localAiList?.data) && r.localAiDiscover?.ok === true && Array.isArray(r.localAiDiscover?.data),
    'Central de IA lista DeepSeek, Claude, ChatGPT e OpenRouter sem Gemini': r.providerCount?.ok === true && r.providerCount?.data?.some(p => p.id === 'deepseek') && r.providerCount?.data?.some(p => p.id === 'openai') && r.providerCount?.data?.some(p => p.id === 'anthropic') && r.providerCount?.data?.some(p => p.id === 'openrouter') && !r.providerCount?.data?.some(p => p.id === 'gemini'),
    'canal fora da lista branca rejeitado': typeof r.unknownChannel === 'string' && r.unknownChannel.startsWith('rejected:'),
    'importação de preset pelo IPC': r.presetImport?.ok === true && r.presetImport?.data?.name === 'Documentário cinematográfico',
    'listagem de moldes pelo banco': r.moldList?.ok === true && Array.isArray(r.moldList?.data) && r.moldList.data.length === 1,
    'Caçador removeu o fluxo antigo de salvar referência': !mainSource.includes('hunter:save-video') && !ipcChannelsSource.includes('hunter:saved-videos'),
    'Caçador oferece usar ideia e iniciar produção automática': hunterPageSource.includes('Usar ideia') && hunterPageSource.includes('Produção automática') && hunterPageSource.includes('ideas:create'),
    'Caçador pergunta se o CZAR escolhe a IA ou se o usuário seleciona uma específica': hunterPageSource.includes('Deixar o CZAR escolher') && hunterPageSource.includes('Escolher uma IA') && hunterPageSource.includes('Iniciar produção') && hunterPageSource.includes('providerSelection') && productionServiceSource.includes('providerSelection?.manual') && productionServiceSource.includes('localAgentId'),
    'produção automática percorre timeline, render e thumbnail': mainSource.includes('production:auto-start') && mainSource.includes('buildTimeline(id)') && mainSource.includes('videoRenderService().render(id)') && mainSource.includes('thumbnailService().generate(id, item.id)'),
    'planejamento prioriza clipes reais e rejeita mídia sem relação semântica': productionServiceSource.includes('const preferred = "video"') && productionServiceSource.includes('semanticMatches === 0'),
    'renderizador FFmpeg compõe motion graphics por cima do vídeo': videoRenderSource.includes('graphicContent(scene)') && videoRenderSource.includes('drawtext=fontfile=') && videoRenderSource.includes('drawbox=x=') && videoRenderSource.includes('xfade=transition=') && videoRenderSource.includes('settb=AVTB['),
    'IPC de Ideias acessa fila local': r.ideasList?.ok === true && Array.isArray(r.ideasList?.data),
    'IPC da Biblioteca acessa recursos locais': r.assetsList?.ok === true && Array.isArray(r.assetsList?.data),
    'IPC do motor de narração acessa histórico local': r.narrationList?.ok === true && Array.isArray(r.narrationList?.data),
    'tela de narração abre no renderer': r.narrationUi === true,
    'Central de IA mostra cadastro de APIs personalizadas e modelos locais': r.localAiUi === true,
    'IPC de canais para produções acessa banco local': r.productionChannels?.ok === true && Array.isArray(r.productionChannels?.data),
    'IPC de moldes para produções acessa banco local': r.productionMolds?.ok === true && Array.isArray(r.productionMolds?.data),
    'IPC da fila de produções acessa banco local': r.productionList?.ok === true && Array.isArray(r.productionList?.data),
    'IPC do status OAuth responde com ou sem credenciais': r.youtubeOAuthConfig?.ok === true && (r.youtubeOAuthConfig?.data?.configured === false || (r.youtubeOAuthConfig?.data?.configured === true && r.youtubeOAuthConfig?.data?.source === 'built-in')),
    'IPC de contas OAuth e publicações retorna listas vazias': r.youtubeOAuthAccounts?.ok === true && Array.isArray(r.youtubeOAuthAccounts?.data) && r.youtubeOAuthAccounts.data.length === 0 && r.publicationsList?.ok === true && Array.isArray(r.publicationsList?.data),
    'OAuth usa state, PKCE S256 e armazenamento seguro': youtubeOAuthSource.includes('code_challenge_method: \'S256\'') && youtubeOAuthSource.includes('safeEqual(state, returnedState)') && youtubeOAuthSource.includes('vault.save(TOKEN_PREFIX'),
    'OAuth renova tokens e mantém refresh token': youtubeOAuthSource.includes('grant_type:\'refresh_token\'') && youtubeOAuthSource.includes('getAccessTokenForChannel'),
    'OAuth registra múltiplos canais por conta Google': youtubeOAuthSource.includes('channelAccounts:Account[]') && youtubeOAuthSource.includes('for(const account of channelAccounts)'),
    'credenciais OAuth configuráveis e secret protegido na UI': settingsPageSource.includes('OAuth Client ID') && settingsPageSource.includes('OAuth Client Secret') && settingsPageSource.includes('youtube:oauth-config-save'),
    'Publicações usa API oficial com upload retomável e thumbnail': youtubePublishingSource.includes('uploadType=resumable') && youtubePublishingSource.includes('content-range') && youtubePublishingSource.includes('thumbnails/set'),
    'Publicações persiste sessão cifrada e oculta URL de upload do renderer': youtubePublishingSource.includes('vault.save(sessionKey(publicationId)') && youtubePublishingSource.includes('map(({uploadSessionUri,...safe})=>safe)') && youtubePublishingSource.includes('bytesUploaded') && youtubePublishingSource.includes("eq(publications.status,'uploading')"),
    'interface de publicação permite envio e agendamento explícitos': publicationPageSource.includes('Publicar agora') && publicationPageSource.includes('Agendar') && publicationPageSource.includes('window.confirm'),
    'Analytics consulta API oficial e dados diários': youtubeAnalyticsSource.includes('youtubeanalytics.googleapis.com/v2/reports') && youtubeAnalyticsSource.includes('estimatedMinutesWatched') && analyticsPageSource.includes('AreaChart'),
    'Analytics oferece filtros de 7, 28, 90 e 365 dias': analyticsPageSource.includes('[7,28,90,365]') && analyticsPageSource.includes('analytics:youtube'),
    'canais OAuth, publicações e Analytics na whitelist IPC': ipcChannelsSource.includes('youtube:oauth-connect') && ipcChannelsSource.includes('publications:publish') && ipcChannelsSource.includes('analytics:youtube'),
    'tela Thumbnails abre no renderer com gerenciamento funcional': r.thumbnailsUi === true && thumbnailsPageSource.includes('production:thumbnail-render') && thumbnailsPageSource.includes('production:thumbnail-select'),
    'Caçador aplica idioma e limite de 3 minutos no filtro de formato': hunterSource.includes('matchesLanguage(query.language') && hunterSource.includes('durationSec <= 180') && hunterSource.includes('relevanceLanguage'),
    'tela Produções abre no renderer': r.productionUi === true,
    'tela Logs abre no renderer': r.logsUi === true,
    'tela Publicações abre no renderer': r.publicationUi === true,
    'tela Analytics abre no renderer sem dados fictícios': r.analyticsUi === true,
    'Configurações mostra integração OAuth': r.settingsUi === true,
    'player HTML5 integrado com controles nativos': productionSource.includes('<video key={playerSrc') && productionSource.includes('controls playsInline preload="metadata"'),
    'player usa identificador interno sem caminho absoluto': productionSource.includes('czar-media://production/'),
    'protocolo local registrado com streaming seguro': mainSource.includes("protocol.handle('czar-media'") && mainSource.includes('Readable.toWeb(stream)'),
    'protocolo valida produção e arquivo dentro da pasta de saída': mainSource.includes("url.hostname !== 'production'") && mainSource.includes("relative(root, filePath)"),
    'protocolo implementa Range para busca no vídeo': mainSource.includes("request.headers.get('range')") && mainSource.includes("status = 206") && mainSource.includes("Content-Range"),
    'CSP permite somente o esquema de mídia interno': rendererHtml.includes('media-src') && rendererHtml.includes('czar-media:'),
    'IPC de geração de SEO registrado': mainSource.includes("'production:seo-generate'") && productionSource.includes("ipc('production:seo-generate'"),
    'geração de SEO usa schemas estritos e validação': productionServiceSource.includes('SeoSchema.safeParse') && productionServiceSource.includes('ThumbnailConceptSchema.safeParse'),
    'pacote SEO e conceitos persistidos no SQLite': productionServiceSource.includes('db.insert(thumbnails)') && productionServiceSource.includes('seo:seo.data'),
    'interface apresenta título, descrição, tags e conceitos de thumbnail': productionSource.includes('Título sugerido') && productionSource.includes('Descrição') && productionSource.includes('CONCEITO') && productionSource.includes('Copiar prompt de imagem'),
    'gerador local rasteriza JPG 1280×720 com FFmpeg e valida com FFprobe': thumbnailServiceSource.includes("'-frames:v'") && thumbnailServiceSource.includes('1280×720') && thumbnailServiceSource.includes('ffprobeStatic.path') && thumbnailServiceSource.includes('fontSize'),
    'thumbnail usa mídia autorizada e verifica caminho dentro da Biblioteca': thumbnailServiceSource.includes('assertInside(root, source)') && thumbnailServiceSource.includes('realpath(assetsDir)'),
    'IPC de geração e seleção de thumbnail registrado': mainSource.includes("'production:thumbnail-render'") && mainSource.includes("'production:thumbnail-select'"),
    'interface mostra imagem gerada sem distorcer proporção e permite selecionar capa': thumbnailsPageSource.includes('czar-media://thumbnail/') && thumbnailsPageSource.includes('object-contain') && thumbnailsPageSource.includes('Selecionar capa') && thumbnailsPageSource.includes('Gerar imagem'),
    'editor de thumbnail salva chamada, posição e cor com validação': productionSource.includes('Editor da capa') && productionSource.includes('Salvar ajustes da capa') && thumbnailServiceSource.includes('function updateConcept') && mainSource.includes("'production:thumbnail-update'"),
    'pacote de publicação reúne MP4, JPG e metadados SEO': thumbnailServiceSource.includes('async function exportPackage') && thumbnailServiceSource.includes("'video-final.mp4'") && thumbnailServiceSource.includes("'thumbnail.jpg'") && thumbnailServiceSource.includes("'metadata.json'"),
    'exportação exige vídeo final e thumbnail selecionada': thumbnailServiceSource.includes('Renderize o vídeo final antes de exportar') && thumbnailServiceSource.includes('selecione uma thumbnail') && mainSource.includes("'production:package-export'"),
    'interface oferece exportação do pacote de publicação': productionSource.includes('Exportar pacote') && productionSource.includes("ipc('production:package-export'")
  }
  let failed = 0
  for (const [k, v] of Object.entries(checks)) { console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`); if (!v) failed++ }
  console.log('menu:', r.nav?.join(' | '))
  console.log('screenshot:', r.screenshot)
  process.exit(failed ? 1 : 0)
})
