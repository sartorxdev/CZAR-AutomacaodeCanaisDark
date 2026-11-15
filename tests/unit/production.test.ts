// @ts-nocheck
import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import ffmpegStatic from 'ffmpeg-static'
import { eq } from 'drizzle-orm'
import { openDatabase, channels, assets, sceneAssets, productions, productionSteps, thumbnails } from '@czar/database'
import { BUILTIN_PRESETS } from '@czar/shared'
import { createMoldService } from '@czar/mold-engine'
import { createProductionService, filterOpenRouterFreeModels, getVisualProviderFallbackOrder, parseJson } from '../../apps/desktop/electron/main/services/production'

describe('Rotação de modelos gratuitos do OpenRouter',()=>{
 it('aceita somente modelos com sufixo :free e prioriza o modelo gratuito escolhido',()=>{
  const models=[{id:'vendor/model-a:free'},{id:'vendor/model-paid'},{id:'vendor/model-b:free'},{id:'openrouter/free'}]
  expect(filterOpenRouterFreeModels(models,'vendor/model-b:free')).toEqual(['vendor/model-b:free','vendor/model-a:free'])
 })
 it('não inclui modelos pagos nem o roteador genérico como fallback',()=>{
  expect(filterOpenRouterFreeModels([{id:'vendor/paid'},{id:'openrouter/free'}])).toEqual([])
 })
})

describe('Fallback automático de provedores visuais',()=>{
 it('mantém a IA ativa primeiro e inclui outras IAs configuradas quando uma falha',()=>{
  const keys={openrouter:'router-key',anthropic:'claude-key',deepseek:'deepseek-key',openai:'openai-key'}
  expect(getVisualProviderFallbackOrder(true,'openrouter',keys)).toEqual(['openrouter'])
  expect(getVisualProviderFallbackOrder(true,'anthropic',keys,['openrouter'])).toEqual(['anthropic','deepseek','openai'])
 })
 it('não tenta provedores sem chave nem repete provedores que falharam',()=>{
  expect(getVisualProviderFallbackOrder(true,'openrouter',{openrouter:'router-key',openai:'openai-key'},['openrouter'])).toEqual([])
 })
 it('preserva a ordem de fallback manual já existente',()=>{
  expect(getVisualProviderFallbackOrder(false,'deepseek',{openrouter:'router-key',deepseek:'deepseek-key',openai:'openai-key'})).toEqual(['deepseek','openai','openrouter'])
 })
 it('quando a IA local é escolhida, não troca silenciosamente para APIs pagas',()=>{
  const keys={localAgents:[{enabled:true,id:'local-1'}],openai:'openai-key',openrouter:'router-key'}
  expect(getVisualProviderFallbackOrder(false,'local',keys)).toEqual(['local'])
  expect(getVisualProviderFallbackOrder(true,'local',keys)).toEqual(['local'])
  expect(getVisualProviderFallbackOrder(true,'local',{...keys,localAgents:[]})).toEqual([])
 })
})

describe('Orquestrador persistente de produções',()=>{
 let handle:ReturnType<typeof openDatabase>|null=null
 let fixtureDir:string|null=null
 afterEach(()=>{handle?.close();handle=null;if(fixtureDir)rmSync(fixtureDir,{recursive:true,force:true});fixtureDir=null;vi.restoreAllMocks()})
 function setup(credentials:Record<string,any>={openai:'test-openai-key',anthropic:'test-anthropic-key'}){
  handle=openDatabase(':memory:',join(process.cwd(),'packages/database/drizzle'))
  const molds=createMoldService(handle.db,async()=>{throw new Error('Não deve chamar Claude para criar molde.')})
  let audioNo=0,mediaNo=0
  const searchMedia=async(input:{query:string;provider:'all'|'pexels'|'pixabay'|'wikimedia';kind:'image'|'video'|'all';orientation?:'landscape'|'portrait'|'square';page?:number;perPage?:number})=>[{provider:'pexels' as const,providerAssetId:'test-'+mediaNo+'-'+input.kind+'-'+encodeURIComponent(input.query),kind:(input.kind==='all'?'image':input.kind) as 'image'|'video',title:'Mídia de teste',previewUrl:'https://images.pexels.com/test.jpg',downloadUrl:'https://images.pexels.com/test.jpg',sourceUrl:'https://www.pexels.com/photo/test',author:'Autor de teste',authorUrl:null,license:'Pexels License',licenseUrl:'https://www.pexels.com/license/',attribution:'Photo by Test on Pexels',attributionRequired:false,width:1920,height:1080,durationSec:input.kind==='video'?12:null,mime:input.kind==='video'?'video/mp4':'image/jpeg',tags:[input.query]}]
  const downloadMedia=async(item:any)=>{
   mediaNo++
   const [asset]=handle!.db.insert(assets).values({kind:item.kind,path:'/tmp/media-'+mediaNo+(item.kind==='video'?'.mp4':'.jpg'),sha256:String(100+mediaNo).padStart(64,'0'),mime:item.mime,sizeBytes:1024,width:item.width,height:item.height,durationSec:item.durationSec,provider:item.provider,providerAssetId:item.providerAssetId,sourceUrl:item.sourceUrl,author:item.author,license:item.license,licenseUrl:item.licenseUrl,attribution:item.attribution,attributionRequired:item.attributionRequired,tags:item.tags}).returning().all()
   return {asset,duplicate:false}
  }
  const service=createProductionService(handle.db,async()=>credentials,async()=>{
   audioNo++
   const [asset]=handle!.db.insert(assets).values({kind:'narration',path:'/tmp/test-'+audioNo+'.mp3',sha256:String(audioNo).padStart(64,'0'),mime:'audio/mpeg',sizeBytes:128,provider:'test',tags:['test']}).returning().all()
   return {asset}
  },searchMedia,downloadMedia,async()=>[{voiceId:'voice-test-123',name:'Voz de teste',category:'premade',labels:{language:'pt-BR'},description:'Voz narrativa',eligible:true}])
  return {db:handle.db,molds,service}
 }
 it('salva foto de perfil por canal e rejeita conteúdo que não seja imagem',async()=>{
  const {service}=setup()
  const channel=service.createChannel({name:'Canal com foto'})
  const avatar='data:image/jpeg;base64,aW1hZ2U='
  const updated=service.updateChannel({id:channel.id,avatarDataUrl:avatar})
  expect(updated.productionSettings).toMatchObject({avatarDataUrl:avatar})
  expect(()=>service.updateChannel({id:channel.id,avatarDataUrl:'data:text/html;base64,PHNjcmlwdD4='})).toThrow('Imagem de perfil inválida.')
 })
 it('cria canal e produção com todas as etapas persistidas',async()=>{
  const {db,molds,service}=setup()
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal de teste',niche:'História'})
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'A história das cidades medievais',targetMinutes:0.5,provider:'openai'})
  expect(created.state).toBe('PENDING')
  expect(created.channelName).toBe('Canal de teste')
  expect(created.steps).toHaveLength(11)
  expect(created.steps.find(s=>s.step==='research')?.status).toBe('done')
  expect(created.steps.find(s=>s.step==='script')?.status).toBe('pending')
  expect(db.select().from(channels).all()).toHaveLength(1)
 })
 it('persiste a IA escolhida manualmente para a produção automática',async()=>{
  const {molds,service}=setup({localAgents:[{id:'11111111-1111-4111-8111-111111111111',name:'Qwen local',engine:'Ollama',baseUrl:'http://127.0.0.1:11434/v1',modelId:'qwen3:8b',modelName:'Qwen 3 8B',enabled:true}]})
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal IA selecionada'})
  const selection={provider:'local',label:'Qwen local',model:'qwen3:8b',tested:[],manual:true,localAgentId:'11111111-1111-4111-8111-111111111111'}
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'Um tema para testar a seleção manual',provider:'local',providerModel:'qwen3:8b',providerSelection:selection,autoMode:true})
  expect(created.steps.find(step=>step.step==='research')?.output).toMatchObject({provider:'local',providerModel:'qwen3:8b',providerSelection:selection,autoMode:true})
 })
 it('gera o roteiro usando um agente local ativo sem chamar APIs externas',async()=>{
  const localAgents=[{id:'local-1',name:'Qwen local',engine:'Ollama',baseUrl:'http://127.0.0.1:11434/v1',modelId:'qwen3:8b',modelName:'qwen3:8b',enabled:true},{id:'local-2',name:'Llama local',engine:'Ollama',baseUrl:'http://127.0.0.1:11434/v1',modelId:'llama3.1:8b',modelName:'llama3.1:8b',enabled:true}]
  const {molds,service}=setup({localAgents})
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal IA local'})
  const script={title:'História local',hook:'Uma história curta começa com uma pergunta importante sobre o passado.',sections:[{heading:'Contexto',text:'As cidades cresceram ao longo dos séculos porque pessoas precisavam de proteção, comércio, água e espaços para viver em comunidade.'}],outro:'Esse processo transformou a organização das sociedades e deixou marcas que ainda podemos observar hoje.'}
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(new Response('{}',{status:503})).mockResolvedValueOnce(new Response(JSON.stringify({model:'llama3.1:8b',choices:[{message:{content:JSON.stringify(script)},finish_reason:'stop'}],usage:{prompt_tokens:30,completion_tokens:60}}),{status:200,headers:{'content-type':'application/json'}}))
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'História das cidades',targetMinutes:0.25,provider:'local'})
  await service.start(created.id)
  for(let i=0;i<200&&!['READY_FOR_REVIEW','FAILED'].includes(service.get(created.id).state);i++)await new Promise(resolve=>setTimeout(resolve,10))
  const finished=service.get(created.id)
  expect(finished.state).toBe('READY_FOR_REVIEW')
  expect(finished.script?.title).toBe('História local')
  expect(String(fetchMock.mock.calls[0][0])).toBe('http://127.0.0.1:11434/v1/chat/completions')
  expect(finished.steps.find(step=>step.step==='script')?.output).toMatchObject({model:'Llama local · llama3.1:8b'})
  expect(fetchMock).toHaveBeenCalledTimes(2)
 })
 it('testa provedores antes do modo automático e fixa o primeiro provedor funcional',async()=>{
  const {molds,service}=setup({openai:'test-openai-key'})
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal seleção automática'})
  const response=(value:unknown)=>new Response(JSON.stringify({model:'gpt-4.1',choices:[{message:{content:JSON.stringify(value)}}],usage:{prompt_tokens:5,completion_tokens:5}}),{status:200,headers:{'content-type':'application/json'}})
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(response({ok:true})).mockImplementationOnce((_url,init)=>new Promise((_resolve,reject)=>{
   init?.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  }))
  const created=service.create({channelId:channel.id,moldId:mold.id,topic:'Teste de seleção automática',targetMinutes:0.5,provider:'deepseek',autoMode:true})
  await service.start(created.id)
  const selected=service.get(created.id).steps.find(step=>step.step==='research')?.output as any
  expect(selected.provider).toBe('openai')
  expect(selected.providerSelection).toMatchObject({provider:'openai',label:'ChatGPT · OpenAI'})
  expect(selected.providerSelection.tested).toEqual([{provider:'openai',ok:true,model:'gpt-4.1',message:'Teste de geração aprovado.'}])
  for(let i=0;i<30&&fetchMock.mock.calls.length<2;i++)await new Promise(resolve=>setTimeout(resolve,5))
  expect(fetchMock.mock.calls.length).toBe(2)
  service.cancel(created.id)
 })
 it('usa OpenRouter com modelo configurado na verificação automática e persiste a escolha',async()=>{
  const {molds,service}=setup({openrouter:'test-openrouter-key'})
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal OpenRouter'})
  const model='deepseek/deepseek-chat-v3-0324:free'
  const modelsResponse=new Response(JSON.stringify({data:[{id:model},{id:'vendor/paid-model'}]}),{status:200,headers:{'content-type':'application/json'}})
  const probe=new Response(JSON.stringify({model,choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}],usage:{prompt_tokens:4,completion_tokens:3}}),{status:200,headers:{'content-type':'application/json'}})
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(modelsResponse).mockResolvedValueOnce(probe).mockImplementationOnce((_url,init)=>new Promise((_resolve,reject)=>{
   init?.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  }))
  const created=service.create({channelId:channel.id,moldId:mold.id,topic:'Teste OpenRouter',targetMinutes:0.5,provider:'openrouter',providerModel:model,autoMode:true})
  await service.start(created.id)
  const selected=service.get(created.id).steps.find(step=>step.step==='research')?.output as any
  expect(selected.provider).toBe('openrouter')
  expect(selected.providerModel).toBe(model)
  expect(selected.providerSelection).toMatchObject({provider:'openrouter',label:'OpenRouter',model})
  expect(String(fetchMock.mock.calls[0][0])).toContain('https://openrouter.ai/api/v1/models')
  expect(String(fetchMock.mock.calls[1][0])).toBe('https://openrouter.ai/api/v1/chat/completions')
  expect((fetchMock.mock.calls[1][1]?.headers as Record<string,string>).Authorization).toBe('Bearer test-openrouter-key')
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).models).toEqual([model])
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).max_tokens).toBe(768)
  service.cancel(created.id)
 })
 it('usa uma API personalizada OpenAI-compatible e o modelo escolhido para gerar roteiro',async()=>{
  const apiId='11111111-2222-4333-8444-555555555555'
  const customProviders=[{id:apiId,name:'Gateway de teste',baseUrl:'https://gateway.example/v1',apiFormat:'openai',defaultModel:'vendor/model-selected',models:[{id:'vendor/model-selected',name:'vendor/model-selected',selected:true}],apiKey:'test-custom-api-key'}]
  const {molds,service}=setup({customProviders})
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal API customizada'})
  const script={title:'Roteiro via API customizada',hook:'Uma abertura original e objetiva para este tema.',sections:[{heading:'Contexto',text:'Este é um texto de teste suficientemente claro para validar a resposta estruturada do provedor personalizado.'}],outro:'Encerramento de teste.'}
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(new Response(JSON.stringify({model:'vendor/model-selected',choices:[{message:{content:JSON.stringify(script)},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:34}}),{status:200,headers:{'content-type':'application/json'}}))
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'Teste com API personalizada',targetMinutes:0.25,provider:'custom_'+apiId,providerModel:'vendor/model-selected'})
  await service.start(created.id)
  for(let i=0;i<200&&!['READY_FOR_REVIEW','FAILED'].includes(service.get(created.id).state);i++)await new Promise(resolve=>setTimeout(resolve,10))
  const finished=service.get(created.id)
  expect(finished.state).toBe('READY_FOR_REVIEW')
  expect(finished.script?.title).toBe(script.title)
  expect(String(fetchMock.mock.calls[0][0])).toBe('https://gateway.example/v1/chat/completions')
  expect((fetchMock.mock.calls[0][1]?.headers as Record<string,string>).Authorization).toBe('Bearer test-custom-api-key')
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).model).toBe('vendor/model-selected')
 })

 it('usa API REST proprietária com corpo e caminho de resposta configurados para gerar roteiro',async()=>{
  const apiId='22222222-3333-4444-8555-666666666666'
  const customProviders=[{id:apiId,name:'API REST proprietária',apiFormat:'custom',baseUrl:'https://vendor.example',requestUrl:'https://vendor.example/v2/generate',requestMethod:'POST',headersTemplate:'{"Content-Type":"application/json","X-API-Key":"{{apiKey}}"}',bodyTemplate:'{"engine":"{{model}}","instructions":"{{system}}","prompt":"{{user}}","limit":{{maxOutputTokens}}}',responsePath:'result.generated',defaultModel:'engine-alpha',models:[{id:'engine-alpha',name:'engine-alpha',selected:true}],apiKey:'test-custom-api-key'}]
  const {molds,service}=setup({customProviders})
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal API REST proprietária'})
  const script={title:'Roteiro API REST',hook:'Uma abertura objetiva que apresenta o tema e prende a atenção.',sections:[{heading:'Contexto',text:'Este texto demonstra que o serviço HTTP proprietário pode devolver o roteiro estruturado no caminho JSON configurado pelo usuário.'}],outro:'Encerramento breve para concluir o assunto.'}
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(new Response(JSON.stringify({model:'engine-alpha',result:{generated:JSON.stringify(script)},usage:{input_tokens:15,output_tokens:30}}),{status:200,headers:{'content-type':'application/json'}}))
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'Teste de API REST proprietária',targetMinutes:0.25,provider:'custom_'+apiId,providerModel:'engine-alpha'})
  await service.start(created.id)
  for(let i=0;i<200&&!['READY_FOR_REVIEW','FAILED'].includes(service.get(created.id).state);i++)await new Promise(resolve=>setTimeout(resolve,10))
  const finished=service.get(created.id)
  expect(finished.state).toBe('READY_FOR_REVIEW')
  expect(finished.script?.title).toBe(script.title)
  expect(String(fetchMock.mock.calls[0][0])).toBe('https://vendor.example/v2/generate')
  expect((fetchMock.mock.calls[0][1]?.headers as Record<string,string>)['X-API-Key']).toBe('test-custom-api-key')
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({engine:'engine-alpha',limit:12000})
 })
 it('gera roteiro estruturado em segundo plano, registra uso e aguarda aprovação',async()=>{
  const {db,molds,service}=setup()
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal IA'})
  const script={title:'Cidades medievais',hook:'Como as cidades medievais se protegiam e organizavam a vida de milhares de habitantes?',sections:[{heading:'Muralhas',text:'As muralhas protegiam os centros urbanos contra invasões. Torres altas permitiam observar estradas, campos e a aproximação de viajantes.'}],outro:'Esse foi o panorama histórico das cidades.',estimatedWords:420}
  const scenePlan={scenes:[{index:0,narration:'As muralhas cercavam o centro urbano.',approxDurationSec:120,onScreenText:'Muralhas medievais',mood:'Histórico'},{index:1,narration:'As torres permitiam observar a aproximação de visitantes.',approxDurationSec:95,mood:'Tenso'}]}
  const visualScene = (visualIntent:string) => ({
   visualIntent, mediaKind:'image', queriesPt:['cidade medieval muralhas'], queriesEn:['medieval walled city'],
   motion:'zoom_in', transitionIn:'cut'
  })
  const visualPlan={visualPlan:{scenes:[
   visualScene('Vista ampla das cidades medievais cercadas por muralhas'),
   visualScene('Torres de vigilância sobre as muralhas'),
   visualScene('Panorama histórico das cidades medievais')
  ]}}
  const response=(value:unknown)=>new Response(JSON.stringify({model:'gpt-4.1',choices:[{message:{content:JSON.stringify(value)}}],usage:{prompt_tokens:100,completion_tokens:200}}),{status:200,headers:{'content-type':'application/json'}})
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(response(script)).mockResolvedValueOnce(response(visualPlan))
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'A história das cidades medievais',targetMinutes:0.5,provider:'openai'})
  service.start(created.id)
  let detail=service.get(created.id)
  for(let i=0;i<30&&detail.state!=='READY_FOR_REVIEW'&&detail.state!=='FAILED';i++){
   await new Promise(resolve=>setTimeout(resolve,10))
   detail=service.get(created.id)
  }
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(detail.state).toBe('READY_FOR_REVIEW')
  expect(detail.script?.title).toBe(script.title)
  expect(detail.steps.find(s=>s.step==='script')?.status).toBe('done')
  expect(detail.logs.some(log=>log.message.includes('Aguardando aprovação'))).toBe(true)
  expect(db.select().from((await import('@czar/database')).apiUsage).all()).toHaveLength(1)
  const approved=service.approveScript(created.id)
  expect(approved.state).toBe('APPROVED')
  expect(approved.approvedAt).toBeTruthy()
  detail=service.get(created.id)
  for(let i=0;i<50&&detail.state!=='READY_FOR_ASSETS'&&detail.state!=='FAILED';i++){await new Promise(resolve=>setTimeout(resolve,10));detail=service.get(created.id)}
  expect(detail.state).toBe('READY_FOR_ASSETS')
  expect(db.select().from(sceneAssets).all()).toHaveLength(6)
  expect(db.select().from(sceneAssets).all().filter(row=>row.role==='visual')).toHaveLength(3)
  expect(detail.visualAssets).toHaveLength(3)
  expect(detail.visualAssets.every(asset=>asset.license==='Pexels License')).toBe(true)
  expect(detail.steps.find(s=>s.step==='audio')?.status).toBe('done')
  expect(detail.steps.find(s=>s.step==='assets')?.status).toBe('done')
  const [alternate]=db.insert(assets).values({kind:'image',path:'/tmp/manual-alternative.jpg',sha256:'f'.repeat(64),mime:'image/jpeg',sizeBytes:256,provider:'local',author:'Importado pelo usuário',license:'Licença não verificada',attributionRequired:true}).returning().all()
  service.assignVisualAsset({productionId:created.id,sceneIndex:0,assetId:alternate.id,query:'alternativa manual'})
  const reassigned=db.select().from(sceneAssets).all().find(row=>row.productionId===created.id&&row.sceneIndex===0&&row.role==='visual')
  expect(reassigned?.assetId).toBe(alternate.id)
  expect(reassigned?.manual).toBe(true)
  fixtureDir=mkdtempSync(join(tmpdir(),'czar-timeline-'))
  const audioPath=join(fixtureDir,'voice.mp3'),imagePath=join(fixtureDir,'scene.png')
  if(!ffmpegStatic)throw new Error('FFmpeg de teste indisponível.')
  execFileSync(ffmpegStatic,['-hide_banner','-loglevel','error','-f','lavfi','-i','anullsrc=channel_layout=mono:sample_rate=44100','-t','1.25','-q:a','9','-acodec','libmp3lame','-y',audioPath])
  execFileSync(ffmpegStatic,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=black:s=1920x1080','-frames:v','1','-y',imagePath])
  for(const row of db.select().from(sceneAssets).all())db.update(assets).set(row.role==='narration'?{path:audioPath}:{path:imagePath,kind:'image',mime:'image/png',durationSec:null}).where(eq(assets.id,row.assetId)).run()
  const timelineResult=await service.buildTimeline(created.id)
  expect(timelineResult.state).toBe('EDITING')
  expect(timelineResult.timeline?.scenes).toHaveLength(3)
  expect(timelineResult.timeline?.captions.fontSize).toBeLessThanOrEqual(44)
  expect(timelineResult.timeline?.captions.wordsPerLine).toBeLessThanOrEqual(4)
  expect(timelineResult.timeline?.fps).toBe(30)
  expect(timelineResult.timeline?.width).toBe(1920)
  expect(timelineResult.timeline?.durationSec).toBeCloseTo(3.84,1)
  expect(timelineResult.timeline?.scenes[1].startSec).toBeCloseTo(1.28,1)
  expect(timelineResult.timeline?.scenes[0].captionWords.length).toBeGreaterThan(0)
  expect(timelineResult.steps.find(s=>s.step==='timeline')?.status).toBe('done')
  const [secondVisual]=db.insert(assets).values({kind:'image',path:imagePath,sha256:'e'.repeat(64),mime:'image/jpeg',sizeBytes:256,provider:'local',author:'Segundo visual',license:'Licença não verificada'}).returning().all()
  service.assignVisualAsset({productionId:created.id,sceneIndex:0,assetId:secondVisual.id,query:'segundo visual',mode:'append'})
  const multiTimeline=await service.buildTimeline(created.id)
  expect(multiTimeline.timeline?.scenes[0].visuals).toHaveLength(2)
  const beforeDurations=multiTimeline.timeline!.scenes[0].visuals.map(item=>item.durationSec)
  const expectedFirstDuration=Math.min(beforeDurations[0]+0.5,multiTimeline.timeline!.scenes[0].durationSec-0.5)
  const actualDelta=expectedFirstDuration-beforeDurations[0]
  const adjusted=service.adjustVisualDuration({productionId:created.id,sceneIndex:0,visualIndex:0,deltaSec:0.5})
  const adjustedVisuals=adjusted.timeline!.scenes[0].visuals
  expect(adjustedVisuals[0].durationSec).toBeCloseTo(expectedFirstDuration,2)
  expect(adjustedVisuals[1].durationSec).toBeCloseTo(beforeDurations[1]-actualDelta,2)
  expect(adjustedVisuals.reduce((sum,item)=>sum+item.durationSec,0)).toBeCloseTo(adjusted.timeline!.scenes[0].durationSec,2)
  expect(adjustedVisuals[1].startSec).toBeCloseTo(adjustedVisuals[0].startSec+adjustedVisuals[0].durationSec,2)
  expect(adjusted.state).toBe('EDITING')
  const revised=service.assignVisualAsset({productionId:created.id,sceneIndex:0,assetId:alternate.id,query:'ajuste final'})
  expect(revised.timeline).toBeNull()
  expect(revised.state).toBe('READY_FOR_ASSETS')
  expect(revised.steps.find(s=>s.step==='timeline')?.status).toBe('pending')
  expect(detail.scenePlan?.scenes).toHaveLength(3)
  expect(detail.scenePlan?.scenes.map(scene=>scene.approxDurationSec)).toHaveLength(3)
  expect(detail.visualPlan?.scenes).toHaveLength(3)
  expect(detail.visualPlan?.scenes[0].visualIntent).toContain('cidades')
  expect(detail.logs.some(log=>log.message.includes('lote 1/1'))).toBe(true)
  expect(detail.steps.find(s=>s.step==='scenes')?.status).toBe('done')
  expect(detail.steps.find(s=>s.step==='visual_plan')?.status).toBe('done')
  expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2)
  expect(db.select().from((await import('@czar/database')).apiUsage).all()).toHaveLength(2)
 })
 it('gera e persiste pacote SEO e três conceitos de thumbnail validados',async()=>{
  const {db,molds,service}=setup()
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal SEO',niche:'História'})
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'A história das cidades medievais',provider:'openai'})
  const script={title:'Cidades medievais',hook:'Como as cidades se protegiam?',sections:[{heading:'Muralhas',text:'As muralhas protegiam os centros urbanos.'}],outro:'Esse foi o panorama.',estimatedWords:420}
  db.update(productions).set({script}).where(eq(productions.id,created.id)).run()
  db.update(productionSteps).set({output:{provider:'openai'}}).where(eq(productionSteps.productionId,created.id)).run()
  const generated={seo:{title:'Como funcionavam as cidades medievais?',description:'Conheça como as cidades medievais eram organizadas, protegidas e como funcionavam suas muralhas.',tags:['história medieval','cidades medievais'],keywords:['idade média','muralhas'],hashtags:['#História','#IdadeMédia'],categoryId:'27',language:'pt-BR',suggestions:['Inclua fontes históricas na descrição.']},thumbnail:{concepts:[{headline:'CIDADES MEDIEVAIS',imagePrompt:'Vista cinematográfica de uma cidade medieval murada.',composition:'Muralha em primeiro plano e cidade ao fundo.',textPosition:'left',colors:['preto','dourado']},{headline:'VIDA NA IDADE MÉDIA',imagePrompt:'Rua medieval movimentada.',composition:'Rua em perspectiva com foco central.',textPosition:'right',colors:['marrom','âmbar']},{headline:'O SEGREDO DAS MURALHAS',imagePrompt:'Detalhe de muralha medieval.',composition:'Torre em destaque com espaço negativo.',textPosition:'bottom',colors:['cinza','vermelho']}]}}
  const response=new Response(JSON.stringify({model:'gpt-4.1',choices:[{message:{content:JSON.stringify(generated)}}],usage:{prompt_tokens:120,completion_tokens:240}}),{status:200,headers:{'content-type':'application/json'}})
  const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(response)
  const result=await service.generateSeoPackage(created.id)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(result.seo?.title).toBe(generated.seo.title)
  expect(result.seo?.tags).toHaveLength(2)
  expect(result.thumbnails).toHaveLength(3)
  expect(result.thumbnails.map((item:any)=>item.headline)).toEqual(generated.thumbnail.concepts.map(item=>item.headline))
  expect(result.steps.find((step:any)=>step.step==='seo')?.status).toBe('done')
  expect(db.select().from(thumbnails).where(eq(thumbnails.productionId,created.id)).all()).toHaveLength(3)
  expect(db.select().from((await import('@czar/database')).apiUsage).where(eq((await import('@czar/database')).apiUsage.productionId,created.id)).all()).toHaveLength(1)
 })
 it('registra falha de API sem perder a produção e permite tentar novamente',async()=>{
  const {molds,service}=setup()
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal teste'})
  vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('{}',{status:429}))
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'Tema de teste',provider:'openai'})
  service.start(created.id)
  let detail=service.get(created.id)
  for(let i=0;i<30&&detail.state!=='FAILED';i++){await new Promise(resolve=>setTimeout(resolve,10));detail=service.get(created.id)}
  expect(detail.state).toBe('FAILED')
  expect(detail.steps.find(s=>s.step==='script')?.status).toBe('failed')
  expect(detail.logs.some(log=>log.level==='error')).toBe(true)
 })

 it('permite excluir somente produções canceladas e preserva recursos compartilhados',async()=>{
  const {db,molds,service}=setup()
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal exclusão'})
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'Produção para excluir',provider:'openai'})
  await expect(service.delete(created.id)).rejects.toThrow(/Pause ou cancele a produção/)
  service.cancel(created.id)
  expect(await service.delete(created.id)).toMatchObject({removed:true})
  const count=(table:string)=>(handle!.sqlite.prepare('SELECT count(*) AS n FROM '+table).get() as {n:number}).n
  expect(count('productions')).toBe(0)
  expect(count('production_steps')).toBe(0)
  expect(count('production_logs')).toBe(0)
  expect(count('channels')).toBe(1)
  expect(count('molds')).toBe(1)
 })
 it('cancela uma chamada de IA em andamento sem transformar o job em falha',async()=>{
  const {molds,service}=setup()
  const mold=await molds.createFromPreset(BUILTIN_PRESETS[0].key)
  const channel=service.createChannel({name:'Canal cancelamento'})
  const fetchMock=vi.spyOn(globalThis,'fetch').mockImplementation((_url,init)=>new Promise((_resolve,reject)=>{
   init?.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  }))
  const created=service.create({channelId:channel.id,moldId:mold.id,voiceId:'voice-test-123',topic:'Tema cancelável',provider:'openai'})
  service.start(created.id)
  for(let i=0;i<30&&fetchMock.mock.calls.length===0;i++)await new Promise(resolve=>setTimeout(resolve,5))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const cancelled=service.cancel(created.id)
  expect(cancelled.state).toBe('CANCELLED')
  expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)
  await new Promise(resolve=>setTimeout(resolve,10))
  const final=service.get(created.id)
  expect(final.state).toBe('CANCELLED')
  expect(final.steps.find(s=>s.step==='script')?.status).toBe('skipped')
 })
})

describe('Parser robusto de respostas JSON das IAs',()=>{
 it('lê JSON puro e JSON cercado por Markdown',()=>{
  expect(parseJson('{"scenes":[]}')).toEqual({scenes:[]})
  expect(parseJson('\uFEFF\x60\x60\x60json\n{"scenes":[{"index":0}]}\n\x60\x60\x60')).toEqual({scenes:[{index:0}]})
 })
 it('extrai um objeto completo mesmo com texto introdutório e chaves dentro de strings',()=>{
  expect(parseJson('Resultado solicitado: {"note":"chave { e } dentro do texto","ok":true} fim.'))
   .toEqual({note:'chave { e } dentro do texto',ok:true})
 })
 it('identifica respostas truncadas e não tenta aceitar JSON parcial',()=>{
  expect(()=>parseJson('{"scenes":[{"index":0}')).toThrow(/truncada/i)
 })
 it('rejeita texto que não contém JSON',()=>{
  expect(()=>parseJson('Não consegui montar o plano visual.')).toThrow(/JSON válido/i)
 })
})
