import type { Theme, ThemeColors } from './types'

const theme = (id: string, name: string, bg: string, bar: string, card: string, raised: string, line: string, text: string, muted: string, accent: string, solid: string): Theme =>
  ({ id, name, builtin: true, colors: { bg, bar, card, raised, line, text, muted, accent, solid } })

/** Le premier est le thème par défaut. D'autres peuvent être ajoutés dans config/themes/*.json. */
export const BUILTIN_THEMES: Theme[] = [
  theme('nuit', 'Nuit violette', '#0a0d14', '#1a2231', '#141b28', '#212b3d', '#2a354a', '#edf0f7', '#9aa6ba', '#a78bfa', '#6a47d6'),
  theme('anthracite', 'Anthracite', '#0c0c0d', '#1f1f21', '#171718', '#2a2a2d', '#38383c', '#f1f1f0', '#a5a5a8', '#d2d2d6', '#5c5c64'),
  theme('phosphore', 'Phosphore', '#070d09', '#13211a', '#0f1a14', '#1b2e24', '#274235', '#e6f5eb', '#93ad9d', '#5fe08f', '#1c7a43'),
  theme('borne', 'Borne d’arcade', '#0e0a12', '#251a2e', '#1b1322', '#33233f', '#46304f', '#f8eef6', '#b7a2b8', '#ff7ab8', '#b52c70'),
  theme('cartouche', 'Cartouche grise', '#101214', '#24282d', '#1a1e22', '#30363d', '#414952', '#eff1f3', '#a4adb7', '#ff8a7a', '#b83a2d'),
  theme('lagon', 'Lagon', '#06101a', '#10253a', '#0c1c2d', '#17324e', '#22466b', '#e8f2fb', '#93aec6', '#58c4f0', '#17699b')
]

export const COLOR_LABELS: Record<keyof ThemeColors, string> = {
  bg: 'Fond', bar: 'Bandeaux', card: 'Cartes', raised: 'Boutons', line: 'Lignes', text: 'Texte', muted: 'Texte discret', accent: 'Accent', solid: 'Bouton principal'
}

export const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

/** Associations de couleurs trop proches pour être lisibles. */
export function readabilityProblems(c: ThemeColors): string[] {
  const pairs: [string, string, string, number][] = [
    ['le texte sur le fond', c.text, c.bg, 4.5], ['le texte sur les bandeaux', c.text, c.bar, 4.5], ['le texte sur les boutons', c.text, c.raised, 4.5],
    ['le texte discret sur les bandeaux', c.muted, c.bar, 4.5], ['l’accent sur les bandeaux', c.accent, c.bar, 3], ['le blanc sur le bouton principal', '#ffffff', c.solid, 4.5]
  ]
  return pairs.filter(([, a, b, min]) => contrast(a, b) < min).map(([label]) => label)
}
