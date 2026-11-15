import { useCallback, useEffect, useState } from 'react'
import { Activity, BarChart3, Eye, MessageCircle, RefreshCw, Users, Video } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import { useChannelWorkspace } from '../contexts/ChannelWorkspace'

type Channel={id:number;name:string;youtubeChannelId:string|null;connectedAccount:string|null}
type AnalyticsData={
  channel:{id:string;title:string;subscriberCount:number|null;viewCount:number;videoCount:number}
  period:{startDate:string;endDate:string;days:number}
  summary:{views:number;watchMinutes:number;subscribersGained:number;subscribersLost:number;netSubscribers:number;likes:number;comments:number;shares:number;averageViewDuration:number}
  daily:Array<{date:string;views:number;watchMinutes:number;subscribersGained:number;subscribersLost:number;likes:number;comments:number;shares:number}>
  videos:Array<{videoId:string;title:string;views:number;watchMinutes:number;averageViewDuration:number;likes:number;comments:number;shares:number}>
  notice?:string|null
}
const compact=(n:number)=>Intl.NumberFormat('pt-BR',{notation:'compact',maximumFractionDigits:1}).format(n)
const duration=(seconds:number)=>{const s=Math.round(seconds);return `${Math.floor(s/60)}m ${s%60}s`}

export default function Analytics(){
  const {activeChannel}=useChannelWorkspace()
  const [channels,setChannels]=useState<Channel[]>([])
  const [channelId,setChannelId]=useState<number|null>(null)
  const [days,setDays]=useState(28)
  const [data,setData]=useState<AnalyticsData|null>(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const loadChannels=useCallback(async()=>{
    try{
      const connected=activeChannel.youtubeChannelId&&activeChannel.connectedAccount?[activeChannel as Channel]:[]
      setChannels(connected)
      setChannelId(connected[0]?.id??null)
      setData(null)
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar o canal.')}
  },[activeChannel])
  useEffect(()=>{void loadChannels()},[loadChannels])
  const load=useCallback(async()=>{
    if(!channelId)return
    setLoading(true);setError(null)
    try{const result=await ipc('analytics:youtube',{channelId,days});setData(result as AnalyticsData)}
    catch(e){setData(null);setError(e instanceof Error?e.message:'Falha ao consultar o YouTube Analytics.')}
    finally{setLoading(false)}
  },[channelId,days])
  useEffect(()=>{void load()},[load])
  const metrics=data?.summary
  return <>
    <PageHeader title="Analytics" subtitle="Dados reais da YouTube Analytics API e estatísticas atuais do canal." actions={<button onClick={()=>void load()} disabled={!channelId||loading} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted disabled:opacity-40"><RefreshCw size={13} className={loading?'animate-spin':''}/> Atualizar</button>}/>
    {channels.length===0?<Card title="Conecte um canal"><p className="text-xs leading-relaxed text-czar-muted">Nenhum canal autorizado foi encontrado. Configure o OAuth Google em Configurações e conecte sua conta do YouTube para consultar métricas reais.</p><a href="#/configuracoes" className="mt-3 inline-block rounded-lg border border-czar-border px-3 py-2 text-[11px] text-czar-text">Abrir Configurações</a></Card>:<>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <label className="min-w-[220px] flex-1 text-[10px] text-czar-muted">Canal<select value={channelId??''} onChange={e=>setChannelId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs text-czar-text">{channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <div className="flex rounded-lg border border-czar-border p-1">{[7,28,90,365].map(value=><button key={value} onClick={()=>setDays(value)} className={'rounded-md px-3 py-2 text-[10px] '+(days===value?'bg-white text-black':'text-czar-muted hover:text-white')}>{value} dias</button>)}</div>
      </div>
      {error&&<div role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-300">{error}</div>}
      {loading&&!data?<div className="py-16 text-center text-xs text-czar-muted">Consultando YouTube Analytics…</div>:data?<>
        {data.notice&&<div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.045] p-4"><Activity size={16} className="mt-0.5 shrink-0 text-amber-300"/><div><p className="text-xs font-medium text-amber-200">Relatórios detalhados indisponíveis</p><p className="mt-1 text-[11px] leading-relaxed text-czar-muted">{data.notice}</p><a className="mt-2 inline-block text-[10px] font-medium text-white underline underline-offset-4" href="https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com" target="_blank" rel="noreferrer">Abrir YouTube Analytics API no Google Cloud</a></div></div>}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{data.channel.title}</p><p className="mt-1 text-[10px] text-czar-muted">{data.period.startDate} até {data.period.endDate} · dados da API do YouTube</p></div><span className="rounded-full border border-czar-border px-2.5 py-1 text-[9px] text-czar-muted">Canal conectado</span></div>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Card><div className="flex items-center gap-2 text-czar-muted"><Eye size={14}/><span className="text-[10px]">Visualizações</span></div><p className="mt-2 text-2xl font-semibold tabular-nums">{compact(metrics!.views)}</p><p className="mt-1 text-[9px] text-czar-faint">No período selecionado</p></Card>
          <Card><div className="flex items-center gap-2 text-czar-muted"><Activity size={14}/><span className="text-[10px]">Tempo assistido</span></div><p className="mt-2 text-2xl font-semibold tabular-nums">{compact(metrics!.watchMinutes/60)} h</p><p className="mt-1 text-[9px] text-czar-faint">Média {duration(metrics!.averageViewDuration)} por visualização</p></Card>
          <Card><div className="flex items-center gap-2 text-czar-muted"><Users size={14}/><span className="text-[10px]">Inscritos líquidos</span></div><p className="mt-2 text-2xl font-semibold tabular-nums">{metrics!.netSubscribers>=0?'+':''}{compact(metrics!.netSubscribers)}</p><p className="mt-1 text-[9px] text-czar-faint">{compact(metrics!.subscribersGained)} ganhos · {compact(metrics!.subscribersLost)} perdidos</p></Card>
          <Card><div className="flex items-center gap-2 text-czar-muted"><BarChart3 size={14}/><span className="text-[10px]">Inscritos atuais</span></div><p className="mt-2 text-2xl font-semibold tabular-nums">{data.channel.subscriberCount===null?'Oculto':compact(data.channel.subscriberCount)}</p><p className="mt-1 text-[9px] text-czar-faint">{compact(data.channel.viewCount)} views totais · {compact(data.channel.videoCount)} vídeos</p></Card>
        </div>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
          <Card title="Visualizações por dia"><div className="h-[280px] w-full">{data.daily.length?<ResponsiveContainer width="100%" height="100%"><AreaChart data={data.daily} margin={{top:10,right:12,left:0,bottom:0}}><defs><linearGradient id="viewsGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffffff" stopOpacity={0.24}/><stop offset="100%" stopColor="#ffffff" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#242424" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={{fill:'#777',fontSize:9}} tickFormatter={v=>String(v).slice(5)} axisLine={false} tickLine={false}/><YAxis tick={{fill:'#777',fontSize:9}} tickFormatter={compact} axisLine={false} tickLine={false}/><Tooltip contentStyle={{background:'#111',border:'1px solid #333',borderRadius:8,fontSize:11}} labelStyle={{color:'#aaa'}} formatter={(value)=>[compact(Number(value)),'Visualizações']}/><Area type="monotone" dataKey="views" stroke="#e5e5e5" strokeWidth={2} fill="url(#viewsGradient)"/></AreaChart></ResponsiveContainer>:<div className="flex h-full items-center justify-center text-xs text-czar-faint">Sem dados diários para este período.</div>}</div></Card>
          <Card title="Engajamento no período"><div className="space-y-4 pt-2">{[{label:'Curtidas',value:metrics!.likes},{label:'Comentários',value:metrics!.comments},{label:'Compartilhamentos',value:metrics!.shares}].map(item=><div key={item.label}><div className="flex justify-between text-xs"><span className="text-czar-muted">{item.label}</span><strong>{compact(item.value)}</strong></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-czar-bg"><div className="h-full rounded-full bg-white" style={{width:`${Math.min(100,metrics!.views?item.value/metrics!.views*100:0)}%`}}/></div></div>)}</div></Card>
        </div>
        <Card title="Vídeos com melhor desempenho"><div className="divide-y divide-czar-border">{data.videos.length?data.videos.map((video,index)=><div key={video.videoId} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><span className="text-xs text-czar-faint">{String(index+1).padStart(2,'0')}</span><div className="min-w-0"><a href={'https://www.youtube.com/watch?v='+video.videoId} target="_blank" rel="noreferrer" className="block truncate text-xs font-medium hover:underline">{video.title}</a><p className="mt-1 text-[9px] text-czar-faint">Média assistida {duration(video.averageViewDuration)} · {compact(video.likes)} curtidas</p></div></div><div className="shrink-0 text-right"><p className="text-xs font-semibold">{compact(video.views)} views</p><p className="mt-1 text-[9px] text-czar-muted">{compact(video.watchMinutes)} min assistidos</p></div></div>):<p className="py-6 text-center text-xs text-czar-faint">Nenhum vídeo retornado pela API neste período.</p>}</div></Card>
      </>:null}
    </>}
  </>
}
