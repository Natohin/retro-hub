import type { Game } from './types'

export type SortKey = 'title' | 'added' | 'played' | 'year' | 'time'

/** 'none' = jeux dont la console n'a pas été reconnue. */
export interface Filters {
  query: string
  platform: string
  genre: string
  publisher: string
  year: string
  category: string
  favorites: boolean
  missing: boolean
}

export const NO_FILTERS: Filters = { query: '', platform: '', genre: '', publisher: '', year: '', category: '', favorites: false, missing: false }

export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function filterGames(games: Game[], filters: Filters, platformName: (id: string | null) => string): Game[] {
  const words = fold(filters.query).split(/\s+/).filter(Boolean)
  return games.filter((game) => {
    if (filters.platform && (game.platformId ?? 'none') !== filters.platform) return false
    if (filters.genre && game.genre !== filters.genre) return false
    if (filters.publisher && game.publisher !== filters.publisher) return false
    if (filters.year && String(game.year ?? '') !== filters.year) return false
    if (filters.category && !game.categoryIds.includes(Number(filters.category))) return false
    if (filters.favorites && !game.favorite) return false
    if (filters.missing && !game.missing) return false
    if (words.length === 0) return true
    const text = fold([game.title, platformName(game.platformId), game.genre, game.publisher, game.year ?? ''].join(' '))
    return words.every((word) => text.includes(word))
  })
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })
const byTitle = (a: Game, b: Game): number => collator.compare(a.title, b.title) || a.id - b.id

export function sortGames(games: Game[], key: SortKey): Game[] {
  const compare: Record<SortKey, (a: Game, b: Game) => number> = {
    title: byTitle,
    added: (a, b) => b.addedAt - a.addedAt || byTitle(a, b),
    played: (a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || byTitle(a, b),
    // Les jeux sans année passent à la fin.
    year: (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || byTitle(a, b),
    time: (a, b) => b.playSeconds - a.playSeconds || byTitle(a, b)
  }
  // Infinity - Infinity vaut NaN, que « || » remplace bien par le tri par titre.
  return [...games].sort(compare[key])
}

export function distinct<T extends string | number>(values: (T | null)[]): T[] {
  const present = values.filter((v): v is T => v !== null && v !== '')
  return [...new Set(present)].sort((a, b) => collator.compare(String(a), String(b)))
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return seconds > 0 ? 'moins d’une minute' : 'jamais joué'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours ? `${hours} h ${String(minutes).padStart(2, '0')}` : `${minutes} min`
}

export const formatSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} o` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(0)} Ko` : `${(bytes / 1024 ** 2).toFixed(1)} Mo`

export const strip = (name: string): string => name.replace(/[([][^)\]]*[)\]]/g, ' ')
/** « Pokemon - FireRed Version (USA) » et « Pokemon FireRed » donnent la même clé. Un mot différent donne une autre clé. */
export function coverKey(name: string): string {
  return fold(strip(name)).replace(/\b(version|the|and)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '')
}
/** Reconnaît le même jeu d'un PC à l'autre, malgré un numéro de collection devant le titre. */
export const gameKey = (platformId: string | null, title: string): string => `${platformId ?? ''}:${coverKey(title.replace(/^\d{4}\s*-\s*/, '')) || fold(title)}`
