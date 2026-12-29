import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Config, findHome, loadPlatforms, loadPresets, MARKER, OFFICIAL_UPDATES } from '../../src/main/core/config'
import { filterGames, formatDuration, NO_FILTERS, sortGames } from '../../src/shared/library'
import type { Game } from '../../src/shared/types'
import { put } from '../fixtures.mjs'
import { tempDir } from './temp'

it('retrouve le dossier RETRO HUB depuis un sous-dossier', () => {
  const home = tempDir()
  put(join(home, MARKER), '{}')
  expect(findHome(join(home, 'release', 'win-unpacked'))).toBe(home)
})

it('garde relatifs les dossiers internes et absolus les autres', () => {
  const home = tempDir()
  const config = new Config(home)
  expect(config.get().gamesDir).toBe(join(home, 'games'))
  config.update({ savesDir: join(home, 'ailleurs'), gamesDir: 'D:\\Jeux' })
  const stored = JSON.parse(readFileSync(join(home, MARKER), 'utf8')) as Record<string, string>
  expect([stored.savesDir, stored.gamesDir]).toEqual(['ailleurs', 'D:\\Jeux'])
  expect(new Config(home).get().gamesDir).toBe('D:\\Jeux')
})

it('conserve une configuration illisible au lieu de l’écraser', () => {
  const home = tempDir()
  put(join(home, MARKER), '{cassé')
  expect(new Config(home).problem).toContain('conservé')
  const kept = readdirSync(join(home, 'config')).find((f) => f.includes('invalide'))!
  expect(readFileSync(join(home, 'config', kept), 'utf8')).toBe('{cassé')
  expect(existsSync(join(home, MARKER))).toBe(true)
})

it('charge consoles et modèles ajoutés, et isole les fichiers défectueux', () => {
  const home = tempDir()
  put(join(home, 'config/platforms/gg.json'), JSON.stringify({ id: 'gamegear', name: 'Game Gear', extensions: ['.GG'] }))
  put(join(home, 'config/platforms/mauvais.json'), '{')
  put(join(home, 'config/emulators/mauvais.json'), JSON.stringify({ id: 'x', name: 'X', executables: ['('] }))
  const problems: string[] = []
  expect(loadPlatforms(home, [], problems)).toMatchObject([{ id: 'gamegear', extensions: ['gg'] }])
  expect(loadPresets(home, [], problems)).toEqual([])
  expect(problems).toHaveLength(2)
})

it('cherche sans accents, combine les filtres et trie', () => {
  const game = (id: number, title: string, year: number | null, platformId: string | null = 'nes'): Game => ({
    id, title, year, platformId, path: '', region: '', publisher: '', categoryIds: [], genre: 'Course', description: '', hasCover: false, coverVersion: 0, favorite: id === 1,
    missing: false, size: 0, emulatorId: null, launchArgs: '', addedAt: id, lastPlayedAt: null, playSeconds: 0, playCount: 0
  })
  const games = [game(1, 'Épée 10', null), game(2, 'Epée 2', 1990), game(3, 'Zoo', 1985, null)]
  const ids = (patch: object): number[] => filterGames(games, { ...NO_FILTERS, ...patch }, () => 'Nintendo').map((g) => g.id)
  expect(ids({ query: 'epee course' })).toEqual([1, 2])
  expect(ids({ query: 'epee', favorites: true })).toEqual([1])
  expect(ids({ platform: 'none' })).toEqual([3])
  expect(sortGames(games, 'title').map((g) => g.id)).toEqual([2, 1, 3])
  expect(sortGames(games, 'year').map((g) => g.id)).toEqual([3, 2, 1])
  expect([0, 30, 600, 3720].map(formatDuration)).toEqual(['jamais joué', 'moins d’une minute', '10 min', '1 h 02'])
})

it('cherche les mises à jour sur GitHub, sauf choix contraire', () => {
  const read = (stored: object) => { const home = tempDir(); put(join(home, MARKER), JSON.stringify(stored)); new Config(home); const { updateSource, checkUpdates } = new Config(home).get(); return [updateSource, checkUpdates] }
  expect(read({ updateSource: '', checkUpdates: false })).toEqual([OFFICIAL_UPDATES, true])
  expect(read({})).toEqual([OFFICIAL_UPDATES, true])
  expect(read({ updateSource: OFFICIAL_UPDATES, checkUpdates: false })).toEqual([OFFICIAL_UPDATES, false])
  expect(read({ updateSource: 'D:\\maj', checkUpdates: false })).toEqual(['D:\\maj', false])
})
