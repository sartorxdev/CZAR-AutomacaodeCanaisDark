import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, AlertCircle, Check, ChevronRight, CirclePlus, Clock3, ExternalLink, FileClock, Layers, LoaderCircle, Plus, RefreshCw, Save, Sparkles, Trash2, Video, Clapperboard, Film, BookOpen, Landmark, Microscope, Ghost, Globe, Gamepad2, Rocket, Camera, Music, Trophy, Compass, Atom } from 'lucide-react'
import { BUILTIN_PRESETS, type EditingProfile } from '@czar/shared'
import { ipc } from '../hooks/useIpc'
import { Card, PageHeader } from '../components/ui'

type MoldRow = { id: number; name: string; description: string; emoji:string; presetKey: string | null; profile: EditingProfile; resolution: '1920x1080' | '1080x1920'; fps: number; updatedAt: Date; referenceCount: number }
type MoldDetail = MoldRow & { references: Array<{ id: number; title: string; channelTitle: string; url: string; analysis: unknown; createdAt: Date }>; history: Array<{ id: number; note: string; createdAt: Date; profile: EditingProfile }> }

const MOLD_EMOJIS=['🎬','🎥','📽️','🎞️','🎭','👻','🔎','🏛️','🔬','🌍','🎮','🚀','📚','🧠','🕵️','⚔️','🏆','🎧','🌌','🧪','🦖','🗺️','💡','🔥','✨']
function MoldIcon({emoji}:{emoji?:string}){return <span aria-hidden="true" className="text-[25px] leading-none">{emoji||'🎬'}</span>}
function presetEmoji(key:string){const k=key.toLowerCase();return k.includes('history')?'🏛️':k.includes('science')?'🔬':k.includes('mystery')?'👁️':k.includes('gaming')?'🎮':k.includes('documentary')?'🎬':'✨'}
function EmojiSelect({value,onChange}:{value:string;onChange:(value:string)=>void}){
  return <select aria-label="Ícone do molde" value={value} onChange={e=>onChange(e.target.value)} className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-lg outline-none focus:border-white/40">{MOLD_EMOJIS.map(emoji=><option key={emoji} value={emoji}>{emoji}</option>)}</select>
}

export default function Moldes() {
  const [molds, setMolds] = useState<MoldRow[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [detail, setDetail] = useState<MoldDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newPreset, setNewPreset] = useState(BUILTIN_PRESETS[0].key)
  const [aiName,setAiName]=useState('')
  const [aiDescription,setAiDescription]=useState('')
  const [aiBrief,setAiBrief]=useState('')
  const [aiPreset,setAiPreset]=useState(BUILTIN_PRESETS[0].key)
  const [aiEmoji,setAiEmoji]=useState('🎬')
  const [editEmoji,setEditEmoji]=useState('🎬')
  const [selectedReferenceIds,setSelectedReferenceIds]=useState<number[]>([])
  const [referenceMoldName,setReferenceMoldName]=useState('')
  const [referenceMoldDescription,setReferenceMoldDescription]=useState('')
  const [referenceMoldEmoji,setReferenceMoldEmoji]=useState('🎥')
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [profileJson, setProfileJson] = useState('')
  const [extraInstructions, setExtraInstructions] = useState('')
  const [refUrl, setRefUrl] = useState('')
  const [refTitle, setRefTitle] = useState('')
  const [refChannel, setRefChannel] = useState('')
  const [refNotes, setRefNotes] = useState('')

  const selectedPreset = useMemo(() => BUILTIN_PRESETS.find((p) => p.key === newPreset) ?? BUILTIN_PRESETS[0], [newPreset])

  const refresh = useCallback(async (selectId?: number | null) => {
    setLoading(true)
    try {
      const rows = await ipc('molds:list') as MoldRow[]
      setMolds(rows)
      const id = selectId === undefined ? (selectedId && rows.some((m) => m.id === selectedId) ? selectedId : rows[0]?.id ?? null) : selectId
      setSelectedId(id)
      if (id) {
        const item = await ipc('molds:get', { id }) as MoldDetail
        setDetail(item)
        setEditName(item.name)
        setEditDescription(item.description)
        setEditEmoji(item.emoji||'🎬')
        setProfileJson(JSON.stringify(item.profile, null, 2))
      } else setDetail(null)
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível carregar os moldes.' })
    } finally { setLoading(false) }
  }, [selectedId])

  useEffect(() => { void refresh() }, []) // carga inicial

  async function selectMold(id: number) {
    setSelectedReferenceIds([])
    setSelectedId(id)
    setBusy('load')
    try {
      const item = await ipc('molds:get', { id }) as MoldDetail
      setDetail(item); setEditName(item.name); setEditDescription(item.description); setEditEmoji(item.emoji||'🎬'); setProfileJson(JSON.stringify(item.profile, null, 2))
    } catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'Falha ao abrir molde.' }) }
    finally { setBusy(null) }
  }

  async function importPreset(key: string) {
    setBusy('preset'); setNotice(null)
    try {
      const item = await ipc('molds:create-preset', { key }) as MoldRow
      setNotice({ ok: true, text: `Preset “${item.name}” disponível.` })
      await refresh(item.id)
    } catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'Falha ao importar preset.' }) }
    finally { setBusy(null) }
  }

  async function createCustom() {
    if (newName.trim().length < 2) { setNotice({ ok: false, text: 'Informe um nome com pelo menos 2 caracteres.' }); return }
    setBusy('create'); setNotice(null)
    try {
      const item = await ipc('molds:create', {
        name: newName.trim(), description: newDescription.trim(), profile: selectedPreset.profile,
        resolution: selectedPreset.resolution, fps: 30
      }) as MoldRow
      setNewName(''); setNewDescription('')
      setNotice({ ok: true, text: 'Molde criado.' })
      await refresh(item.id)
    } catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'Falha ao criar molde.' }) }
    finally { setBusy(null) }
  }

  async function createWithAI(){
    if(aiName.trim().length<2||aiBrief.trim().length<12){setNotice({ok:false,text:'Informe um nome e descreva o estilo desejado com pelo menos 12 caracteres.'});return}
    setBusy('create-ai');setNotice(null)
    try{
      const result=await ipc('molds:create-ai',{name:aiName.trim(),description:aiDescription.trim(),emoji:aiEmoji,creativeBrief:aiBrief.trim(),basePresetKey:aiPreset}) as {mold:MoldRow;usage:{model:string;inputTokens:number;outputTokens:number}}
      setAiName('');setAiDescription('');setAiBrief('')
      setNotice({ok:true,text:`Molde criado pela IA · ${result.usage.model} · ${result.usage.inputTokens+result.usage.outputTokens} tokens.`})
      await refresh(result.mold.id)
    }catch(error){setNotice({ok:false,text:error instanceof Error?error.message:'Não foi possível criar o molde com IA.'})}
    finally{setBusy(null)}
  }

  async function createFromReferences(){
    if(!detail){setNotice({ok:false,text:'Abra um molde antes de criar outro a partir das referências.'});return}
    if(selectedReferenceIds.length===0){setNotice({ok:false,text:'Marque pelo menos um vídeo na lista de referências.'});return}
    if(referenceMoldName.trim().length<2){setNotice({ok:false,text:'Informe um nome com pelo menos 2 caracteres para o novo molde.'});return}
    setBusy('create-from-references');setNotice(null)
    try{
      const result=await ipc('molds:create-from-references',{sourceMoldId:detail.id,referenceIds:selectedReferenceIds,name:referenceMoldName.trim(),description:referenceMoldDescription.trim(),emoji:referenceMoldEmoji,extraInstructions}) as {mold:MoldRow;referenceCount:number;usage:{model:string;inputTokens:number;outputTokens:number}}
      setSelectedReferenceIds([]);setReferenceMoldName('');setReferenceMoldDescription('')
      setNotice({ok:true,text:`Molde criado a partir de ${result.referenceCount} vídeo(s) · ${result.usage.model}.`})
      await refresh(result.mold.id)
    }catch(error){setNotice({ok:false,text:error instanceof Error?error.message:'Não foi possível criar um molde a partir das referências.'})}
    finally{setBusy(null)}
  }

  async function saveMold() {
    if (!detail) return
    setBusy('save'); setNotice(null)
    try {
      const profile = JSON.parse(profileJson) as EditingProfile
      await ipc('molds:update', { id: detail.id, name: editName, description: editDescription, emoji:editEmoji, profile, resolution: profile.visuals.aspectRatio === '9:16' ? '1080x1920' : '1920x1080', fps: detail.fps })
      setNotice({ ok: true, text: 'Molde e perfil atualizados.' })
      await refresh(detail.id)
    } catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'JSON inválido ou falha ao salvar.' }) }
    finally { setBusy(null) }
  }

  async function addReference() {
    if (!detail) return
    if (!refUrl.trim() || refTitle.trim().length < 2) { setNotice({ ok: false, text: 'Informe a URL e o título do vídeo.' }); return }
    setBusy('reference'); setNotice(null)
    try {
      await ipc('molds:add-reference', { moldId: detail.id, url: refUrl, title: refTitle, channelTitle: refChannel, notes: refNotes })
      setRefUrl(''); setRefTitle(''); setRefChannel(''); setRefNotes('')
      setNotice({ ok: true, text: 'Referência adicionada. Inclua anotações para orientar a análise.' })
      await refresh(detail.id)
    } catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'Falha ao adicionar referência.' }) }
    finally { setBusy(null) }
  }

  async function removeReference(referenceId: number) {
    if (!detail || !window.confirm('Remover esta referência do molde?')) return
    setBusy('reference')
    try { await ipc('molds:remove-reference', { moldId: detail.id, referenceId }); await refresh(detail.id) }
    catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'Falha ao remover referência.' }) }
    finally { setBusy(null) }
  }

  async function analyze() {
    if (!detail) return
    setBusy('analyze'); setNotice(null)
    try {
      const result = await ipc('molds:analyze', { id: detail.id, extraInstructions }) as { usage: { model: string; inputTokens: number; outputTokens: number } }
      setNotice({ ok: true, text: `Análise concluída com ${result.usage.model}. ${result.usage.inputTokens + result.usage.outputTokens} tokens utilizados.` })
      await refresh(detail.id)
    } catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'A análise falhou.' }) }
    finally { setBusy(null) }
  }

  async function removeMold() {
    if (!detail || !window.confirm(`Excluir o molde “${detail.name}” e suas referências?`)) return
    setBusy('delete')
    try { await ipc('molds:remove', { id: detail.id }); setNotice({ ok: true, text: 'Molde removido.' }); await refresh(null) }
    catch (error) { setNotice({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível excluir. O molde pode estar vinculado a uma produção.' }) }
    finally { setBusy(null) }
  }

  return (
    <>
      <PageHeader title="Moldes" subtitle="Sua biblioteca de estilos de edição. Crie moldes com IA, escolha uma identidade visual e reutilize em qualquer produção." actions={<button onClick={() => void refresh()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:bg-czar-hover"><RefreshCw size={14}/> Atualizar</button>} />
      {notice && <div role="status" className={`mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-xs ${notice.ok ? 'border-czar-ok/30 bg-czar-ok/10 text-czar-ok' : 'border-czar-danger/30 bg-czar-danger/10 text-czar-danger'}`}>{notice.ok ? <Check size={15}/> : <AlertCircle size={15}/>}<span>{notice.text}</span></div>}
      <div className="mb-5 grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,.65fr)]">
        <Card>
          <div className="mb-4 flex items-center gap-3"><div className="rounded-xl border border-czar-border bg-czar-elevated p-3"><Sparkles size={22}/></div><div><p className="text-sm font-semibold">Criar molde com IA</p><p className="mt-1 text-xs text-czar-muted">Descreva o estilo. O CZAR monta um perfil completo de edição.</p></div></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input value={aiName} onChange={e=>setAiName(e.target.value)} placeholder="Nome do molde" className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs outline-none focus:border-white/40"/>
            <input value={aiDescription} onChange={e=>setAiDescription(e.target.value)} placeholder="Descrição curta (opcional)" className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs outline-none focus:border-white/40"/>
            <div className="flex gap-2 sm:col-span-2"><EmojiSelect value={aiEmoji} onChange={setAiEmoji}/><select value={aiPreset} onChange={e=>setAiPreset(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs outline-none">{BUILTIN_PRESETS.map(p=><option key={p.key} value={p.key}>Base: {p.name}</option>)}</select></div>
            <textarea value={aiBrief} onChange={e=>setAiBrief(e.target.value)} rows={3} placeholder="Ex.: documentário cinematográfico, cortes a cada 5–7 segundos, imagens de arquivo, zooms discretos, trilha tensa, narração séria e legendas pequenas..." className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2.5 text-xs outline-none focus:border-white/40 sm:col-span-2"/>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3"><p className="text-[10px] text-czar-faint">Usa a conexão Anthropic configurada. A IA valida todos os parâmetros antes de salvar.</p><button disabled={busy==='create-ai'} onClick={()=>void createWithAI()} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-50">{busy==='create-ai'?<LoaderCircle size={14} className="animate-spin"/>:<Sparkles size={14}/>} Gerar molde</button></div>
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between"><div><p className="text-sm font-semibold">Estilos prontos</p><p className="mt-1 text-xs text-czar-muted">Adicione uma base à sua biblioteca.</p></div><span className="text-[10px] text-czar-faint">{BUILTIN_PRESETS.length} estilos</span></div>
          <div className="grid grid-cols-2 gap-2">{BUILTIN_PRESETS.map((p,i)=>{const imported=molds.some(m=>m.presetKey===p.key);return <button key={p.key} disabled={imported||busy==='preset'} onClick={()=>void importPreset(p.key)} className="group flex min-h-[84px] items-center gap-3 rounded-xl border border-czar-border bg-czar-bg p-3 text-left transition hover:border-white/30 hover:bg-czar-hover disabled:opacity-50"><span className="rounded-lg border border-czar-border bg-czar-elevated p-2 text-czar-muted"><MoldIcon emoji={presetEmoji(p.key)}/></span><span className="min-w-0"><span className="block truncate text-xs font-medium">{p.name}</span><span className="mt-1 block text-[10px] text-czar-faint">{imported?'Na biblioteca':p.resolution}</span></span></button>})}</div>
        </Card>
      </div>
      <section className="mb-5">
        <div className="mb-3 flex items-end justify-between"><div><h2 className="text-sm font-semibold">Sua biblioteca</h2><p className="mt-1 text-xs text-czar-muted">Escolha um estilo para editar ou usar nas produções.</p></div><span className="text-xs text-czar-faint">{molds.length} moldes</span></div>
        {loading?<div className="flex items-center gap-2 py-8 text-xs text-czar-muted"><LoaderCircle size={14} className="animate-spin"/> Carregando biblioteca...</div>:molds.length===0?<div className="rounded-xl border border-dashed border-czar-border p-8 text-center text-xs text-czar-muted">Sua biblioteca está vazia. Crie um molde com IA ou adicione um estilo pronto.</div>:<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{molds.map((m)=><button key={m.id} onClick={()=>void selectMold(m.id)} className={`group rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:border-white/35 hover:bg-czar-hover ${selectedId===m.id?'border-white/50 bg-czar-elevated':'border-czar-border bg-czar-panel'}`}><div className="flex items-start justify-between"><span className="rounded-xl border border-czar-border bg-czar-elevated p-3 text-czar-muted group-hover:text-white"><MoldIcon emoji={m.emoji}/></span><span className="rounded-md border border-czar-border px-2 py-1 text-[9px] uppercase tracking-wider text-czar-faint">{m.profile.visuals.aspectRatio==='9:16'?'Vertical':'Horizontal'}</span></div><p className="mt-4 truncate text-sm font-semibold">{m.name}</p><p className="mt-1 min-h-8 text-[11px] leading-relaxed text-czar-muted">{m.description||'Perfil de edição personalizado'}</p><div className="mt-3 flex items-center justify-between border-t border-czar-border pt-3 text-[10px] text-czar-faint"><span>{m.referenceCount} referências</span><span>{m.profile.pacing.cutsPerMinute} cortes/min <ChevronRight size={12} className="inline"/></span></div></button>)}</div>}
      </section>
      <div className="grid grid-cols-1 gap-4">
        <div className="hidden">
          <Card title="Criar molde">
            <label className="mb-1 block text-xs text-czar-muted">Nome</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex.: Documentário de mistério" className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none focus:border-white/40"/>
            <label className="mb-1 mt-3 block text-xs text-czar-muted">Descrição</label>
            <input value={newDescription} onChange={(e) => setNewDescription(e.target.value)} placeholder="Características do canal" className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none focus:border-white/40"/>
            <label className="mb-1 mt-3 block text-xs text-czar-muted">Base de edição</label>
            <select value={newPreset} onChange={(e) => setNewPreset(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none">{BUILTIN_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
            <p className="mt-2 text-[11px] text-czar-faint">{selectedPreset.description}</p>
            <button disabled={busy === 'create'} onClick={() => void createCustom()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-white px-3 py-2.5 text-xs font-medium text-black hover:bg-zinc-200 disabled:opacity-50"><CirclePlus size={14}/> Criar molde personalizado</button>
          </Card>
          <Card title="Presets prontos">
            <div className="space-y-1.5">{BUILTIN_PRESETS.map((p) => {
              const imported = molds.some((m) => m.presetKey === p.key)
              return <div key={p.key} className="flex items-center justify-between gap-2 rounded-lg border border-czar-border px-3 py-2"><div className="min-w-0"><p className="truncate text-xs">{p.name}</p><p className="text-[10px] text-czar-faint">{p.resolution} · {p.profile.pacing.cutsPerMinute} cortes/min</p></div><button disabled={imported || busy === 'preset'} onClick={() => void importPreset(p.key)} className="shrink-0 rounded-md border border-czar-border px-2 py-1 text-[10px] text-czar-muted hover:bg-czar-hover disabled:opacity-40">{imported ? 'Adicionado' : 'Adicionar'}</button></div>
            })}</div>
          </Card>
          <Card title={`Seus moldes · ${molds.length}`}>
            {loading ? <div className="flex items-center gap-2 py-5 text-xs text-czar-muted"><LoaderCircle size={14} className="animate-spin"/> Carregando...</div> : molds.length === 0 ? <p className="py-4 text-xs text-czar-faint">Nenhum molde ainda. Adicione um preset ou crie o primeiro.</p> : <div className="space-y-1">{molds.map((m) => <button key={m.id} onClick={() => void selectMold(m.id)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left ${selectedId === m.id ? 'bg-czar-elevated' : 'hover:bg-czar-hover'}`}><div className="min-w-0"><p className="truncate text-xs font-medium">{m.name}</p><p className="mt-0.5 text-[10px] text-czar-faint">{m.referenceCount} referências · {m.resolution}</p></div><ChevronRight size={14} className="shrink-0 text-czar-faint"/></button>)}</div>}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {!detail ? <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-czar-border text-center"><Layers size={28} className="text-czar-faint"/><p className="mt-3 text-sm">Selecione ou crie um molde</p><p className="mt-1 text-xs text-czar-faint">Os perfis são armazenados localmente no banco do CZAR.</p></div> : <>
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] uppercase tracking-widest text-czar-faint">Perfil de edição · #{detail.id}</p><h2 className="mt-1 flex items-center gap-2 text-lg font-semibold"><MoldIcon emoji={detail.emoji}/>{detail.name}</h2><p className="mt-1 text-xs text-czar-muted">{detail.resolution} · {detail.fps} FPS · atualizado {new Date(detail.updatedAt).toLocaleString()}</p></div><button disabled={busy === 'delete'} onClick={() => void removeMold()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs text-czar-muted hover:border-czar-danger/40 hover:text-czar-danger"><Trash2 size={14}/> Excluir</button></div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[auto_1fr_1fr]"><div><label className="mb-1 block text-xs text-czar-muted">Ícone</label><EmojiSelect value={editEmoji} onChange={setEditEmoji}/></div><div><label className="mb-1 block text-xs text-czar-muted">Nome</label><input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none"/></div><div><label className="mb-1 block text-xs text-czar-muted">Descrição</label><input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none"/></div></div>
              <details className="mt-4 rounded-lg border border-czar-border"><summary className="cursor-pointer px-3 py-2.5 text-xs text-czar-muted">Configurações avançadas · JSON do perfil</summary><div className="border-t border-czar-border p-3"><textarea spellCheck={false} value={profileJson} onChange={(e) => setProfileJson(e.target.value)} rows={18} className="w-full rounded-lg border border-czar-border bg-[#080808] p-3 font-mono text-[11px] leading-relaxed text-zinc-300 outline-none focus:border-white/30" /></div></details>
              <div className="mt-3 flex justify-end"><button disabled={busy === 'save'} onClick={() => void saveMold()} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-medium text-black hover:bg-zinc-200 disabled:opacity-50"><Save size={14}/> Salvar alterações</button></div>
            </Card>

            <Card title="Vídeos de referência">
              <p className="mb-3 text-xs leading-relaxed text-czar-muted">Adicione vídeos que representam o estilo desejado. O CZAR não baixa nem reproduz o vídeo automaticamente; Claude usa título, canal, URL e suas anotações. Descreva ritmo, cortes, legendas, movimentos, trilha e composição.</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><input value={refUrl} onChange={(e) => setRefUrl(e.target.value)} placeholder="URL do YouTube" className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none sm:col-span-2"/><input value={refTitle} onChange={(e) => setRefTitle(e.target.value)} placeholder="Título do vídeo" className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none"/><input value={refChannel} onChange={(e) => setRefChannel(e.target.value)} placeholder="Canal (opcional)" className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none"/><textarea value={refNotes} onChange={(e) => setRefNotes(e.target.value)} rows={3} placeholder="Anotações: cortes rápidos, zooms, legendas palavra por palavra..." className="rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none sm:col-span-2"/></div>
              <div className="mt-2 flex justify-end"><button disabled={busy === 'reference'} onClick={() => void addReference()} className="inline-flex items-center gap-2 rounded-lg border border-czar-border px-3 py-2 text-xs hover:bg-czar-hover disabled:opacity-50"><Plus size={14}/> Adicionar referência</button></div>
              <div className="mt-4 space-y-2">{detail.references.map((ref) => {
                const notes = typeof ref.analysis === 'object' && ref.analysis && 'notes' in ref.analysis ? String((ref.analysis as { notes?: unknown }).notes ?? '') : ''
                const checked=selectedReferenceIds.includes(ref.id)
                return <div key={ref.id} className={`flex items-start justify-between gap-3 rounded-lg border p-3 ${checked?'border-white/40 bg-czar-elevated':'border-czar-border'}`}><div className="flex min-w-0 items-start gap-3"><input type="checkbox" checked={checked} onChange={e=>setSelectedReferenceIds(current=>e.target.checked?[...current,ref.id]:current.filter(id=>id!==ref.id))} aria-label={`Selecionar ${ref.title} para novo molde`} className="mt-0.5 accent-white"/><div className="min-w-0"><p className="text-xs font-medium">{ref.title}</p><p className="mt-1 text-[10px] text-czar-faint">{ref.channelTitle || 'Canal não informado'}</p>{notes && <p className="mt-2 whitespace-pre-wrap text-xs text-czar-muted">{notes}</p>}<a href={ref.url} onClick={(e) => { e.preventDefault(); void window.czar.invoke('app:info', {}).then(() => window.open(ref.url, '_blank')) }} className="mt-2 inline-flex items-center gap-1 text-[10px] text-czar-muted hover:text-white"><ExternalLink size={11}/> Abrir no YouTube</a></div></div><button onClick={() => void removeReference(ref.id)} aria-label="Remover referência" className="text-czar-faint hover:text-czar-danger"><Trash2 size={14}/></button></div>
              })}{detail.references.length === 0 && <p className="py-3 text-xs text-czar-faint">Nenhuma referência cadastrada.</p>}</div>
              {detail.references.length>0&&<div className="mt-4 rounded-xl border border-czar-border bg-czar-bg p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold">Transformar referências em molde</p><p className="mt-1 text-xs text-czar-muted">Marque os vídeos acima e dê um nome ao novo molde. O original será preservado.</p></div><div className="flex items-center gap-2"><button type="button" onClick={()=>setSelectedReferenceIds(selectedReferenceIds.length===detail.references.length?[]:detail.references.map(ref=>ref.id))} className="rounded-lg border border-czar-border px-2.5 py-1.5 text-[10px] text-czar-muted hover:bg-czar-hover">{selectedReferenceIds.length===detail.references.length?'Limpar seleção':'Selecionar todos'}</button><span className="rounded-lg border border-czar-border px-2 py-1 text-xs text-czar-muted">{selectedReferenceIds.length} de {detail.references.length}</span></div></div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr_1fr]"><div><label className="mb-1 block text-[10px] text-czar-muted">Emoji</label><EmojiSelect value={referenceMoldEmoji} onChange={setReferenceMoldEmoji}/></div><div><label className="mb-1 block text-[10px] text-czar-muted">Nome do novo molde</label><input value={referenceMoldName} onChange={e=>setReferenceMoldName(e.target.value)} placeholder="Ex.: Documentário cinematográfico" className="w-full rounded-lg border border-czar-border bg-czar-panel px-3 py-2.5 text-xs outline-none"/></div><div><label className="mb-1 block text-[10px] text-czar-muted">Descrição (opcional)</label><input value={referenceMoldDescription} onChange={e=>setReferenceMoldDescription(e.target.value)} placeholder="Estilo visual e ritmo" className="w-full rounded-lg border border-czar-border bg-czar-panel px-3 py-2.5 text-xs outline-none"/></div></div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-[10px] text-czar-faint">Claude usa títulos, canais, URLs e suas anotações. A análise pode gerar custos de API.</p><button type="button" disabled={busy==='create-from-references'} onClick={()=>void createFromReferences()} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:cursor-wait disabled:opacity-50">{busy==='create-from-references'?<LoaderCircle size={14} className="animate-spin"/>:<Sparkles size={14}/>} {busy==='create-from-references'?'Analisando referências...':'Criar molde com estes vídeos'}</button></div><p className="mt-2 text-[10px] text-czar-faint">Para continuar: selecione pelo menos um vídeo e informe um nome. A criação usa a chave Anthropic configurada em Configurações.</p>
              </div>}
            </Card>

            <Card title="Análise com Claude">
              <div className="flex items-start gap-3"><Sparkles size={18} className="mt-0.5 text-czar-muted"/><div><p className="text-sm font-medium">Gerar perfil de edição a partir das referências</p><p className="mt-1 text-xs leading-relaxed text-czar-muted">Claude transforma suas anotações em parâmetros de ritmo, transições, câmera, legendas, visuais, áudio e narrativa. A análise atualiza o perfil e guarda a versão anterior no histórico.</p></div></div>
              <textarea value={extraInstructions} onChange={(e) => setExtraInstructions(e.target.value)} rows={3} placeholder="Instruções adicionais (opcional): priorize cortes secos, evite zoom excessivo..." className="mt-3 w-full rounded-lg border border-czar-border bg-czar-bg px-3 py-2 text-xs outline-none"/>
              <button disabled={busy === 'analyze' || detail.references.length === 0} onClick={() => void analyze()} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-medium text-black hover:bg-zinc-200 disabled:opacity-40">{busy === 'analyze' ? <LoaderCircle size={14} className="animate-spin"/> : <Sparkles size={14}/>} Analisar referências com Claude</button>
              <p className="mt-2 text-[10px] text-czar-faint">Requer chave Anthropic cadastrada em Configurações. A API pode gerar custos.</p>
            </Card>

            <Card title="Histórico do perfil">
              <div className="space-y-2">{detail.history.map((entry) => <div key={entry.id} className="flex items-start gap-3 border-b border-czar-border pb-2 last:border-0"><FileClock size={14} className="mt-0.5 text-czar-faint"/><div><p className="text-xs">{entry.note}</p><p className="mt-1 text-[10px] text-czar-faint">{new Date(entry.createdAt).toLocaleString()}</p></div></div>)}{detail.history.length === 0 && <p className="text-xs text-czar-faint">Sem alterações registradas.</p>}</div>
            </Card>
          </>}
        </div>
      </div>
    </>
  )
}
