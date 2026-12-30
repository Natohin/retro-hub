import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PadManager, type PadReader } from '../../src/main/core/pads'
import { PAD_WRITERS, sdl2Raw, silence, writePad, type PadContext } from '../../src/main/core/pad-writers'
import { TuningManager } from '../../src/main/core/tuning'
import { BUILTIN_PRESETS } from '../../src/shared/emulator-presets'
import { cleanData, cleanPadPrefs, consoleScope, defaultData, padDefaults, directions, familyOf, inputLabel, isInput, isStick, PAD_TARGETS, padKey, pressed, strength, targetById, targetsOf, type PadData, type PadInfo, type PadPrefs } from '../../src/shared/pads'
import { gameCode } from '../../src/main/core/codes'
import { calibrate, DOLPHIN_ORIGINAL, EXACT, gameCursor } from '../../src/shared/pointer'
import { DEFAULT_LAUNCH } from '../../src/shared/tuning'
import { DRIVERS } from '../../src/shared/tuning-drivers'
import { JsonFile } from '../../src/main/core/ini'
import { tempDir, tempLibrary } from './temp'

const pad = (over: Partial<PadInfo> = {}): PadInfo => ({ id: 1, name: 'PS4 Controller', guid: '03008fe54c050000cc09000000016800', vid: 0x54c, pid: 0x9cc, type: 5, known: true, mapping: '', player: 0, wireless: false, battery: 100, motion: true, axes: 6, buttons: 12, hats: 1, ...over })
const PS4 = pad()
/** La même manette lue par DirectInput, telle que la décrit SDL sur ce PC. */
const PS4_DINPUT = pad({ guid: '03009b514c050000cc09000000000000', mapping: '03009b514c050000cc09000000000000,PS4 Controller,a:b1,b:b2,back:b8,dpdown:h0.4,dpleft:h0.8,dpright:h0.2,dpup:h0.1,guide:b12,leftshoulder:b4,leftstick:b10,lefttrigger:a3,leftx:a0,lefty:a1,rightshoulder:b5,rightstick:b11,righttrigger:a4,rightx:a2,righty:a5,start:b9,x:b0,y:b3,platform:Windows,' })
const XBOX = pad({ id: 2, name: 'Xbox 360 Controller', guid: '0300938d5e0400008e02000000007801', vid: 0x45e, pid: 0x28e, type: 2, motion: false })
const SWITCH = pad({ id: 3, name: 'Nintendo Switch Pro Controller', guid: '050095ac7e0500000920000000006803', vid: 0x57e, pid: 0x2009, type: 7 })
const UNKNOWN = pad({ id: 4, name: 'USB Joystick', guid: '03000000790000000600000000000000', vid: 0x79, pid: 6, type: 0, known: false, motion: false })

const write = (target: string, info: PadInfo, data?: Partial<PadData>, over: Partial<PadContext> = {}): Record<string, string> => {
  const t = targetById(target)!
  const lines = writePad(target, { ...defaultData(t, familyOf(info), info.known), ...data }, { pad: info, all: [info], get: () => null, aim: EXACT, ...over })
  return Object.fromEntries(lines.map((l) => [l.section === '' || l.file === 'wiimote' || l.file === 'pad' ? l.key : `${l.section}/${l.key}`, l.value]))
}

describe('Mesen, Snes9x et la famille de Citra', () => {
  it('écrit les numéros de Mesen, selon que la manette passe par XInput ou DirectInput', () => {
    const xbox = write('snes-mesen', XBOX), ps4 = write('snes-mesen', PS4_DINPUT, {}, { all: [XBOX, PS4_DINPUT], player: 2 })
    expect(xbox['Snes.Port1.Mapping4/A']).toBe(String(0x100e)); expect(xbox['Snes.Port1.Mapping4/Up']).toBe(String(0x1001))
    // Croix, Rond et la croix directionnelle de la PS4, comme dans le modèle PS4 de Mesen : But2, But3, DPad Up.
    const port = Object.keys(ps4).find((k) => k.endsWith('/B'))!.slice(0, -2)
    expect(ps4[`${port}/B`]).toBe(String(0x2011)); expect(ps4[`${port}/A`]).toBe(String(0x2012)); expect(ps4[`${port}/Up`]).toBe(String(0x200c))
  })
  it('change le JSON de Mesen sans toucher au reste', () => {
    const path = join(tempDir(), 'settings.json'), text = '\ufeff{\r\n  "Snes": {\r\n    "Port1": { "Mapping4": { "A": 0, "MouseButtons": null }, "Type": "None" },\r\n    "Autres": [{ "A": 5 }, "a:b"]\r\n  },\r\n  "Chemin": "C:\\\\é \\"x\\"", "A": 7\r\n}'
    writeFileSync(path, text)
    const f = new JsonFile(path); expect(f.get('Snes.Port1.Mapping4', 'A')).toBe('0'); expect(f.get('Snes.Port1', 'Type')).toBe('"None"'); expect(f.get('', 'A')).toBe('7'); expect(f.get('Snes.Port1', 'A')).toBeNull()
    f.set('Snes.Port1.Mapping4', 'A', '4110'); f.set('Snes.Port1', 'Type', '"SnesController"'); f.set('Snes.Port1', 'Absent', '1'); f.save()
    expect(readFileSync(path, 'utf8')).toBe(text.replace('"A": 0', '"A": 4110').replace('"None"', '"SnesController"'))
  })
  it('écrit les noms de Snes9x, diagonales comprises', () => {
    const ps4 = write('snes-snes9x', { ...PS4_DINPUT, winmm: 2 })
    expect(ps4).toMatchObject({ 'Controls\\Win/Joypad1:B': '(J2)Button 1', 'Controls\\Win/Joypad1:A': '(J2)Button 2', 'Controls\\Win/Joypad1:Up': '(J2)POV Up', 'Controls\\Win/Joypad1:Left+Down': '(J2)POV Dn Left', 'Controls\\Win/Joypad1:Enabled': 'TRUE' })
    expect(PAD_WRITERS.snes9x!.refuse!({ pad: { ...PS4_DINPUT, winmm: -1 }, all: [], get: () => null, aim: EXACT })).toContain('Snes9x')
  })
  it('écrit la même chose pour Azahar et Citra que pour Lime3DS', () => { for (const id of ['3ds-azahar', '3ds-citra']) expect(write(id, PS4)).toEqual(write(PAD_TARGETS.find((t) => t.driver === 'lime3ds')!.id, PS4)) })
})

describe('catalogue des manettes', () => {
  it('n’a que des correspondances valables', () => {
    for (const t of PAD_TARGETS) {
      const ids = t.controls.map((c) => c.id)
      expect(new Set(ids).size, t.id).toBe(ids.length)
      expect(DRIVERS.some((d) => d.id === t.driver), t.id).toBe(true)
      expect(PAD_WRITERS[t.driver], t.id).toBeDefined()
      for (const source of [t.defaults, t.nintendo ?? {}]) for (const [id, value] of Object.entries(source)) {
        const control = t.controls.find((c) => c.id === id)!
        expect(control, `${t.id} ${id}`).toBeDefined()
        for (const input of value.split(' ').filter(Boolean)) expect(control.kind === 'stick' ? isStick(input) : isInput(input), `${t.id} ${id} ${input}`).toBe(true)
      }
      for (const family of ['xbox', 'nintendo', 'joycon-pair'] as const) { const d = defaultData(t, family); expect(cleanData(t, d), t.id).toEqual(d) }
      // Chaque émulateur doit traduire la correspondance proposée sans valeur vide ni « undefined ».
      for (const info of [PS4_DINPUT, XBOX, SWITCH]) if (!PAD_WRITERS[t.driver]!.refuse?.({ pad: info, all: [info], get: () => null, aim: EXACT })) for (const [key, value] of Object.entries(write(t.id, info))) expect(value, `${t.id} ${key}`).not.toMatch(/undefined|NaN|null/)
    }
  })
  it('refuse ce qu’un fichier importé ne devrait pas contenir', () => {
    const t = targetById('wii-nunchuk')!
    const d = cleanData(t, { binds: { a: ['south', 'south', '`x`\n[A]', 5], pointer: ['ls', 'rs'], intrus: ['south'] }, dead: { stick: 900 }, invert: { stick: 'z', pointer: 'y' }, pointer: 'laser', speed: 1e9 })
    expect(d.binds.a).toEqual(['south']); expect(d.binds.pointer).toEqual(['ls']); expect(d.binds.intrus).toBeUndefined()
    expect(d.dead.stick).toBe(50); expect(d.invert).toEqual({ pointer: 'y' }); expect(d.pointer).toBe('stick'); expect(d.speed).toBe(300)
    expect(cleanData(t, null).binds.a).toEqual([])
  })
  it('nomme les boutons comme ils sont écrits sur la manette', () => {
    expect(inputLabel('playstation', 'south')).toBe('Croix'); expect(inputLabel('nintendo', 'south')).toBe('B'); expect(inputLabel('xbox', 'south')).toBe('A'); expect(inputLabel('generic', 'b3')).toBe('Bouton 4')
    expect(familyOf(UNKNOWN)).toBe('generic'); expect(padKey(PS4)).toBe('054c:09cc')
  })
  it('lit l’état et les axes inversés', () => {
    const state = { id: 1, b: 1 | (1 << 11), a: [0, -32768, 0, 0, 32767, 0], rb: [2], ra: [-32768], rh: [1] }
    expect(pressed(state, true)).toEqual(['south', 'up', 'ly-', 'lt']); expect(pressed(state, false)).toEqual(['b2', 'a0-', 'h0n'])
    expect(strength(state, 'ly-')).toBe(1); expect(directions('ls', 'y').up).toBe('ly+'); expect(directions('p2.3', 'x')).toEqual({ up: 'a3-', down: 'a3+', left: 'a2+', right: 'a2-' })
  })
})

// Valeurs relevées dans les fichiers écrits par les émulateurs eux-mêmes avec une vraie manette PS4.
describe('langue de chaque émulateur', () => {
  it('écrit comme Lime3DS', () => {
    const w = write('3ds', PS4)
    const tail = 'engine:sdl,guid:03008fe54c050000cc09000000016800,port:0'
    expect(w['Controls/profiles\\1\\button_a']).toBe(`"button:1,${tail}"`); expect(w['Controls/profiles\\1\\button_up']).toBe(`"button:11,${tail}"`)
    expect(w['Controls/profiles\\1\\circle_pad']).toBe(`"axis_x:0,axis_y:1,deadzone:0.100000,${tail}"`); expect(w['Controls/profiles\\1\\c_stick']).toContain('axis_x:2,axis_y:3')
    expect(w['Controls/profiles\\1\\button_zl']).toContain('axis:4,direction:+')
    // XInput : croix en chapeau, gâchettes sur les axes 2 et 5.
    const x = write('3ds', XBOX)
    expect(x['Controls/profiles\\1\\button_up']).toContain('hat:0,direction:up'); expect(x['Controls/profiles\\1\\button_zl']).toContain('axis:2,'); expect(x['Controls/profiles\\1\\c_stick']).toContain('axis_x:3,axis_y:4')
  })
  it('écrit comme Eden', () => {
    const w = write('switch', PS4), head = 'engine:sdl,port:0,guid:030000004c050000cc09000000016800'
    expect(w['Controls/player_0_button_a']).toBe(`"${head},button:1"`); expect(w['Controls/player_0_button_b']).toBe(`"${head},button:0"`); expect(w['Controls/player_0_button_zl']).toBe(`"${head},axis:4,threshold:0.500000,invert:+"`)
    expect(w['Controls/player_0_button_dup']).toBe(`"${head},button:11"`); expect(w['Controls/player_0_motionleft']).toBe('"engine:sdl,motion:0,port:0,guid:030000004c050000cc09000000016800"')
    expect(w['Controls/player_0_lstick']).toBe(`"${head},axis_x:0,axis_y:1,offset_x:0.000000,offset_y:0.000000,invert_x:+,invert_y:+,deadzone:0.150000"`)
    expect(write('switch', PS4, { invert: { 'left-stick': 'y' } })['Controls/player_0_lstick']).toContain('invert_x:+,invert_y:-')
  })
  it('suit la numérotation des manettes Nintendo dans SDL 2', () => {
    // Lettres d'abord pour Lime3DS ; Eden demande les positions. Bluetooth redevient USB dans l'identifiant.
    expect(sdl2Raw(SWITCH, true).east).toEqual({ kind: 'button', n: 0 }); expect(sdl2Raw(SWITCH, false).east).toEqual({ kind: 'button', n: 1 })
    expect(write('3ds', SWITCH)['Controls/profiles\\1\\button_a']).toBe('"button:0,engine:sdl,guid:030095ac7e0500000920000000006803,port:0"')
    expect(write('switch', SWITCH)['Controls/player_0_button_a']).toContain('guid:030000007e0500000920000000006803,button:1')
  })
  it('écrit comme DeSmuME', () => {
    const w = write('ds-desmume', PS4_DINPUT)
    expect([w['Controls/A'], w['Controls/B'], w['Controls/X'], w['Controls/Y']].map(Number)).toEqual([0x800a, 0x8009, 0x800b, 0x8008])
    expect([w['Controls/Left'], w['Controls/Right'], w['Controls/Up'], w['Controls/Down']]).toEqual(['32772', '32773', '32774', '32775']); expect(w['Controls/L']).toBe('32780'); expect(w['Controls/Start']).toBe('32785')
  })
  it('écrit comme mGBA', () => {
    const w = write('gba', PS4)
    expect(w['gba.input.SDLB/keyA']).toBe('1'); expect(w['gba.input.SDLB/keyUp']).toBe('11'); expect(w['gba.input.SDLB/axisUpAxis']).toBe('-1'); expect(w['gba.input.SDLB/axisDownAxis']).toBe('+1'); expect(w['gba.input.SDLB/axisRightAxis']).toBe('+0')
    expect(w['gba.input-profile.030000004c050000cc09000000016800/keyL']).toBe('9'); expect(w['gba.input.SDLB/device0']).toBe('030000004c050000cc09000000016800')
    const x = write('gba', XBOX)
    expect([x['gba.input.SDLB/hat0Up'], x['gba.input.SDLB/hat0Right'], x['gba.input.SDLB/hat0Left'], x['gba.input.SDLB/hat0Down'], x['gba.input.SDLB/keyUp']]).toEqual(['6', '4', '5', '7', '-1'])
  })
  it('écrit comme melonDS : bouton et axe réunis', () => {
    const w = write('ds-melon', PS4)
    expect(w.Joy_A).toBe('1'); expect(Number(w.Joy_Up)).toBe(11 | 0x10000 | (1 << 20) | (1 << 24)); expect(Number(w.Joy_Right)).toBe(14 | 0x10000)
    expect(Number(write('ds-melon', XBOX).Joy_Left)).toBe(0x108 | 0x10000 | (1 << 20)); expect(write('ds-melon', PS4, { binds: { a: [] } }).Joy_A).toBe('-1')
  })
  it('écrit comme PCSX2 et DuckStation', () => {
    const two = write('ps2', PS4), one = write('ps1', PS4, { dead: { 'left-stick': 12 }, invert: { 'left-stick': 'xy' } })
    expect(two['Pad1/Cross']).toBe('SDL-0/FaceSouth'); expect(two['Pad1/L2']).toBe('SDL-0/+LeftTrigger'); expect(two['Pad1/LUp']).toBe('SDL-0/-LeftY'); expect(two['Pad1/InvertL']).toBe('0'); expect(two['InputSources/SDL']).toBe('true')
    expect(one['Pad1/Cross']).toBe('SDL-0/A'); expect(one['Pad1/Up']).toBe('SDL-0/DPadUp'); expect(one['Pad1/LUp']).toBe('SDL-0/-LeftY'); expect(one['Pad1/InvertLeftStick']).toBe('3'); expect(one['Pad1/AnalogDeadzone']).toBe('0.12')
    expect(write('ps2', UNKNOWN, { binds: { cross: ['b2'], l2: ['a3+'], up: ['h0n'] } })).toMatchObject({ 'Pad1/Cross': 'SDL-0/JoyButton2', 'Pad1/L2': 'SDL-0/+JoyAxis3', 'Pad1/Up': 'SDL-0/Hat0North' })
  })
  it('écrit comme PPSSPP en gardant le clavier', () => {
    const get = (_f: string, _s: string, key: string) => (key === 'Cross' ? '1-54,10-96' : key === 'An.Up' ? '1-37' : null)
    const w = write('psp', PS4, {}, { get })
    expect(w['ControlMapping/Cross']).toBe('1-54,10-189'); expect(w['ControlMapping/An.Up']).toBe('1-37,10-4003'); expect(w['ControlMapping/An.Down']).toBe('10-4002')
    expect(write('psp', XBOX)).toMatchObject({ 'ControlMapping/Cross': '20-96', 'ControlMapping/An.Up': '20-4002' }); expect(write('psp', SWITCH)['ControlMapping/An.Up']).toBe('10-4003')
    // Fichier d'origine de PPSSPP : il connaît déjà ces manettes.
    const known = { pad: PS4, all: [PS4], get: (_f: string, _s: string, key: string) => (key === 'Cross' ? '1-51,20-96,10-189' : null), aim: EXACT }
    expect(PAD_WRITERS.ppsspp!.bound(known)).toBe(true); expect(PAD_WRITERS.ppsspp!.bound({ ...known, get: () => '1-51' })).toBe(false); expect(write('psp', SWITCH)['ControlMapping/Circle']).toBe('10-190')
    expect(PAD_WRITERS.ppsspp!.refuse!({ pad: UNKNOWN, all: [UNKNOWN], get, aim: EXACT })).toMatch(/PPSSPP/)
  })
  it('écrit comme Dolphin, clavier compris', () => {
    const get = (_f: string, _s: string, key: string) => ({ Device: 'DInput/0/Keyboard Mouse', 'Buttons/A': '`Click 0`', 'Buttons/-': 'Q', 'Buttons/B': '`Click 1` | T' } as Record<string, string>)[key] ?? null
    const w = write('wii-nunchuk', PS4, {}, { get })
    expect(w.Device).toBe('SDL/0/PS4 Controller'); expect(w['Buttons/A']).toBe('`DInput/0/Keyboard Mouse:Click 0` | `Button S`'); expect(w['Buttons/-']).toBe('`DInput/0/Keyboard Mouse:Q` | `Back`'); expect(w['Buttons/B']).toBe('`Trigger R` | `Button E`')
    expect(w['Nunchuk/Stick/Up']).toBe('`Left Y+`'); expect(w['IR/Up']).toBe('`Right Y+`'); expect(w['IR/Relative Input']).toBe('True'); expect(w.Extension).toBe('Nunchuk'); expect(w['IMUGyroscope/Yaw Left']).toBe('')
    expect(write('wii-nunchuk', PS4, { pointer: 'mouse' })).toMatchObject({ 'IR/Up': '`DInput/0/Keyboard Mouse:Cursor Y-`', 'IR/Relative Input': 'False', 'IR/Dead Zone': '0' })
    expect(write('wii-nunchuk', SWITCH, { pointer: 'gyro' })).toMatchObject({ 'IR/Up': '', 'IMUIR/Enabled': 'True', 'IMUGyroscope/Yaw Left': '`Gyro Yaw Left`', 'IMUIR/Recenter': '`Thumb R`' })
    expect(write('wii-nunchuk', SWITCH)['Buttons/A']).toBe('`Button E`')
    expect(write('gamecube', XBOX)).toMatchObject({ Device: 'XInput/0/Gamepad', 'Buttons/A': '`Button A`', 'Triggers/L-Analog': '`Trigger L`', 'Main Stick/Left': '`Left X-`' })
    expect(write('wii-side', PS4)).toMatchObject({ Extension: 'None', 'Options/Sideways Wiimote': 'True', 'Tilt/Left': '`Left X-`', 'Buttons/2': '`Button S`' }); expect(write('wii-classic', PS4)['Classic/Right Stick/Up']).toBe('`Right Y+`')
    // Deux manettes du même nom : la seconde porte le numéro 1.
    expect(write('gamecube', PS4, {}, { all: [pad({ id: 9 }), PS4] }).Device).toBe('SDL/1/PS4 Controller')
  })
})

/** Chaîne complète, recalculée à part : rotation de la Wiimote par Dolphin, caméra infrarouge, puis KPAD. */
function throughConsole(aim: { yaw: number; pitch: number; offset: number }, x: number, y: number): { x: number; y: number } {
  const rad = Math.PI / 180, yaw = (aim.yaw / 2) * rad * x, pitch = (aim.pitch / 2) * rad * y
  const seen = [-0.1, 0.1].map((side) => {
    const [px, py, pz] = [side, 2, aim.offset / 100]
    const [x1, y1] = [px * Math.cos(yaw) + py * Math.sin(yaw), -px * Math.sin(yaw) + py * Math.cos(yaw)]
    const [y2, z2] = [y1 * Math.cos(pitch) - pz * Math.sin(pitch), y1 * Math.sin(pitch) + pz * Math.cos(pitch)]
    return [x1 / y2 / Math.tan(21 * rad), z2 / y2 / Math.tan(21 * rad)] as const
  })
  const scale = Math.hypot(1, 0.75) / Math.min(1, 0.75 - 0.2)
  return { x: ((seen[0]![0] + seen[1]![0]) / 2) * scale, y: ((seen[0]![1] + seen[1]![1]) / 2 - 0.2) * scale }
}
describe('pointeur de la Wii', () => {
  it('tombe sous la souris partout dans l’image, à 2 % de sa largeur près', () => {
    for (const x of [-1, -0.5, 0, 0.5, 1]) for (const y of [-1, -0.5, 0, 0.5, 1]) {
      const real = throughConsole(EXACT, x, y)
      expect(Math.abs(real.x - x), `x ${x},${y}`).toBeLessThan(0.04); expect(Math.abs(real.y - y), `y ${x},${y}`).toBeLessThan(0.04)
    }
    // Avec les valeurs d'origine de Dolphin, l'écart signalé réapparaît : un tiers trop loin sur les côtés, et trop haut.
    const before = throughConsole(DOLPHIN_ORIGINAL, -0.325, -0.286)
    expect(before.x / -0.325).toBeCloseTo(1.32, 1); expect(before.y).toBeCloseTo(-0.46, 1); expect(gameCursor(DOLPHIN_ORIGINAL, -0.325, -0.286).y).toBeCloseTo(before.y, 2)
  })
  it('se cale sur un jeu qui déforme encore la position', () => {
    const game = (aim: typeof EXACT, x: number, y: number) => { const c = throughConsole(aim, x, y); return { x: c.x * 1.4, y: c.y * 1.25 + 0.12 } }
    const mark = (x: number, y: number) => ({ mouse: { x, y }, cursor: game(EXACT, x, y) })
    const aim = calibrate(EXACT, mark(-0.6, -0.6), mark(0.6, 0.5))!
    for (const [x, y] of [[-0.8, -0.7], [0, 0], [0.7, 0.8]] as const) { const c = game(aim, x, y); expect(Math.abs(c.x - x)).toBeLessThan(0.03); expect(Math.abs(c.y - y)).toBeLessThan(0.03) }
    expect(calibrate(EXACT, mark(0, 0), mark(0.1, 0.1))).toBeNull()
  })
})

const WIIMOTE = '[Wiimote1]\nDevice = DInput/0/Keyboard Mouse\nButtons/A = `Click 0`\nIR/Up = `Cursor Y-`\nIR/Down = `Cursor Y+`\nIR/Left = `Cursor X-`\nIR/Right = `Cursor X+`\nExtension = Nunchuk\n[Wiimote2]\nDevice = DInput/0/Keyboard Mouse\n'
function setup(connected: PadInfo[]) {
  const dir = tempDir(), library = tempLibrary(dir)
  const put = (path: string, text: string): string => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); return path }
  const emulator = (name: string, exe: string, platforms: string[]) => library.emulator(library.saveEmulator(null, { name, exePath: put(join(dir, name, exe), ''), args: '{rom}', savesDirs: [], platforms: platforms.map((platformId) => ({ platformId, core: '', isDefault: true })) }))
  const dolphin = emulator('Dolphin', 'Dolphin.exe', ['wii', 'gamecube']), lime = emulator('Lime3DS', 'lime3ds-gui.exe', ['3ds'])
  put(join(dir, 'Dolphin', 'portable.txt'), ''); put(join(dir, 'Dolphin', 'User', 'Config', 'Dolphin.ini'), '[Core]\nSIDevice0 = 0\n')
  const wiimote = put(join(dir, 'Dolphin', 'User', 'Config', 'WiimoteNew.ini'), WIIMOTE), gcpad = join(dir, 'Dolphin', 'User', 'Config', 'GCPadNew.ini')
  const qt = put(join(dir, 'Lime3DS', 'user', 'config', 'qt-config.ini'), '[Controls]\nprofile\\default=true\nprofile=0\nprofiles\\1\\button_a\\default=false\nprofiles\\1\\button_a="code:65,engine:keyboard"\n')
  const game = (title: string, platformId: string) => { const path = put(join(dir, 'jeux', title), title); library.addGame({ path, title, platformId, region: '', cover: null, size: 1 }); return library.games().find((g) => g.path === path)! }
  const tuning = new TuningManager(library, BUILTIN_PRESETS, () => DEFAULT_LAUNCH, { appdata: dir, localappdata: dir, documents: dir }, join(dir, 'en-cours.json'), join(dir, 'origine'), async () => false)
  const prefs: Partial<PadPrefs> = {}, now = { pads: connected }, calls: string[] = [], touches: unknown[] = []
  let speak: (verb: string, value: string) => void = () => {}
  const reader = { list: async () => now.pads, follow: (_mode: string, onLine: typeof speak) => { speak = onLine; return { tell: () => {}, stop: () => { speak = () => {} } } }, touch: (exe: string, t: object) => { touches.push({ exe, ...t }); return () => touches.push('fin') }, dispose: () => {} } as unknown as PadReader
  const pads = new PadManager(library, tuning, reader, () => cleanPadPrefs(prefs), () => {}, { lost: () => calls.push('perdue'), back: () => calls.push('revenue'), other: () => calls.push('autre') }, () => {})
  const launch = (g: ReturnType<typeof game>, e: typeof dolphin) => tuning.prepare(g, e, true, (get) => pads.lines(g, e, get), (wrong) => pads.checked(g, e, wrong))
  const line = (path: string, key: string): string | undefined => new RegExp(`^${key.replace(/[\\/|+]/g, '\\$&')} ?= ?(.*)$`, 'm').exec(readFileSync(path, 'utf8'))?.[1]
  return { prefs, emulator, put, dir, library, dolphin, lime, wiimote, gcpad, qt, game, tuning, pads, now, launch, line, calls, touches, speak: (verb: string, value: string) => speak(verb, value) }
}

describe('lancement', () => {
  it('sans manette, aligne seulement le pointeur puis rend le fichier intact', async () => {
    const s = setup([]), wii = s.game('mkw.wbfs', 'wii')
    await s.launch(wii, s.dolphin)
    expect(Number(s.line(s.wiimote, 'IR/Total Yaw'))).toBeCloseTo(19.18, 1); expect(Number(s.line(s.wiimote, 'IR/Vertical Offset'))).toBeCloseTo(15.35, 1); expect(s.line(s.wiimote, 'Buttons/A')).toBe('`Click 0`')
    expect(s.pads.pointer(wii.id)).toEqual(EXACT)
    await s.pads.keepPointer(wii.id, { yaw: 30, pitch: 22, offset: 5 }); s.tuning.finish(wii.id)
    expect(readFileSync(s.wiimote, 'utf8')).toBe(WIIMOTE)
    await s.launch(wii, s.dolphin); expect(s.line(s.wiimote, 'IR/Total Yaw')).toBe('30'); s.tuning.finish(wii.id)
  })
  it('règle une manette neuve, puis suit le profil choisi', async () => {
    const s = setup([PS4]), wii = s.game('zelda.iso', 'wii'), t = targetById('wii-nunchuk')!
    expect(await s.pads.gamePad(wii, s.dolphin)).toMatchObject({ target: 'wii-nunchuk', using: 'default', pad: { key: '054c:09cc' } })
    await s.launch(wii, s.dolphin); expect(s.line(s.wiimote, 'Device')).toBe('SDL/0/PS4 Controller'); s.tuning.finish(wii.id); expect(readFileSync(s.wiimote, 'utf8')).toBe(WIIMOTE)
    const data = defaultData(t, 'playstation'); data.binds.a = ['north']
    const id = s.pads.save(null, { target: t.id, family: 'playstation', name: 'Mon profil', data }, '054c:09cc')
    await s.launch(wii, s.dolphin); expect(s.line(s.wiimote, 'Buttons/A')).toContain('`Button N`'); s.tuning.finish(wii.id)
    // Le choix du jeu passe avant celui de la manette ; une manette Xbox ne prend pas un profil PlayStation.
    await s.pads.setGame(wii, { choice: 'auto' }); expect((await s.pads.gamePad(wii, s.dolphin)).using).toBe('default')
    await s.pads.setGame(wii, { choice: null }); expect(await s.pads.gamePad(wii, s.dolphin)).toMatchObject({ using: 'profile', profileName: 'Mon profil' })
    s.now.pads = [XBOX]; expect(await s.pads.gamePad(wii, s.dolphin)).toMatchObject({ using: 'default', pad: { family: 'xbox' } })
    s.library.deletePadProfile(id); s.now.pads = [PS4]; expect((await s.pads.gamePad(wii, s.dolphin)).using).toBe('default')
  })
  it('crée le fichier GameCube absent, branche le port et enlève tout ensuite', async () => {
    const s = setup([XBOX]), melee = s.game('melee.iso', 'gamecube')
    await s.launch(melee, s.dolphin)
    expect(s.line(s.gcpad, 'Buttons/A')).toBe('`Button A`'); expect(s.line(join(s.dir, 'Dolphin', 'User', 'Config', 'Dolphin.ini'), 'SIDevice0')).toBe('6')
    s.tuning.finish(melee.id); expect(existsSync(s.gcpad)).toBe(false); expect(s.line(join(s.dir, 'Dolphin', 'User', 'Config', 'Dolphin.ini'), 'SIDevice0')).toBe('0')
  })
  it('laisse l’émulateur tranquille s’il connaît déjà la manette, et rend les lignes de Qt', async () => {
    const s = setup([PS4]), mario = s.game('mario.3ds', '3ds'), before = readFileSync(s.qt, 'utf8')
    await s.launch(mario, s.lime); expect(readFileSync(s.qt, 'utf8')).toContain('button:1,engine:sdl')
    s.tuning.finish(mario.id); expect(readFileSync(s.qt, 'utf8')).toBe(before)
    writeFileSync(s.qt, before.replace('"code:65,engine:keyboard"', '"button:0,engine:sdl,guid:03008fe54c050000cc09000000016800,port:0"'))
    expect((await s.pads.gamePad(mario, s.lime)).using).toBe('emulator')
    s.now.pads = [UNKNOWN]; expect((await s.pads.gamePad(mario, s.lime)).using).toBe('unset')
  })
  it('coupe la vibration, même dans une manette déjà réglée ou un jeu qui la demande', async () => {
    const s = setup([PS4]), melee = s.game('melee.iso', 'gamecube'); s.prefs.rumble = false
    const own = "[GCPad1]\nDevice = SDL/0/PS4 Controller\nButtons/A = `Button S`\nRumble/Motor = `Motor L`\n[GCPad2]\nDevice = XInput/0/Gamepad\nRumble/Motor = Motor R\n"
    s.put(s.gcpad, own); await s.launch(melee, s.dolphin)
    const during = readFileSync(s.gcpad, 'utf8'); expect(during).not.toContain('Motor L'); expect(during).not.toContain('Motor R'); expect(during).toContain('Button S')
    s.tuning.finish(melee.id); expect(readFileSync(s.gcpad, 'utf8')).toBe(own)
    // Manette réglée par RETRO HUB : le moteur n'est pas branché non plus.
    const wii = s.game('zelda.iso', 'wii'); await s.launch(wii, s.dolphin); expect(s.line(s.wiimote, 'Rumble/Motor')).toBeUndefined(); s.tuning.finish(wii.id); expect(readFileSync(s.wiimote, 'utf8')).toBe(WIIMOTE)
    const eden = s.emulator('Eden', 'eden.exe', ['switch']), text = '[Controls]\nvibration_enabled\\default=false\nvibration_enabled=false\n', mario = s.game('mario.nsp', 'switch')
    const file = s.put(join(s.dir, 'Eden', 'user', 'config', 'qt-config.ini'), text)
    s.tuning.setGame(mario, eden, 'game', 'main:Controls/vibration_enabled', 'true')
    await s.launch(mario, eden); expect(s.line(file, 'vibration_enabled')).toBe('false'); s.tuning.finish(mario.id); expect(readFileSync(file, 'utf8')).toBe(text)
    s.prefs.rumble = true; await s.launch(mario, eden); expect(s.line(file, 'vibration_enabled')).toBe('true'); s.tuning.finish(mario.id)
    expect(silence('pcsx2', [{ file: 'main', section: 'Pad1', key: 'LargeMotor', value: 'SDL-0/LargeMotor' }, { file: 'main', section: 'Pad1', key: 'Cross', value: 'SDL-0/FaceSouth' }], (_, section, key) => (section === 'Pad2' && key === 'SmallMotor' ? 'SDL-1/SmallMotor' : null)).map((l) => `${l.section}/${l.key}=${l.value}`)).toEqual(['Pad1/Cross=SDL-0/FaceSouth', 'Pad2/SmallMotor='])
  })
  it('règle melonDS quel que soit son âge : jamais ouvert, avant 1.0, depuis 1.0, ou réglé pour une autre manette', async () => {
    const s = setup([XBOX]), diamond = s.game('diamant.nds', 'nds'), T = { Up: 17891585, A: 1, B: 0, Start: 7 }
    const old = s.emulator('melonDS', 'melonDS.exe', ['nds']), ini = join(s.dir, 'melonDS', 'melonDS.ini')
    const recent = s.emulator('melonDS 1', 'melonDS.exe', ['nds']), toml = join(s.dir, 'melonDS 1', 'melonDS.toml'); s.put(recent.exePath, 'MZ…melonDS.toml…')
    const check = async (emulator: typeof old, path: string, prefix = ''): Promise<string> => { await s.launch(diamond, emulator); for (const [k, v] of Object.entries(T)) expect(s.line(path, prefix + k), k).toBe(String(v)); return readFileSync(path, 'utf8') }
    // Jamais ouvert : le fichier est créé pour la partie, puis enlevé.
    await check(old, ini, 'Joy_'); s.tuning.finish(diamond.id); expect(existsSync(ini)).toBe(false)
    expect(await check(recent, toml)).toMatch(/\[Instance0\]\s+JoystickID = 0\s+[\s\S]*\[Instance0\.Joystick\]/); s.tuning.finish(diamond.id); expect(existsSync(toml)).toBe(false)
    // Boutons d'une manette PS4 : ses flèches (11 à 14) n'existent pas sur une manette Xbox.
    const other = 'A = 1\nB = 0\nUp = 11\nDown = 12\nLeft = 13\nRight = 14\nStart = 6\n', file = `LimitFPS = true\n\n[Instance0]\nJoystickID = 0\n\n[Instance0.Joystick]\n${other}`
    s.put(toml, file); await check(recent, toml); s.tuning.finish(diamond.id); expect(readFileSync(toml, 'utf8')).toBe(file)
    const before = other.replace(/^/gm, 'Joy_').replace(/ = /g, '=').replace(/Joy_$/, ''); s.put(ini, before); await check(old, ini, 'Joy_'); s.tuning.finish(diamond.id); expect(readFileSync(ini, 'utf8')).toBe(before)
    // Déjà réglé pour celle-ci : rien ne change.
    s.now.pads = [pad({ guid: '03008fe54c050000cc09000000006800' })]; expect((await s.pads.gamePad(diamond, recent)).using).toBe('emulator'); expect((await s.pads.gamePad(diamond, old)).using).toBe('emulator')
    // 1.x encore à l'ancien fichier : il le reprendra à son premier démarrage.
    const mixed = s.emulator('melonDS 2', 'melonDS.exe', ['nds']); s.put(mixed.exePath, 'melonDS.toml'); const kept = s.put(join(s.dir, 'melonDS 2', 'melonDS.ini'), before)
    s.now.pads = [XBOX]; await check(mixed, kept, 'Joy_')
    const next = s.put(join(s.dir, 'melonDS 2', 'melonDS.toml'), '[Instance0]\nJoystickID = 0\n\n[Instance0.Audio]\nVolume = 7\n\n[Instance0.Joystick]\nA = 1\nUp = 17891585\n'); s.tuning.finish(diamond.id)
    expect(s.line(next, 'Up')).toBe('11')
  })
  it('donne une manette à chaque joueur, et suit le choix de l’utilisateur', async () => {
    const s = setup([PS4, XBOX, SWITCH]), melee = s.game('melee.iso', 'gamecube'), core = join(s.dir, 'Dolphin', 'User', 'Config', 'Dolphin.ini')
    const devices = (): string[] => [...readFileSync(s.gcpad, 'utf8').matchAll(/^\[(GCPad\d)\]\r?\nDevice = (.+?)\r?$/gm)].map((m) => `${m[1]} ${m[2]}`)
    await s.launch(melee, s.dolphin); expect(devices()).toEqual(['GCPad1 SDL/0/PS4 Controller', 'GCPad2 XInput/0/Gamepad', 'GCPad3 SDL/0/Nintendo Switch Pro Controller'])
    expect([0, 1, 2, 3].map((n) => s.line(core, `SIDevice${n}`))).toEqual(['6', '6', '6', undefined])
    s.tuning.finish(melee.id); expect(existsSync(s.gcpad)).toBe(false); expect(readFileSync(core, 'utf8')).toBe('[Core]\nSIDevice0 = 0\n')
    s.prefs.others = ['057e:2009', '-', '-']; expect((await s.pads.gamePad(melee, s.dolphin)).others).toEqual([{ player: 2, name: SWITCH.name, using: 'default' }])
    s.prefs.preferred = '045e:028e'; s.prefs.others = ['045e:028e', '', '-']
    expect(await s.pads.gamePad(melee, s.dolphin)).toMatchObject({ pad: { key: '045e:028e' }, others: [{ player: 3, name: PS4.name }] })
    // Un modèle réservé au joueur 2 et seul branché joue quand même.
    s.now.pads = [SWITCH]; s.prefs.preferred = ''; s.prefs.others = ['057e:2009', '', '']; expect(await s.pads.gamePad(melee, s.dolphin)).toMatchObject({ pad: { key: '057e:2009' }, others: [] })
  })
  it('apprend une manette inconnue une fois pour toutes les consoles', async () => {
    const s = setup([UNKNOWN]), diamond = s.game('d.nds', 'nds'), melon = s.emulator('melonDS', 'melonDS.exe', ['nds']), ini = join(s.dir, 'melonDS', 'melonDS.ini')
    expect((await s.pads.gamePad(diamond, melon)).using).toBe('unset')
    s.pads.setLayout('0079:0006', { binds: { south: 'b2', east: 'b1', west: 'b3', north: 'b0', up: 'h0n', start: 'b9', rt: 'b7', inconnu: 'b1', lb: '<x>' }, sticks: { ls: 'p0.1', rs: 'p2.3' }, invert: { ls: 'y' } })
    expect(await s.pads.gamePad(diamond, melon)).toMatchObject({ using: 'default' })
    await s.launch(diamond, melon); expect([s.line(ini, 'Joy_A'), s.line(ini, 'Joy_B'), s.line(ini, 'Joy_Start'), s.line(ini, 'Joy_L')]).toEqual(['1', '2', '9', '-1'])
    // Croix et joystick, dont le haut est inversé sur cette manette.
    expect(Number(s.line(ini, 'Joy_Up'))).toBe(0x101 | 0x10000 | (1 << 24))
    s.pads.started(diamond.id, melon.exePath); expect(s.touches[0]).toMatchObject({ exe: melon.exePath, key: '0079:0006', x: 'a2+,a2-', y: 'a3+,a3-', press: ['b7'] }); s.pads.ended(diamond.id); expect(s.touches[1]).toBe('fin')
    s.tuning.finish(diamond.id); s.pads.setLayout('0079:0006', null); expect((await s.pads.gamePad(diamond, melon)).using).toBe('unset')
    expect(padDefaults(targetById('gba')!, 'xbox', true, { binds: { south: 'east', east: 'south' }, sticks: {}, invert: {} }).binds).toMatchObject({ a: ['south'], b: ['east'], start: ['start'] })
  })
  it('suit le plus précis : jeu, émulateur, console, manette', async () => {
    const s = setup([XBOX]), one = s.game('un.nds', 'nds'), two = s.game('deux.nds', 'nds'), melon = s.emulator('melonDS', 'melonDS.exe', ['nds']), desmume = s.emulator('DeSmuME', 'DeSmuME.exe', ['nds'])
    await s.pads.gamePad(one, melon); const t = targetById('ds-melon')!, make = (name: string) => s.pads.save(null, { target: t.id, family: 'xbox', name, data: defaultData(t, 'xbox') }, null)
    const [wide, own, game] = [make('Console'), make('Émulateur'), make('Jeu')] as [number, number, number], used = async (g: typeof one, e: typeof melon) => (await s.pads.gamePad(g, e)).profileName
    s.pads.choose('ds-melon', '045e:028e', wide, true); expect([await used(one, melon), await used(one, desmume)]).toEqual(['Console', 'Console']); expect(s.library.padChoices()).toHaveProperty([`${consoleScope(t)}|045e:028e`])
    s.pads.choose('ds-melon', '045e:028e', own); expect([await used(one, melon), await used(one, desmume)]).toEqual(['Émulateur', 'Console'])
    await s.pads.setGame(one, { choice: game }); expect([await used(one, melon), await used(two, melon)]).toEqual(['Jeu', 'Émulateur'])
  })
  it('retrouve le profil d’un jeu ajouté plus tard, chez un autre joueur aussi', async () => {
    const rom = Buffer.alloc(512); rom.write('ADAF', 0x0c)
    const add = (s: ReturnType<typeof setup>, title: string) => { const g = s.game(title, 'nds'); writeFileSync(g.path, rom); return g }
    const s = setup([XBOX]), melon = s.emulator('melonDS', 'melonDS.exe', ['nds']), first = add(s, 'Diamant.nds'), t = targetById('ds-melon')!
    expect(await gameCode(first)).toBe('nds:ADAF'); expect(await gameCode({ ...first, platformId: 'n64', title: 'Zelda : Océan' })).toBe('n64:~zelda ocean')
    await s.pads.gamePad(first, melon); const id = s.pads.save(null, { target: t.id, family: 'xbox', name: 'Dresseur', data: defaultData(t, 'xbox') }, null); await s.pads.setGame(first, { choice: id })
    expect(await s.pads.gamePad(add(s, 'Autre nom.nds'), melon)).toMatchObject({ using: 'profile', profileName: 'Dresseur' })
    const friend = setup([XBOX]), theirs = friend.emulator('melonDS', 'melonDS.exe', ['nds']); friend.pads.importText(s.pads.exportText([id]))
    expect(await friend.pads.gamePad(add(friend, 'Pokemon.nds'), theirs)).toMatchObject({ using: 'profile', profileName: 'Dresseur' })
    await s.pads.setGame(first, { choice: null }); expect((await s.pads.gamePad(add(s, 'Encore.nds'), melon)).using).toBe('default')
  })
  it('note ce qui a vraiment été écrit, et oublie la confirmation dès que ça change', async () => {
    const s = setup([XBOX]), one = s.game('un.nds', 'nds'), two = s.game('deux.nds', 'nds'), melon = s.emulator('melonDS', 'melonDS.exe', ['nds']), status = async () => (await s.pads.status('045e:028e', 'ds-melon')).find((x) => x.emulatorId === melon.id)!
    expect(await status()).toMatchObject({ using: 'default', check: null }); expect(() => s.pads.answer(melon.id, '045e:028e', 'yes')).toThrow()
    await s.launch(one, melon); expect((await status()).check).toMatchObject({ state: 'written', game: 'un.nds', answer: null, lines: 13 })
    // Un second jeu dans le même émulateur ne peut pas être réglé : c'est dit.
    await s.launch(two, melon); expect((await status()).check).toMatchObject({ state: 'busy', game: 'deux.nds' }); s.tuning.finish(two.id); s.tuning.finish(one.id)
    await s.launch(one, melon); s.pads.answer(melon.id, '045e:028e', 'yes'); s.tuning.finish(one.id); await s.launch(two, melon); expect((await status()).check?.answer).toBe('yes'); s.tuning.finish(two.id)
    s.pads.setLayout('045e:028e', { binds: { south: 'east' }, sticks: {}, invert: {} }); await s.launch(one, melon); expect((await status()).check?.answer).toBeNull(); s.tuning.finish(one.id)
  })
  it('dit quand il ne peut rien écrire', async () => {
    const s = setup([XBOX]), god = s.game('god.iso', 'ps2'), pcsx2 = s.emulator('PCSX2', 'pcsx2-qt.exe', ['ps2'])
    expect(await s.pads.gamePad(god, pcsx2)).toMatchObject({ using: 'blocked', note: expect.stringContaining('Ouvrez PCSX2 une première fois') })
  })
  it('signale la manette débranchée, puis revenue', async () => {
    const s = setup([PS4]), wii = s.game('a.iso', 'wii')
    await s.launch(wii, s.dolphin); s.pads.started(wii.id)
    s.speak('presentes', '054c:09cc'); s.speak('presentes', ''); s.speak('presentes', '054c:09cc')
    await new Promise((r) => setTimeout(r, 1300)); expect(s.calls).toEqual([])
    s.speak('presentes', ''); await new Promise((r) => setTimeout(r, 1300)); expect(s.calls).toEqual(['perdue'])
    s.speak('presentes', '045e:028e'); expect(s.calls).toEqual(['perdue', 'autre']); s.speak('presentes', '054c:09cc'); expect(s.calls.at(-1)).toBe('revenue')
    s.pads.ended(wii.id); s.speak('presentes', ''); await new Promise((r) => setTimeout(r, 1300)); expect(s.calls).toHaveLength(3)
  })
  it('échange des profils sans en perdre', () => {
    const s = setup([]), t = targetById('gba')!, data = defaultData(t, 'xbox')
    const id = s.pads.save(null, { target: 'gba', family: 'xbox', name: 'Pouces', data }, null)
    expect(() => s.pads.save(null, { target: 'gba', family: 'xbox', name: 'pouces', data }, null)).toThrow(/existe déjà/)
    const text = s.pads.exportText([id])
    expect(s.pads.importText(text)).toBe(0)
    expect(s.pads.importText(text.replace('"east"', '"north"'))).toBe(1); expect(s.library.padProfiles().map((p) => p.name)).toEqual(['Pouces', 'Pouces (2)'])
    for (const bad of ['', '{}', '{"format":"retro-hub-manettes","profiles":[{"target":"x"}]}']) expect(() => s.pads.importText(bad)).toThrow()
    expect(targetsOf('dolphin', 'wii').length).toBe(4)
  })
})
