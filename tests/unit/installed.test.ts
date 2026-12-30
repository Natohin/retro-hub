import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InstalledModsManager, readLimeCodes, switchLimeCode } from '../../src/main/core/installed'
import { TuningManager } from '../../src/main/core/tuning'
import { BUILTIN_PRESETS } from '../../src/shared/emulator-presets'
import { DEFAULT_LAUNCH } from '../../src/shared/tuning'
import { tempDir, tempLibrary } from './temp'

const put = (path: string, text: string): string => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); return path }
const CODES = '[Énergie]\r\n*lime3ds_enabled\r\n0059EF2C E1A00000\r\n\r\n[[Argent]]\r\nD3000000 00000000\r\nDD000000 00000100\r\n[vide]\r\n'
const ID = '010086C00AF7C000'
const EDEN = `[DisabledAddOns]\nsize=2\n1\\title_id\\default=false\n1\\title_id=72057594037993472\n1\\disabled\\size=0\n2\\title_id\\default=false\n2\\title_id=${BigInt(`0x${ID}`)}\n2\\disabled\\size=2\n2\\disabled\\1\\d\\default=false\n2\\disabled\\1\\d=Update@65536\n2\\disabled\\2\\d\\default=false\n2\\disabled\\2\\d=[60FPS]\n\n[UI]\nx=1\n`

function setup(open = false) {
  const dir = tempDir(), library = tempLibrary(dir)
  const config = put(join(dir, 'eden', 'config', 'qt-config.ini'), EDEN), exe = put(join(dir, 'prog', 'eden.exe'), '')
  const load = join(dir, 'eden', 'load', ID)
  put(join(load, '[60FPS]', 'exefs', 'a.pchtxt'), 'x'); put(join(load, 'Français, v1', 'romfs', 'a.bin'), 'x')
  put(join(load, 'cheats', 'C7DAB27F22ACD2ED.txt'), '[Tours illimités]\n02100000 496E32EB 00000909'); put(join(load, 'romfs', 'exefs', 'a.fa'), 'x')
  const emulator = library.emulator(library.saveEmulator(null, { name: 'Eden', exePath: exe, args: '{rom}', savesDirs: [], platforms: [{ platformId: 'switch', core: '', isDefault: true }] }))
  library.addGame({ path: put(join(dir, 'games', `Jeu [${ID}].nsp`), 'x'), size: 1, title: 'Jeu', platformId: 'switch', region: '', cover: null } as never)
  const tuning = new TuningManager(library, BUILTIN_PRESETS, () => DEFAULT_LAUNCH, { appdata: dir, localappdata: dir, documents: dir }, join(dir, 'j.json'), join(dir, 'origine'), async () => open)
  return { dir, config, load, emulator, game: library.games()[0]!, mods: new InstalledModsManager(tuning, join(dir, 'origine')) }
}

describe('codes de Lime3DS', () => {
  it('les lit comme l’émulateur et n’en change que le repère', () => {
    expect(readLimeCodes(CODES).map((c) => [c.name, c.marks.length > 0, c.size])).toEqual([['Énergie', true, 1], ['[Argent]', false, 2]])
    const off = switchLimeCode(CODES, 0, false)
    expect(off).toBe(CODES.replace('*lime3ds_enabled\r\n', '')); expect(switchLimeCode(off, 0, true)).toBe(CODES)
    expect(switchLimeCode(CODES, 1, true)).toContain('[[Argent]]\r\n*lime3ds_enabled\r\nD3')
  })
})

describe('mods d’Eden', () => {
  it('les reconnaît, y compris ceux qu’Eden ignore', async () => {
    const { mods, game, emulator } = setup()
    expect((await mods.view(game, emulator))!.items.map((i) => [i.id, i.kind, i.enabled, i.problem !== null, i.fixable].join(' ')).sort()).toEqual([
      'mod:Français, v1 mod true false false', 'mod:[60FPS] mod false false false', 'mod:cheats code false true true', 'mod:romfs mod false true false'
    ])
  })
  it('active et désactive sans perdre le reste de la liste', async () => {
    const { mods, game, emulator, config } = setup()
    await mods.set(game, emulator, 'mod:Français, v1', false)
    const now = readFileSync(config, 'utf8')
    expect(now).toContain('2\\disabled\\size=3'); expect(now).toContain('2\\disabled\\3\\d="Français, v1"'); expect(now).toContain('2\\disabled\\1\\d=Update@65536')
    expect((await mods.view(game, emulator))!.items.find((i) => i.id === 'mod:Français, v1')!.enabled).toBe(false)
    await mods.set(game, emulator, 'mod:Français, v1', true); expect(readFileSync(config, 'utf8')).toBe(EDEN)
    await mods.set(game, emulator, 'mod:[60FPS]', true); expect(readFileSync(config, 'utf8')).not.toContain('60FPS')
  })
  it('range les codes au bon endroit', async () => {
    const { mods, game, emulator, load } = setup()
    await mods.fix(game, emulator, 'mod:cheats')
    expect(existsSync(join(load, 'Codes de triche', 'cheats', 'C7DAB27F22ACD2ED.txt'))).toBe(true)
    expect((await mods.view(game, emulator))!.items.find((i) => i.id === 'mod:Codes de triche')).toMatchObject({ kind: 'code', enabled: true, problem: null, detail: 'Codes : Tours illimités' })
  })
  it('ne touche à rien si l’émulateur est ouvert', async () => {
    const { mods, game, emulator, config } = setup(true)
    await expect(mods.set(game, emulator, 'mod:[60FPS]', true)).rejects.toThrow('Fermez Eden'); expect(readFileSync(config, 'utf8')).toBe(EDEN)
  })
})
