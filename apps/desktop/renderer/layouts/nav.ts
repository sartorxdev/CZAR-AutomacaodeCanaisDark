import {
  AudioLines, BarChart3, BrainCircuit, Clapperboard, Crosshair, ImageIcon, Layers,
  LayoutDashboard, Library, Lightbulb, ScrollText, Send, Settings, type LucideIcon
} from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  icon: LucideIcon
  group: 'Visão geral' | 'Planejamento' | 'Produção' | 'Canais' | 'Sistema'
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'Visão geral' },
  { path: '/cacador', label: 'Caçador', icon: Crosshair, group: 'Planejamento' },
  { path: '/ideias', label: 'Ideias', icon: Lightbulb, group: 'Planejamento' },
  { path: '/moldes', label: 'Moldes', icon: Layers, group: 'Produção' },
  { path: '/producoes', label: 'Produções', icon: Clapperboard, group: 'Produção' },
  { path: '/thumbnails', label: 'Thumbnails', icon: ImageIcon, group: 'Produção' },
  { path: '/narracao', label: 'Narração', icon: AudioLines, group: 'Produção' },
  { path: '/publicacoes', label: 'Publicações', icon: Send, group: 'Canais' },
  { path: '/analytics', label: 'Analytics', icon: BarChart3, group: 'Canais' },
  { path: '/biblioteca', label: 'Biblioteca', icon: Library, group: 'Canais' },
  { path: '/central-ia', label: 'Central de IA', icon: BrainCircuit, group: 'Sistema' },
  { path: '/logs', label: 'Logs', icon: ScrollText, group: 'Sistema' },
  { path: '/configuracoes', label: 'Configurações', icon: Settings, group: 'Sistema' }
]

export const NAV_GROUPS = ['Visão geral', 'Planejamento', 'Produção', 'Canais', 'Sistema'] as const
