import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, AudioLines, Check, Clock3, Headphones, LoaderCircle, Play, RefreshCw, Trash2, Volume2, WandSparkles } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import type { IpcOutput } from '@czar/shared'

type Voice = IpcOutput<'narration:voices'>[number]
type Asset = IpcOutput<'narration:list'>[number]
type Usage = IpcOutput<'narration:usage'>
type Model = 'eleven_multilingual_v2' | 'eleven_turbo_v2_5' | 'eleven_flash_v2_5'

const modelLabels: Record<Model,string> = {
  eleven_multilingual_v2: 'Multilingual v2 · qualidade',
  eleven_turbo_v2_5: 'Turbo v2.5 · equilibrado',
  eleven_flash_v2_5: 'Flash v2.5 · rápido'
}
const bytes = (n:number|null) => !n ? '—' : n < 1024*1024 ? `${(n/1024).toFixed(0)} KB` : `${(n/1024/1024).toFixed(1)} MB`
const formatDate = (date:Date|string) => new Date(date).toLocaleString('pt-BR')
const audioUrl = (base64:string,mime:string) => {
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i=0;i<raw.length;i++) bytes[i] = raw.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes.buffer],{type:mime}))
}

export default function Narracao() {
  const [voices,setVoices] = useState<Voice[]>([])
  const [usage,setUsage] = useState<Usage|null>(null)
  const [assets,setAssets] = useState<Asset[]>([])
  const [voiceId,setVoiceId] = useState('')
  const [modelId,setModelId] = useState<Model>('eleven_multilingual_v2')
  const [text,setText] = useState('')
  const [stability,setStability] = useState(0.5)
  const [similarity,setSimilarity] = useState(0.75)
  const [style,setStyle] = useState(0)
  const [speakerBoost,setSpeakerBoost] = useState(true)
  const [busy,setBusy] = useState<string|null>(null)
  const [notice,setNotice] = useState<{kind:'ok'|'error';text:string}|null>(null)
  const [playingId,setPlayingId] = useState<number|null>(null)
  const [playingUrl,setPlayingUrl] = useState<string|null>(null)

  const refresh = useCallback(async()=>{
    try {
      const [v,u,a] = await Promise.all([ipc('narration:voices'),ipc('narration:usage'),ipc('narration:list')])
      setVoices(v);setUsage(u);setAssets(a)
      setVoiceId((current)=>current||v[0]?.voiceId||'')
    } catch(e) {
      setNotice({kind:'error',text:e instanceof Error?e.message:'Não foi possível carregar o ElevenLabs. Confira a chave em Configurações.'})
    }
  },[])
  useEffect(()=>{void refresh()},[refresh])
  useEffect(()=>()=>{if(playingUrl)URL.revokeObjectURL(playingUrl)},[playingUrl])

  async function play(asset:Asset) {
    setBusy('play'+asset.id);setNotice(null)
    try {
      const data=await ipc('narration:read',{id:asset.id})
      const url=audioUrl(data.base64,data.mime)
      setPlayingUrl((old)=>{if(old)URL.revokeObjectURL(old);return url})
      setPlayingId(asset.id)
    } catch(e) {setNotice({kind:'error',text:e instanceof Error?e.message:'Não foi possível abrir o áudio.'})}
    finally {setBusy(null)}
  }
  async function generate() {
    if(!voiceId){setNotice({kind:'error',text:'Selecione uma voz antes de gerar.'});return}
    if(!text.trim()){setNotice({kind:'error',text:'Digite o texto da narração.'});return}
    setBusy('generate');setNotice(null)
    try {
      const result=await ipc('narration:generate',{text,voiceId,modelId,settings:{stability,similarityBoost:similarity,style,speakerBoost}})
      setNotice({kind:'ok',text:result.duplicate?'Esse áudio já existia na biblioteca.':`Narração gerada e salva. ${result.characters.toLocaleString('pt-BR')} caracteres processados.`})
      const [data,history,accountUsage]=await Promise.all([ipc('narration:read',{id:result.asset.id}),ipc('narration:list'),ipc('narration:usage')])
      setAssets(history);setUsage(accountUsage)
      const url=audioUrl(data.base64,data.mime)
      setPlayingUrl((old)=>{if(old)URL.revokeObjectURL(old);return url})
      setPlayingId(result.asset.id)
    } catch(e) {setNotice({kind:'error',text:e instanceof Error?e.message:'Falha ao gerar a narração.'})}
    finally {setBusy(null)}
  }
  async function remove(asset:Asset) {
    if(!window.confirm('Excluir esta narração da Biblioteca?'))return
    setBusy('remove'+asset.id)
    try {
      await ipc('narration:remove',{id:asset.id})
      setAssets((old)=>old.filter((item)=>item.id!==asset.id))
      if(playingId===asset.id){setPlayingId(null);setPlayingUrl((old)=>{if(old)URL.revokeObjectURL(old);return null})}
      setNotice({kind:'ok',text:'Narração removida.'})
    } catch(e) {setNotice({kind:'error',text:e instanceof Error?e.message:'Não foi possível excluir a narração.'})}
    finally {setBusy(null)}
  }

  const percent=usage&&usage.characterLimit>0?Math.min(100,usage.characterCount/usage.characterLimit*100):0
  const selectedVoice=voices.find((voice)=>voice.voiceId===voiceId)

  return <>
    <PageHeader title="Narração" subtitle="Gere vozes com ElevenLabs e salve os áudios diretamente na Biblioteca." actions={<button onClick={()=>void refresh()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:bg-czar-hover"><RefreshCw size={14}/> Atualizar</button>}/>
    {notice&&<div role="status" className={'mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-xs '+(notice.kind==='ok'?'border-czar-ok/30 bg-czar-ok/10 text-czar-ok':'border-czar-danger/30 bg-czar-danger/10 text-czar-danger')}>{notice.kind==='ok'?<Check size={15}/>:<AlertCircle size={15}/>}<span>{notice.text}</span></div>}
    <div className="mb-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card title="Criar narração">
        <label className="mb-2 block text-xs font-medium">Texto para narrar</label>
        <textarea value={text} onChange={(e)=>setText(e.target.value)} maxLength={5000} rows={8} placeholder="Cole aqui o roteiro ou trecho que deseja transformar em voz..." className="w-full resize-y rounded-lg border border-czar-border bg-czar-bg p-3 text-sm leading-relaxed outline-none focus:border-white/40"/>
        <div className="mt-2 flex justify-between text-[10px] text-czar-faint"><span>Limite por geração: 5.000 caracteres</span><span>{text.length.toLocaleString('pt-BR')} / 5.000</span></div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <div><label className="mb-2 block text-xs font-medium">Voz</label><select value={voiceId} onChange={(e)=>setVoiceId(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs">{voices.map((v)=><option key={v.voiceId} value={v.voiceId}>{v.name} · {v.category}</option>)}</select>{selectedVoice&&<p className="mt-1 text-[10px] text-czar-faint">{Object.entries(selectedVoice.labels).slice(0,3).map(([k,v])=>k+': '+v).join(' · ')}</p>}</div>
          <div><label className="mb-2 block text-xs font-medium">Modelo</label><select value={modelId} onChange={(e)=>setModelId(e.target.value as Model)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs">{Object.entries(modelLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></div>
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <label className="text-xs">Estabilidade <span className="float-right text-czar-muted">{stability.toFixed(2)}</span><input type="range" min="0" max="1" step="0.05" value={stability} onChange={(e)=>setStability(Number(e.target.value))} className="mt-2 w-full accent-white"/></label>
          <label className="text-xs">Similaridade <span className="float-right text-czar-muted">{similarity.toFixed(2)}</span><input type="range" min="0" max="1" step="0.05" value={similarity} onChange={(e)=>setSimilarity(Number(e.target.value))} className="mt-2 w-full accent-white"/></label>
          <label className="text-xs">Estilo <span className="float-right text-czar-muted">{style.toFixed(2)}</span><input type="range" min="0" max="1" step="0.05" value={style} onChange={(e)=>setStyle(Number(e.target.value))} className="mt-2 w-full accent-white"/></label>
        </div>
        <label className="mt-4 inline-flex items-center gap-2 text-xs text-czar-muted"><input type="checkbox" checked={speakerBoost} onChange={(e)=>setSpeakerBoost(e.target.checked)} className="accent-white"/> Speaker Boost</label>
        <button disabled={busy!==null||!text.trim()||!voiceId} onClick={()=>void generate()} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-3 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-50">{busy==='generate'?<LoaderCircle size={15} className="animate-spin"/>:<WandSparkles size={15}/>} {busy==='generate'?'Gerando áudio...':'Gerar narração'}</button>
      </Card>
      <div className="space-y-4">
        <Card title="Uso da conta">
          {usage?<><div className="flex items-end justify-between"><div><p className="text-2xl font-semibold tabular-nums">{usage.characterCount.toLocaleString('pt-BR')}</p><p className="text-[10px] text-czar-muted">caracteres utilizados</p></div><p className="text-xs text-czar-muted">{usage.characterLimit.toLocaleString('pt-BR')} disponíveis no limite</p></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-czar-bg"><div className="h-full rounded-full bg-white" style={{width:percent+'%'}}/></div><p className="mt-2 text-[10px] text-czar-faint">{usage.tier||'Plano da conta'}{usage.resetAt?' · Renovação '+formatDate(usage.resetAt):''}</p></>:<p className="text-xs text-czar-muted">Uso indisponível. Confira a conexão ElevenLabs.</p>}
        </Card>
        <Card title="Voz selecionada">
          {selectedVoice?<><div className="flex items-center gap-3"><div className="rounded-lg border border-czar-border bg-czar-bg p-3"><Volume2 size={20}/></div><div><p className="text-sm font-medium">{selectedVoice.name}</p><p className="text-[10px] text-czar-muted">{selectedVoice.category}</p></div></div>{selectedVoice.previewUrl&&<audio controls src={selectedVoice.previewUrl} className="mt-4 w-full"/>}</>:<p className="text-xs text-czar-muted">Nenhuma voz carregada. Configure ElevenLabs em Configurações.</p>}
        </Card>
        <Card title="Reprodução">
          {playingUrl?<><div className="mb-2 flex items-center gap-2 text-xs text-czar-muted"><Headphones size={15}/> {assets.find((a)=>a.id===playingId)?.tags?.[0]||'Narração gerada'}</div><audio key={playingUrl} controls autoPlay src={playingUrl} className="w-full"/></>:<div className="flex min-h-20 items-center justify-center gap-2 text-xs text-czar-faint"><AudioLines size={18}/> Gere ou selecione uma narração para ouvir.</div>}
        </Card>
      </div>
    </div>
    <Card title={'Histórico de narrações ('+assets.length+')'}>
      {assets.length?<div className="divide-y divide-czar-border">{assets.map((asset)=><div key={asset.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
        <div className="rounded-lg border border-czar-border bg-czar-bg p-3"><AudioLines size={18} className="text-zinc-300"/></div>
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{asset.tags?.join(' · ')||'Narração ElevenLabs'}</p><p className="mt-1 text-[10px] text-czar-muted">{formatDate(asset.createdAt)} · {bytes(asset.sizeBytes)} · {asset.durationSec?Math.round(asset.durationSec)+'s':'duração não calculada'}</p></div>
        <button disabled={busy==='play'+asset.id} onClick={()=>void play(asset)} className="inline-flex items-center gap-1.5 rounded-lg border border-czar-border px-3 py-2 text-[11px] hover:bg-czar-hover disabled:opacity-50">{busy==='play'+asset.id?<LoaderCircle size={13} className="animate-spin"/>:<Play size={13}/>} Ouvir</button>
        <button disabled={busy==='remove'+asset.id} onClick={()=>void remove(asset)} aria-label="Excluir narração" className="rounded-lg border border-czar-border p-2 text-czar-muted hover:border-czar-danger/50 hover:text-czar-danger"><Trash2 size={14}/></button>
      </div>)}</div>:<div className="flex min-h-28 flex-col items-center justify-center text-center text-czar-faint"><Clock3 size={22}/><p className="mt-2 text-xs">Nenhuma narração gerada ainda.</p></div>}
    </Card>
  </>
}
