import type { Prefs } from './types'

export const SHORTCUTS = {
  search: ['Rechercher', 'Ctrl+K'], play: ['Jouer au jeu sélectionné', 'Ctrl+Enter'], favorite: ['Ajouter ou enlever des favoris', 'Ctrl+D'],
  edit: ['Paramètres du jeu sélectionné', 'Ctrl+E'], add: ['Ajouter des fichiers', 'Ctrl+O'], scan: ['Scanner mes dossiers', 'F5'],
  layout: ['Passer de la grille à la liste', 'Ctrl+L'], home: ['Accueil', 'Alt+1'], library: ['Bibliothèque', 'Alt+2'],
  saves: ['Sauvegardes', 'Alt+3'], stats: ['Statistiques', 'Alt+4']
} as const satisfies Record<string, readonly [string, string]>
export type ShortcutAction = keyof typeof SHORTCUTS
export const SHORTCUT_ACTIONS = Object.keys(SHORTCUTS) as ShortcutAction[]

export const SHELVES = { added: 'Ajoutés récemment', recent: 'Continuer à jouer', favorites: 'Favoris', categories: 'Catégories', consoles: 'Consoles' } as const
export type ShelfId = keyof typeof SHELVES

export const DEFAULT_PREFS: Prefs = {
  theme: 'nuit', background: null, backgroundDim: 80, layout: 'grid', coverSize: 116, animations: 'full', hiddenShelves: [],
  shortcuts: Object.fromEntries(SHORTCUT_ACTIONS.map((action) => [action, SHORTCUTS[action][1]]))
}

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  (typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : fallback)

/** Complète et assainit des préférences : une valeur inconnue revient au réglage par défaut. */
export function cleanPrefs(raw: Partial<Prefs>): Prefs {
  const d = DEFAULT_PREFS
  const shortcuts = { ...d.shortcuts }
  for (const action of SHORTCUT_ACTIONS) {
    const value = raw.shortcuts?.[action]
    if (typeof value === 'string' && value.length <= 40) shortcuts[action] = value
  }
  return {
    theme: typeof raw.theme === 'string' ? raw.theme : d.theme,
    background: typeof raw.background === 'string' ? raw.background : null,
    backgroundDim: clamp(raw.backgroundDim, 40, 95, d.backgroundDim),
    layout: raw.layout === 'list' ? 'list' : 'grid',
    coverSize: clamp(raw.coverSize, 96, 220, d.coverSize),
    animations: raw.animations === 'reduced' || raw.animations === 'none' ? raw.animations : 'full',
    hiddenShelves: Array.isArray(raw.hiddenShelves) ? raw.hiddenShelves.filter((id) => Object.hasOwn(SHELVES, id)) : [],
    shortcuts
  }
}

export function readPrefs(json: string): Prefs {
  try { return cleanPrefs((JSON.parse(json) ?? {}) as Partial<Prefs>) } catch { return cleanPrefs({}) }
}

/** « Ctrl+Shift+K ». Renvoie '' pour une touche de modification seule. */
export function describeKey(event: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; code: string }): string {
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'Dead'].includes(event.key)) return ''
  // Sur un clavier AZERTY, la rangée des chiffres produit « & é " » : on se fie alors à la touche physique.
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1]
  const key = digit ?? (event.key === ' ' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

/** Une lettre seule gênerait la saisie : il faut Ctrl, Alt ou une touche de fonction. */
export const isUsableShortcut = (shortcut: string): boolean => /^(Ctrl|Alt)\+.*[^+]$|^(Shift\+)?F\d{1,2}$/.test(shortcut)
