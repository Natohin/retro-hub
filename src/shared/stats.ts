import type { Session } from './types'

export interface Ranking<K> { key: K; label: string; seconds: number; count: number }
export interface Day { date: Date; seconds: number }

export interface Stats { seconds: number; count: number; games: number; streak: number; longest: number; days: Day[]; topGames: Ranking<number>[]; platforms: Ranking<string>[] }

const dayKey = (date: Date): string => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
const shift = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

function rank<K>(sessions: Session[], key: (s: Session) => K, label: (s: Session) => string): Ranking<K>[] {
  const found = new Map<K, Ranking<K>>()
  for (const session of sessions) {
    const id = key(session)
    const entry = found.get(id) ?? { key: id, label: label(session), seconds: 0, count: 0 }
    entry.seconds += session.seconds
    entry.count++
    found.set(id, entry)
  }
  return [...found.values()].sort((a, b) => b.seconds - a.seconds || b.count - a.count)
}

/** Une partie est attribuée au jour où elle a commencé. */
export function computeStats(sessions: Session[], platformName: (id: string | null) => string, now = new Date(), span = 30): Stats {
  const perDay = new Map<string, number>()
  for (const s of sessions) {
    const key = dayKey(new Date(s.startedAt))
    perDay.set(key, (perDay.get(key) ?? 0) + s.seconds)
  }
  // La série en cours reste valable tant que la journée n'est pas finie.
  let streak = 0
  for (let day = perDay.has(dayKey(now)) ? 0 : -1; perDay.has(dayKey(shift(now, day))); day--) streak++
  return {
    seconds: sessions.reduce((sum, s) => sum + s.seconds, 0), count: sessions.length, games: new Set(sessions.map((s) => s.gameId)).size, streak,
    longest: sessions.reduce((max, s) => Math.max(max, s.seconds), 0),
    days: Array.from({ length: span }, (_, i) => { const date = shift(now, i - span + 1); return { date, seconds: perDay.get(dayKey(date)) ?? 0 } }),
    topGames: rank(sessions, (s) => s.gameId, (s) => s.title), platforms: rank(sessions, (s) => s.platformId ?? 'none', (s) => platformName(s.platformId))
  }
}
