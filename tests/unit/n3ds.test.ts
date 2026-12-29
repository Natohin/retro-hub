import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Detector } from '../../src/main/core/detect'
import { matchPreset, suggestSaveDirs } from '../../src/main/core/emulators'
import { Launcher } from '../../src/main/core/launcher'
import { read3dsHeader } from '../../src/main/core/n3ds'
import { SaveManager } from '../../src/main/core/saves'
import { BUILTIN_PRESETS } from '../../src/shared/emulator-presets'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import type { Settings } from '../../src/shared/types'
import { n3ds, put, zip } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

const sd = (root: string): string => join(root, 'Nintendo 3DS', '0'.repeat(32), '0'.repeat(32), 'title', '00040000')

it('lit le numéro du jeu et signale une copie chiffrée', async () => {
  const dir = tempDir()
  expect(await read3dsHeader(put(join(dir, 'a.3ds'), n3ds()))).toEqual({ titleId: '0004000000055e00', encrypted: false })
  expect((await read3dsHeader(put(join(dir, 'b.3ds'), n3ds({ encrypted: true }))))?.encrypted).toBe(true)
  expect((await read3dsHeader(put(join(dir, 'c.cxi'), n3ds().subarray(0x4000))))?.titleId).toBe('0004000000055e00')
  for (const bad of ['', 'x', Buffer.alloc(0x4200)]) expect(await read3dsHeader(put(join(dir, 'd.3ds'), bad))).toBeNull()
  expect(await read3dsHeader(join(dir, 'absent.3ds'))).toBeNull()
})

it('n’ajoute pas une archive que les émulateurs de la console ne savent pas ouvrir', async () => {
  const detector = new Detector(BUILTIN_PLATFORMS)
  expect(await detector.detect(put(join(tempDir(), 'jeu.zip'), zip('jeu.3ds')))).toEqual({ platformId: null, recognized: false })
  expect(await detector.detect(put(join(tempDir(), 'jeu.3ds'), n3ds()))).toEqual({ platformId: '3ds', recognized: true })
})

it('trouve la carte SD virtuelle, portable d’abord', () => {
  const dir = tempDir()
  const exe = put(join(dir, 'emu', 'lime3ds.exe'), 'MZ')
  expect(matchPreset(exe, BUILTIN_PRESETS)).toMatchObject({ presetId: 'lime3ds', platforms: ['3ds'] })
  expect(suggestSaveDirs(exe, 'lime3ds', join(dir, 'profil'))).toEqual([])
  mkdirSync(join(dir, 'profil', 'Lime3DS', 'sdmc'), { recursive: true })
  expect(suggestSaveDirs(exe, 'lime3ds', join(dir, 'profil'))).toEqual([join(dir, 'profil', 'Lime3DS', 'sdmc')])
  mkdirSync(join(dir, 'emu', 'user', 'sdmc'), { recursive: true })
  expect(suggestSaveDirs(exe, 'lime3ds', join(dir, 'profil'))).toEqual([join(dir, 'emu', 'user', 'sdmc')])
})

it('associe les sauvegardes 3DS par numéro et prévient au lancement d’un jeu chiffré', async () => {
  const dir = tempDir()
  const library = tempLibrary(dir)
  const rom = put(join(dir, 'Pokemon Y.3ds'), n3ds({ encrypted: true }))
  library.addGame({ path: rom, title: 'Pokemon Y', region: '', platformId: '3ds', cover: null, size: 1 })
  library.saveEmulator(null, { name: 'E', exePath: process.execPath, args: '--version {rom}', platforms: [{ platformId: '3ds', core: '', isDefault: true }], savesDirs: [join(dir, 'sdmc')] })
  const main = put(join(sd(join(dir, 'sdmc')), '00055e00', 'data', '00000001', 'main'))
  put(join(sd(join(dir, 'sdmc')), '001b2900', 'data', '00000001', 'main'))
  const saves = new SaveManager(library, () => ({ savesDir: join(dir, 'saves'), keepBackups: 2 }) as Settings, new Set(['3ds']), () => false)
  expect((await saves.forGame(1)).items.map((i) => i.path)).toEqual([main])
  await new Promise<void>((done, fail) => { new Launcher(library, BUILTIN_PLATFORMS, () => {}, () => done()).play(1).catch(fail) })
  expect(library.notifications().some((n) => n.title.includes('chiffré'))).toBe(true)
})
