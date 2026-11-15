import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { NAV_GROUPS, NAV_ITEMS } from './nav'
import { ChevronRight, Command, Monitor, Repeat2 } from 'lucide-react'
import { channelAvatar, useChannelWorkspace } from '../contexts/ChannelWorkspace'

const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent)

export function AppShell() {
  const location = useLocation()
  const {activeChannel,setActiveChannel}=useChannelWorkspace()
  const switchChannel=()=>setActiveChannel(null)
  const current = NAV_ITEMS.find(item => item.path === location.pathname) ?? NAV_ITEMS[0]
  const avatar=channelAvatar(activeChannel)

  return (
    <div className="czar-app flex h-full bg-czar-bg text-czar-text">
      <aside className="czar-sidebar flex w-[250px] shrink-0 flex-col border-r border-czar-border bg-czar-surface">
        {/* No macOS, reserva uma faixa própria para os traffic lights nativos. */}
        <div className={`drag flex shrink-0 items-center px-5 ${isMac ? 'h-[104px] pb-2 pt-12' : 'h-[76px]'}`}>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-black shadow-inner">
              <img src="./czar-logo.svg" alt="" className="h-8 w-8 object-contain"/>
            </div>
            <div>
              <span data-testid="brand" className="block text-[15px] font-semibold tracking-[0.34em]">CZAR</span>
              <span className="mt-0.5 block text-[9px] font-medium uppercase tracking-[0.2em] text-czar-faint">Studio workspace</span>
            </div>
          </div>
        </div>

        <div className="mx-3 mb-3 flex items-center gap-2 rounded-xl border border-white/[.07] bg-white/[.025] p-2.5">
          <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-white/15 bg-[#202020]">
            {avatar?<img src={avatar} alt="" className="h-full w-full object-cover"/>:<div className="flex h-full items-center justify-center text-[10px] font-semibold text-white/65">{activeChannel.name.slice(0,2).toUpperCase()}</div>}
          </div>
          <div className="min-w-0 flex-1"><p className="truncate text-[10px] font-semibold text-white/85">{activeChannel.name}</p><p className="mt-0.5 truncate text-[8px] text-czar-faint">{activeChannel.niche||'Workspace do canal'}</p></div>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"/>
        </div>

        <nav className="no-drag min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 pt-1">
          {NAV_GROUPS.map(group => {
            const items = NAV_ITEMS.filter(item => item.group === group)
            return (
              <section key={group}>
                <p className="mb-1 px-3 text-[8px] font-semibold uppercase tracking-[0.19em] text-czar-faint">{group}</p>
                <div className="space-y-1">
                  {items.map(({ path, label, icon: Icon }) => (
                    <NavLink key={path} to={path} end={path === '/'} data-nav
                      className={({ isActive }) =>
                        `czar-nav-item group relative flex items-center gap-3 rounded-lg px-3 py-[7px] text-[12px] font-medium transition-all duration-150 ${
                          isActive ? 'is-active bg-white/[0.085] text-white' : 'text-czar-muted hover:bg-white/[0.045] hover:text-czar-text'
                        }`
                      }>
                      <Icon size={16} strokeWidth={1.8} className="shrink-0 opacity-80 group-[.is-active]:opacity-100"/>
                      <span className="flex-1">{label}</span>
                      {path === location.pathname && <ChevronRight size={13} className="text-white/45"/>}
                    </NavLink>
                  ))}
                </div>
              </section>
            )
          })}
        </nav>

        <div className="border-t border-czar-border p-3">
          <button type="button" onClick={switchChannel} className="group flex w-full items-center gap-2 rounded-lg border border-white/[.07] bg-white/[.025] px-3 py-2.5 text-left transition hover:border-white/20 hover:bg-white/[.06]">
            <Repeat2 size={14} className="text-czar-muted transition group-hover:rotate-[-35deg] group-hover:text-white"/>
            <span className="flex-1 text-[10px] font-medium text-czar-muted group-hover:text-white">Trocar de canal</span>
            <ChevronRight size={12} className="text-czar-faint"/>
          </button>
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-black/40 px-3 py-2.5">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/30"/><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400"/></span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-medium text-czar-text">Ambiente local</p>
              <p className="text-[9px] text-czar-faint">Dados neste dispositivo</p>
            </div>
            <Command size={13} className="text-czar-faint"/>
          </div>
          <p className="mt-3 px-2 text-[9px] text-czar-faint">CZAR Desktop · v0.1.0</p>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="czar-topbar drag flex h-[52px] shrink-0 items-center justify-between border-b border-white/[0.045] px-8">
          <div className="flex items-center gap-2 text-[10px] text-czar-faint">
            <span className="font-medium uppercase tracking-[0.16em]">CZAR</span>
            <ChevronRight size={12}/>
            <span className="text-czar-muted">{activeChannel.name}</span>
            <ChevronRight size={12}/>
            <span className="text-czar-muted">{current.label}</span>
          </div>
          <div className="no-drag flex items-center gap-3">
            <div className="hidden items-center gap-2 text-[9px] font-medium uppercase tracking-[0.13em] text-czar-faint sm:flex"><Monitor size={12} className="text-czar-muted"/> Ambiente local</div>
            <button type="button" onClick={switchChannel} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[.035] py-1 pl-1 pr-2.5 transition hover:border-white/30 hover:bg-white/[.08]" title="Voltar à seleção de canais">
              <span className="h-6 w-6 overflow-hidden rounded-full bg-[#222]">{avatar?<img src={avatar} alt="" className="h-full w-full object-cover"/>:<span className="flex h-full items-center justify-center text-[8px] font-semibold">{activeChannel.name.slice(0,2).toUpperCase()}</span>}</span>
              <span className="max-w-[110px] truncate text-[9px] text-white/65">{activeChannel.name}</span>
              <Repeat2 size={11} className="text-white/40"/>
            </button>
          </div>
        </div>
        <div className="czar-content czar-enter min-h-0 flex-1 overflow-y-auto px-8 pb-10 pt-6 xl:px-10">
          <div className="mx-auto w-full max-w-[1580px]">
            <Outlet/>
          </div>
        </div>
      </main>
    </div>
  )
}
