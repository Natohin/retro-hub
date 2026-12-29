import { existsSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import type { Library } from '../../src/main/core/database'
import { Detector } from '../../src/main/core/detect'
import { Scanner } from '../../src/main/core/scanner'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import { iso, nes, put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

let dir: string
let library: Library
let scanner: Scanner
beforeEach(() => {
  dir = tempDir()
  library = tempLibrary(dir)
  scanner = new Scanner(library, new Detector(BUILTIN_PLATFORMS))
})
const titles = (): string[] => library.games().map((g) => g.title).sort()

it('ajoute les jeux une seule fois, sans les pistes ni les BIOS', async () => {
  const games = join(dir, 'jeux')
  put(join(games, 'nes', 'Un (USA).nes'), nes())
  put(join(games, 'nes', 'covers', 'Un (USA).png'))
  put(join(games, 'ps1', 'Disque.bin'), iso({ cnf: 'BOOT = A', raw: true }))
  put(join(games, 'ps1', 'Disque.cue'), 'FILE "Disque.bin" BINARY')
  put(join(games, 'bios', 'x.nes'), nes())
  put(join(games, 'notes.txt'))
  expect(await scanner.scan([games])).toMatchObject({ added: 2, known: 0, errors: [] })
  expect(titles()).toEqual(['Disque', 'Un'])
  expect(library.games().find((g) => g.title === 'Un')?.hasCover).toBe(true)
  expect(await scanner.scan([games, games.toUpperCase()])).toMatchObject({ added: 0 })
  expect(library.games()).toHaveLength(2)
})

it('signale un jeu absent, le retrouve ailleurs et garde ses informations', async () => {
  const path = put(join(dir, 'jeux', 'a', 'Jeu.nes'), nes())
  await scanner.scan([join(dir, 'jeux')])
  const id = library.games()[0]!.id
  library.setFavorite(id, true)
  rmSync(join(dir, 'jeux', 'b'), { recursive: true, force: true })
  put(join(dir, 'jeux', 'b', 'autre.nes'), 'x')
  renameSync(path, join(dir, 'jeux', 'b', 'Jeu.nes'))
  expect(await scanner.scan([join(dir, 'jeux')])).toMatchObject({ relinked: 1, missing: 0, added: 1 })
  expect(library.game(id)).toMatchObject({ favorite: true, missing: false, path: join(dir, 'jeux', 'b', 'Jeu.nes') })

  rmSync(join(dir, 'jeux', 'b', 'Jeu.nes'))
  expect(await scanner.scan([join(dir, 'jeux')])).toMatchObject({ missing: 1 })
  expect(library.game(id).missing).toBe(true)
})

it('un dossier débranché ne marque aucun jeu comme absent', async () => {
  put(join(dir, 'usb', 'Jeu.nes'), nes())
  await scanner.scan([join(dir, 'usb')])
  renameSync(join(dir, 'usb'), join(dir, 'debranche'))
  const result = await scanner.scan([join(dir, 'usb')])
  expect(result.errors).toHaveLength(1)
  expect(library.games()[0]!.missing).toBe(false)
  expect(library.relocate(join(dir, 'usb'), join(dir, 'debranche'))).toBe(1)
  expect(existsSync(library.games()[0]!.path)).toBe(true)
})

it('un jeu retiré ne revient pas au scan, mais revient par ajout volontaire', async () => {
  const path = put(join(dir, 'jeux', 'Jeu.nes'), nes())
  await scanner.scan([join(dir, 'jeux')])
  library.removeGame(library.games()[0]!.id)
  expect(existsSync(path)).toBe(true)
  await scanner.scan([join(dir, 'jeux')])
  expect(library.games()).toHaveLength(0)
  await scanner.importPaths([path])
  expect(library.games()).toHaveLength(1)
  expect(library.ignored()).toHaveLength(0)
})

it('un scan interrompu s’arrête proprement', async () => {
  for (let i = 0; i < 20; i++) put(join(dir, 'jeux', `${i}.nes`), nes())
  const running = scanner.scan([join(dir, 'jeux')])
  scanner.cancel()
  expect((await running).cancelled).toBe(true)
  expect(scanner.progress.running).toBe(false)
  expect((await scanner.scan([join(dir, 'jeux')])).cancelled).toBe(false)
  expect(library.games()).toHaveLength(20)
})
