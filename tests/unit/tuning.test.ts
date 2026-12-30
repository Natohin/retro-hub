import { mkdirSync, readdirSync as readdir, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IniFile } from '../../src/main/core/ini'
import { TuningManager } from '../../src/main/core/tuning'
import { BUILTIN_PRESETS } from '../../src/shared/emulator-presets'
import { describeBinding, encodeKey, encodePad } from '../../src/shared/keys'
import { cleanLaunch, cleanValue, DEFAULT_LAUNCH, fromLevel, sameValue, toLevel, VOLUME, type LaunchPrefs } from '../../src/shared/tuning'
import { DRIVERS } from '../../src/shared/tuning-drivers'
import { tempDir, tempLibrary } from './temp'

const put = (path: string, text: string): string => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text, 'latin1'); return path }
const read = (path: string): string => readFileSync(path, 'latin1')

const MGBA = '[ports.qt]\r\nvolume=128\r\nfullscreen=0\r\nresampleVideo=0\r\n\r\n[gba.input.QT_K]\r\nkeyA=88\r\n'
const LIME = '[Audio]\nvolume\\default=false\nvolume=0.5\n\n[Renderer]\nresolution_factor\\default=true\nresolution_factor=1\nuse_vsync_new\\default=true\nuse_vsync_new=true\n\n[UI]\nfullscreen\\default=true\nfullscreen=false\n\n[WebService]\ncitra_token=secret\n'

function setup(open = false) {
  const dir = tempDir()
  const library = tempLibrary(dir)
  const launch: { now: LaunchPrefs } = { now: DEFAULT_LAUNCH }
  const mgba = put(join(dir, 'mgba', 'config.ini'), MGBA); put(join(dir, 'mgba', 'portable.ini'), ''); put(join(dir, 'mgba', 'mGBA.exe'), '')
  const lime = put(join(dir, 'lime', 'user', 'config', 'qt-config.ini'), LIME); put(join(dir, 'lime', 'lime3ds.exe'), '')
  const emulator = (name: string, exe: string, platform: string) => library.emulator(library.saveEmulator(null, { name, exePath: exe, args: '{rom}', savesDirs: [], platforms: [{ platformId: platform, core: '', isDefault: true }] }))
  const emulators = { mgba: emulator('mGBA', join(dir, 'mgba', 'mGBA.exe'), 'gba'), lime: emulator('Lime3DS', join(dir, 'lime', 'lime3ds.exe'), '3ds') }
  const game = (name: string, platformId: string) => {
    const path = put(join(dir, 'games', name), name)
    library.addGame({ path, size: name.length, title: name, platformId, region: '', cover: null } as never)
    return library.games().find((g) => g.path === path)!
  }
  const make = () => new TuningManager(library, BUILTIN_PRESETS, () => launch.now, { appdata: dir, localappdata: dir, documents: dir }, join(dir, 'en-cours.json'), join(dir, 'origine'), async () => open)
  return { dir, library, launch, mgba, lime, emulators, game, make, tuning: make() }
}

describe('fichier de réglages', () => {
  it('ne change que la ligne demandée, octet par octet', () => {
    const path = put(join(tempDir(), 'a.ini'), '; Clé=1\r\n[A]\r\nx = 1 \r\ny=2\r\n\r\n[B B]\r\nx=\xe9\r\n')
    const file = new IniFile(path, 'spaced')
    expect(file.get('A', 'x')).toBe('1'); expect(file.get('B B', 'x')).toBe('\xe9'); expect(file.get('', '; Clé')).toBeNull()
    file.set('A', 'x', '9'); file.set('A', 'z', '3'); file.set('A', 'y', null); file.set('C', 'n', '1'); file.save()
    expect(read(path)).toBe('; Clé=1\r\n[A]\r\nx = 9\r\nz = 3\r\n\r\n[B B]\r\nx=\xe9\r\n[C]\r\nn = 1\r\n')
  })
  it('lit la première section d’un fichier marqué, et garde sa marque', () => {
    const text = '\xef\xbb\xbf[A]\r\nx = 1\r\n', path = put(join(tempDir(), 'm.ini'), text)
    const file = new IniFile(path, 'spaced')
    expect(file.get('A', 'x')).toBe('1'); file.set('A', 'x', '2'); file.set('B', 'y', '3'); file.save(); expect(read(path)).toBe('\xef\xbb\xbf[A]\r\nx = 2\r\n[B]\r\ny = 3\r\n')
    const again = new IniFile(path, 'spaced'); again.set('A', 'x', '1'); again.set('B', 'y', null); again.dropEmpty('B'); again.dropEmpty('A'); again.save(); expect(read(path)).toBe(text)
  })
  it('lit le format de No$GBA', () => {
    const file = new IniFile(put(join(tempDir(), 'n.ini'), 'Sound Volume == 50%\r\n'), 'nocash')
    expect(file.entries()).toEqual([{ section: '', key: 'Sound Volume', value: '50%' }])
  })
})

describe('catalogue', () => {
  it('ne propose que des réglages cohérents', () => {
    for (const driver of DRIVERS) {
      expect(new Set(driver.options.map((o) => o.id)).size, driver.id).toBe(driver.options.length)
      for (const o of driver.options) {
        if (o.kind !== 'key' && driver.id !== 'dolphin') expect(cleanValue(o, o.fallback), `${driver.id} ${o.id}`).not.toBeNull()
        if (o.common) { expect(cleanValue(o, o.on!)).not.toBeNull(); expect(cleanValue(o, o.off!)).not.toBeNull() }
        if (o.file) expect(driver.files[o.file], o.id).toBeDefined()
      }
      for (const preset of Object.values(driver.presets)) for (const [id, value] of Object.entries(preset)) {
        const option = driver.options.find((o) => o.id === id)
        expect(option && cleanValue(option, value), `${driver.id} ${id}`).toBe(value)
      }
    }
  })
  it('convertit le volume dans les deux sens', () => {
    for (const { id, volume } of DRIVERS) if (volume) {
      expect(volume.level(volume.full), id).toBeCloseTo(1, 2); expect(volume.level(volume.raw(0)), id).toBe(0)
      for (const v of [25, 50, 80]) expect(Math.abs(fromLevel(volume.level(volume.raw(toLevel(v)))) - v), `${id} ${v}`).toBeLessThanOrEqual(2)
    }
  })
  it('assainit les réglages globaux', () => {
    expect(cleanLaunch({ volume: 300, menuPad: 'x' as never, ask: false })).toEqual({ ...DEFAULT_LAUNCH, volume: 100, ask: false })
    expect(sameValue('1', '1.0')).toBe(true); expect(sameValue('True', 'true')).toBe(true); expect(sameValue('', '0')).toBe(false)
  })
  it('écrit les touches dans la langue de chaque émulateur', () => {
    const x = { key: 'x', code: 'KeyX', keyCode: 88 }, up = { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 }
    expect([encodeKey('qt', x), encodeKey('windows', up), encodeKey('dinput', up), encodeKey('qt-param', up)]).toEqual(['88', '38', '`UP`', '"engine:keyboard,code:16777235,toggle:0"'])
    expect([describeBinding('qt', '88'), describeBinding('dinput', '`UP`'), describeBinding('qt-param', '"code:16777235,engine:keyboard"'), describeBinding('windows', '32')]).toEqual(['X', '↑', '↑', 'Espace'])
    const known = '"engine:sdl,port:0,guid:030000004c050000e60c000000006800,button:1"'
    expect(encodePad(4, known)).toBe('"engine:sdl,port:0,guid:030000004c050000e60c000000006800,button:9"')
    expect(encodePad(4, '"engine:keyboard,code:88"')).toBeNull()
  })
})

describe('réglages et profils', () => {
  it('change le réglage d’un émulateur puis rend sa valeur d’origine', async () => {
    const { tuning, emulators, lime, dir } = setup()
    await tuning.setEmulator(emulators.lime.id, 'main:Renderer/resolution_factor', '4')
    expect(read(lime)).toContain('resolution_factor\\default=false\nresolution_factor=4')
    const view = await tuning.emulatorView(emulators.lime.id)
    expect(view.changed).toEqual(['main:Renderer/resolution_factor']); expect(view.values['main:Renderer/resolution_factor']).toBe('4')
    expect(read(join(dir, 'origine', view.files[0] ? readdir(join(dir, 'origine'))[0]! : ''))).toBe(LIME)
    await tuning.resetEmulator(emulators.lime.id)
    expect(read(lime)).toContain('\nresolution_factor=1\n')
    await expect(tuning.setEmulator(emulators.lime.id, 'main:Renderer/resolution_factor', '99')).rejects.toThrow('non prévue')
    await expect(tuning.setEmulator(emulators.lime.id, 'inconnu', '1')).rejects.toThrow('inconnu')
  })
  it('refuse d’écrire pendant que l’émulateur est ouvert', async () => {
    const { tuning, emulators, mgba } = setup(true)
    await expect(tuning.setEmulator(emulators.mgba.id, 'main:ports.qt/fullscreen', '1')).rejects.toThrow('Fermez mGBA')
    expect(read(mgba)).toBe(MGBA)
  })
  it('montre et modifie les lignes brutes, sans les identifiants', async () => {
    const { tuning, emulators, lime } = setup()
    const { lime: { id } } = emulators
    expect(tuning.rawLines(id).map((l) => l.key)).not.toContain('citra_token')
    await tuning.setRaw(id, 'main', 'Audio', 'volume', '0.25'); expect(read(lime)).toContain('\nvolume=0.25\n')
    await expect(tuning.setRaw(id, 'main', 'WebService', 'citra_token', 'x')).rejects.toThrow()
    await expect(tuning.setRaw(id, 'main', 'Audio', 'invente', 'x')).rejects.toThrow()
  })
  it('respecte la priorité : global, émulateur, jeu, profil', async () => {
    const { tuning, emulators: { mgba }, game, launch } = setup()
    const a = game('a.gba', 'gba'), b = game('b.gba', 'gba')
    const full = 'main:ports.qt/fullscreen'
    const value = async (g = a) => (await tuning.gameView(g, mgba, false)).resolved[full]
    expect(await value()).toEqual({ value: '0', source: 'emulator' })
    launch.now = { ...DEFAULT_LAUNCH, fullscreen: true, volume: 40 }
    expect(await value()).toEqual({ value: '1', source: 'global' })
    await tuning.setEmulator(mgba.id, full, '0'); expect(await value()).toEqual({ value: '0', source: 'emulator' })
    tuning.setGame(a, mgba, 'game', full, '1'); expect(await value()).toEqual({ value: '1', source: 'game' }); expect((await value(b))!.source).toBe('emulator')
    const view = await tuning.gameView(a, mgba, false)
    tuning.setGame(a, mgba, view.activeId, full, '0'); expect(await value()).toEqual({ value: '0', source: 'profile' })
    expect(view.volume).toEqual({ value: 40, source: 'global' })
    tuning.setGame(a, mgba, 'game', VOLUME, '10'); expect((await tuning.gameView(a, mgba, false)).volume).toEqual({ value: 10, source: 'game' })
    expect((await tuning.gameView(b, mgba, false)).volume.value).toBe(40)
  })
  it('crée, renomme, copie, rétablit et supprime des profils', async () => {
    const { tuning, emulators: { mgba }, game } = setup()
    const a = game('a.gba', 'gba')
    const names = async () => (await tuning.gameView(a, mgba, false)).profiles.map((p) => p.name)
    expect(await names()).toEqual(['Mes réglages', 'Performance', 'Équilibré', 'Qualité'])
    const quality = (await tuning.gameView(a, mgba, false)).profiles[3]!
    const copy = tuning.createProfile(a, mgba, 'Télé', quality.id)
    tuning.selectProfile(a, mgba, copy); tuning.setGame(a, mgba, copy, 'main:ports.qt/videoScale', '8')
    const view = await tuning.gameView(a, mgba, false)
    expect(view.activeId).toBe(copy); expect(view.resolved['main:ports.qt/videoScale']!.value).toBe('8'); expect(view.profiles[3]!.values['main:ports.qt/videoScale']).toBe('4')
    tuning.resetProfile(a, mgba, copy); expect((await tuning.gameView(a, mgba, false)).resolved['main:ports.qt/videoScale']!.value).toBe('4')
    expect(() => tuning.createProfile(a, mgba, 'télé', null)).toThrow()
    tuning.renameProfile(a, mgba, copy, 'Salon'); tuning.deleteProfile(a, mgba, copy)
    expect(await names()).not.toContain('Salon'); expect((await tuning.gameView(a, mgba, false)).activeId).toBe(quality.id - 3)
  })
})

describe('pendant une partie', () => {
  it('applique le profil au lancement puis rend le fichier à l’identique', async () => {
    const { tuning, emulators: { lime }, game, lime: path } = setup()
    const a = game('a.3ds', '3ds')
    const view = await tuning.gameView(a, lime, false)
    tuning.selectProfile(a, lime, view.profiles.find((p) => p.name === 'Qualité')!.id); tuning.setGame(a, lime, 'game', VOLUME, '50')
    await tuning.prepare(a, lime, true)
    expect(read(path)).toContain('\nresolution_factor=6\n'); expect(read(path)).toContain('\nvolume=1\n')
    expect(tuning.levelOf(a.id)).toMatchObject({ level: 0.25, relative: false })
    // La page de l'émulateur montre le réglage habituel, pas celui de la partie.
    expect((await tuning.emulatorView(lime.id)).values['main:Renderer/resolution_factor']).toBe('1')
    const changed = tuning.setGame(a, lime, view.profiles.find((p) => p.name === 'Qualité')!.id, 'main:Renderer/resolution_factor', '2')
    expect(changed).toBeUndefined(); expect((await tuning.gameView(a, lime, true)).pending).toEqual(['main:Renderer/resolution_factor'])
    tuning.finish(a.id)
    expect(read(path)).toBe(LIME)
  })
  it('garde ce que l’utilisateur change dans l’émulateur pendant la partie', async () => {
    const { tuning, emulators: { mgba }, game, mgba: path } = setup()
    const a = game('a.gba', 'gba')
    tuning.setGame(a, mgba, 'game', 'main:ports.qt/fullscreen', '1'); tuning.setGame(a, mgba, 'game', 'main:ports.qt/frameskip', '3')
    await tuning.prepare(a, mgba, true)
    writeFileSync(path, read(path).replace('resampleVideo=0', 'resampleVideo=1').replace('fullscreen=1', 'fullscreen=0'), 'latin1')
    tuning.finish(a.id)
    expect(read(path)).toBe(MGBA.replace('resampleVideo=0', 'resampleVideo=1'))
  })
  it('sans compagnon, écrit le volume dans l’émulateur', async () => {
    const { tuning, emulators: { mgba }, game, mgba: path } = setup()
    const a = game('a.gba', 'gba')
    await tuning.prepare(a, mgba, false); expect(read(path)).toBe(MGBA); tuning.finish(a.id)
    tuning.setGame(a, mgba, 'game', VOLUME, '50'); await tuning.prepare(a, mgba, false)
    expect(read(path)).toContain('volume=64\r\n'); tuning.finish(a.id); expect(read(path)).toBe(MGBA)
  })
  it('pose ses raccourcis sans remplacer ceux de l’utilisateur, et rend ce que le menu a changé', async () => {
    const { tuning, emulators: { mgba }, game, dir, mgba: path } = setup()
    const a = game('a.gba', 'gba')
    expect(tuning.actions(mgba)).toMatchObject({ fullscreen: 'Alt+Enter', live: [{ id: 'fast', keys: 'Shift+Tab' }] })
    const QT = '[shortcutKey]\r\nfastForward=9\r\nfullscreen=\r\n', qt = put(join(dir, 'mgba', 'qt.ini'), QT)
    await tuning.prepare(a, mgba, true)
    expect(tuning.actions(mgba)).toMatchObject({ fullscreen: 'F14', live: [{ id: 'fast', keys: '9' }] })
    // Une action ponctuelle du menu ne devient jamais un réglage, même si l'émulateur l'enregistre.
    tuning.touched(a.id, mgba, 'fullscreen')
    writeFileSync(path, read(path).replace('fullscreen=0', 'fullscreen=1'), 'latin1')
    tuning.finish(a.id); expect(read(path)).toBe(MGBA); expect(read(qt)).toBe(QT)
  })
  it('remet les réglages après une coupure', async () => {
    const { tuning, make, emulators: { mgba }, game, mgba: path } = setup()
    const a = game('a.gba', 'gba')
    tuning.setGame(a, mgba, 'game', 'main:ports.qt/fullscreen', '1'); await tuning.prepare(a, mgba, true); tuning.noteWindows(a.id, 0.7)
    const later = make()
    expect(later.levelOf(a.id)).toMatchObject({ relative: true, windows: 0.7, level: 0.5 })
    later.recover([a.id]); expect(read(path)).toContain('fullscreen=1')
    later.recover([]); expect(read(path)).toBe(MGBA)
  })
  it('ne touche pas au fichier déjà utilisé par une autre partie', async () => {
    const { tuning, library, emulators: { mgba }, game, mgba: path } = setup()
    const a = game('a.gba', 'gba'), b = game('b.gba', 'gba')
    tuning.setGame(a, mgba, 'game', 'main:ports.qt/fullscreen', '1'); tuning.setGame(b, mgba, 'game', 'main:ports.qt/frameskip', '5')
    await tuning.prepare(a, mgba, true); const during = read(path)
    await tuning.prepare(b, mgba, true); expect(read(path)).toBe(during); expect(library.notifications()[0]!.title).toContain('déjà utilisé')
    tuning.finish(b.id); expect(read(path)).toBe(during); tuning.finish(a.id); expect(read(path)).toBe(MGBA)
  })
})
