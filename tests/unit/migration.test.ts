import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { Config, MARKER } from '../../src/main/core/config'
import { Library } from '../../src/main/core/database'
import { put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

it('met à niveau une base v1 sans rien perdre et en garde une copie', () => {
  const dir = tempDir()
  const old = new DatabaseSync(join(dir, 'test.db'))
  old.exec(readFileSync(resolve('tests/schema-v1.sql'), 'utf8'))
  old.exec(`INSERT INTO emulators VALUES (1, 'E', 'e.exe', '{rom}');
    INSERT INTO games (id, path, title, platform_id, favorite, added_at) VALUES (1, 'a.nes', 'A', 'nes', 1, 5), (2, 'b.nes', 'B', 'nes', 0, 6);
    INSERT INTO sessions (game_id, emulator_name, started_at, seconds) VALUES (1, 'E', 100, 60), (1, 'E', 200, 30);`)
  old.close()
  const library = tempLibrary(dir)
  expect(library.game(1)).toMatchObject({ favorite: true, playSeconds: 90, playCount: 2, lastPlayedAt: 200, categoryIds: [] })
  expect(library.game(2)).toMatchObject({ favorite: false, playCount: 0 })
  expect(library.emulators()[0]).toMatchObject({ name: 'E', savesDirs: [] })
  expect(existsSync(library.safetyCopy!)).toBe(true)
  const copy = new DatabaseSync(library.safetyCopy!)
  expect(copy.prepare('SELECT COUNT(*) AS n FROM games WHERE favorite = 1').get()).toEqual({ n: 1 })
  copy.close()
  const again = new Library(join(dir, 'test.db'))
  expect(again.safetyCopy).toBeNull()
  again.close()
})

it('transmet une seule fois les réglages v1 au profil', () => {
  const home = tempDir()
  put(join(home, MARKER), JSON.stringify({ displayName: 'Léa', gamesDir: 'D:\\Jeux', savesDir: 'saves', coverSize: 180 }))
  const config = new Config(home)
  expect(config.legacy).toEqual({ displayName: 'Léa', coverSize: 180 })
  expect(config.get()).toMatchObject({ gamesDir: 'D:\\Jeux', autoBackup: true, activeProfile: 1 })
  expect(new Config(home).legacy).toEqual({})
})

it('sépare favoris, catégories, parties et préférences entre profils', () => {
  const library = tempLibrary(tempDir())
  library.addGame({ path: 'a.nes', title: 'A', region: '', platformId: 'nes', cover: null, size: 1 })
  const category = library.createCategory('Plateforme')
  library.setGameCategories(1, [category])
  library.setFavorite(1, true)
  library.setSessionSeconds(library.startSession(1, 'E'), 50)
  library.updatePrefs({ theme: 'lagon' })
  const second = library.createProfile('Deux', '#112233')
  library.profileId = second
  expect(library.game(1)).toMatchObject({ favorite: false, categoryIds: [], playSeconds: 0 })
  expect(library.categories()).toEqual([])
  expect(library.profile().prefs.theme).toBe('nuit')
  // On ne peut pas toucher aux catégories d'un autre profil.
  library.setGameCategories(1, [category])
  library.deleteCategory(category)
  expect(library.sessions(false)).toHaveLength(0)
  expect(library.sessions(true)).toHaveLength(1)
  expect(() => library.createProfile('DEUX', '#112233')).toThrow('déjà utilisé')
  library.profileId = 1
  library.deleteProfile(second)
  expect(library.game(1)).toMatchObject({ favorite: true, categoryIds: [category], playSeconds: 50 })
  library.removeGame(1)
  expect(library.sessions(true)).toHaveLength(0)
})
