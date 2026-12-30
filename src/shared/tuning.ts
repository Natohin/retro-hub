import type { KeyStyle } from './keys'

/** Réglages des émulateurs : une option décrit une ligne réelle d'un fichier de configuration. */
export type TuningGroup = 'graphics' | 'performance' | 'audio' | 'display' | 'controls' | 'advanced'
export const TUNING_GROUPS: Record<TuningGroup, string> = {
  graphics: 'Graphismes', performance: 'Performances', audio: 'Audio', display: 'Affichage', controls: 'Contrôles', advanced: 'Options avancées'
}

/** Valeurs telles qu'elles sont écrites dans le fichier de l'émulateur : rien n'est converti en chemin. */
export type Values = Record<string, string>
export type Common = 'fullscreen' | 'vsync'

export interface TuningOption {
  id: string
  label: string
  hint?: string
  group: TuningGroup
  kind: 'switch' | 'choice' | 'range' | 'key'
  /** Fichier du pilote ; null : l'option est un argument de lancement. */
  file: string | null
  section: string
  key: string
  /** Valeur de l'émulateur quand la ligne est absente. */
  fallback: string
  on?: string
  off?: string
  choices?: [value: string, label: string][]
  min?: number
  max?: number
  step?: number
  unit?: string
  /** Affiché dans le menu de lancement. */
  quick?: boolean
  /** Même idée d'un émulateur à l'autre : peut venir des réglages globaux. */
  common?: Common
  /** Arguments ajoutés au lancement quand l'option est active. */
  args?: string[]
}

/** Raccourci que l'émulateur comprend pendant la partie. */
export interface LiveAction {
  id: string
  label: string
  /** Combinaison d'origine ; remplacée par celle du fichier si l'utilisateur l'a changée. */
  keys: string
  from?: { file: string; section: string; key: string }
  /** Lignes du fichier principal (« section/clé ») que cette action change : rendues à la fin de la partie. */
  touches?: string[]
}

export type PresetId = 'none' | 'performance' | 'balanced' | 'quality'
export const PRESETS: Record<PresetId, { name: string; hint: string }> = {
  none: { name: 'Mes réglages', hint: 'Garde les réglages de l’émulateur.' },
  performance: { name: 'Performance', hint: 'Privilégie la fluidité.' },
  balanced: { name: 'Équilibré', hint: 'Compromis entre image et fluidité.' },
  quality: { name: 'Qualité', hint: 'Privilégie la netteté de l’image.' }
}

export interface GameProfile { id: number; name: string; preset: PresetId; values: Values }
/** D'où vient la valeur utilisée, de la plus générale à la plus précise. */
export type Source = 'emulator' | 'global' | 'native' | 'game' | 'profile'
export const SOURCES: Record<Source, string> = {
  emulator: 'Réglage de l’émulateur', global: 'Réglage global', native: 'Réglé pour ce jeu dans l’émulateur', game: 'Réglé pour ce jeu', profile: 'Réglé par le profil'
}
export interface Resolved { value: string; source: Source }

/** Identifiant réservé au volume, de 0 à 100. */
export const VOLUME = '@volume'

export interface LaunchPrefs {
  /** Montre le menu avant chaque partie. */
  ask: boolean
  /** Volume de tous les jeux ; null : celui de chaque émulateur. */
  volume: number | null
  fullscreen: boolean | null
  vsync: boolean | null
  /** Menu pendant la partie. Vide : désactivé. */
  menuKey: string
  menuPad: PadCombo
  /** Fige le jeu tant que le menu est ouvert. */
  menuPauses: boolean
}
export type PadCombo = 'off' | 'select-start' | 'sticks' | 'home'
export const PAD_COMBOS: Record<PadCombo, { label: string; buttons: number[] }> = {
  'select-start': { label: 'Select + Start', buttons: [8, 9] }, sticks: { label: 'Les deux joysticks enfoncés', buttons: [10, 11] },
  home: { label: 'Bouton central (PS, Xbox)', buttons: [16] }, off: { label: 'Désactivé', buttons: [] }
}
export const DEFAULT_LAUNCH: LaunchPrefs = { ask: true, volume: null, fullscreen: null, vsync: null, menuKey: 'Ctrl+Shift+M', menuPad: 'select-start', menuPauses: false }

const percent = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : null)
const choice = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null)
export function cleanLaunch(raw: Partial<LaunchPrefs> | undefined): LaunchPrefs {
  const d = DEFAULT_LAUNCH
  return {
    ask: raw?.ask !== false, volume: percent(raw?.volume), fullscreen: choice(raw?.fullscreen), vsync: choice(raw?.vsync),
    menuKey: typeof raw?.menuKey === 'string' && raw.menuKey.length <= 40 ? raw.menuKey : d.menuKey,
    menuPad: raw?.menuPad && Object.hasOwn(PAD_COMBOS, raw.menuPad) ? raw.menuPad : d.menuPad, menuPauses: raw?.menuPauses === true
  }
}

/** L'oreille ne suit pas l'amplitude : au carré, 50 % sonne à peu près deux fois moins fort. */
export const toLevel = (volume: number): number => (Math.min(100, Math.max(0, volume)) / 100) ** 2
export const fromLevel = (level: number): number => Math.round(Math.sqrt(Math.min(1, Math.max(0, level))) * 100)

/** « 1 » et « 1.0 », « true » et « True » désignent la même valeur. */
export function sameValue(a: string | null, b: string | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (a.trim() !== '' && b.trim() !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(b))) return Math.abs(Number(a) - Number(b)) < 1e-4
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Refuse tout ce que l'émulateur ne prévoit pas. Renvoie la valeur propre, ou null. */
export function cleanValue(option: TuningOption, value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 400 || /[\r\n\0]/.test(value)) return null
  if (option.kind === 'switch') return [option.on, option.off].find((v) => sameValue(v!, value)) ?? null
  if (option.kind === 'choice') return option.choices!.find(([v]) => sameValue(v, value))?.[0] ?? null
  if (option.kind === 'range') {
    const n = Number(value)
    return value.trim() !== '' && Number.isFinite(n) ? String(Math.min(option.max!, Math.max(option.min!, n))) : null
  }
  return value
}

/** Texte affiché pour une valeur. */
export function describeValue(option: TuningOption, value: string): string {
  if (option.kind === 'switch') return sameValue(value, option.on!) ? 'Activé' : 'Désactivé'
  if (option.kind === 'choice') return option.choices!.find(([v]) => sameValue(v, value))?.[1] ?? `Autre (${value})`
  return option.kind === 'range' ? `${value}${option.unit ?? ''}` : value
}

/** Tout ce qu'il faut pour afficher les réglages d'un émulateur. */
export interface EmulatorTuning {
  emulatorId: number
  name: string
  /** Pourquoi ses réglages ne sont pas disponibles ; null s'ils le sont. */
  problem: string | null
  notes: string[]
  options: TuningOption[]
  keyStyle: KeyStyle
  values: Values
  /** Options changées depuis RETRO HUB : elles passent avant les réglages globaux. */
  changed: string[]
  volume: number | null
  /** Volume de l'émulateur lui-même, à titre indicatif. */
  nativeVolume: number | null
  files: string[]
  /** L'émulateur est ouvert : il pourrait écraser les changements en se fermant. */
  busy: boolean
}
export interface RawLine { file: string; section: string; key: string; value: string; changed: boolean }

export interface GameTuning {
  gameId: number
  title: string
  emulatorId: number
  emulatorName: string
  problem: string | null
  options: TuningOption[]
  keyStyle: KeyStyle
  /** Valeurs propres au jeu, communes à tous ses profils. */
  game: Values
  profiles: GameProfile[]
  activeId: number
  resolved: Record<string, Resolved>
  volume: { value: number; source: Source }
  running: boolean
  /** Réglages changés depuis le lancement : ils serviront la prochaine fois. */
  pending: string[]
}

export interface LiveSession {
  gameId: number
  title: string
  emulatorName: string
  profileName: string
  volume: number
  savedVolume: number
  paused: boolean
  fullscreen: boolean | null
  canFullscreen: boolean
  actions: { id: string; label: string; keys: string }[]
  /** Faux si le compagnon n'a pas démarré : volume et pause indisponibles. */
  ready: boolean
  /** Fermeture déjà demandée, sans effet pour l'instant. */
  closing: boolean
  /** Calage du pointeur de la Wii : nombre de repères déjà pris ; null s'il n'est pas en cours. */
  pointerStep: number | null
  /** Le jeu a un pointeur qui peut être calé sur la souris. */
  canPoint: boolean
  /** Ce qui vient d'arriver à la manette. */
  padNote: string
}
