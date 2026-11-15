import type { ReactNode } from 'react'
import {
  Activity, AudioLines, BarChart3, BookOpen, BrainCircuit, CheckCircle2, Clapperboard,
  Crosshair, FileText, Image, Layers, Lightbulb, Link2, LockKeyhole, Radio, Search,
  ScrollText, Send, Settings, ShieldCheck, Sparkles, Video, type LucideIcon
} from 'lucide-react'

const PAGE_ICONS: Record<string, LucideIcon> = {
  Dashboard: Activity, Caçador: Crosshair, Moldes: Layers, Ideias: Lightbulb,
  Produções: Clapperboard, Thumbnails: Image, Publicações: Send, Analytics: BarChart3,
  Biblioteca: BookOpen, Narração: AudioLines, 'Central de IA': BrainCircuit, Logs: ScrollText, Configurações: Settings
}

const CARD_ICONS: Array<[string, LucideIcon]> = [
  ['pesquisa', Search], ['vídeos', Video], ['referência', Link2], ['moldes', Layers],
  ['presets', Sparkles], ['perfil', FileText], ['análise', BrainCircuit], ['histórico', Activity],
  ['produção', Clapperboard], ['fila', Radio], ['publicação', Send], ['thumbnail', Image],
  ['conceito', Image], ['biblioteca', BookOpen], ['narração', AudioLines], ['reprodução', Video],
  ['uso da conta', BarChart3], ['analytics', BarChart3], ['engajamento', Activity],
  ['segurança', ShieldCheck], ['conexão oauth', LockKeyhole], ['provedores', BrainCircuit],
  ['banco de dados', ShieldCheck], ['sistema', Settings], ['etapas', CheckCircle2],
  ['roteiro', FileText], ['cenas', Clapperboard], ['timeline', Activity], ['detalhes', FileText],
  ['como as duas', BrainCircuit]
]

function cardIcon(title: string): LucideIcon {
  const normalized = title.toLocaleLowerCase('pt-BR')
  return CARD_ICONS.find(([key]) => normalized.includes(key))?.[1] ?? Layers
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  const Icon = PAGE_ICONS[title] ?? Activity
  return (
    <header className="czar-page-header flex flex-wrap items-center justify-between gap-4 pb-6">
      <div className="flex min-w-0 items-center gap-4">
        <div className="czar-page-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.055] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <Icon size={19} strokeWidth={1.7}/>
        </div>
        <div className="min-w-0">
          <p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.2em] text-czar-faint">Workspace / {title}</p>
          <h1 className="text-[24px] font-semibold tracking-tight text-white">{title}</h1>
          {subtitle && <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-czar-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="no-drag flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const Icon = title ? cardIcon(title) : null
  return (
    <section className="czar-card min-w-0 overflow-hidden rounded-xl border border-czar-border bg-czar-surface p-5">
      {title && (
        <div className="czar-card-heading mb-4 flex items-center gap-2.5 border-b border-white/[0.055] pb-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.035] text-czar-muted">
            {Icon && <Icon size={14} strokeWidth={1.8}/>}
          </span>
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-czar-muted">{title}</h2>
        </div>
      )}
      {children}
    </section>
  )
}

export function PendingModule({ title, subtitle, layer, scope }: { title: string; subtitle: string; layer: string; scope: string[] }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle}/>
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-czar-border px-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-czar-border bg-czar-surface text-czar-muted"><Layers size={20}/></span>
        <span className="mt-4 rounded-full border border-czar-border px-3 py-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-czar-muted">Módulo em construção</span>
        <p className="mt-4 max-w-md text-[13px] leading-relaxed text-czar-muted">
          Esta tela será entregue na camada <span className="font-medium text-czar-text">{layer}</span> do roadmap. Nenhum dado de exemplo é exibido para não simular funcionamento.
        </p>
        <ul className="mt-4 space-y-1 text-[11px] text-czar-faint">{scope.map(s => <li key={s}>• {s}</li>)}</ul>
      </div>
    </>
  )
}
