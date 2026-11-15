import { Activity, ArrowUpRight, Clapperboard, Crosshair, Layers, Sparkles, Video } from 'lucide-react'
import { Card, PageHeader } from '../components/ui'
import { useIpc } from '../hooks/useIpc'
import { useChannelWorkspace,channelAvatar } from '../contexts/ChannelWorkspace'

const quickActions = [
  { title: 'Encontrar vídeos', description: 'Pesquise referências e tendências para este canal.', path: '/cacador', icon: Crosshair },
  { title: 'Configurar moldes', description: 'Defina a identidade visual e o formato dos vídeos.', path: '/moldes', icon: Layers },
  { title: 'Ver produções', description: 'Acompanhe os projetos de vídeo deste canal.', path: '/producoes', icon: Clapperboard }
]

export default function Dashboard() {
  const {activeChannel}=useChannelWorkspace()
  const avatar=channelAvatar(activeChannel)
  const { data, error, loading, reload } = useIpc('app:info')
  const { data: allProductions } = useIpc('production:list')
  const { data: allPublications } = useIpc('publications:list')
  const productions=(allProductions??[]).filter((item:any)=>item.channelId===activeChannel.id)
  const publications=(allPublications??[]).filter((item:any)=>item.channelId===activeChannel.id)
  const connected=Boolean(activeChannel.youtubeChannelId&&activeChannel.connectedAccount)
  const publishedCount = publications.filter((item:any)=>item.status==='published'||item.status==='scheduled').length
  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Visão geral do canal · ${activeChannel.name}`} />
      <section className="relative mb-6 min-h-[250px] overflow-hidden rounded-2xl border border-white/10 bg-[#090909]">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_45%,rgba(255,255,255,0.12),transparent_48%)]" />
        <div className="relative flex min-h-[250px] items-center justify-between gap-6 px-8 py-7 sm:px-12">
          <div className="max-w-xl">
            <p className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.32em] text-zinc-400"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400"/>{activeChannel.niche||'AI video workspace'}</p>
            <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">{activeChannel.name}<br/><span className="text-zinc-400">Crie. Automatize. Publique.</span></h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-zinc-400">Seu espaço de produção, pesquisa e crescimento. Tudo organizado para a identidade deste canal.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#/producoes" className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-zinc-200">Abrir produções <ArrowUpRight size={14}/></a>
              <a href="#/central-ia" className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2.5 text-xs text-white transition hover:bg-white/10"><Sparkles size={14}/> Central de IA</a>
            </div>
          </div>
          <div className="hidden w-[210px] shrink-0 items-center justify-center md:flex">
            {avatar?<img src={avatar} alt="" className="h-40 w-40 rounded-full border border-white/15 object-cover shadow-[0_0_60px_rgba(255,255,255,.1)]"/>:<img src="./czar-logo.svg" alt="Símbolo CZAR" className="w-full drop-shadow-[0_0_28px_rgba(255,255,255,0.16)]"/>}
          </div>
        </div>
        <div className="absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-transparent via-white/40 to-transparent"/>
      </section>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><div className="flex items-center gap-3"><div className="rounded-lg border border-czar-border bg-czar-bg p-2"><Video size={17}/></div><div><p className="text-xs text-czar-muted">Produções</p><p className="mt-1 text-lg font-semibold">{productions.length}</p></div></div><p className="mt-3 text-[11px] text-czar-faint">Projetos deste canal</p></Card>
        <Card><div className="flex items-center gap-3"><div className="rounded-lg border border-czar-border bg-czar-bg p-2"><Activity size={17}/></div><div><p className="text-xs text-czar-muted">YouTube</p><p className="mt-1 text-lg font-semibold">{connected?'Conectado':'Não conectado'}</p></div></div><p className="mt-3 text-[11px] text-czar-faint">{activeChannel.connectedAccount||'Conecte em Configurações'}</p></Card>
        <Card><div className="flex items-center gap-3"><div className="rounded-lg border border-czar-border bg-czar-bg p-2"><Sparkles size={17}/></div><div><p className="text-xs text-czar-muted">Motor de IA</p><p className="mt-1 text-lg font-semibold">Configuração</p></div></div><p className="mt-3 text-[11px] text-czar-faint">Configure na Central de IA</p></Card>
        <Card><div className="flex items-center gap-3"><div className="rounded-lg border border-czar-border bg-czar-bg p-2"><Clapperboard size={17}/></div><div><p className="text-xs text-czar-muted">Publicações</p><p className="mt-1 text-lg font-semibold">{publishedCount}</p></div></div><p className="mt-3 text-[11px] text-czar-faint">Publicadas ou agendadas</p></Card>
      </div>

      <div className="mb-6">
        <h3 className="mb-3 text-sm font-medium">Acesso rápido</h3>
        <div className="grid gap-3 lg:grid-cols-3">
          {quickActions.map(({title,description,path,icon:Icon}) => <a key={path} href={'#'+path} className="group rounded-xl border border-czar-border bg-czar-surface p-4 transition hover:border-white/30 hover:bg-czar-hover"><div className="mb-3 flex items-center justify-between"><Icon size={18} className="text-zinc-300"/><ArrowUpRight size={15} className="text-czar-faint transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-white"/></div><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs leading-relaxed text-czar-muted">{description}</p></a>)}
        </div>
      </div>

      <Card title="Sistema">
        {loading && <p className="text-czar-muted">Carregando…</p>}
        {error && <p className="text-czar-danger">{error.message}{' '}<button onClick={reload} className="underline">Tentar novamente</button></p>}
        {data && <dl data-selectable className="grid grid-cols-[140px_1fr] gap-y-2 text-[12px]"><dt className="text-czar-muted">Versão</dt><dd>{data.version}</dd><dt className="text-czar-muted">Plataforma</dt><dd>{data.platform} / {data.arch}</dd><dt className="text-czar-muted">Electron</dt><dd>{data.electron}</dd></dl>}
      </Card>
    </>
  )
}
