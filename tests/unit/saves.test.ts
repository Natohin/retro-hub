import { DEFAULT_LAUNCH } from '../../src/shared/tuning'
import { DEFAULT_PAD_PREFS } from '../../src/shared/pads'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Library } from '../../src/main/core/database'
import { possibleOwners, SaveManager } from '../../src/main/core/saves'
import { put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

let dir: string
let library: Library
let saves: SaveManager
let running: number[]
let savesDir: string
let rom: string
const states = (): string => join(dir, 'emu', 'states')
const read = (path: string): string => readFileSync(path, 'utf8')

beforeEach(() => {
  dir = tempDir()
  library = tempLibrary(dir)
  running = []
  savesDir = join(dir, 'saves')
  rom = put(join(dir, 'jeux', 'Zelda.sfc'), 'ROM')
  mkdirSync(states(), { recursive: true })
  library.addGame({ path: rom, title: 'Zelda', region: '', platformId: 'snes', cover: null, size: 3 })
  library.saveEmulator(null, { name: 'E', exePath: 'e.exe', args: '{rom}', platforms: [{ platformId: 'snes', core: '', isDefault: true }], savesDirs: [states()] })
  saves = new SaveManager(library, () => ({ gamesDir: '', savesDir, activeProfile: 1, autoBackup: true, keepBackups: 2, scanOnStart: false, minimizeOnLaunch: false, updateSource: '', checkUpdates: false, autoAdd: false, autoCovers: false, searchPc: false, emulatorDirs: [], ignoredEmulators: [], shares: {}, launch: DEFAULT_LAUNCH, pads: DEFAULT_PAD_PREFS }), new Set(['sfc', 'zip']), (id) => running.includes(id))
})
const paths = async (): Promise<string[]> => (await saves.forGame(1)).items.map((i) => i.path).sort()

it('associe un fichier au bon jeu', () => {
  expect(possibleOwners('Zelda.state1')).toEqual(['zelda'])
  expect(possibleOwners('Zelda_1.mcd')).toEqual(['zelda_1', 'zelda'])
  expect(possibleOwners('Dr. Mario.srm')).toContain('dr. mario')
  expect(possibleOwners('Zelda II.srm')).not.toContain('zelda')
})

it('trouve les sauvegardes du jeu, et seulement elles', async () => {
  const expected = [put(join(dir, 'jeux', 'Zelda.srm')), put(join(states(), 'Zelda.state')), put(join(states(), 'coeur', 'zelda_1.mcd'))]
  for (const other of [join(dir, 'jeux', 'Zelda.txt'), join(dir, 'jeux', 'Zelda II.srm'), join(states(), 'Zelda.png'), join(states(), 'Zelda.zip'), join(states(), 'Mario.state')]) put(other)
  expect(await paths()).toEqual(expected.sort())
  expect((await saves.overview()).games).toMatchObject([{ gameId: 1, files: 3, backups: 0 }])
})

describe('copie et restauration', () => {
  it('restaure après avoir copié l’état actuel', async () => {
    const srm = put(join(dir, 'jeux', 'Zelda.srm'), 'ancien')
    const state = put(join(states(), 'Zelda.state'), 'état')
    const id = await saves.backup(1, 'Avant le boss')
    writeFileSync(srm, 'nouveau')
    rmSync(state)
    expect((await saves.preview(id)).map((s) => s.state).sort()).toEqual(['new', 'overwrite'])
    expect(await saves.restore(id)).toBe(2)
    expect([read(srm), read(state)]).toEqual(['ancien', 'état'])
    const [safety] = (await saves.forGame(1)).backups
    expect(safety).toMatchObject({ kind: 'before-restore', files: 1 })
    await saves.restore(safety!.id)
    expect(read(srm)).toBe('nouveau')
    expect(await saves.restore(safety!.id)).toBe(0)
  })

  it('ne touche à rien si la copie est abîmée, modifiée ou si le jeu tourne', async () => {
    const srm = put(join(dir, 'jeux', 'Zelda.srm'), 'ancien')
    const id = await saves.backup(1, '')
    const folder = saves.path(id)
    writeFileSync(srm, 'nouveau')
    running = [1]
    await expect(saves.restore(id)).rejects.toMatchObject({ code: 'BUSY' })
    running = []
    const stored = join(folder, readdirSync(folder).find((f) => f.endsWith('.srm'))!)
    writeFileSync(stored, 'abîmé!')
    await expect(saves.restore(id)).rejects.toThrow('abîmée')
    writeFileSync(stored, 'ancien')
    const manifest = join(folder, 'manifest.json')
    writeFileSync(manifest, read(manifest).replace('Zelda.srm"', 'Autre.srm"'))
    await expect(saves.restore(id)).rejects.toThrow('modifiée')
    expect(read(srm)).toBe('nouveau')
    expect((await saves.forGame(1)).backups).toHaveLength(1)
  })

  it('copie un dossier associé et refuse celui des copies', async () => {
    put(join(dir, 'carte', 'a', 'un.dat'), '1')
    put(join(dir, 'carte', 'deux.dat'), '2')
    saves.link(1, join(dir, 'carte'))
    const id = await saves.backup(1, '')
    rmSync(join(dir, 'carte'), { recursive: true })
    expect((await saves.forGame(1)).items[0]).toMatchObject({ linked: true, exists: false })
    expect(await saves.restore(id)).toBe(2)
    expect(read(join(dir, 'carte', 'a', 'un.dat'))).toBe('1')
    expect(() => saves.link(1, dir)).toThrow('copies de RETRO HUB')
    expect(() => saves.link(1, rom)).toThrow('pas le jeu')
  })

  it('refuse une copie vide sans laisser de trace', async () => {
    await expect(saves.backup(1, '')).rejects.toMatchObject({ code: 'NO_SAVES' })
    expect(existsSync(savesDir)).toBe(false)
  })

  it('suit le dossier des copies et retrouve celles d’un jeu rajouté', async () => {
    put(join(dir, 'jeux', 'Zelda.srm'), 'x')
    const id = await saves.backup(1, '')
    renameSync(savesDir, join(dir, 'ailleurs'))
    expect((await saves.forGame(1)).backups[0]!.available).toBe(false)
    savesDir = join(dir, 'ailleurs')
    expect((await saves.forGame(1)).backups[0]!.available).toBe(true)
    library.removeGame(1)
    expect((await saves.overview()).orphans).toHaveLength(1)
    library.addGame({ path: rom, title: 'Zelda', region: '', platformId: 'snes', cover: null, size: 3 })
    expect((await saves.forGame(library.games()[0]!.id)).backups[0]!.id).toBe(id)
    await saves.delete(id)
    expect(readdirSync(join(savesDir, 'copies', 'Zelda'))).toEqual([])
  })
})

it('copie automatique : seulement si modifié, et garde les copies manuelles', async () => {
  expect(await saves.autoBackup(1)).toBe('none')
  const srm = put(join(dir, 'jeux', 'Zelda.srm'), '0')
  await saves.backup(1, 'à garder')
  expect(await saves.autoBackup(1)).toBe('unchanged')
  for (const value of ['1', '2', '3', '4']) {
    writeFileSync(srm, value)
    expect(await saves.autoBackup(1)).toBe('done')
  }
  const kinds = (await saves.forGame(1)).backups.map((b) => b.kind)
  expect(kinds).toEqual(['auto', 'auto', 'manual'])
  expect(readdirSync(join(savesDir, 'copies', 'Zelda'))).toHaveLength(3)
})
