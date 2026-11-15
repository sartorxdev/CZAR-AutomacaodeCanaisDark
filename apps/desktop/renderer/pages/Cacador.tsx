import { useEffect, useState } from 'react'
import { Activity, AlertCircle, ExternalLink, LoaderCircle, Search, Sparkles, WandSparkles, CheckCircle2, Trash2, X, Cpu, Cloud, Check } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import { useChannelWorkspace } from '../contexts/ChannelWorkspace'

type Video = { youtubeVideoId:string; youtubeChannelId:string; title:string; channelTitle:string; publishedAt:string|null; views:number; likes:number|null; comments:number|null; durationSec:number; isShort:boolean; channelAvgViews:number; performanceIndex:number; thumbnailUrl:string|null; query:string }
type Channel = {id:number;name:string;defaultMoldId:number|null;defaultVoiceId?:string|null;language:string;productionSettings?:Record<string,unknown>|null}
type Mold = {id:number;name:string}
type Voice = {voiceId:string;name:string}
type ProviderStatus = {id:string;label?:string;configured:boolean}
type LocalAgent = {id:string;name:string;engine:string;modelId:string;modelName:string;enabled:boolean}
type CustomApi = {id:string;name:string;apiFormat:string;credentialConfigured?:boolean;models:Array<{id:string;name:string;selected:boolean}>;defaultModel:string|null}
type AiOption = {provider:string;label:string;model:string;description:string;localAgentId?:string}
type HunterSavedState = {keyword:string;days:string;region:string;language:string;kind:'any'|'long'|'short';maxResults:string;minViews:string;videos:Video[];completed:Record<string,string>}
const defaultHunterState:HunterSavedState={keyword:'',days:'365',region:'BR',language:'pt',kind:'any',maxResults:'25',minViews:'0',videos:[],completed:{}}

const number = (n:number) => new Intl.NumberFormat('pt-BR',{notation:n>=1000000?'compact':'standard',maximumFractionDigits:1}).format(n)
const duration = (n:number) => n>=3600 ? `${Math.floor(n/3600)}h ${Math.floor(n%3600/60)}m` : `${Math.floor(n/60)}m ${n%60}s`

export default function Cacador() {
  const {activeChannel}=useChannelWorkspace()
  const storageKey=`czar.hunter.${activeChannel.id}`
  const [saved,setSaved]=useState<HunterSavedState>(()=>{try{const raw=localStorage.getItem(`czar.hunter.${activeChannel.id}`);return raw?{...defaultHunterState,...JSON.parse(raw)}:defaultHunterState}catch{return defaultHunterState}})
  const [savedChannelId,setSavedChannelId]=useState(activeChannel.id)
  const {keyword,days,region,language,kind,maxResults,minViews,videos,completed}=saved
  const setKeyword=(value:string)=>setSaved(old=>({...old,keyword:value}))
  const setDays=(value:string)=>setSaved(old=>({...old,days:value}))
  const setRegion=(value:string)=>setSaved(old=>({...old,region:value}))
  const setLanguage=(value:string)=>setSaved(old=>({...old,language:value}))
  const setKind=(value:'any'|'long'|'short')=>setSaved(old=>({...old,kind:value}))
  const setMaxResults=(value:string)=>setSaved(old=>({...old,maxResults:value}))
  const setMinViews=(value:string)=>setSaved(old=>({...old,minViews:value}))
  const setVideos=(value:Video[]|((old:Video[])=>Video[]))=>setSaved(old=>({...old,videos:typeof value==='function'?value(old.videos):value}))
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const [ideaBusy,setIdeaBusy]=useState<string|null>(null)
  const [pendingProductionVideo,setPendingProductionVideo]=useState<Video|null>(null)
  const [aiOptions,setAiOptions]=useState<AiOption[]>([])
  const [aiChoice,setAiChoice]=useState<'auto'|'manual'>('auto')
  const [selectedAi,setSelectedAi]=useState('')
  const [loadingAiOptions,setLoadingAiOptions]=useState(false)
  const setCompleted=(value:Record<string,string>|((old:Record<string,string>)=>Record<string,string>))=>setSaved(old=>({...old,completed:typeof value==='function'?value(old.completed):value}))

  useEffect(()=>{try{const raw=localStorage.getItem(storageKey);setSaved(raw?{...defaultHunterState,...JSON.parse(raw)}:defaultHunterState)}catch{setSaved(defaultHunterState)}setSavedChannelId(activeChannel.id)},[activeChannel.id])
  useEffect(()=>{if(savedChannelId!==activeChannel.id)return;try{localStorage.setItem(storageKey,JSON.stringify(saved))}catch{/* armazenamento local indisponível */}},[storageKey,saved,savedChannelId,activeChannel.id])

  async function search() {
    if(keyword.trim().length<2){setError('Digite um nicho ou palavra-chave com pelo menos 2 caracteres.');return}
    setLoading(true);setError('')
    try {
      const result=await ipc('hunter:search',{keyword:keyword.trim(),language,regionCode:region,publishedAfterDays:Number(days),maxResults:Number(maxResults),kind,minViews:Number(minViews)}) as Video[]
      setVideos(result)
      if(!result.length)setError('Nenhum vídeo encontrado com esses filtros. Tente ampliar o período ou reduzir as visualizações mínimas.')
    } catch(e){setError(e instanceof Error?e.message:'Falha na pesquisa. Verifique a chave do YouTube em Configurações.')}
    finally{setLoading(false)}
  }

  async function createIdea(video:Video){
    setIdeaBusy(video.youtubeVideoId);setError('')
    try{
      await ipc('ideas:create',{title:video.title,description:`Referência para desenvolvimento original: ${video.channelTitle} · ${number(video.views)} visualizações · índice ${video.performanceIndex.toFixed(2)}x. Vídeo de origem: https://www.youtube.com/watch?v=${video.youtubeVideoId}. Não copiar roteiro, cenas ou identidade do criador.`,sourceVideoId:video.youtubeVideoId,channelId:activeChannel.id})
      setCompleted(current=>({...current,[video.youtubeVideoId]:'Ideia enviada para a aba Ideias.'}))
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível criar a ideia.')}
    finally{setIdeaBusy(null)}
  }

  async function produceAutomatically(video:Video){
    setIdeaBusy(video.youtubeVideoId);setError('');setLoadingAiOptions(true)
    try{
      const [providers,localAgents,customApis]=await Promise.all([
        ipc('settings:providers',{}) as Promise<ProviderStatus[]>,
        ipc('ai:local-list',{}) as Promise<LocalAgent[]>,
        ipc('ai:custom-api-list',{}) as Promise<CustomApi[]>
      ])
      const options:AiOption[]=[]
      const standard:[string,string,string,string][]=[
        ['deepseek','DeepSeek','deepseek-flash','API de nuvem'],
        ['openrouter','OpenRouter',localStorage.getItem('czar.openrouter.model')||'openrouter/free','Acesso a modelos disponíveis na sua conta'],
        ['anthropic','Claude · Anthropic','claude-sonnet-4-5','API de nuvem'],
        ['openai','ChatGPT · OpenAI','gpt-4.1','API de nuvem']
      ]
      for(const [id,label,model,description] of standard){if(providers.some(item=>item.id===id&&item.configured))options.push({provider:id,label,model,description})}
      for(const agent of localAgents.filter(item=>item.enabled))options.push({provider:'local',label:agent.name,model:agent.modelId,description:`IA local · ${agent.engine} · ${agent.modelName}`,localAgentId:agent.id})
      for(const api of customApis){const model=api.defaultModel??api.models.find(item=>item.selected)?.id;if(model&&api.models.some(item=>item.id===model&&item.selected)&&(api.credentialConfigured||api.apiFormat==='custom'))options.push({provider:'custom_'+api.id,label:api.name,model,description:'API personalizada'})}
      if(!options.length)throw new Error('Nenhuma IA disponível. Configure e teste uma IA na Central de IA antes de iniciar a produção.')
      setAiOptions(options);setSelectedAi(options[0].provider);setAiChoice('auto');setPendingProductionVideo(video)
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar as IAs disponíveis.')}
    finally{setIdeaBusy(null);setLoadingAiOptions(false)}
  }

  async function confirmAutomaticProduction(){
    const video=pendingProductionVideo
    if(!video)return
    const selected=aiOptions.find(option=>option.provider===selectedAi)
    if(aiChoice==='manual'&&!selected){setError('Selecione uma IA disponível.');return}
    setPendingProductionVideo(null);setIdeaBusy(video.youtubeVideoId);setError('')
    try{
      const [channels,molds,voices]=await Promise.all([
        ipc('production:channels',{}) as Promise<Channel[]>,
        ipc('production:molds',{}) as Promise<Mold[]>,
        ipc('narration:voices',{}) as Promise<Voice[]>
      ])
      const channel=channels.find(item=>item.id===activeChannel.id)
      if(!channel)throw new Error('O canal ativo não foi encontrado.')
      const mold=molds.find(item=>item.id===channel.defaultMoldId)??molds[0]
      if(!mold)throw new Error('Crie ou selecione um molde de edição antes de iniciar a produção.')
      const voiceId=channel.defaultVoiceId??voices.find(voice=>voice.voiceId)?.voiceId
      if(!voiceId)throw new Error('Configure uma voz de narração na aba Produções antes de usar a produção automática.')
      const autoProvider=aiOptions.find(option=>option.provider==='deepseek')??aiOptions[0]
      const chosen=aiChoice==='manual'?selected!:autoProvider
      const idea=await ipc('ideas:create',{title:video.title,description:`Referência editorial: ${video.channelTitle} · ${number(video.views)} visualizações · índice ${video.performanceIndex.toFixed(2)}x. Origem: https://www.youtube.com/watch?v=${video.youtubeVideoId}. Desenvolver abordagem original; não reproduzir o vídeo de referência.`,sourceVideoId:video.youtubeVideoId,channelId:activeChannel.id}) as {id:number}
      const production=await ipc('production:create',{
        channelId:activeChannel.id,moldId:mold.id,voiceId,topic:video.title,targetMinutes:video.isShort?0.75:8,
        language:channel.language||'pt-BR',
        extraInstructions:`IDEIA ORIGINADA NO CAÇADOR. Use o vídeo de referência apenas para identificar tema, demanda e ângulo editorial. Crie roteiro, estrutura, cenas e identidade visual originais. Não copie roteiro, imagens, montagem, personagens ou marca do vídeo de origem. Priorize cenas audiovisuais relevantes; evite imagens genéricas e repetidas. Prefira vídeo real quando disponível e use recursos gráficos/animados quando explicarem melhor a narração.`,
        ideaId:idea.id,provider:chosen.provider,providerModel:chosen.model,autoMode:true,
        ...(aiChoice==='manual'?{providerSelection:{provider:chosen.provider,label:chosen.label,model:chosen.model,tested:[],manual:true,...(chosen.localAgentId?{localAgentId:chosen.localAgentId}:{})}}:{})
      }) as {id:number}
      await ipc('production:auto-start',{id:production.id})
      setCompleted(current=>({...current,[video.youtubeVideoId]:`Produção #${production.id} iniciada · ${aiChoice==='auto'?'CZAR escolherá a melhor IA disponível':chosen.label}.`}))
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível iniciar a produção automática.')}
    finally{setIdeaBusy(null)}
  }

  return <>
    <PageHeader title="Caçador" subtitle="Encontre vídeos de alto desempenho e transforme referências em pautas ou produções."/>
    <Card title="Pesquisa de vídeos">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="xl:col-span-2"><label className="mb-1 block text-xs text-czar-muted">Nicho ou palavra-chave</label><input value={keyword} onChange={e=>setKeyword(e.target.value)} onKeyDown={e=>e.key==='Enter'&&void search()} placeholder="Ex.: história antiga, finanças, curiosidades" className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs outline-none focus:border-white/40"/></div>
        <div><label className="mb-1 block text-xs text-czar-muted">Período</label><select value={days} onChange={e=>setDays(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="180">Últimos 6 meses</option><option value="365">Último ano</option><option value="1095">Últimos 3 anos</option></select></div>
        <div><label className="mb-1 block text-xs text-czar-muted">Formato</label><select value={kind} onChange={e=>setKind(e.target.value as typeof kind)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="any">Todos</option><option value="long">Vídeos longos</option><option value="short">Shorts</option></select></div>
        <div><label className="mb-1 block text-xs text-czar-muted">País</label><select value={region} onChange={e=>setRegion(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="BR">Brasil</option><option value="US">Estados Unidos</option><option value="GB">Reino Unido</option><option value="PT">Portugal</option><option value="ES">Espanha</option><option value="MX">México</option><option value="AR">Argentina</option></select></div>
        <div><label className="mb-1 block text-xs text-czar-muted">Idioma</label><select value={language} onChange={e=>setLanguage(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="pt">Português</option><option value="en">Inglês</option><option value="es">Espanhol</option><option value="fr">Francês</option><option value="de">Alemão</option></select></div>
        <div><label className="mb-1 block text-xs text-czar-muted">Mínimo de visualizações</label><input type="number" min="0" value={minViews} onChange={e=>setMinViews(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs outline-none"/></div>
        <div><label className="mb-1 block text-xs text-czar-muted">Resultados (máx. 50)</label><select value={maxResults} onChange={e=>setMaxResults(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="10">10 vídeos</option><option value="25">25 vídeos</option><option value="50">50 vídeos</option></select></div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3"><p className="max-w-xl text-[10px] leading-relaxed text-czar-faint">O índice compara as visualizações do vídeo com a média da amostra do canal nesta pesquisa. É uma estimativa, não a média histórica completa.</p><div className="flex shrink-0 gap-2"><button disabled={loading} onClick={()=>void search()} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-50">{loading?<LoaderCircle size={14} className="animate-spin"/>:<Search size={14}/>} Pesquisar</button><button disabled={loading} onClick={()=>{setSaved(defaultHunterState);setError('');localStorage.removeItem(storageKey)}} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2.5 text-xs text-czar-muted hover:bg-czar-hover"><Trash2 size={13}/> Limpar pesquisa</button></div></div>
    </Card>
    <p className="mt-2 text-[9px] leading-relaxed text-czar-faint">A busca consulta até 50 candidatos por relevância e depois aplica seus filtros. Vídeos sem idioma declarado não são descartados automaticamente. Shorts: até 3 minutos; a API não informa a proporção vertical.</p>
    {error&&<div role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-czar-border bg-czar-surface px-4 py-3 text-xs text-czar-muted"><AlertCircle size={14} className="mt-0.5 shrink-0"/>{error}</div>}
    {videos.length>0&&<div className="mt-5 space-y-3"><div className="flex items-center justify-between"><h2 className="text-xs font-medium uppercase tracking-widest text-czar-muted">Resultados · {videos.length}</h2><span className="text-[10px] text-czar-faint">Ordenados por índice relativo</span></div>{videos.map(video=><div key={video.youtubeVideoId} className="flex flex-col gap-3 rounded-xl border border-czar-border bg-czar-surface p-3 md:flex-row">
      {video.thumbnailUrl?<img src={video.thumbnailUrl} alt={`Miniatura: ${video.title}`} loading="lazy" referrerPolicy="no-referrer" onError={event=>{const image=event.currentTarget;if(image.dataset.fallbackApplied)return;image.dataset.fallbackApplied='true';image.src=`https://i.ytimg.com/vi/${video.youtubeVideoId}/hqdefault.jpg`}} className="aspect-video w-full rounded-lg object-cover md:w-48"/>:<div className="flex aspect-video w-full items-center justify-center rounded-lg bg-czar-bg md:w-48"><Activity size={20}/></div>}
      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded bg-czar-elevated px-2 py-1 text-[10px] text-czar-muted">{video.isShort?'Short':'Vídeo longo'}</span><span className="rounded bg-czar-elevated px-2 py-1 text-[10px] text-czar-muted">{duration(video.durationSec)}</span><span className="rounded bg-czar-elevated px-2 py-1 text-[10px] text-czar-muted">{video.publishedAt?new Date(video.publishedAt).toLocaleDateString('pt-BR'):'Data indisponível'}</span></div>
      <h3 className="mt-2 line-clamp-2 text-sm font-medium">{video.title}</h3><p className="mt-1 text-xs text-czar-muted">{video.channelTitle}</p>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-czar-faint"><span><b className="text-czar-text">{number(video.views)}</b> visualizações</span><span><b className="text-czar-text">{number(video.channelAvgViews)}</b> média da amostra</span><span><b className="text-czar-text">{video.performanceIndex.toFixed(2)}x</b> índice</span>{video.likes!==null&&<span>{number(video.likes)} likes</span>}</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={ideaBusy===video.youtubeVideoId||Boolean(completed[video.youtubeVideoId])} onClick={()=>void createIdea(video)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-3 py-1.5 text-[10px] text-czar-muted hover:bg-czar-hover disabled:opacity-40"><Sparkles size={12}/> Usar ideia</button>
        <button disabled={ideaBusy===video.youtubeVideoId||Boolean(completed[video.youtubeVideoId])} onClick={()=>void produceAutomatically(video)} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[10px] font-semibold text-black hover:bg-zinc-200 disabled:opacity-40">{ideaBusy===video.youtubeVideoId?<LoaderCircle size={12} className="animate-spin"/>:<WandSparkles size={12}/>} Produção automática</button>
        <button onClick={()=>window.open(`https://www.youtube.com/watch?v=${video.youtubeVideoId}`,'_blank','noopener,noreferrer')} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-3 py-1.5 text-[10px] text-czar-muted hover:bg-czar-hover"><ExternalLink size={12}/> Abrir vídeo</button>
      </div>
      {completed[video.youtubeVideoId]&&<p className="mt-2 flex items-center gap-1.5 text-[10px] text-czar-muted"><CheckCircle2 size={12}/>{completed[video.youtubeVideoId]}</p>}
      </div>
    </div>)}</div>}
    {pendingProductionVideo&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="hunter-ai-title">
      <div className="w-full max-w-lg rounded-2xl border border-czar-border bg-czar-surface p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3"><div><p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-czar-faint">Caçador · produção automática</p><h2 id="hunter-ai-title" className="mt-1 text-base font-semibold">Qual IA deve produzir este vídeo?</h2><p className="mt-1 line-clamp-2 text-[11px] text-czar-muted">{pendingProductionVideo.title}</p></div><button onClick={()=>setPendingProductionVideo(null)} className="rounded-lg p-1.5 text-czar-muted hover:bg-czar-hover" aria-label="Fechar"><X size={17}/></button></div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <button onClick={()=>setAiChoice('auto')} className={'rounded-xl border p-3 text-left transition '+(aiChoice==='auto'?'border-white bg-czar-elevated':'border-czar-border hover:bg-czar-hover')}><div className="flex items-center gap-2"><Cloud size={16}/><span className="text-xs font-semibold">Deixar o CZAR escolher</span>{aiChoice==='auto'&&<Check size={14} className="ml-auto"/>}</div><p className="mt-2 text-[10px] leading-relaxed text-czar-muted">Testa as IAs disponíveis e seleciona a melhor opção que responder corretamente.</p></button>
          <button onClick={()=>setAiChoice('manual')} className={'rounded-xl border p-3 text-left transition '+(aiChoice==='manual'?'border-white bg-czar-elevated':'border-czar-border hover:bg-czar-hover')}><div className="flex items-center gap-2"><Cpu size={16}/><span className="text-xs font-semibold">Escolher uma IA</span>{aiChoice==='manual'&&<Check size={14} className="ml-auto"/>}</div><p className="mt-2 text-[10px] leading-relaxed text-czar-muted">Define a IA que será usada nesta produção, sem troca automática de provedor.</p></button>
        </div>
        {aiChoice==='manual'&&<div className="mt-4"><label className="mb-1.5 block text-[10px] font-medium text-czar-muted">IA que será utilizada</label><div className="max-h-56 space-y-1.5 overflow-y-auto">{aiOptions.map(option=><button key={option.provider} onClick={()=>setSelectedAi(option.provider)} className={'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left '+(selectedAi===option.provider?'border-white bg-czar-elevated':'border-czar-border hover:bg-czar-hover')}><span className="min-w-0"><span className="block truncate text-[11px] font-semibold">{option.label}</span><span className="mt-0.5 block truncate text-[9px] text-czar-faint">{option.description} · {option.model}</span></span>{selectedAi===option.provider&&<Check size={14} className="shrink-0"/>}</button>)}</div></div>}
        <div className="mt-5 flex justify-end gap-2"><button onClick={()=>setPendingProductionVideo(null)} className="rounded-lg border border-czar-border px-4 py-2 text-[11px] text-czar-muted hover:bg-czar-hover">Cancelar</button><button onClick={()=>void confirmAutomaticProduction()} disabled={loadingAiOptions||aiChoice==='manual'&&!selectedAi} className="rounded-lg bg-white px-4 py-2 text-[11px] font-semibold text-black hover:bg-zinc-200 disabled:opacity-50">Iniciar produção</button></div>
      </div>
    </div>}

  </>
}
