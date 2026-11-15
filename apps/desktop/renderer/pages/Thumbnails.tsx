import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Image as ImageIcon, LoaderCircle, RefreshCw, Sparkles, WandSparkles } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import { useChannelWorkspace } from '../contexts/ChannelWorkspace'

type Thumbnail = {
  id:number
  productionId:number
  version:number
  headline:string
  path:string|null
  selected:boolean
  concept:{headline?:string;imagePrompt?:string;composition?:string;textPosition?:'left'|'right'|'center'|'bottom';colors?:string[]}|null
}
type Step = {step:string;status:string}
type Production = {
  id:number
  channelId:number
  topic:string
  channelName:string
  state:string
  seo:unknown
  videoPath:string|null
  steps:Step[]
  thumbnails:Thumbnail[]
}
type Draft = {headline:string;textPosition:'left'|'right'|'center'|'bottom';accentColor:string}
const positionLabels:Record<Draft['textPosition'],string>={left:'Esquerda',right:'Direita',center:'Centro',bottom:'Inferior'}
const stateLabels:Record<string,string>={PENDING:'Pendente',SCRIPTING:'Gerando roteiro',READY_FOR_REVIEW:'Revisão',APPROVED:'Aprovada',GENERATING_AUDIO:'Gerando narração',GENERATING_ASSETS:'Buscando mídia',READY_FOR_ASSETS:'Mídia pronta',EDITING:'Em edição',QUALITY_CHECK:'Controle de qualidade',RENDERED:'Renderizada',PUBLISHED:'Publicada',FAILED:'Falhou',CANCELLED:'Cancelada'}

export default function Thumbnails() {
  const {activeChannel}=useChannelWorkspace()
  const [productions,setProductions]=useState<Production[]>([])
  const [activeId,setActiveId]=useState<number|null>(null)
  const [drafts,setDrafts]=useState<Record<number,Draft>>({})
  const [busy,setBusy]=useState<string|null>(null)
  const [notice,setNotice]=useState<{kind:'ok'|'error';text:string}|null>(null)
  const [loading,setLoading]=useState(true)
  const [filter,setFilter]=useState('')

  async function refresh() {
    try {
      const result=(await ipc('production:list',{}) as Production[]).filter(item=>item.channelId===activeChannel.id)
      setProductions(result)
      setActiveId(current=>current&&result.some(item=>item.id===current)?current:result[0]?.id??null)
      setNotice(null)
    } catch(error) {
      setNotice({kind:'error',text:error instanceof Error?error.message:'Não foi possível carregar as produções.'})
    } finally {setLoading(false)}
  }
  useEffect(()=>{void refresh()},[activeChannel.id])
  const visible=useMemo(()=>productions.filter(item=>!filter.trim()||item.topic.toLocaleLowerCase().includes(filter.toLocaleLowerCase())||item.channelName.toLocaleLowerCase().includes(filter.toLocaleLowerCase())),[productions,filter])
  const active=productions.find(item=>item.id===activeId)??null
  const latestVersion=active?.thumbnails.length?Math.max(...active.thumbnails.map(item=>item.version)):0
  const latest=active?.thumbnails.filter(item=>item.version===latestVersion)??[]
  const scriptReady=Boolean(active?.steps?.some(step=>step.step==='script'&&step.status==='done'))

  function draftFor(item:Thumbnail):Draft {
    return drafts[item.id]??{
      headline:item.headline||item.concept?.headline||'',
      textPosition:item.concept?.textPosition??'left',
      accentColor:(item.concept?.colors?.[0]?.startsWith('#')?item.concept.colors[0]:'#D6A84F')
    }
  }
  function updateDraft(item:Thumbnail,patch:Partial<Draft>) {
    setDrafts(current=>({...current,[item.id]:{...draftFor(item),...patch}}))
  }
  async function run(action:string,work:()=>Promise<unknown>,success:string) {
    setBusy(action);setNotice(null)
    try {await work();await refresh();setNotice({kind:'ok',text:success})}
    catch(error) {setNotice({kind:'error',text:error instanceof Error?error.message:'A operação não foi concluída.'})}
    finally {setBusy(null)}
  }
  async function generateConcepts() {
    if(!active)return
    await run('seo',()=>ipc('production:seo-generate',{id:active.id}),'Conceitos criados. Agora gere as imagens das capas.')
  }
  async function saveDraft(item:Thumbnail) {
    if(!active)return
    const draft=draftFor(item)
    await run('save-'+item.id,()=>ipc('production:thumbnail-update',{productionId:active.id,thumbnailId:item.id,...draft}),'Edição salva. Gere novamente a imagem para aplicar as alterações.')
  }
  async function render(item:Thumbnail) {
    if(!active)return
    await run('render-'+item.id,()=>ipc('production:thumbnail-render',{productionId:active.id,thumbnailId:item.id}),'Imagem gerada em 1280 × 720.')
  }
  async function select(item:Thumbnail) {
    if(!active)return
    await run('select-'+item.id,()=>ipc('production:thumbnail-select',{productionId:active.id,thumbnailId:item.id}),'Capa selecionada para esta produção.')
  }
  async function copyPrompt(item:Thumbnail) {
    const prompt=item.concept?.imagePrompt??''
    if(!prompt)return
    await navigator.clipboard.writeText(prompt)
    setNotice({kind:'ok',text:'Prompt copiado.'})
  }

  return <>
    <PageHeader title="Thumbnails" subtitle={'Capas e conceitos do canal · '+activeChannel.name}/>
    {notice&&<div role="status" className={'mb-4 rounded-lg border px-3 py-2.5 text-xs '+(notice.kind==='error'?'border-red-500/30 bg-red-500/5 text-red-300':'border-czar-border bg-czar-surface text-czar-muted')}>{notice.text}</div>}
    <Card title="Produções">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] text-czar-muted">{productions.length} produções registradas · selecione uma para administrar suas capas.</p>
        <div className="flex items-center gap-2"><input value={filter} onChange={event=>setFilter(event.target.value)} placeholder="Filtrar por tema ou canal..." className="w-56 rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-[10px] outline-none focus:border-white/40"/><button onClick={()=>void refresh()} className="rounded-lg border border-czar-border p-2 text-czar-muted hover:text-white" title="Atualizar"><RefreshCw size={13}/></button></div>
      </div>
      {loading?<div className="flex min-h-28 items-center justify-center text-xs text-czar-muted"><LoaderCircle size={16} className="mr-2 animate-spin"/> Carregando produções...</div>:visible.length===0?<div className="flex min-h-32 flex-col items-center justify-center text-center text-czar-faint"><ImageIcon size={24}/><p className="mt-2 text-xs">{productions.length?'Nenhuma produção corresponde ao filtro.':'Ainda não existem produções. Crie uma em Produções para começar.'}</p></div>:<div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{visible.map(item=><button key={item.id} onClick={()=>setActiveId(item.id)} className={'rounded-lg border p-3 text-left transition-colors '+(activeId===item.id?'border-white/50 bg-czar-hover':'border-czar-border bg-czar-bg hover:bg-czar-hover')}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-[11px] font-semibold">{item.topic}</p><p className="mt-1 truncate text-[9px] text-czar-muted">{item.channelName}</p></div><span className="shrink-0 rounded bg-czar-elevated px-2 py-1 text-[8px] text-czar-muted">#{item.id}</span></div><div className="mt-3 flex items-center justify-between text-[9px] text-czar-faint"><span>{stateLabels[item.state]??item.state}</span><span>{item.thumbnails?.length??0} versões · {item.thumbnails?.filter(t=>t.selected).length??0} selecionada</span></div></button>)}</div>}
    </Card>
    {active&&<div className="mt-4 space-y-4">
      <Card title="Gerenciamento da produção">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-semibold">{active.topic}</h2><p className="mt-1 text-[10px] text-czar-muted">{active.channelName} · Produção #{active.id}</p><p className="mt-2 text-[10px] text-czar-faint">{active.seo?'SEO e conceitos criativos disponíveis.':'Ainda não há conceitos de thumbnail para esta produção.'}</p></div><button disabled={!scriptReady||busy!==null} onClick={()=>void generateConcepts()} className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-[10px] font-semibold text-black disabled:opacity-40"><Sparkles size={13}/>{busy==='seo'?'Gerando conceitos...':active.seo?'Gerar nova versão':'Gerar SEO + conceitos'}</button></div>
        {!scriptReady&&<p className="mt-3 rounded-lg border border-czar-border bg-czar-bg p-3 text-[10px] text-czar-muted">O roteiro precisa estar concluído antes de gerar os conceitos. Continue a produção na aba Produções.</p>}
      </Card>
      {latest.length>0?<Card title={'Conceitos · versão '+latestVersion}>
        <p className="mb-3 text-[10px] text-czar-muted">Edite o texto, a posição e a cor. Depois gere a imagem final e selecione a capa que será usada na publicação.</p>
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">{latest.map((item,index)=>{const draft=draftFor(item);return <article key={item.id} className="overflow-hidden rounded-xl border border-czar-border bg-czar-bg">
          <div className="relative aspect-video bg-black">{item.path?<img src={'czar-media://thumbnail/'+item.id} alt={'Thumbnail '+item.headline} className="h-full w-full object-contain"/>:<div className="flex h-full flex-col items-center justify-center text-czar-faint"><ImageIcon size={28}/><p className="mt-2 text-[10px]">Imagem ainda não gerada</p></div>}{item.selected&&<span className="absolute right-2 top-2 rounded bg-white px-2 py-1 text-[9px] font-bold text-black"><Check size={10} className="mr-1 inline"/>SELECIONADA</span>}</div>
          <div className="space-y-3 p-3"><div><p className="text-[9px] uppercase tracking-wider text-czar-faint">Conceito {index+1}</p><p className="mt-1 text-[11px] font-semibold">{item.concept?.composition??'Composição não informada'}</p></div>
            <label className="block text-[9px] text-czar-muted">Texto da capa<input value={draft.headline} maxLength={40} onChange={event=>updateDraft(item,{headline:event.target.value})} className="mt-1 w-full rounded-md border border-czar-border bg-czar-surface px-2.5 py-2 text-[10px] text-czar-text outline-none focus:border-white/40"/></label>
            <div className="grid grid-cols-[1fr_auto] items-end gap-3"><label className="block text-[9px] text-czar-muted">Posição do texto<select value={draft.textPosition} onChange={event=>updateDraft(item,{textPosition:event.target.value as Draft['textPosition']})} className="mt-1 w-full rounded-md border border-czar-border bg-czar-surface px-2.5 py-2 text-[10px] text-czar-text">{Object.entries(positionLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label className="block text-[9px] text-czar-muted">Cor<input aria-label="Cor de destaque" type="color" value={draft.accentColor} onChange={event=>updateDraft(item,{accentColor:event.target.value})} className="mt-1 block h-[34px] w-14 cursor-pointer rounded border border-czar-border bg-czar-surface p-1"/></label></div>
            <div className="grid grid-cols-2 gap-2"><button disabled={busy!==null||draft.headline.trim().length<2} onClick={()=>void saveDraft(item)} className="rounded-lg border border-czar-border px-2 py-2 text-[9px] font-semibold text-czar-text disabled:opacity-40">{busy==='save-'+item.id?'Salvando...':'Salvar edição'}</button><button disabled={busy!==null} onClick={()=>void render(item)} className="inline-flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-2 text-[9px] font-semibold text-black disabled:opacity-40"><WandSparkles size={11}/>{busy==='render-'+item.id?'Gerando...':item.path?'Regenerar capa':'Gerar imagem'}</button></div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-czar-border pt-2"><button disabled={!item.concept?.imagePrompt} onClick={()=>void copyPrompt(item)} className="inline-flex items-center gap-1 text-[9px] text-czar-muted hover:text-white"><Copy size={11}/> Copiar prompt</button><button disabled={!item.path||busy!==null} onClick={()=>void select(item)} className={'rounded-lg px-3 py-2 text-[9px] font-semibold disabled:opacity-40 '+(item.selected?'border border-czar-border text-czar-muted':'bg-white text-black')}>{busy==='select-'+item.id?'Salvando...':item.selected?'Capa selecionada':'Selecionar capa'}</button></div>
          </div>
        </article>})}</div>
      </Card>:active.seo?<Card><p className="text-xs text-czar-muted">O pacote SEO existe, mas não há conceitos de thumbnail registrados na versão atual. Gere uma nova versão para criar as capas.</p><button disabled={busy!==null} onClick={()=>void generateConcepts()} className="mt-3 rounded-lg bg-white px-3 py-2 text-[10px] font-semibold text-black">Gerar conceitos</button></Card>:null}
      {active.thumbnails?.length>latest.length&&<Card title="Versões anteriores"><div className="flex flex-wrap gap-2">{[...new Set(active.thumbnails.map(item=>item.version))].filter(version=>version!==latestVersion).sort((a,b)=>b-a).map(version=><span key={version} className="rounded-md border border-czar-border px-3 py-2 text-[9px] text-czar-muted">Versão {version} · {active.thumbnails.filter(item=>item.version===version).length} conceitos</span>)}</div><p className="mt-2 text-[9px] text-czar-faint">As versões anteriores permanecem salvas no histórico da produção. A edição ativa é sempre a versão mais recente.</p></Card>}
    </div>}
    <p className="mt-4 text-[9px] text-czar-faint">A geração atual monta a capa em JPG 1280 × 720 usando uma mídia visual já vinculada à produção. O prompt pode ser copiado para um gerador externo; a criação de imagens inéditas por IA não está conectada nesta versão.</p>
  </>
}
