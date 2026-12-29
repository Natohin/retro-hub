import { gameKey } from './library'
import type { Game, Profile, Session } from './types'

export interface CardGame { title: string; platformId: string | null; seconds: number; plays: number; lastPlayedAt: number | null; cover: string | null }
/** Ce qu'un profil montre. Aucun chemin de fichier n'y figure : une carte est faite pour être envoyée. */
export interface ProfileCard {
  uid: string
  issuedAt: number
  name: string
  color: string
  bio: string
  avatar: string | null
  banner: string | null
  seconds: number
  plays: number
  /** Temps de jeu des 14 derniers jours. */
  recentSeconds: number
  owned: number
  /** Du plus joué au moins joué. */
  games: CardGame[]
  /** Positions dans `games` des jeux mis en vitrine. */
  showcase: number[]
}
export interface Friend {
  id: number
  name: string
  color: string
  avatar: string | null
  issuedAt: number
  seconds: number
  last: { title: string; at: number } | null
}
export interface ProfileEdit {
  name: string
  color: string
  bio: string
  showcase: number[]
  /** Image JPEG en data:, null pour l'enlever, absent pour la garder. */
  avatar?: string | null
  banner?: string | null
}

export const CARD_EXTENSION = 'rhcarte'
export const MAX_BIO = 300
export const MAX_SHOWCASE = 6
const FORMAT = 'retro-hub-carte'
const MAX_GAMES = 500
const MAX_IMAGE = 600_000
const FORTNIGHT = 14 * 86_400_000

export function buildCard(profile: Profile, games: Game[], sessions: Session[], coverOf: (game: Game) => string | null, now = Date.now()): ProfileCard {
  const sorted = [...games].sort((a, b) => b.playSeconds - a.playSeconds || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || a.title.localeCompare(b.title, 'fr', { numeric: true }))
  return {
    uid: profile.uid, issuedAt: now, name: profile.name, color: profile.color, bio: profile.bio,
    avatar: profile.avatar && `rh-cover://avatar/${profile.id}?v=${encodeURIComponent(profile.avatar)}`,
    banner: profile.banner && `rh-cover://banner/${profile.id}?v=${encodeURIComponent(profile.banner)}`,
    seconds: sessions.reduce((sum, s) => sum + s.seconds, 0), plays: sessions.length, owned: games.length,
    recentSeconds: sessions.filter((s) => s.startedAt > now - FORTNIGHT).reduce((sum, s) => sum + s.seconds, 0),
    games: sorted.map((g) => ({ title: g.title, platformId: g.platformId, seconds: g.playSeconds, plays: g.playCount, lastPlayedAt: g.lastPlayedAt, cover: coverOf(g) })),
    showcase: profile.showcase.map((id) => sorted.findIndex((g) => g.id === id)).filter((i) => i >= 0)
  }
}

/** Une carte envoyée reste légère : au plus 500 jeux, la vitrine étant toujours gardée. */
export function trimCard(card: ProfileCard): ProfileCard {
  const kept = card.games.map((_, i) => i).filter((i) => i < MAX_GAMES || card.showcase.includes(i))
  return { ...card, games: kept.map((i) => card.games[i]!), showcase: card.showcase.map((i) => kept.indexOf(i)) }
}

export const writeCard = (card: ProfileCard): string => JSON.stringify({ format: FORMAT, version: 1, ...card })

/** Lit une carte reçue. Tout ce qui vient du fichier est vérifié et recopié champ par champ ; null si ce n'est pas une carte. */
export function readCard(json: string, now = Date.now()): ProfileCard | null {
  let raw: Record<string, unknown>
  try { raw = JSON.parse(json) as Record<string, unknown> } catch { return null }
  if (raw === null || typeof raw !== 'object' || raw.format !== FORMAT || raw.version !== 1) return null
  const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, (c) => (c === '\n' ? c : '')).trim().slice(0, max) : '')
  const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), 1e10) : 0)
  const date = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), now) : 0)
  const image = (value: unknown): string | null => (typeof value === 'string' && value.length <= MAX_IMAGE && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value) ? value : null)
  const uid = text(raw.uid, 32)
  const name = text(raw.name, 40).replace(/\n/g, ' ')
  if (!/^[0-9a-f]{32}$/.test(uid) || !name || !Array.isArray(raw.games)) return null
  const games = raw.games.slice(0, MAX_GAMES + MAX_SHOWCASE).map((entry): CardGame => {
    const g = (entry !== null && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    return { title: text(g.title, 200) || 'Jeu sans nom', platformId: typeof g.platformId === 'string' ? g.platformId.slice(0, 40) : null, seconds: count(g.seconds), plays: count(g.plays), lastPlayedAt: date(g.lastPlayedAt) || null, cover: image(g.cover) }
  })
  const showcase = Array.isArray(raw.showcase) ? raw.showcase.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < games.length) : []
  return {
    uid, name, games, issuedAt: date(raw.issuedAt), color: /^#[0-9a-f]{6}$/i.test(String(raw.color)) ? String(raw.color) : '#6a47d6', bio: text(raw.bio, MAX_BIO),
    avatar: image(raw.avatar), banner: image(raw.banner), seconds: count(raw.seconds), plays: count(raw.plays), recentSeconds: count(raw.recentSeconds), owned: count(raw.owned),
    showcase: [...new Set(showcase)].slice(0, MAX_SHOWCASE)
  }
}

/** Dernier jeu joué d'une carte. */
export function lastPlayed(card: ProfileCard): { title: string; at: number } | null {
  const last = card.games.reduce<CardGame | null>((best, g) => ((g.lastPlayedAt ?? 0) > (best?.lastPlayedAt ?? 0) ? g : best), null)
  return last?.lastPlayedAt ? { title: last.title, at: last.lastPlayedAt } : null
}

/** Niveau tiré du seul temps de jeu : 15 min pour le niveau 1, 1 h pour le 2, 25 h pour le 10. */
export function levelOf(seconds: number): { level: number; next: number } {
  const level = Math.floor(Math.sqrt(seconds / 900))
  return { level, next: (level + 1) ** 2 * 900 - seconds }
}

/** Temps joué par l'utilisateur sur les mêmes jeux, par clé de jeu. */
export const timesByGame = (games: Game[]): Map<string, number> => {
  const times = new Map<string, number>()
  for (const g of games) { const key = gameKey(g.platformId, g.title); times.set(key, (times.get(key) ?? 0) + g.playSeconds) }
  return times
}
