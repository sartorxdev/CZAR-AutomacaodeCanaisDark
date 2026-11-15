import type { EditingProfile } from './schemas'

const base: EditingProfile = {
  pacing: { avgSceneSec: 5, minSceneSec: 2.5, maxSceneSec: 9, cutsPerMinute: 12 },
  transitions: { primary: 'fade', allowed: ['cut', 'fade'], durationSec: 0.4, frequency: 'medium' },
  camera: { defaultMotion: 'zoom_in', zoomIntensity: 0.12, useKenBurns: true },
  captions: {
    enabled: true, position: 'bottom', fontFamily: 'Inter', fontSize: 54, color: '#FFFFFF',
    highlightColor: '#FFD400', strokeColor: '#000000', uppercase: false, wordsPerLine: 5, animation: 'fade'
  },
  visuals: { preferVideo: 0.4, palette: ['#000000', '#FFFFFF'], colorGrade: 'none', overlays: [], aspectRatio: '16:9' },
  audio: { musicStyle: 'ambient', musicVolume: 0.12, duckingDb: -14, sfxDensity: 'low', narrationPace: 'normal' },
  narrative: {
    structure: ['gancho', 'contexto', 'desenvolvimento', 'virada', 'conclusão'],
    hookStyle: 'pergunta intrigante', tone: 'informativo', ctaStyle: 'sutil no final'
  },
  notes: ''
}

type Override = { [K in keyof EditingProfile]?: EditingProfile[K] extends object ? Partial<EditingProfile[K]> : EditingProfile[K] }

export function makeProfile(o: Override): EditingProfile {
  const out: any = structuredClone(base)
  for (const k of Object.keys(o) as (keyof EditingProfile)[]) {
    const v: any = (o as any)[k]
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...out[k], ...v } : v
  }
  return out as EditingProfile
}

export interface PresetDef {
  key: string
  name: string
  description: string
  resolution: '1920x1080' | '1080x1920'
  profile: EditingProfile
}

export const BUILTIN_PRESETS: PresetDef[] = [
  {
    key: 'doc_cinematic', name: 'Documentário cinematográfico', resolution: '1920x1080',
    description: 'Ritmo lento, zooms suaves, color grade cinematográfico, trilha ambiente.',
    profile: makeProfile({
      pacing: { avgSceneSec: 7, minSceneSec: 4, maxSceneSec: 12, cutsPerMinute: 8 },
      transitions: { primary: 'dip_to_black', allowed: ['fade', 'dip_to_black'], durationSec: 0.7, frequency: 'low' },
      visuals: { colorGrade: 'cinematic', preferVideo: 0.6 },
      audio: { musicVolume: 0.16, narrationPace: 'slow' },
      narrative: { tone: 'solene e imersivo' }
    })
  },
  {
    key: 'doc_dynamic', name: 'Documentário dinâmico', resolution: '1920x1080',
    description: 'Cortes frequentes, movimento constante, legendas destacadas.',
    profile: makeProfile({
      pacing: { avgSceneSec: 3.5, minSceneSec: 2, maxSceneSec: 6, cutsPerMinute: 17 },
      transitions: { primary: 'cut', allowed: ['cut', 'zoom', 'slide_left'], durationSec: 0.25, frequency: 'high' },
      camera: { zoomIntensity: 0.18 },
      captions: { animation: 'karaoke', uppercase: true, wordsPerLine: 3 },
      audio: { sfxDensity: 'medium', musicVolume: 0.14 }
    })
  },
  {
    key: 'news', name: 'Notícias', resolution: '1920x1080',
    description: 'Visual limpo, legendas fixas, tom objetivo.',
    profile: makeProfile({
      pacing: { avgSceneSec: 5, minSceneSec: 3, maxSceneSec: 8, cutsPerMinute: 12 },
      transitions: { primary: 'slide_left', allowed: ['cut', 'slide_left', 'wipe'], durationSec: 0.3, frequency: 'medium' },
      camera: { defaultMotion: 'none', useKenBurns: false, zoomIntensity: 0.05 },
      captions: { animation: 'none', position: 'bottom' },
      narrative: {
        tone: 'objetivo e direto',
        structure: ['manchete', 'fatos', 'contexto', 'impacto', 'próximos passos']
      }
    })
  },
  {
    key: 'curiosities', name: 'Curiosidades', resolution: '1920x1080',
    description: 'Cortes rápidos, fatos curtos, legendas pop.',
    profile: makeProfile({
      pacing: { avgSceneSec: 3, minSceneSec: 1.8, maxSceneSec: 5, cutsPerMinute: 20 },
      captions: { animation: 'pop', uppercase: true, wordsPerLine: 3, fontSize: 64 },
      visuals: { colorGrade: 'vivid' },
      audio: { sfxDensity: 'high' },
      narrative: { hookStyle: 'fato surpreendente', tone: 'leve e curioso' }
    })
  },
  {
    key: 'history', name: 'História', resolution: '1920x1080',
    description: 'Narrativa cronológica, imagens de arquivo, tom narrativo.',
    profile: makeProfile({
      pacing: { avgSceneSec: 6.5, minSceneSec: 4, maxSceneSec: 11, cutsPerMinute: 9 },
      visuals: { colorGrade: 'desaturated', preferVideo: 0.25 },
      transitions: { primary: 'fade', allowed: ['fade', 'dip_to_black'], durationSec: 0.6, frequency: 'low' },
      narrative: {
        structure: ['gancho', 'origens', 'ascensão', 'conflito', 'queda', 'legado'],
        tone: 'narrativo e reflexivo'
      }
    })
  },
  {
    key: 'top10', name: 'Top 10', resolution: '1920x1080',
    description: 'Estrutura em ranking com contagem regressiva.',
    profile: makeProfile({
      pacing: { avgSceneSec: 4.5, minSceneSec: 3, maxSceneSec: 8, cutsPerMinute: 13 },
      transitions: { primary: 'zoom', allowed: ['cut', 'zoom', 'slide_right'], durationSec: 0.3, frequency: 'medium' },
      narrative: {
        structure: ['gancho', 'menções honrosas', 'nº10 ao nº4', 'nº3 ao nº1', 'conclusão'],
        hookStyle: 'promessa de ranking'
      },
      captions: { animation: 'pop', wordsPerLine: 4 }
    })
  },
  {
    key: 'shorts', name: 'Shorts', resolution: '1080x1920',
    description: 'Vertical 9:16, cortes muito rápidos, legendas grandes.',
    profile: makeProfile({
      pacing: { avgSceneSec: 2.2, minSceneSec: 1.2, maxSceneSec: 3.5, cutsPerMinute: 27 },
      visuals: { aspectRatio: '9:16', preferVideo: 0.7 },
      captions: { position: 'center', fontSize: 84, animation: 'karaoke', uppercase: true, wordsPerLine: 2 },
      camera: { zoomIntensity: 0.2 },
      audio: { sfxDensity: 'medium', musicVolume: 0.18, narrationPace: 'fast' },
      narrative: { structure: ['gancho em 2s', 'desenvolvimento', 'payoff'], hookStyle: 'afirmação chocante' }
    })
  },
  {
    key: 'minimalist', name: 'Minimalista', resolution: '1920x1080',
    description: 'Poucos elementos, fundo escuro, tipografia limpa.',
    profile: makeProfile({
      pacing: { avgSceneSec: 6, minSceneSec: 3, maxSceneSec: 10, cutsPerMinute: 10 },
      transitions: { primary: 'fade', allowed: ['fade'], durationSec: 0.5, frequency: 'low' },
      camera: { defaultMotion: 'none', useKenBurns: false, zoomIntensity: 0.03 },
      visuals: { colorGrade: 'desaturated', palette: ['#000000', '#FFFFFF', '#888888'] },
      audio: { sfxDensity: 'none', musicVolume: 0.08 }
    })
  },
  {
    key: 'visual_presentation', name: 'Apresentação visual', resolution: '1920x1080',
    description: 'Imagens grandes, texto em destaque, ritmo moderado.',
    profile: makeProfile({
      pacing: { avgSceneSec: 5.5, minSceneSec: 3, maxSceneSec: 9, cutsPerMinute: 11 },
      transitions: { primary: 'slide_left', allowed: ['fade', 'slide_left', 'slide_right'], durationSec: 0.4, frequency: 'medium' },
      captions: { position: 'center', animation: 'fade', wordsPerLine: 6 },
      visuals: { preferVideo: 0.3 }
    })
  }
]
