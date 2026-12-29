import { join } from 'node:path'
import { expect, it } from 'vitest'
import { loadThemes } from '../../src/main/core/config'
import { cleanPrefs, DEFAULT_PREFS, describeKey, isUsableShortcut, readPrefs } from '../../src/shared/prefs'
import { computeStats } from '../../src/shared/stats'
import { BUILTIN_THEMES, readabilityProblems } from '../../src/shared/themes'
import type { Session } from '../../src/shared/types'
import { put } from '../fixtures.mjs'
import { tempDir } from './temp'

it.each(BUILTIN_THEMES.map((t) => [t.name, t.colors] as const))('le thème %s est lisible', (_name, colors) => { expect(readabilityProblems(colors)).toEqual([]) })

it('charge un thème partiel et refuse les couleurs invalides', () => {
  const home = tempDir()
  put(join(home, 'config/themes/a.json'), JSON.stringify({ id: 'a', name: 'A', colors: { accent: '#123456' } }))
  put(join(home, 'config/themes/b.json'), JSON.stringify({ id: 'b', name: 'B', colors: { bg: 'url(x)' } }))
  put(join(home, 'config/themes/c.json'), JSON.stringify({ id: 'nuit', name: 'Remplace' }))
  const problems: string[] = []
  const themes = loadThemes(home, BUILTIN_THEMES, problems)
  expect(themes).toHaveLength(BUILTIN_THEMES.length + 1)
  expect(themes.at(-1)).toMatchObject({ id: 'a', builtin: false, colors: { accent: '#123456', bg: BUILTIN_THEMES[0]!.colors.bg } })
  expect(problems).toHaveLength(2)
})

it('assainit des préférences abîmées', () => {
  expect(readPrefs('{cassé')).toEqual(DEFAULT_PREFS)
  expect(cleanPrefs({ coverSize: 9999, hiddenShelves: ['stats', 'recent'], layout: 'x' as never, backgroundDim: NaN })).toMatchObject({ coverSize: 220, hiddenShelves: ['recent'], layout: 'grid', backgroundDim: 80 })
})

it('lit les raccourcis, y compris les chiffres d’un clavier AZERTY', () => {
  const key = (key: string, code: string, mods = {}): string => describeKey({ key, code, ctrlKey: false, altKey: false, shiftKey: false, ...mods })
  expect(key('k', 'KeyK', { ctrlKey: true })).toBe('Ctrl+K')
  expect(key('&', 'Digit1', { altKey: true })).toBe('Alt+1')
  expect(key('Control', 'ControlLeft', { ctrlKey: true })).toBe('')
  expect(['Ctrl+K', 'F5', 'Shift+F2', 'K', 'Shift+K', 'Enter', 'Ctrl+'].map(isUsableShortcut)).toEqual([true, true, true, false, false, false, false])
})

it('calcule les statistiques par jour local', () => {
  const now = new Date(2026, 2, 30, 12)
  const session = (id: number, gameId: number, daysAgo: number, seconds: number): Session => ({
    id, gameId, profileId: 1, title: `J${gameId}`, platformId: gameId === 1 ? 'nes' : null, emulatorName: '', startedAt: new Date(2026, 2, 30 - daysAgo, 23, 30).getTime(), seconds
  })
  const stats = computeStats([session(1, 1, 1, 100), session(2, 2, 2, 300), session(3, 1, 2, 50), session(4, 1, 40, 10)], (id) => id ?? 'À classer', now)
  expect(stats).toMatchObject({ seconds: 460, count: 4, games: 2, streak: 2, longest: 300 })
  expect(stats.days).toHaveLength(30)
  expect(stats.days.slice(-3).map((d) => d.seconds)).toEqual([350, 100, 0])
  expect(stats.topGames.map((g) => [g.label, g.seconds])).toEqual([['J2', 300], ['J1', 160]])
  expect(stats.platforms[0]!.label).toBe('À classer')
  expect(computeStats([], () => '', now)).toMatchObject({ seconds: 0, streak: 0, longest: 0 })
})
