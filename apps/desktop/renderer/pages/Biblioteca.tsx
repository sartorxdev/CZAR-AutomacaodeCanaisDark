import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, AudioLines, Download, ExternalLink, FileImage, Film, LoaderCircle, Play, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'
import type { IpcOutput } from '@czar/shared'

type SearchResult = IpcOutput<'assets:search'>[number]
type Asset = IpcOutput<'assets:list'>[number]
type Provider = 'all' | 'pexels' | 'pixabay' | 'wikimedia'
type Kind = 'all' | 'image' | 'video'

const providerName: Record<string,string> = { pexels:'Pexels', pixabay:'Pixabay', wikimedia:'Wikimedia Commons', elevenlabs:'ElevenLabs', local:'Arquivo local' }
const bytes = (n:number|null) => !n ? '—' : n < 1024*1024 ? `${(n/1024).toFixed(0)} KB` : `${(n/1024/1024).toFixed(1)} MB`

export default function Biblioteca() {
  const [query,setQuery] = useState('')
  const [provider,setProvider] = useState<Provider>('all')
  const [kind,setKind] = useState<Kind>('all')
  const [orientation,setOrientation] = useState<'landscape'|'portrait'|'square'>('landscape')
  const [results,setResults] = useState<SearchResult[]>([])
  const [assets,setAssets] = useState<Asset[]>([])
  const [busy,setBusy] = useState<string|null>(null)
  const [notice,setNotice] = useState<{type:'ok'|'error';text:string}|null>(null)
  const [tab,setTab] = useState<'search'|'library'>('search')
  const [audioUrl,setAudioUrl] = useState<string|null>(null)
  useEffect(()=>()=>{if(audioUrl)URL.revokeObjectURL(audioUrl)},[audioUrl])
  const refresh = useCallback(async()=>{ try { setAssets(await ipc('assets:list')) } catch(e) { setNotice({type:'error',text:e instanceof Error?e.message:'Falha ao carregar biblioteca.'}) } },[])
  useEffect(()=>{void refresh()},[refresh])
  const filtered = useMemo(()=>assets,[assets])
  async function importLocal() {
    setBusy('import');setNotice(null)
    try { const result=await ipc('assets:import-local');setNotice({type:'ok',text:result.duplicate?'Este arquivo já está na biblioteca.':'Arquivo local importado. A licença precisa ser verificada antes de publicar.'});await refresh();setTab('library') }
    catch(e){setNotice({type:'error',text:e instanceof Error?e.message:'Falha ao importar arquivo.'})}
    finally{setBusy(null)}
  }

  async function search() {
    if(query.trim().length<2){setNotice({type:'error',text:'Digite pelo menos 2 caracteres para pesquisar.'});return}
    setBusy('search');setNotice(null)
    try { const found=await ipc('assets:search',{query:query.trim(),provider,kind,orientation,page:1,perPage:24});setResults(found);if(!found.length)setNotice({type:'error',text:'Nenhum resultado. Confira as chaves Pexels/Pixabay ou tente outra busca.'}) }
    catch(e){setNotice({type:'error',text:e instanceof Error?e.message:'Falha na pesquisa.'})}
    finally{setBusy(null)}
  }
  async function download(item:SearchResult) {
    setBusy(item.provider+item.providerAssetId);setNotice(null)
    try { const result=await ipc('assets:download',item);setNotice({type:'ok',text:result.duplicate?'Esse arquivo já está na biblioteca.':'Arquivo baixado e registrado na biblioteca.'});await refresh() }
    catch(e){setNotice({type:'error',text:e instanceof Error?e.message:'Falha ao baixar recurso.'})}
    finally{setBusy(null)}
  }
  async function playNarration(item:Asset) {
    setBusy('play'+item.id)
    try {
      const data=await ipc('narration:read',{id:item.id})
      const raw=atob(data.base64);const bytes=new Uint8Array(raw.length)
      for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
      const url=URL.createObjectURL(new Blob([bytes.buffer],{type:data.mime}))
      setAudioUrl((old)=>{if(old)URL.revokeObjectURL(old);return url})
    } catch(e) {setNotice({type:'error',text:e instanceof Error?e.message:'Não foi possível reproduzir a narração.'})}
    finally {setBusy(null)}
  }
  async function remove(item:Asset) {
    if(!window.confirm('Excluir este arquivo da biblioteca local?'))return
    setBusy('remove'+item.id)
    try{await ipc('assets:remove',{id:item.id});await refresh();setNotice({type:'ok',text:'Arquivo removido.'})}
    catch(e){setNotice({type:'error',text:e instanceof Error?e.message:'Falha ao remover arquivo.'})}
    finally{setBusy(null)}
  }

  return <>
    <PageHeader title="Biblioteca" subtitle="Pesquise, baixe e organize recursos visuais com origem e licença registradas." actions={<><button disabled={busy==='import'} onClick={()=>void importLocal()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:bg-czar-hover disabled:opacity-50"><Upload size={14}/> Importar arquivo</button><button onClick={()=>void refresh()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:bg-czar-hover"><RefreshCw size={14}/> Atualizar</button></>}/>
    {notice&&<div role="status" className={`mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-xs ${notice.type==='ok'?'border-czar-ok/30 bg-czar-ok/10 text-czar-ok':'border-czar-danger/30 bg-czar-danger/10 text-czar-danger'}`}>{notice.type==='ok'?<Download size={15}/>:<AlertCircle size={15}/>}<span>{notice.text}</span></div>}
    <div className="mb-5 flex gap-2 border-b border-czar-border">
      <button onClick={()=>setTab('search')} className={`px-3 py-2 text-xs ${tab==='search'?'border-b-2 border-white text-white':'text-czar-muted'}`}>Pesquisar recursos</button>
      <button onClick={()=>{setTab('library');void refresh()}} className={`px-3 py-2 text-xs ${tab==='library'?'border-b-2 border-white text-white':'text-czar-muted'}`}>Minha biblioteca ({assets.length})</button>
    </div>
    {tab==='search'?<>
      <Card title="Pesquisa de mídia">
        <form onSubmit={e=>{e.preventDefault();void search()}} className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(240px,1fr)_150px_130px_140px_auto]">
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-czar-faint"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Ex.: floresta tropical, cidade à noite..." className="w-full rounded-lg border border-czar-border bg-czar-bg py-2.5 pl-9 pr-3 text-xs outline-none focus:border-white/40"/></div>
          <select value={provider} onChange={e=>setProvider(e.target.value as Provider)} className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="all">Todos provedores</option><option value="pexels">Pexels</option><option value="pixabay">Pixabay</option><option value="wikimedia">Wikimedia</option></select>
          <select value={kind} onChange={e=>setKind(e.target.value as Kind)} className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="all">Imagem e vídeo</option><option value="image">Imagens</option><option value="video">Vídeos</option></select>
          <select value={orientation} onChange={e=>setOrientation(e.target.value as typeof orientation)} className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs"><option value="landscape">Horizontal</option><option value="portrait">Vertical</option><option value="square">Quadrado</option></select>
          <button disabled={busy==='search'} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-medium text-black disabled:opacity-50">{busy==='search'?<LoaderCircle size={14} className="animate-spin"/>:<Search size={14}/>} Pesquisar</button>
        </form>
        <p className="mt-3 text-[10px] text-czar-faint">Pexels e Pixabay exigem suas chaves em Configurações. Wikimedia Commons pode ser pesquisado sem chave. Os resultados são limitados a 24 por provedor.</p>
      </Card>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {results.map(item=><article key={item.provider+item.providerAssetId} className="overflow-hidden rounded-xl border border-czar-border bg-czar-surface">
          <div className="relative aspect-video overflow-hidden bg-czar-bg"><div className="absolute inset-0 flex items-center justify-center text-czar-faint"><FileImage size={30}/></div>{item.previewUrl&&<img src={item.previewUrl} alt={item.title} loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.style.display='none'}} className="relative z-[1] h-full w-full object-cover"/>}<span className="absolute left-2 top-2 z-[2] rounded bg-black/80 px-2 py-1 text-[10px]">{item.kind==='video'?'VÍDEO':'IMAGEM'}</span></div>
          <div className="p-3"><div className="flex items-start justify-between gap-2"><h3 className="line-clamp-2 text-xs font-medium">{item.title}</h3><span className="shrink-0 text-[10px] text-czar-faint">{providerName[item.provider]}</span></div>
            <p className="mt-1 truncate text-[10px] text-czar-muted">Por {item.author} · {item.width??'?'} × {item.height??'?'}</p>
            <p className="mt-1 truncate text-[10px] text-czar-faint">{item.license}{item.attributionRequired?' · crédito obrigatório':''}</p>
            <div className="mt-3 flex gap-2"><button disabled={busy===item.provider+item.providerAssetId} onClick={()=>void download(item)} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-[11px] font-medium text-black disabled:opacity-50">{busy===item.provider+item.providerAssetId?<LoaderCircle size={13} className="animate-spin"/>:<Download size={13}/>} Baixar</button><button onClick={()=>window.open(item.sourceUrl,'_blank','noopener,noreferrer')} aria-label="Abrir origem" className="rounded-lg border border-czar-border px-3 text-czar-muted hover:bg-czar-hover"><ExternalLink size={13}/></button></div>
          </div>
        </article>)}
      </div>
      {!results.length&&<div className="mt-5 flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-czar-border text-center"><Search size={24} className="text-czar-faint"/><p className="mt-3 text-xs text-czar-muted">Pesquise imagens e vídeos para usar nas produções.</p></div>}
      <div className="mt-4 flex flex-wrap gap-4 text-[10px] text-czar-faint"><a href="https://www.pexels.com" target="_blank" rel="noreferrer" className="underline">Photos and videos provided by Pexels</a><a href="https://pixabay.com" target="_blank" rel="noreferrer" className="underline">Content from Pixabay</a><a href="https://commons.wikimedia.org" target="_blank" rel="noreferrer" className="underline">Media from Wikimedia Commons</a></div>
    </>:<>
      <div className="mb-3 flex items-center justify-between"><p className="text-xs text-czar-muted">{filtered.length} arquivos registrados</p><button onClick={()=>void refresh()} className="text-xs text-czar-muted hover:text-white"><RefreshCw size={13}/></button></div>
      {audioUrl&&<div className="mb-3 rounded-xl border border-czar-border bg-czar-surface p-3"><p className="mb-2 flex items-center gap-2 text-xs text-czar-muted"><AudioLines size={14}/> Reprodução da narração</p><audio controls autoPlay src={audioUrl} className="w-full"/></div>}
      <div className="overflow-hidden rounded-xl border border-czar-border">
        {filtered.length?filtered.map(item=><div key={item.id} className="flex items-center gap-3 border-b border-czar-border bg-czar-surface p-3 last:border-0">
          <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded bg-czar-bg">{item.thumbPath?<img src={item.thumbPath} className="h-full w-full object-cover" alt=""/>:item.kind==='video'?<Film size={22} className="text-czar-faint"/>:item.kind==='narration'||item.kind==='audio'?<AudioLines size={22} className="text-czar-faint"/>:<FileImage size={22} className="text-czar-faint"/>}</div>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{item.tags?.join(', ')||item.path.split('/').pop()}</p><p className="mt-1 truncate text-[10px] text-czar-muted">{providerName[item.provider]} · {item.author||'Autor não informado'} · {bytes(item.sizeBytes)}</p><p className="mt-1 truncate text-[10px] text-czar-faint">{item.license||'Licença não informada'}{item.attributionRequired?' · atribuição necessária':''}</p><p className="mt-1 truncate text-[10px] text-czar-faint">{item.path}</p></div>
          <div className="flex shrink-0 gap-2">{item.kind==='narration'&&<button disabled={busy==='play'+item.id} onClick={()=>void playNarration(item)} aria-label="Ouvir narração" className="rounded-lg border border-czar-border p-2 text-czar-muted hover:bg-czar-hover disabled:opacity-50">{busy==='play'+item.id?<LoaderCircle size={14} className="animate-spin"/>:<Play size={14}/>}</button>}<button onClick={()=>item.sourceUrl&&window.open(item.sourceUrl,'_blank','noopener,noreferrer')}  disabled={!item.sourceUrl} className="rounded-lg border border-czar-border p-2 text-czar-muted hover:bg-czar-hover"><ExternalLink size={14}/></button><button disabled={busy==='remove'+item.id} onClick={()=>void remove(item)} className="rounded-lg border border-czar-border p-2 text-czar-muted hover:border-czar-danger/50 hover:text-czar-danger"><Trash2 size={14}/></button></div>
        </div>):<div className="flex min-h-48 flex-col items-center justify-center bg-czar-surface text-center"><FileImage size={25} className="text-czar-faint"/><p className="mt-3 text-xs text-czar-muted">Sua biblioteca está vazia.</p><p className="mt-1 text-[10px] text-czar-faint">Pesquise e baixe recursos para vê-los aqui.</p></div>}
      </div>
    </>}
  </>
}
