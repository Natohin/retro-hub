import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Detector } from '../../src/main/core/detect'
import { matchPreset, suggestSaveDirs } from '../../src/main/core/emulators'
import { SaveManager } from '../../src/main/core/saves'
import { BUILTIN_PRESETS } from '../../src/shared/emulator-presets'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import type { Settings } from '../../src/shared/types'
import { put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

it.each<[string, boolean]>([
  ['Jeu [010000000000A000][v0].nsp', true], ['Jeu.xci', true], ['essai.nro', true],
  ['Jeu [010000000000A800][v65536].nsp', false], ['Extension [010000000000B001][v0].nsp', false], ['exefs.nsp', false]
])('%s : jeu à lancer = %s', async (name, game) => {
  expect(await new Detector(BUILTIN_PLATFORMS).detect(put(join(tempDir(), name)))).toEqual({ platformId: game ? 'switch' : null, recognized: game })
})

it('reconnaît Eden et No$GBA', () => {
  expect(matchPreset('C:\\e\\eden.exe', BUILTIN_PRESETS)).toMatchObject({ presetId: 'eden', platforms: ['switch'] })
  expect(matchPreset('C:\\e\\eden-cli.exe', BUILTIN_PRESETS).presetId).toBeNull()
  expect(matchPreset('C:\\e\\NO$GBA.EXE', BUILTIN_PRESETS)).toMatchObject({ presetId: 'nogba', platforms: ['gba', 'nds'] })
})

it('trouve la sauvegarde Switch par numéro de jeu', async () => {
  const dir = tempDir()
  const root = join(dir, 'eden', 'nand', 'user', 'save')
  const mine = put(join(root, '0'.repeat(16), 'ABC', '010000000000A000', 'SYSTEM'))
  put(join(root, '0'.repeat(16), 'ABC', '010000000000C000', 'SYSTEM'))
  mkdirSync(join(dir, 'prog'))
  const exe = join(dir, 'prog', 'eden.exe')
  expect(suggestSaveDirs(exe, 'eden', dir)).toEqual([root])
  const library = tempLibrary(dir)
  library.addGame({ path: put(join(dir, 'Jeu [010000000000a000].nsp')), title: 'Jeu', region: '', platformId: 'switch', cover: null, size: 1 })
  library.saveEmulator(null, { name: 'Eden', exePath: exe, args: '{rom}', platforms: [{ platformId: 'switch', core: '', isDefault: true }], savesDirs: [root] })
  const saves = new SaveManager(library, () => ({ savesDir: join(dir, 'saves'), keepBackups: 2 }) as Settings, new Set(['nsp']), () => false)
  expect((await saves.forGame(1)).items.map((i) => i.path)).toEqual([mine])
})
