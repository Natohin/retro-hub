import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildArgs, checkTemplate, tokenize } from '../../src/main/core/args'
import type { Library } from '../../src/main/core/database'
import { checkEmulator, findEmulators, matchPreset } from '../../src/main/core/emulators'
import { Launcher } from '../../src/main/core/launcher'
import { BUILTIN_PRESETS } from '../../src/shared/emulator-presets'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import type { EmulatorInput } from '../../src/shared/types'
import { nes, put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

let dir: string
let library: Library
beforeEach(() => { dir = tempDir(); library = tempLibrary(dir) })
const input = (name: string, patch: Partial<EmulatorInput> = {}): EmulatorInput => ({
  name, exePath: process.execPath, args: '{rom}', platforms: [{ platformId: 'nes', core: '', isDefault: false }], savesDirs: [], ...patch
})
const defaultFor = (id: string): string | undefined => library.emulators().find((e) => e.platforms.some((p) => p.platformId === id && p.isDefault))?.name

describe('arguments', () => {
  it('un chemin avec espaces, guillemets ou accolades reste un seul argument', () => {
    const rom = join('E:\\Mes jeux', 'Un "jeu" {core} & co.nes')
    expect(buildArgs('-L "{core}" --f {rom}', { rom, core: 'C:\\c d.dll', exe: 'C:\\e\\x.exe' })).toEqual(['-L', 'C:\\c d.dll', '--f', rom])
    expect(buildArgs('{romName} -rompath {romDir}', { rom: 'E:\\r m\\sf.zip', core: '', exe: 'x' })).toEqual(['sf', '-rompath', 'E:\\r m'])
  })
  it('refuse un modèle inutilisable', () => {
    expect(tokenize('a "" b')).toEqual(['a', '', 'b'])
    expect(checkTemplate('--fullscreen')).toContain('{rom}')
    expect(checkTemplate('"{rom}')).toContain('guillemet')
  })
})

describe('émulateur par défaut', () => {
  it('reste unique et se reporte sur un autre', () => {
    const a = library.saveEmulator(null, input('A'))
    expect(defaultFor('nes')).toBe('A')
    const b = library.saveEmulator(null, input('B', { platforms: [{ platformId: 'nes', core: '', isDefault: true }] }))
    expect(defaultFor('nes')).toBe('B')
    library.deleteEmulator(b)
    expect(defaultFor('nes')).toBe('A')
    library.deleteEmulator(a)
    expect(defaultFor('nes')).toBeUndefined()
  })
})

it('reconnaît et vérifie les émulateurs', async () => {
  put(join(dir, 'emu', 'snes', 'snes9x-x64.exe'), 'MZ')
  put(join(dir, 'emu', 'autre.exe'), 'MZ')
  const found = await findEmulators(join(dir, 'emu'), BUILTIN_PRESETS)
  expect(found.map((e) => [e.name, e.platforms])).toEqual([['Snes9x', ['snes']]])
  expect(matchPreset('C:\\x\\Perso.exe', BUILTIN_PRESETS)).toMatchObject({ presetId: null, name: 'Perso', platforms: [] })
  const failed = async (value: EmulatorInput): Promise<string[]> => (await checkEmulator(value, BUILTIN_PLATFORMS)).filter((c) => !c.ok).map((c) => c.label)
  expect(await failed(input('ok'))).toEqual([])
  expect(await failed(input('texte', { exePath: put(join(dir, 'faux.exe'), 'texte') }))).toEqual(['Programme Windows valide'])
  expect(await failed(input('ra', { args: '-L {core} {rom}' }))).toEqual(['Cœur pour Nintendo (NES)'])
})

describe('lancement', () => {
  const addGame = (platformId: string | null = 'nes'): number => {
    library.addGame({ path: put(join(dir, 'Mon jeu.nes'), nes()), title: 'Mon jeu', region: '', platformId, cover: null, size: 1 })
    return library.games()[0]!.id
  }
  const launcher = (): Launcher => new Launcher(library, BUILTIN_PLATFORMS, () => {})

  it('explique pourquoi un jeu ne peut pas démarrer', () => {
    const id = addGame(null)
    expect(() => launcher().plan(id)).toThrow(expect.objectContaining({ code: 'NO_PLATFORM' }))
    const { title, region, year, publisher, genre, description, launchArgs } = library.game(id)
    library.updateGame(id, { title, region, year, publisher, genre, description, launchArgs, platformId: 'nes', emulatorId: null })
    expect(() => launcher().plan(id)).toThrow(expect.objectContaining({ code: 'NO_EMULATOR' }))
    library.saveEmulator(null, input('RA', { args: '-L {core} {rom}' }))
    expect(() => launcher().plan(id)).toThrow(expect.objectContaining({ code: 'CORE_MISSING' }))
  })

  it('démarre un vrai processus, refuse le double lancement et enregistre la partie', async () => {
    const id = addGame()
    const script = put(join(dir, 'emulateur factice.cjs'), 'require("fs").writeFileSync(__dirname + "/recu.txt", process.argv[2]); setTimeout(() => {}, 1200)')
    library.saveEmulator(null, input('Factice', { args: `"${script}" {rom}` }))
    const l = launcher()
    const first = l.play(id)
    await expect(l.play(id)).rejects.toMatchObject({ code: 'ALREADY_RUNNING' })
    await first
    expect(l.runningIds()).toEqual([id])
    await vi.waitFor(() => expect(l.runningIds()).toEqual([]), { timeout: 8000 })
    const { readFileSync } = await import('node:fs')
    expect(readFileSync(join(dir, 'recu.txt'), 'utf8')).toBe(library.game(id).path)
    expect(library.game(id).playCount).toBe(1)
    expect(library.game(id).playSeconds).toBeGreaterThanOrEqual(1)
    expect(library.notifications()).toEqual([])
  })

  it('signale un émulateur qui se ferme aussitôt en erreur', async () => {
    const id = addGame()
    library.saveEmulator(null, input('Cassé', { args: `"${put(join(dir, 'x.cjs'), 'process.exit(3)')}" {rom}` }))
    const l = launcher()
    await l.play(id)
    await vi.waitFor(() => expect(l.runningIds()).toEqual([]), { timeout: 8000 })
    expect(library.notifications()[0]).toMatchObject({ kind: 'error', title: 'Cassé s’est fermé aussitôt' })
  })
})
