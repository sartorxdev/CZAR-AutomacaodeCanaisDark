import { useRef, useState } from 'react'
import { ArrowRight, Camera, Check, Clapperboard, LoaderCircle, Plus, Sparkles, X } from 'lucide-react'
import { ipc } from '../hooks/useIpc'
import { channelAvatar, type WorkspaceChannel } from '../contexts/ChannelWorkspace'

type Props={
  channels:WorkspaceChannel[]
  loading:boolean
  onSelect:(channel:WorkspaceChannel)=>void
  onCreated:(channel:WorkspaceChannel)=>void
  onUpdated:()=>Promise<unknown>
}

function initials(name:string){
  return name.trim().split(' ').filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()??'').join('')||'CZ'
}

async function compressAvatar(file:File):Promise<string>{
  if(!file.type.startsWith('image/'))throw new Error('Escolha um arquivo de imagem.')
  if(file.size>12*1024*1024)throw new Error('A imagem deve ter até 12 MB.')
  const source=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('Não foi possível ler a imagem.'))
    reader.onerror=()=>reject(new Error('Falha ao abrir a imagem.'))
    reader.readAsDataURL(file)
  })
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=()=>reject(new Error('Arquivo de imagem inválido.'))
    img.src=source
  })
  const side=512
  const scale=Math.min(1,side/Math.max(image.naturalWidth,image.naturalHeight))
  const width=Math.max(1,Math.round(image.naturalWidth*scale))
  const height=Math.max(1,Math.round(image.naturalHeight*scale))
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('Não foi possível processar a imagem.')
  ctx.drawImage(image,0,0,width,height)
  return canvas.toDataURL('image/jpeg',0.84)
}

export default function ChannelPicker({channels,loading,onSelect,onCreated,onUpdated}:Props){
  const [showCreate,setShowCreate]=useState(false)
  const [name,setName]=useState('')
  const [niche,setNiche]=useState('')
  const [busy,setBusy]=useState<string|null>(null)
  const [error,setError]=useState('')
  const inputRefs=useRef<Record<number,HTMLInputElement|null>>({})
  async function createChannel(){
    if(name.trim().length<2){setError('Informe um nome com pelo menos 2 caracteres.');return}
    setBusy('create');setError('')
    try{
      const channel=await ipc('production:channel-create',{name:name.trim(),niche:niche.trim(),language:'pt-BR',country:'BR',defaultMoldId:null}) as WorkspaceChannel
      setName('');setNiche('');setShowCreate(false)
      onCreated(channel)
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível criar o canal.')}
    finally{setBusy(null)}
  }
  async function updateAvatar(channel:WorkspaceChannel,file?:File){
    if(!file)return
    setBusy('avatar-'+channel.id);setError('')
    try{
      const avatarDataUrl=await compressAvatar(file)
      await ipc('production:channel-update',{id:channel.id,avatarDataUrl})
      await onUpdated()
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível atualizar a foto.')}
    finally{setBusy(null);const input=inputRefs.current[channel.id];if(input)input.value=''}
  }

  return <main className="channel-picker relative flex min-h-screen w-full flex-col overflow-y-auto bg-[#070707] text-white">
    <div className="channel-picker-glow pointer-events-none absolute inset-0"/>
    <header className="relative z-10 flex items-center justify-between px-8 pb-5 pt-8 sm:px-14 sm:pt-10">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-black/70 shadow-[0_0_35px_rgba(255,255,255,.08)]"><img src="./czar-logo.svg" alt="CZAR" className="h-9 w-9 object-contain"/></div>
        <div><p data-testid="brand" className="text-[17px] font-semibold tracking-[.34em]">CZAR</p><p className="mt-0.5 text-[8px] uppercase tracking-[.25em] text-white/35">AI video studio</p></div>
      </div>
      <div className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/[.025] px-3 py-2 text-[9px] uppercase tracking-[.18em] text-white/40 sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.65)]"/> Seu espaço de criação</div>
    </header>

    <section className="relative z-10 mx-auto flex w-full max-w-[1120px] flex-1 flex-col justify-center px-7 pb-12 pt-8 sm:px-12 sm:pt-10">
      <div className="mx-auto mb-12 max-w-2xl text-center">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.035] px-3 py-1.5 text-[9px] font-medium uppercase tracking-[.22em] text-white/50"><Sparkles size={11}/> Um estúdio. Cada canal, uma identidade.</div>
        <h1 className="text-3xl font-semibold tracking-[-.045em] sm:text-[42px]">Escolha seu <span className="text-white/45">universo.</span></h1>
        <p className="mx-auto mt-3 max-w-md text-xs leading-6 text-white/40 sm:text-sm">Entre no seu espaço de trabalho e continue criando de onde parou.</p>
      </div>

      {loading?<div className="flex min-h-40 items-center justify-center"><LoaderCircle size={22} className="animate-spin text-white/45"/></div>:<div className="flex flex-wrap items-start justify-center gap-x-7 gap-y-9 sm:gap-x-10">
        {channels.map((channel,index)=>{
          const avatar=channelAvatar(channel)
          return <div key={channel.id} className="channel-profile group relative flex w-[116px] flex-col items-center" style={{animationDelay:(index*65)+'ms'}}>
            <button type="button" onClick={()=>onSelect(channel)} data-testid="channel-profile" className="channel-profile-main relative flex h-[108px] w-[108px] items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#171717] shadow-[0_12px_35px_rgba(0,0,0,.35)] transition-all duration-300 hover:scale-[1.07] hover:border-white/75 hover:shadow-[0_0_0_5px_rgba(255,255,255,.055),0_0_35px_rgba(255,255,255,.12)]" aria-label={'Entrar no canal '+channel.name}>
              {avatar?<img src={avatar} alt="" className="h-full w-full object-cover"/>:<span className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,#3b3b3b,#111_72%)] text-2xl font-semibold tracking-tight text-white/75">{initials(channel.name)}</span>}
              <span className="absolute inset-0 rounded-full ring-1 ring-inset ring-white/10"/>
              <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition-all duration-200 group-hover:bg-black/30 group-hover:opacity-100"><ArrowRight size={25}/></span>
            </button>
            <button type="button" onClick={()=>inputRefs.current[channel.id]?.click()} className="absolute right-0 top-[76px] z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-[#202020] text-white/75 shadow-lg transition hover:scale-110 hover:bg-white hover:text-black" aria-label={'Alterar foto de '+channel.name}>{busy==='avatar-'+channel.id?<LoaderCircle size={13} className="animate-spin"/>:<Camera size={13}/>}</button>
            <input ref={el=>{inputRefs.current[channel.id]=el}} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e=>void updateAvatar(channel,e.target.files?.[0])}/>
            <p className="mt-4 max-w-full truncate text-[12px] font-medium text-white/85">{channel.name}</p>
            <p className="mt-1 max-w-full truncate text-[9px] text-white/35">{channel.niche||channel.handle||'Canal de conteúdo'}</p>
          </div>
        })}
        <button data-testid="add-channel" type="button" onClick={()=>{setShowCreate(true);setError('')}} className="group flex w-[116px] flex-col items-center">
          <span className="flex h-[108px] w-[108px] items-center justify-center rounded-full border border-dashed border-white/25 bg-white/[.025] text-white/45 transition-all duration-300 group-hover:scale-[1.07] group-hover:border-white/70 group-hover:bg-white/[.07] group-hover:text-white"><Plus size={33} strokeWidth={1.35}/></span>
          <span className="mt-4 text-[12px] font-medium text-white/65 transition group-hover:text-white">Adicionar canal</span>
          <span className="mt-1 text-[9px] text-white/30">Novo perfil</span>
        </button>
      </div>}

      {!loading&&channels.length===0&&<div className="mx-auto mt-8 max-w-md rounded-2xl border border-white/10 bg-white/[.035] px-6 py-7 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-black"><Clapperboard size={19} className="text-white/65"/></div><p className="mt-4 text-sm font-medium">Seu primeiro canal começa aqui.</p><p className="mt-2 text-xs leading-5 text-white/40">Use o perfil “Adicionar canal” acima para criar seu primeiro espaço de trabalho.</p></div>}

      {error&&<p role="alert" className="mx-auto mt-6 max-w-lg rounded-lg border border-red-400/20 bg-red-400/5 px-4 py-2.5 text-center text-[11px] text-red-200/90">{error}</p>}
      <p className="mt-16 text-center text-[9px] uppercase tracking-[.22em] text-white/20">CZAR · Crie com intenção. Produza com consistência.</p>
    </section>

    {showCreate&&<div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-5 backdrop-blur-md" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCreate(false)}}>
      <div className="w-full max-w-md rounded-2xl border border-white/12 bg-[#111] p-6 shadow-2xl">
        <div className="flex items-start justify-between"><div><p className="text-sm font-semibold">Novo canal</p><p className="mt-1 text-[11px] text-white/40">Crie um espaço de trabalho independente.</p></div><button type="button" onClick={()=>setShowCreate(false)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white"><X size={16}/></button></div>
        <label className="mt-6 block text-[10px] text-white/55">Nome do canal<input autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: Curiosidades do Mundo" className="mt-2 w-full rounded-lg border border-white/10 bg-black px-3 py-3 text-xs text-white outline-none focus:border-white/40"/></label>
        <label className="mt-4 block text-[10px] text-white/55">Nicho <span className="text-white/25">(opcional)</span><input value={niche} onChange={e=>setNiche(e.target.value)} placeholder="Ex.: História, tecnologia, documentários" className="mt-2 w-full rounded-lg border border-white/10 bg-black px-3 py-3 text-xs text-white outline-none focus:border-white/40"/></label>
        <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={()=>setShowCreate(false)} className="rounded-lg border border-white/10 px-4 py-2.5 text-xs text-white/55 hover:bg-white/5">Cancelar</button><button type="button" disabled={busy==='create'} onClick={()=>void createChannel()} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black disabled:opacity-50">{busy==='create'?<LoaderCircle size={13} className="animate-spin"/>:<Check size={13}/>} Criar canal</button></div>
      </div>
    </div>}
  </main>
}
