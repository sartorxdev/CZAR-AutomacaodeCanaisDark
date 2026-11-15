import { useCallback, useEffect, useState } from 'react'
import { CalendarClock, CircleAlert, RefreshCw, UploadCloud } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import { useChannelWorkspace } from '../contexts/ChannelWorkspace'

type Thumbnail = { id:number; path:string|null; selected:boolean }
type Production = { id:number; topic:string; channelId:number; channelName:string; videoPath:string|null; seo:{title:string;description:string;tags:string[];categoryId?:string}|null; thumbnails:Thumbnail[] }
type Channel = { id:number; name:string; youtubeChannelId:string|null; connectedAccount:string|null }
type Publication = { id:number; productionId:number; channelId:number; youtubeVideoId:string|null; title:string; privacy:'private'|'unlisted'|'public'; scheduledAt:Date|string|null; status:string; error:string|null; publishedAt:Date|string|null; bytesUploaded:number; attempts:number }
const statusLabel:Record<string,string>={draft:'Rascunho',approved:'Aprovada',uploading:'Enviando',scheduled:'Agendada',published:'Enviada ao YouTube',failed:'Falhou',awaiting_approval:'Aguardando aprovação'}

export default function Publicacoes(){
  const {activeChannel}=useChannelWorkspace()
  const [productions,setProductions]=useState<Production[]>([])
  const [channels,setChannels]=useState<Channel[]>([])
  const [publications,setPublications]=useState<Publication[]>([])
  const [privacy,setPrivacy]=useState<'private'|'unlisted'|'public'>('private')
  const [scheduleAt,setScheduleAt]=useState<Record<number,string>>({})
  const [busy,setBusy]=useState<string|null>(null)
  const [error,setError]=useState<string|null>(null)
  const [notice,setNotice]=useState<string|null>(null)
  const refresh=useCallback(async()=>{
    try{
      const [p,c,pubs]=await Promise.all([ipc('production:list'),ipc('production:channels'),ipc('publications:list')])
      setProductions((p as Production[]).filter(item=>item.channelId===activeChannel.id));setChannels((c as unknown as Channel[]).filter(item=>item.id===activeChannel.id));setPublications((pubs as Publication[]).filter(item=>item.channelId===activeChannel.id));setError(null)
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar a fila de publicação.')}
  },[activeChannel.id])
  useEffect(()=>{void refresh()},[refresh])
  const ready=productions.filter(p=>p.videoPath&&p.seo&&p.thumbnails?.some(t=>t.selected&&t.path)&&!publications.some(x=>x.productionId===p.id&&['draft','approved','uploading','scheduled','published','failed'].includes(x.status)))
  async function createDraft(productionId:number){
    setBusy('create'+productionId);setError(null);setNotice(null)
    try{await ipc('publications:create',{productionId,privacy});setNotice('Rascunho criado. Revise os metadados antes de enviar.');await refresh()}
    catch(e){setError(e instanceof Error?e.message:'Falha ao criar publicação.')}
    finally{setBusy(null)}
  }
  async function publish(id:number){
    const scheduled=Boolean(publications.find(item=>item.id===id)?.scheduledAt)
    if(!window.confirm(scheduled?'Retomar o envio mantendo o horário agendado no YouTube?':'Enviar este vídeo ao YouTube agora? O envio é real e não pode ser desfeito pelo CZAR.'))return
    setBusy('publish'+id);setError(null);setNotice(null)
    try{const result=await ipc('publications:publish',{id});setNotice('Vídeo enviado ao YouTube. ID: '+result.youtubeVideoId);await refresh()}
    catch(e){setError(e instanceof Error?e.message:'Falha no envio.')}
    finally{setBusy(null)}
  }
  async function schedule(id:number){
    const stored=publications.find(item=>item.id===id)?.scheduledAt
    const value=scheduleAt[id]??(stored?localDateTime(stored):'')
    if(!value){setError('Escolha a data e o horário do agendamento.');return}
    if(!window.confirm('Agendar este vídeo no YouTube? Ele será enviado como privado e ficará programado para a data escolhida.'))return
    setBusy('schedule'+id);setError(null);setNotice(null)
    try{const result=await ipc('publications:schedule',{id,scheduledAt:new Date(value).toISOString()});setNotice('Vídeo enviado e agendado no YouTube. ID: '+result.youtubeVideoId);await refresh()}
    catch(e){setError(e instanceof Error?e.message:'Falha no agendamento.')}
    finally{setBusy(null)}
  }
  const channelFor=(id:number)=>channels.find(c=>c.id===id)
  const connected=(id:number)=>Boolean(channelFor(id)?.youtubeChannelId&&channelFor(id)?.connectedAccount)
  const dateLabel=(value:Date|string|null)=>value?new Date(value).toLocaleString():'—'
  const localDateTime=(value:Date|string)=>{const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)}
  return <>
    <PageHeader title="Publicações" subtitle="Envie vídeos finais ao YouTube, acompanhe o envio e programe a publicação." actions={<button onClick={()=>void refresh()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted"><RefreshCw size={13}/> Atualizar</button>}/>
    {error&&<div role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-300"><CircleAlert size={14}/>{error}</div>}
    {notice&&<div role="status" className="mb-4 rounded-lg border border-czar-border bg-czar-surface p-3 text-xs text-czar-text">{notice}</div>}
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        <Card title="Fila de publicações">
          {publications.length===0?<p className="py-8 text-center text-xs text-czar-faint">Nenhuma publicação criada.</p>:<div className="space-y-3">{publications.map(item=><div key={item.id} className="rounded-lg border border-czar-border bg-black/20 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{item.title}</p><p className="mt-1 text-[10px] text-czar-muted">Publicação #{item.id} · Produção #{item.productionId} · {item.privacy}</p><p className="mt-2 text-[10px] text-czar-faint">{item.scheduledAt?'Agendada para ':item.status==='published'?'Enviada em ':'Criada em '} {dateLabel(item.scheduledAt??item.publishedAt)}</p></div><span className={'rounded-full border px-2.5 py-1 text-[10px] '+(item.status==='published'?'border-emerald-500/30 text-emerald-300':item.status==='failed'?'border-red-500/30 text-red-300':item.status==='uploading'?'border-amber-500/30 text-amber-300':'border-czar-border text-czar-muted')}>{statusLabel[item.status]??item.status}</span></div>
            {item.error&&<p className="mt-3 rounded-md border border-red-500/20 bg-red-500/5 p-2 text-[10px] text-red-300">{item.error}</p>}
            {item.youtubeVideoId&&<a className="mt-2 inline-block text-[10px] text-czar-muted underline" href={'https://www.youtube.com/watch?v='+item.youtubeVideoId} target="_blank" rel="noreferrer">Abrir vídeo no YouTube · {item.youtubeVideoId}</a>}
            {(item.status==='draft'||item.status==='failed')&&<div className="mt-3 flex flex-wrap items-center gap-2"><button disabled={busy!==null||!connected(item.channelId)} onClick={()=>void publish(item.id)} className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-[10px] font-semibold text-black disabled:opacity-40"><UploadCloud size={12}/>{busy==='publish'+item.id||busy==='schedule'+item.id?'Enviando…':item.status==='failed'?(item.scheduledAt?'Retomar envio agendado':'Tentar novamente'):'Publicar agora'}</button>{item.privacy==='private'&&(item.status==='draft'||(item.status==='failed'&&Boolean(item.scheduledAt)))&&<><input type="datetime-local" value={scheduleAt[item.id]??(item.scheduledAt?localDateTime(item.scheduledAt):'')} onChange={e=>setScheduleAt(old=>({...old,[item.id]:e.target.value}))} className="rounded-lg border border-czar-border bg-czar-bg px-2 py-2 text-[10px] text-czar-text"/><button disabled={busy!==null||!connected(item.channelId)||!(scheduleAt[item.id]||item.scheduledAt)} onClick={()=>void schedule(item.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-3 py-2 text-[10px] text-czar-text disabled:opacity-40"><CalendarClock size={12}/>{busy==='schedule'+item.id?'Agendando…':item.status==='failed'?'Retomar agendamento':'Agendar'}</button></>}</div>}
            {!connected(item.channelId)&&<p className="mt-3 text-[10px] text-amber-300">Conecte o canal correspondente em Configurações para habilitar o envio.</p>}
            {item.status==='uploading'&&<p className="mt-2 text-[10px] text-czar-muted">Dados enviados: {Math.round(item.bytesUploaded/1024/1024)} MB · tentativas: {item.attempts}</p>}
          </div>)}</div>}
        </Card>
      </div>
      <div className="space-y-4">
        <Card title="Preparar publicação">
          <p className="text-[11px] leading-relaxed text-czar-muted">Somente produções com MP4 final, pacote SEO e thumbnail selecionada aparecem aqui. O envio só começa após sua ação explícita.</p>
          <label className="mt-4 block text-[10px] text-czar-muted">Privacidade padrão<select value={privacy} onChange={e=>setPrivacy(e.target.value as typeof privacy)} className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs text-czar-text"><option value="private">Privado</option><option value="unlisted">Não listado</option><option value="public">Público</option></select></label>
          {ready.length===0?<p className="mt-4 rounded-lg border border-dashed border-czar-border p-4 text-center text-[10px] text-czar-faint">Nenhuma produção pronta para publicação.</p>:<div className="mt-3 space-y-2">{ready.map(p=><div key={p.id} className="rounded-lg border border-czar-border bg-black/20 p-3"><p className="text-xs font-medium">{p.seo?.title??p.topic}</p><p className="mt-1 text-[10px] text-czar-muted">{p.channelName} · Produção #{p.id}</p><p className="mt-1 text-[9px] text-czar-faint">{connected(p.channelId)?'Canal conectado':'Canal ainda não conectado'} · MP4 + SEO + capa prontos</p><button disabled={busy!==null} onClick={()=>void createDraft(p.id)} className="mt-3 w-full rounded-lg border border-czar-border px-3 py-2 text-[10px] font-semibold text-czar-text disabled:opacity-40">{busy==='create'+p.id?'Criando…':'Criar rascunho'}</button></div>)}</div>}
        </Card>
        <Card title="Regras do YouTube"><ul className="space-y-2 text-[10px] leading-relaxed text-czar-muted"><li>• Agendamentos são enviados como privados com publishAt no horário escolhido.</li><li>• O YouTube exige ao menos 15 minutos de antecedência para programar um vídeo.</li><li>• Vídeos públicos podem exigir verificação do projeto Google e auditoria da API.</li><li>• Uma falha no envio não é tratada como publicação concluída.</li></ul></Card>
      </div>
    </div>
  </>
}
