import { directions, familyOf, isNintendo, targetById, type Directions, type Invert, type PadData, type PadInfo, type PadTarget } from '@shared/pads'
import type { PointerAim } from '@shared/pointer'

/**
 * Traduit une correspondance de manette dans la langue de chaque émulateur.
 * Rien n'est commun d'un émulateur à l'autre : nom de la manette, numéros de boutons, signe des axes et zones mortes changent tous.
 */
export interface PadLine { file: string; section: string; key: string; value: string; /** Passe même avant un réglage choisi pour ce jeu. */ wins?: boolean }
export interface PadContext {
  pad: PadInfo
  /** Toutes les manettes, vues comme les voit cet émulateur, dans le même ordre. */
  all: PadInfo[]
  get(file: string, section: string, key: string): string | null
  aim: PointerAim
  /** Joueur réglé, à partir de 0. */
  player?: number
  /** Forme des lignes du fichier principal : melonDS en a deux selon sa version. */
  style?: string
}
export interface PadWriter {
  /** Réglages de SDL propres à l'émulateur : ils changent le numéro et l'identifiant des manettes. */
  hints: string[]
  /** L'émulateur est déjà réglé pour cette manette. */
  bound(ctx: PadContext): boolean
  /** Pourquoi cette manette ne peut pas être réglée ; null si tout va bien. */
  refuse?(ctx: PadContext): string | null
  lines(target: PadTarget, data: PadData, ctx: PadContext): PadLine[]
}

const quoted = (text: string): string => `"${text}"`
const invertOf = (data: PadData, id: string): Invert => data.invert[id] ?? ''
const indexAmong = (ctx: PadContext, same: (pad: PadInfo) => boolean): number => Math.max(0, ctx.all.filter(same).findIndex((p) => p.id === ctx.pad.id))
/** Lettre du pilote de SDL, dans l'avant-dernier octet de l'identifiant : h (HIDAPI), x (XInput), r (Raw Input). */
const backend = (pad: PadInfo): string => String.fromCharCode(parseInt(pad.guid.slice(28, 30), 16) || 0)
const isXInput = (pad: PadInfo): boolean => familyOf(pad) === 'xbox' && backend(pad) !== '\0'

/** Appelle « write » pour chaque commande de la correspondance. */
function each(target: PadTarget, data: PadData, button: (id: string, inputs: string[]) => void, stick: (id: string, source: string | null, way: Directions | null) => void = () => {}): void {
  for (const c of target.controls) {
    if (c.own) continue
    const inputs = data.binds[c.id] ?? []
    if (c.kind === 'button') button(c.id, inputs)
    else stick(c.id, inputs[0] ?? null, inputs[0] ? directions(inputs[0], invertOf(data, c.id)) : null)
  }
}

// ─── Numéros bruts, pour les émulateurs bâtis sur SDL 2 ou DirectInput ───
export type Raw = { kind: 'button'; n: number } | { kind: 'hat'; n: number; way: 'n' | 'e' | 's' | 'w' } | { kind: 'axis'; n: number; sign: '+' | '-'; /** La gâchette parcourt tout l'axe. */ full?: boolean }
const button = (n: number): Raw => ({ kind: 'button', n })
const stickAxes = (lx: number, ly: number, rx: number, ry: number): Record<string, Raw> => Object.fromEntries(Object.entries({ lx, ly, rx, ry }).flatMap(([name, n]) => (['+', '-'] as const).map((sign) => [`${name}${sign}`, { kind: 'axis', n, sign }])))
const trigger = (n: number): Raw => ({ kind: 'axis', n, sign: '+', full: true })
const hat0: Record<string, Raw> = { up: { kind: 'hat', n: 0, way: 'n' }, right: { kind: 'hat', n: 0, way: 'e' }, down: { kind: 'hat', n: 0, way: 's' }, left: { kind: 'hat', n: 0, way: 'w' } }

/**
 * Numéros vus par SDL 2, que Lime3DS, Eden, melonDS et mGBA contiennent. SDL 3, dont se sert RETRO HUB, en a changé une partie.
 * « labels » : les manettes Nintendo y sont numérotées par lettre (A d'abord) et non par position.
 */
export function sdl2Raw(pad: PadInfo, labels: boolean): Record<string, Raw> {
  const driver = backend(pad)
  if (!pad.known) return {}
  if (driver === 'h') {
    const family = familyOf(pad)
    const [south, east, west, north] = labels && isNintendo(family) ? [1, 0, 3, 2] : [0, 1, 2, 3]
    return {
      south: button(south!), east: button(east!), west: button(west!), north: button(north!), back: button(4), guide: button(5), start: button(6), l3: button(7), r3: button(8), lb: button(9), rb: button(10),
      up: button(11), down: button(12), left: button(13), right: button(14), ...(family === 'playstation' ? { touchpad: button(15), ...(pad.type === 6 && { misc1: button(16) }) } : { misc1: button(15) }),
      ...(family !== 'playstation' && { paddle1: button(16), paddle2: button(17), paddle3: button(18), paddle4: button(19) }), ...stickAxes(0, 1, 2, 3), lt: trigger(4), rt: trigger(5)
    }
  }
  if (driver === 'x' || driver === 'r') return {
    south: button(0), east: button(1), west: button(2), north: button(3), lb: button(4), rb: button(5), back: button(6), start: button(7), l3: button(8), r3: button(9), guide: button(10), ...hat0,
    ...(driver === 'x' ? { ...stickAxes(0, 1, 3, 4), lt: trigger(2), rt: trigger(5) } : { ...stickAxes(0, 1, 2, 3), lt: trigger(4), rt: trigger(5) })
  }
  return mappedRaw(pad)
}

const MAPPED: Record<string, string> = {
  a: 'south', b: 'east', x: 'west', y: 'north', back: 'back', guide: 'guide', start: 'start', leftstick: 'l3', rightstick: 'r3', leftshoulder: 'lb', rightshoulder: 'rb', dpup: 'up', dpdown: 'down', dpleft: 'left', dpright: 'right',
  misc1: 'misc1', paddle1: 'paddle1', paddle2: 'paddle2', paddle3: 'paddle3', paddle4: 'paddle4', touchpad: 'touchpad', lefttrigger: 'lt', righttrigger: 'rt'
}
const FLIP = { '+': '-', '-': '+' } as const
/** Lit la table de correspondance de SDL (« a:b1,leftx:a0,dpup:h0.1 »). */
export function mappedRaw(pad: PadInfo): Record<string, Raw> {
  const found: Record<string, Raw> = {}
  for (const part of pad.mapping.split(',').slice(2)) {
    const [name = '', source = ''] = part.split(':')
    const [, half, kind, n, mask, flipped] = /^([+-]?)([abh])(\d+)(?:\.(\d+))?(~?)$/.exec(source) ?? []
    if (!kind) continue
    const number = Number(n)
    const [, outHalf, output = ''] = /^([+-]?)(\w+)$/.exec(name) ?? []
    const axis = ({ leftx: 'lx', lefty: 'ly', rightx: 'rx', righty: 'ry' } as Record<string, string>)[output]
    if (axis && kind === 'a' && !outHalf) {
      found[`${axis}+`] = { kind: 'axis', n: number, sign: flipped ? '-' : '+' }; found[`${axis}-`] = { kind: 'axis', n: number, sign: flipped ? '+' : '-' }
      continue
    }
    const target = axis ? outHalf && `${axis}${outHalf}` : MAPPED[output]
    if (!target) continue
    if (kind === 'b') found[target] = button(number)
    else if (kind === 'h') found[target] = { kind: 'hat', n: number, way: ({ 1: 'n', 2: 'e', 4: 's', 8: 'w' } as const)[Number(mask) as 1] ?? 'n' }
    else {
      const sign = half === '-' ? '-' : '+'
      found[target] = { kind: 'axis', n: number, sign: flipped ? FLIP[sign] : sign, ...(!half && { full: true }) }
    }
  }
  return found
}
/** Numéro d'une entrée : nommée si SDL connaît la manette, brute sinon. */
function rawOf(table: Record<string, Raw>, input: string): Raw | null {
  const [, kind, n, way] = /^([bah])(\d+)(.?)$/.exec(input) ?? []
  if (!kind) return table[input] ?? null
  return kind === 'b' ? button(Number(n)) : kind === 'h' ? { kind: 'hat', n: Number(n), way: way as 'n' } : { kind: 'axis', n: Number(n), sign: way as '+' }
}
/** SDL 2 annonce toujours l'USB pour les manettes qu'il lit lui-même ; SDL 3 précise Bluetooth. */
export const sdl2Guid = (pad: PadInfo): string => (backend(pad) === 'h' ? `03${pad.guid.slice(2)}` : pad.guid)
const withoutCrc = (guid: string): string => `${guid.slice(0, 4)}0000${guid.slice(8)}`
/** Un joystick entier : deux axes de même manette. */
function stickOf(table: Record<string, Raw>, way: Directions): { x: number; y: number; flipX: boolean; flipY: boolean } | null {
  const right = rawOf(table, way.right), down = rawOf(table, way.down)
  return right?.kind === 'axis' && down?.kind === 'axis' ? { x: right.n, y: down.n, flipX: right.sign === '-', flipY: down.sign === '-' } : null
}
const HAT_NAMES = { n: 'up', e: 'right', s: 'down', w: 'left' } as const

// ─── Dolphin ───────────────────────────────────────────────
const DOLPHIN_SDL: Record<string, string> = {
  south: 'Button S', east: 'Button E', west: 'Button W', north: 'Button N', back: 'Back', guide: 'Guide', start: 'Start', l3: 'Thumb L', r3: 'Thumb R', lb: 'Shoulder L', rb: 'Shoulder R', up: 'Pad N', down: 'Pad S', left: 'Pad W', right: 'Pad E',
  misc1: 'Misc 1', paddle1: 'Paddle 1', paddle2: 'Paddle 2', paddle3: 'Paddle 3', paddle4: 'Paddle 4', touchpad: 'Touchpad', 'lx-': 'Left X-', 'lx+': 'Left X+', 'ly-': 'Left Y+', 'ly+': 'Left Y-', 'rx-': 'Right X-', 'rx+': 'Right X+', 'ry-': 'Right Y+', 'ry+': 'Right Y-', lt: 'Trigger L', rt: 'Trigger R'
}
const DOLPHIN_XINPUT: Record<string, string> = { ...DOLPHIN_SDL, south: 'Button A', east: 'Button B', west: 'Button X', north: 'Button Y', misc1: '', paddle1: '', paddle2: '', paddle3: '', paddle4: '', touchpad: '' }
export const KEYBOARD = 'DInput/0/Keyboard Mouse'
const FULL_CIRCLE = Array(8).fill('100.00').join(' ')
/** Wiimote au clavier et à la souris, telle que Dolphin la propose : sert quand son fichier n'existe pas encore. */
export const DOLPHIN_KEYBOARD: [string, string][] = [
  ['Device', KEYBOARD], ['Source', '1'], ['Buttons/A', '`Click 0`'], ['Buttons/B', '`Click 1`'], ['Buttons/1', '`1`'], ['Buttons/2', '`2`'], ['Buttons/-', 'Q'], ['Buttons/+', 'E'], ['Buttons/Home', 'RETURN'], ['D-Pad/Up', 'UP'], ['D-Pad/Down', 'DOWN'], ['D-Pad/Left', 'LEFT'], ['D-Pad/Right', 'RIGHT'],
  ['IR/Up', '`Cursor Y-`'], ['IR/Down', '`Cursor Y+`'], ['IR/Left', '`Cursor X-`'], ['IR/Right', '`Cursor X+`'], ['Shake/X', '`Click 2`'], ['Shake/Y', '`Click 2`'], ['Shake/Z', '`Click 2`'], ['Extension', 'Nunchuk'],
  ['Nunchuk/Buttons/C', 'LCONTROL'], ['Nunchuk/Buttons/Z', 'LSHIFT'], ['Nunchuk/Stick/Up', 'W'], ['Nunchuk/Stick/Down', 'S'], ['Nunchuk/Stick/Left', 'A'], ['Nunchuk/Stick/Right', 'D']
]
const WII_BUTTONS: Record<string, string[]> = {
  a: ['Buttons/A'], b: ['Buttons/B'], 1: ['Buttons/1'], 2: ['Buttons/2'], minus: ['Buttons/-'], plus: ['Buttons/+'], home: ['Buttons/Home'], up: ['D-Pad/Up'], down: ['D-Pad/Down'], left: ['D-Pad/Left'], right: ['D-Pad/Right'],
  shake: ['Shake/X', 'Shake/Y', 'Shake/Z'], recenter: ['IR/Recenter'], c: ['Nunchuk/Buttons/C'], z: ['Nunchuk/Buttons/Z'], 'shake-nunchuk': ['Nunchuk/Shake/X', 'Nunchuk/Shake/Y', 'Nunchuk/Shake/Z']
}
const CLASSIC_BUTTONS: Record<string, string[]> = {
  a: ['Buttons/A'], b: ['Buttons/B'], x: ['Buttons/X'], y: ['Buttons/Y'], zl: ['Buttons/ZL'], zr: ['Buttons/ZR'], minus: ['Buttons/-'], plus: ['Buttons/+'], home: ['Buttons/Home'],
  l: ['Triggers/L', 'Triggers/L-Analog'], r: ['Triggers/R', 'Triggers/R-Analog'], up: ['D-Pad/Up'], down: ['D-Pad/Down'], left: ['D-Pad/Left'], right: ['D-Pad/Right']
}
const PAD_BUTTONS: Record<string, string[]> = {
  a: ['Buttons/A'], b: ['Buttons/B'], x: ['Buttons/X'], y: ['Buttons/Y'], z: ['Buttons/Z'], start: ['Buttons/Start'], l: ['Triggers/L', 'Triggers/L-Analog'], r: ['Triggers/R', 'Triggers/R-Analog'], up: ['D-Pad/Up'], down: ['D-Pad/Down'], left: ['D-Pad/Left'], right: ['D-Pad/Right']
}
const TILT: [string, keyof Directions][] = [['Forward', 'up'], ['Backward', 'down'], ['Left', 'left'], ['Right', 'right']]
const FOUR: [string, keyof Directions][] = [['Up', 'up'], ['Down', 'down'], ['Left', 'left'], ['Right', 'right']]
const number2 = (value: number): string => String(Math.round(value * 1000) / 1000)

/** Angles qui font tomber le curseur du jeu exactement sous la souris. */
export const pointerLines = (aim: PointerAim, relative: boolean): [string, string][] => [
  ['IR/Total Yaw', number2(aim.yaw)], ['IR/Total Pitch', number2(aim.pitch)], ['IR/Vertical Offset', number2(aim.offset)], ['IR/Relative Input', relative ? 'True' : 'False'], ['IR/Auto-Hide', 'False'], ['IR/Calibration', '']
]

const playerOf = (ctx: PadContext): number => (ctx.player ?? 0) + 1
const dolphinDevice = (ctx: PadContext): string => {
  if (isXInput(ctx.pad)) return `XInput/${indexAmong(ctx, isXInput)}/Gamepad`
  return `SDL/${indexAmong(ctx, (p) => p.name === ctx.pad.name && !isXInput(p))}/${ctx.pad.name}`
}
const dolphin: PadWriter = {
  hints: ['SDL_JOYSTICK_WGI=0', 'SDL_JOYSTICK_DIRECTINPUT=1'],
  bound(ctx) {
    const device = dolphinDevice(ctx).replace(/^(\w+)\/\d+\//, '')
    return [`wiimote/Wiimote${playerOf(ctx)}`, `pad/GCPad${playerOf(ctx)}`].some((at) => { const [file, section] = at.split('/') as [string, string]; const used = ctx.get(file, section, 'Device'); return !!used && !used.startsWith('DInput/') && used.endsWith(device) })
  },
  lines(target, data, ctx) {
    const gamecube = target.id === 'gamecube'
    const [file, section] = gamecube ? ['pad', `GCPad${playerOf(ctx)}`] : ['wiimote', `Wiimote${playerOf(ctx)}`]
    const names = isXInput(ctx.pad) ? DOLPHIN_XINPUT : DOLPHIN_SDL
    const name = (input: string): string => {
      const [, kind, n, way] = /^([bah])(\d+)(.?)$/.exec(input) ?? []
      return kind === 'b' ? `Button ${n}` : kind === 'a' ? `Axis ${n}${way}` : kind === 'h' ? `Hat ${n} ${way!.toUpperCase()}` : names[input] ?? ''
    }
    const expression = (inputs: string[]): string => inputs.map(name).filter(Boolean).map((n) => `\`${n}\``).join(' | ')
    const lines: PadLine[] = []
    const put = (key: string, value: string): void => { lines.push({ file, section, key, value }) }
    /** Le clavier et la souris restent utilisables à côté de la manette. */
    const before = ctx.get(file, section, 'Device')
    const oldKeys = (key: string): string => {
      const old = before?.startsWith('DInput/') ? ctx.get(file, section, key) : null
      const bare = old && /^(?:`([^`:]+)`|(\w+))$/.exec(old)
      return bare ? `\`${before}:${bare[1] ?? bare[2]}\`` : ''
    }
    const both = (key: string, inputs: string[]): void => put(key, [oldKeys(key), expression(inputs)].filter(Boolean).join(' | '))
    const stick = (group: string, id: string, way: Directions | null, names4 = FOUR): void => {
      for (const [side, direction] of names4) both(`${group}/${side}`, way ? [way[direction]] : [])
      put(`${group}/Dead Zone`, String(data.dead[id]))
      if (names4 === FOUR) put(`${group}/Calibration`, FULL_CIRCLE)
    }
    put('Device', dolphinDevice(ctx))
    put('Rumble/Motor', '`Motor L` | `Motor R`')
    if (gamecube) {
      each(target, data, (id, inputs) => PAD_BUTTONS[id]!.forEach((key) => both(key, inputs)), (id, _, way) => stick(id === 'left-stick' ? 'Main Stick' : 'C-Stick', id, way))
      const port = `SIDevice${playerOf(ctx) - 1}`
      if (ctx.player || ctx.get('main', 'Core', port) !== null) lines.push({ file: 'main', section: 'Core', key: port, value: '6' })
      return lines
    }
    // Une vraie Wiimote ou « aucune » choisie dans Dolphin rendrait la manette muette.
    put('Source', '1')
    const gyro = data.pointer === 'gyro' && target.pointer === true
    put('Options/Sideways Wiimote', target.id === 'wii-side' ? 'True' : 'False')
    put('Extension', target.id === 'wii-nunchuk' ? 'Nunchuk' : target.id === 'wii-classic' ? 'Classic' : 'None')
    // Les capteurs de la manette bougeraient le pointeur en même temps que le joystick.
    for (const way of ['Up', 'Down', 'Left', 'Right', 'Forward', 'Backward']) put(`IMUAccelerometer/${way}`, gyro ? `\`Accel ${way}\`` : '')
    for (const way of ['Pitch Up', 'Pitch Down', 'Roll Left', 'Roll Right', 'Yaw Left', 'Yaw Right']) put(`IMUGyroscope/${way}`, gyro ? `\`Gyro ${way}\`` : '')
    put('IMUIR/Enabled', gyro ? 'True' : 'False')
    const prefix = target.id === 'wii-classic' ? 'Classic/' : ''
    each(target, data, (id, inputs) => {
      if (id === 'recenter') put(gyro ? 'IMUIR/Recenter' : 'IR/Recenter', expression(inputs))
      else (prefix ? CLASSIC_BUTTONS : WII_BUTTONS)[id]!.forEach((key) => both(prefix + key, inputs))
    }, (id, _, way) => {
      if (id === 'tilt') return stick('Tilt', id, way, TILT)
      if (id !== 'pointer') return stick(id === 'stick' ? 'Nunchuk/Stick' : id === 'left-stick' ? 'Classic/Left Stick' : 'Classic/Right Stick', id, way)
      const mouse: Record<string, string> = { Up: 'Cursor Y-', Down: 'Cursor Y+', Left: 'Cursor X-', Right: 'Cursor X+' }
      for (const [side, direction] of FOUR) {
        put(`IR/${side}`, gyro ? '' : data.pointer === 'mouse' ? `\`${KEYBOARD}:${mouse[side]}\`` : way ? expression([way[direction]]) : '')
        put(`IR/${side}/Range`, data.pointer === 'stick' ? String(data.speed) : '100')
      }
      put('IR/Dead Zone', data.pointer === 'stick' ? String(data.dead[id]) : '0')
      for (const [key, value] of pointerLines(ctx.aim, data.pointer === 'stick')) put(key, value)
    })
    return lines
  }
}

// ─── Lime3DS et Eden ───────────────────────────────────────
const LIME: Record<string, string> = { a: 'button_a', b: 'button_b', x: 'button_x', y: 'button_y', l: 'button_l', r: 'button_r', zl: 'button_zl', zr: 'button_zr', start: 'button_start', select: 'button_select', home: 'button_home', up: 'button_up', down: 'button_down', left: 'button_left', right: 'button_right' }
const limeProfile = (ctx: PadContext): string => String(Number(ctx.get('main', 'Controls', 'profile') ?? 0) + 1)
const lime3ds: PadWriter = {
  hints: ['SDL_JOYSTICK_RAWINPUT=1'],
  bound: (ctx) => (ctx.get('main', 'Controls', `profiles\\${limeProfile(ctx)}\\button_a`) ?? '').includes(sdl2Guid(ctx.pad)),
  lines(target, data, ctx) {
    const guid = sdl2Guid(ctx.pad), table = sdl2Raw(ctx.pad, true)
    const tail = `engine:sdl,guid:${guid},port:${indexAmong(ctx, (p) => sdl2Guid(p) === guid)}`
    const lines: PadLine[] = []
    const put = (name: string, value: string): void => { lines.push({ file: 'main', section: 'Controls', key: `profiles\\${limeProfile(ctx)}\\${name}`, value }) }
    each(target, data, (id, [input]) => {
      const raw = input ? rawOf(table, input) : null
      put(LIME[id]!, !raw ? '[empty]' : quoted(raw.kind === 'button' ? `button:${raw.n},${tail}` : raw.kind === 'hat' ? `hat:${raw.n},direction:${HAT_NAMES[raw.way]},${tail}` : `axis:${raw.n},direction:${raw.sign},threshold:${raw.full ? '0.000000' : '0.500000'},${tail}`))
    }, (id, _, way) => {
      const axes = way && stickOf(table, way)
      put(id === 'left-stick' ? 'circle_pad' : 'c_stick', axes ? quoted(`axis_x:${axes.x},axis_y:${axes.y},deadzone:${(data.dead[id]! / 100).toFixed(6)},${tail}`) : '[empty]')
    })
    return lines
  }
}

const EDEN: Record<string, string> = { a: 'a', b: 'b', x: 'x', y: 'y', l: 'l', r: 'r', zl: 'zl', zr: 'zr', plus: 'plus', minus: 'minus', l3: 'lstick', r3: 'rstick', home: 'home', capture: 'screenshot', up: 'dup', down: 'ddown', left: 'dleft', right: 'dright' }
const edenOwn = (ctx: PadContext): boolean => {
  const family = familyOf(ctx.pad)
  const on = (key: string, fallback: string): boolean => (ctx.get('main', 'Controls', key) ?? fallback) === 'true'
  return family.startsWith('joycon') ? on('enable_joycon_driver', 'true') : family === 'nintendo' && on('enable_procon_driver', 'false')
}
const eden: PadWriter = {
  hints: ['SDL_JOYSTICK_RAWINPUT=0', 'SDL_JOYSTICK_HIDAPI_XBOX=0', 'SDL_JOYSTICK_HIDAPI_COMBINE_JOY_CONS=0', 'SDL_JOYSTICK_HIDAPI_VERTICAL_JOY_CONS=1'],
  bound(ctx) { const a = ctx.get('main', 'Controls', `player_${ctx.player ?? 0}_button_a`) ?? ''; return edenOwn(ctx) ? a.includes('engine:joycon') : a.includes(withoutCrc(sdl2Guid(ctx.pad))) },
  refuse: (ctx) => (edenOwn(ctx) ? 'Eden lit cette manette avec son propre pilote, mouvements compris : choisissez-la dans Eden, Configuration, Commandes.' : null),
  lines(target, data, ctx) {
    const guid = withoutCrc(sdl2Guid(ctx.pad)), table = sdl2Raw(ctx.pad, false)
    const head = `engine:sdl,port:${indexAmong(ctx, (p) => withoutCrc(sdl2Guid(p)) === guid)},guid:${guid}`
    const lines: PadLine[] = []
    const put = (name: string, value: string): void => { lines.push({ file: 'main', section: 'Controls', key: `player_${ctx.player ?? 0}_${name}`, value }) }
    if (ctx.player) { put('connected', 'true'); put('type', '0') }
    each(target, data, (id, [input]) => {
      const raw = input ? rawOf(table, input) : null
      put(`button_${EDEN[id]}`, !raw ? '[empty]' : quoted(raw.kind === 'button' ? `${head},button:${raw.n}` : raw.kind === 'hat' ? `${head},hat:${raw.n},direction:${HAT_NAMES[raw.way]}` : `${head},axis:${raw.n},threshold:0.500000,invert:${raw.sign}`))
    }, (id, _, way) => {
      const axes = way && stickOf(table, way)
      put(id === 'left-stick' ? 'lstick' : 'rstick', axes ? quoted(`${head},axis_x:${axes.x},axis_y:${axes.y},offset_x:0.000000,offset_y:0.000000,invert_x:${axes.flipX ? '-' : '+'},invert_y:${axes.flipY ? '-' : '+'},deadzone:${(data.dead[id]! / 100).toFixed(6)}`) : '[empty]')
    })
    for (const side of ['left', 'right']) put(`motion${side}`, ctx.pad.motion ? quoted(`engine:sdl,motion:0,port:${indexAmong(ctx, (p) => withoutCrc(sdl2Guid(p)) === guid)},guid:${guid}`) : '[empty]')
    return lines
  }
}

// ─── DS et Game Boy Advance ────────────────────────────────
const capital = (id: string): string => id[0]!.toUpperCase() + id.slice(1)
const FACES = ['south', 'east', 'west', 'north', 'lb', 'rb', 'lt', 'rt', 'start', 'back']
/** Avant melonDS 1.0 : « Joy_A » en tête de melonDS.ini. Ensuite : « A » dans [Instance0.Joystick] de melonDS.toml. */
const melonAt = (ctx: PadContext): { root: string; section: string; key: (id: string) => string } => (ctx.style === 'spaced'
  ? { root: 'Instance0', section: 'Instance0.Joystick', key: capital } : { root: '', section: '', key: (id) => `Joy_${capital(id)}` })
/** Un bouton et un axe tiennent dans le même nombre. */
function melonCode(raws: (Raw | null)[]): number {
  const digital = raws.find((r) => r?.kind === 'button' || r?.kind === 'hat'), axis = raws.find((r) => r?.kind === 'axis')
  const low = digital?.kind === 'button' ? digital.n : digital?.kind === 'hat' ? 0x100 | (digital.n << 4) | { n: 1, e: 2, s: 4, w: 8 }[digital.way] : 0xffff
  const high = axis?.kind === 'axis' ? 0x10000 | ((axis.full ? 2 : axis.sign === '-' ? 1 : 0) << 20) | (axis.n << 24) : 0
  return digital || axis ? low | high : -1
}
const melonds: PadWriter = {
  hints: ['SDL_JOYSTICK_RAWINPUT=1'],
  // melonDS ne note pas le modèle de la manette : ses numéros peuvent venir d'une autre. On les compare à celle qui est branchée.
  bound(ctx) {
    const table = sdl2Raw(ctx.pad, true), at = melonAt(ctx)
    const plays = (id: string, inputs: string[]): boolean => {
      const value = Number(ctx.get('main', at.section, at.key(id)) ?? -1)
      return value !== -1 && inputs.some((input) => { const code = melonCode([rawOf(table, input)]); return code !== -1 && ((value & 0xffff) !== 0xffff && (value & 0xffff) === (code & 0xffff) || (value & 0x10000) !== 0 && (code & 0x10000) !== 0 && value >> 20 === code >> 20) })
    }
    if (ctx.pad.known) return plays('up', ['up', 'ly-']) && plays('down', ['down', 'ly+']) && plays('left', ['left', 'lx-']) && plays('right', ['right', 'lx+']) && ['a', 'b'].every((id) => plays(id, FACES))
    return ['a', 'b', 'up'].every((id) => { const value = Number(ctx.get('main', at.section, at.key(id)) ?? -1), low = value & 0xffff; return value !== -1 && (low === 0xffff || (low & 0x100 ? ((low >> 4) & 15) < ctx.pad.hats : low < ctx.pad.buttons)) })
  },
  lines(target, data, ctx) {
    const table = sdl2Raw(ctx.pad, true)
    const at = melonAt(ctx)
    const lines: PadLine[] = [{ file: 'main', section: at.root, key: 'JoystickID', value: String(indexAmong(ctx, () => true)) }]
    each(target, data, (id, inputs) => {
      lines.push({ file: 'main', section: at.section, key: at.key(id), value: String(melonCode(inputs.map((input) => rawOf(table, input)))) })
    })
    return lines
  }
}
const mgbaGuid = (ctx: PadContext): string[] => [...new Set([withoutCrc(sdl2Guid(ctx.pad)), sdl2Guid(ctx.pad)])]
const mgba: PadWriter = {
  hints: ['SDL_JOYSTICK_RAWINPUT=1'],
  bound: (ctx) => mgbaGuid(ctx).some((guid) => ctx.get('main', `gba.input-profile.${guid}`, 'keyA') !== null || ctx.get('main', 'gba.input.SDLB', 'device0') === guid),
  lines(target, data, ctx) {
    const table = sdl2Raw(ctx.pad, true)
    const values: Record<string, string> = Object.fromEntries(['A', 'B', 'L', 'R', 'Start', 'Select', 'Up', 'Down', 'Left', 'Right'].map((k) => [`key${k}`, '-1']))
    const KEYS: Record<string, number> = { a: 0, b: 1, select: 2, start: 3, right: 4, left: 5, up: 6, down: 7, r: 8, l: 9 }
    // La croix d'une manette Xbox est un « chapeau » : quatre valeurs, à −1 si elles ne servent pas.
    for (const way of ['Up', 'Right', 'Down', 'Left']) values[`hat0${way}`] = '-1'
    each(target, data, (id, inputs) => {
      for (const raw of inputs.map((input) => rawOf(table, input))) {
        if (raw?.kind === 'button') values[`key${capital(id)}`] = String(raw.n)
        if (raw?.kind === 'hat') values[`hat${raw.n}${capital(HAT_NAMES[raw.way])}`] = String(KEYS[id])
        if (raw?.kind === 'axis') { values[`axis${capital(id)}Axis`] = `${raw.sign}${raw.n}`; values[`axis${capital(id)}Value`] = raw.sign === '-' ? '-12288' : '12288' }
      }
    })
    const [guid] = mgbaGuid(ctx)
    return [...mgbaGuid(ctx).map((g) => `gba.input-profile.${g}`), 'gba.input.SDLB'].flatMap((section) => Object.entries(values).map(([key, value]) => ({ file: 'main', section, key, value })))
      .concat({ file: 'main', section: 'gba.input.SDLB', key: 'device0', value: guid! })
  }
}
const desmume: PadWriter = {
  hints: ['SDL_JOYSTICK_HIDAPI=0', 'SDL_JOYSTICK_RAWINPUT=0', 'SDL_XINPUT_ENABLED=0', 'SDL_JOYSTICK_WGI=0'],
  bound: (ctx) => Number(ctx.get('main', 'Controls', 'A') ?? 0) >= 0x8000,
  lines(target, data, ctx) {
    const table = mappedRaw(ctx.pad)
    const joystick = 0x8000 | (indexAmong(ctx, () => true) << 8)
    // Axes de DirectInput dans l'ordre de SDL : X, Y, Z, RX, RY, RZ.
    const AXES: [number, number][] = [[1, 0], [3, 2], [42, 41], [54, 53], [56, 55], [58, 57]]
    const code = (raw: Raw | null): number | null => (raw?.kind === 'button' && raw.n < 33 ? 8 + raw.n : raw?.kind === 'hat' && raw.n === 0 ? { w: 4, e: 5, n: 6, s: 7 }[raw.way] : raw?.kind === 'axis' && AXES[raw.n] ? AXES[raw.n]![raw.sign === '+' ? 0 : 1] : null)
    const lines: PadLine[] = []
    each(target, data, (id, [input]) => { const c = code(input ? rawOf(table, input) : null); lines.push({ file: 'main', section: 'Controls', key: capital(id), value: String(c === null ? 0 : joystick | c) }) })
    return lines
  }
}
const nogba: PadWriter = {
  hints: desmume.hints,
  bound: () => false,
  lines(target, data, ctx) {
    const table = mappedRaw(ctx.pad)
    const lines: PadLine[] = []
    each(target, data, (id, [input]) => {
      const raw = input ? rawOf(table, input) : null
      if (raw?.kind === 'button') lines.push({ file: 'main', section: '', key: id === 'start' || id === 'select' ? `Joypad ${capital(id)}` : `Joypad Button ${id.toUpperCase()}`, value: String(raw.n + 1) })
    })
    return lines
  }
}

// ─── PlayStation ───────────────────────────────────────────
const PS_KEYS: Record<string, string> = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', cross: 'Cross', circle: 'Circle', square: 'Square', triangle: 'Triangle', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3', start: 'Start', select: 'Select' }
const SDL_AXES: Record<string, string> = { 'lx-': '-LeftX', 'lx+': '+LeftX', 'ly-': '-LeftY', 'ly+': '+LeftY', 'rx-': '-RightX', 'rx+': '+RightX', 'ry-': '-RightY', 'ry+': '+RightY', lt: '+LeftTrigger', rt: '+RightTrigger' }
const SDL_BUTTONS = { back: 'Back', guide: 'Guide', start: 'Start', l3: 'LeftStick', r3: 'RightStick', lb: 'LeftShoulder', rb: 'RightShoulder', up: 'DPadUp', down: 'DPadDown', left: 'DPadLeft', right: 'DPadRight', misc1: 'Misc1', touchpad: 'Touchpad' }
/** PCSX2 et DuckStation : même famille, noms de boutons différents. */
const playstation = (type: string, face: Record<string, string>, rawButton: string, rawAxis: string, dead: string, inverted: [string, string]): PadWriter => ({
  hints: ['SDL_JOYSTICK_RAWINPUT=0', 'SDL_JOYSTICK_WGI=0'],
  bound: (ctx) => /^SDL-|^XInput-/.test(ctx.get('main', `Pad${playerOf(ctx)}`, 'Cross') ?? ''),
  lines(target, data, ctx) {
    const device = `SDL-${ctx.pad.player >= 0 ? ctx.pad.player : indexAmong(ctx, () => true)}`
    const name = (input: string): string => {
      const [, kind, n, way] = /^([bah])(\d+)(.?)$/.exec(input) ?? []
      return kind === 'b' ? `${rawButton}${n}` : kind === 'a' ? `${way}${rawAxis}${n}` : kind === 'h' ? `Hat${n}${({ n: 'North', e: 'East', s: 'South', w: 'West' } as Record<string, string>)[way!]}` : SDL_AXES[input] ?? face[input] ?? ''
    }
    const lines: PadLine[] = [{ file: 'main', section: 'InputSources', key: 'SDL', value: 'true' }]
    const put = (key: string, value: string): void => { lines.push({ file: 'main', section: `Pad${playerOf(ctx)}`, key, value }) }
    const bind = (key: string, input: string | undefined): void => put(key, input && name(input) ? `${device}/${name(input)}` : '')
    put('Type', type)
    each(target, data, (id, [input]) => bind(PS_KEYS[id]!, input), (id, _, way) => {
      const letter = id === 'left-stick' ? 'L' : 'R'
      const straight = data.binds[id]?.[0] ? directions(data.binds[id]![0]!) : null
      for (const [side, direction] of FOUR) bind(letter + side, (straight ?? way)?.[direction])
      put(inverted[letter === 'L' ? 0 : 1], { '': '0', x: '1', y: '2', xy: '3' }[invertOf(data, id)])
    })
    put(dead, ((data.dead['left-stick'] ?? 0) / 100).toFixed(2))
    put('LargeMotor', `${device}/LargeMotor`); put('SmallMotor', `${device}/SmallMotor`)
    return lines
  }
})
const pcsx2 = playstation('DualShock2', { ...SDL_BUTTONS, south: 'FaceSouth', east: 'FaceEast', west: 'FaceWest', north: 'FaceNorth', paddle1: 'Paddle1', paddle2: 'Paddle2', paddle3: 'Paddle3', paddle4: 'Paddle4' }, 'JoyButton', 'JoyAxis', 'Deadzone', ['InvertL', 'InvertR'])
const duckstation = playstation('AnalogController', { ...SDL_BUTTONS, south: 'A', east: 'B', west: 'X', north: 'Y', paddle1: 'RightPaddle1', paddle2: 'LeftPaddle1', paddle3: 'RightPaddle2', paddle4: 'LeftPaddle2' }, 'Button', 'Axis', 'AnalogDeadzone', ['InvertLeftStick', 'InvertRightStick'])

// ─── PPSSPP ────────────────────────────────────────────────
const PSP_PAD = { up: 19, down: 20, left: 21, right: 22, guide: 3 }
const PSP_XINPUT: Record<string, number> = { ...PSP_PAD, south: 96, east: 97, west: 99, north: 100, lb: 102, rb: 103, l3: 106, r3: 107, start: 108, back: 109 }
const PSP_SONY: Record<string, number> = { ...PSP_PAD, east: 188, south: 189, north: 190, west: 191, lb: 194, rb: 195, back: 196, start: 197, touchpad: 198, l3: 106, r3: 107 }
const PSP_SWITCH: Record<string, number> = { ...PSP_PAD, north: 188, south: 189, east: 190, west: 191, lb: 194, rb: 195, back: 196, start: 197, lt: 104, rt: 105, l3: 106, r3: 107 }
const pspAxis = (axis: number, negative: boolean): number => 4000 + axis * 2 + (negative ? 1 : 0)
/** L'axe vertical est positif vers le haut pour XInput, vers le bas pour les manettes PlayStation et Switch. */
const pspAxes = (upIsPositive: boolean): Record<string, number> => ({ 'lx-': pspAxis(0, true), 'lx+': pspAxis(0, false), 'ly-': pspAxis(1, !upIsPositive), 'ly+': pspAxis(1, upIsPositive), 'rx-': pspAxis(11, true), 'rx+': pspAxis(11, false), 'ry-': pspAxis(14, !upIsPositive), 'ry+': pspAxis(14, upIsPositive), lt: pspAxis(17, false), rt: pspAxis(18, false) })
const pspHid = (pad: PadInfo): boolean => ['playstation', 'nintendo'].includes(familyOf(pad)) && pad.type !== 4
const pspDevice = (ctx: PadContext): number => (isXInput(ctx.pad) ? 20 + indexAmong(ctx, isXInput) : 10 + indexAmong(ctx, pspHid))
const ppsspp: PadWriter = {
  hints: [],
  bound: (ctx) => (ctx.get('controls', 'ControlMapping', 'Cross') ?? '').split(',').some((m) => m.trim().startsWith(`${pspDevice(ctx)}-`)),
  refuse: (ctx) => (isXInput(ctx.pad) || pspHid(ctx.pad) ? null : 'PPSSPP ne lit directement que les manettes Xbox, PS4, PS5 et Switch Pro. Réglez celle-ci dans PPSSPP, Paramètres, Commandes.'),
  lines(target, data, ctx) {
    const device = pspDevice(ctx)
    const codes = { ...pspAxes(isXInput(ctx.pad)), ...(isXInput(ctx.pad) ? PSP_XINPUT : familyOf(ctx.pad) === 'nintendo' ? PSP_SWITCH : PSP_SONY) }
    const lines: PadLine[] = []
    const put = (key: string, inputs: string[]): void => {
      // Le clavier et les autres manettes gardent leurs touches.
      const others = (ctx.get('controls', 'ControlMapping', key) ?? '').split(',').map((m) => m.trim()).filter((m) => m && !m.startsWith(`${device}-`))
      lines.push({ file: 'controls', section: 'ControlMapping', key, value: [...others, ...inputs.flatMap((i) => (codes[i] ? [`${device}-${codes[i]}`] : []))].join(',') })
    }
    each(target, data, (id, inputs) => put(capital(id), inputs), (_, __, way) => { for (const [side, direction] of FOUR) put(`An.${side}`, way ? [way[direction]] : []) })
    return lines
  }
}

// ─── Mesen et Snes9x ───────────────────────────────────────
/** Mesen lit XInput pour les manettes Xbox et DirectInput pour les autres ; chacun a ses numéros. */
const MESEN_XINPUT: Record<string, number> = { up: 1, down: 2, left: 3, right: 4, start: 5, back: 6, l3: 7, r3: 8, lb: 9, rb: 10, south: 13, east: 14, west: 15, north: 16, lt: 17, rt: 18, 'ry-': 19, 'ry+': 20, 'rx-': 21, 'rx+': 22, 'ly-': 23, 'ly+': 24, 'lx-': 25, 'lx+': 26 }
/** Axes de DirectInput dans l'ordre de SDL : X, Y, Z, RX, RY, RZ ; numéros vers le moins puis vers le plus. */
const MESEN_AXES: [number, number][] = [[2, 3], [0, 1], [8, 9], [6, 7], [4, 5], [10, 11]]
const mesenCode = (ctx: PadContext, input: string | undefined): number => {
  if (!input) return 0
  if (isXInput(ctx.pad)) { const n = MESEN_XINPUT[input]; return n ? 0x1000 + indexAmong(ctx, isXInput) * 0x100 + n : 0 }
  const raw = rawOf(mappedRaw(ctx.pad), input), head = 0x2000 + indexAmong(ctx, (p) => !isXInput(p)) * 0x100
  return raw?.kind === 'button' ? head + 16 + raw.n : raw?.kind === 'hat' && raw.n === 0 ? head + { n: 12, s: 13, e: 14, w: 15 }[raw.way] : raw?.kind === 'axis' && MESEN_AXES[raw.n] ? head + MESEN_AXES[raw.n]![raw.sign === '-' ? 0 : 1] : 0
}
const MESEN_PORTS: Record<string, (player: number) => [string, string][]> = {
  'snes-mesen': (n) => [[`Snes.Port${n}`, 'SnesController']], nes: (n) => [[`Nes.Port${n}`, 'NesController']], sms: (n) => [[`Sms.Port${n}`, 'SmsController']], 'gba-mesen': () => [['Gba.Controller', 'GbaController'], ['Gameboy.Controller', 'GameboyController']]
}
const mesen: PadWriter = {
  hints: ['SDL_JOYSTICK_HIDAPI=0', 'SDL_JOYSTICK_RAWINPUT=0', 'SDL_JOYSTICK_WGI=0'],
  // Il propose des touches Xbox d'office ; le quatrième jeu de touches, libre, reçoit les nôtres sans rien enlever.
  bound: () => false,
  lines(target, data, ctx) {
    const lines: PadLine[] = []
    for (const [port, type] of MESEN_PORTS[target.id]!(playerOf(ctx))) {
      if (ctx.get('main', port, 'Type') === '"None"') lines.push({ file: 'main', section: port, key: 'Type', value: quoted(type) })
      each(target, data, (id, [input]) => lines.push({ file: 'main', section: `${port}.Mapping4`, key: capital(id), value: String(mesenCode(ctx, input)) }))
    }
    return lines
  }
}
/** Axes de Windows (winmm) dans l'ordre de SDL : X, Y, Z, U, V, R ; noms vers le moins puis vers le plus. */
const SNES9X_AXES: [string, string][] = [['Left', 'Right'], ['Up', 'Down'], ['Z Up', 'Z Down'], ['U Up', 'U Down'], ['V Up', 'V Down'], ['R Up', 'R Down']]
const snes9x: PadWriter = {
  hints: desmume.hints,
  refuse: (ctx) => (ctx.pad.winmm === -1 ? 'Snes9x ne voit pas cette manette : il ne lit que celles de l’ancienne interface de Windows.' : null),
  bound: (ctx) => /^\(J/.test(ctx.get('main', 'Controls\\Win', `Joypad${playerOf(ctx)}:B`) ?? ''),
  lines(target, data, ctx) {
    const table = mappedRaw(ctx.pad), head = `(J${(ctx.pad.winmm ?? 0).toString(16)})`
    const lines: PadLine[] = []
    const put = (key: string, value: string): void => { lines.push({ file: 'main', section: 'Controls\\Win', key: `Joypad${playerOf(ctx)}:${key}`, value }) }
    put('Enabled', 'TRUE')
    let hat = true
    each(target, data, (id, [input]) => {
      const raw = input ? rawOf(table, input) : null
      if (HAT_WAYS[id]) hat &&= raw?.kind === 'hat' && raw.n === 0 && raw.way === HAT_WAYS[id]
      put(capital(id), raw?.kind === 'button' ? `${head}Button ${raw.n}` : raw?.kind === 'hat' && raw.n === 0 ? `${head}POV ${capital(HAT_NAMES[raw.way])}` : raw?.kind === 'axis' && SNES9X_AXES[raw.n] ? head + SNES9X_AXES[raw.n]![raw.sign === '-' ? 0 : 1] : 'Unassigned')
    })
    // La croix d'une manette ne donne qu'une direction à la fois : les diagonales ont leur propre commande.
    for (const [key, name] of [['Left+Up', 'Up Left'], ['Right+Up', 'Up Right'], ['Right+Down', 'Dn Right'], ['Left+Down', 'Dn Left']]) put(key!, hat ? `${head}POV ${name}` : 'Unassigned')
    return lines
  }
}
const HAT_WAYS: Record<string, string> = { up: 'n', right: 'e', down: 's', left: 'w' }

export const PAD_WRITERS: Record<string, PadWriter> = { azahar: lime3ds, citra: lime3ds, mesen, snes9x, dolphin, lime3ds, eden, melonds, mgba, desmume, nogba, pcsx2, duckstation, ppsspp }
export const writePad = (targetId: string, data: PadData, ctx: PadContext): PadLine[] => { const target = targetById(targetId)!; return PAD_WRITERS[target.driver]!.lines(target, data, ctx) }

// ─── Vibration ─────────────────────────────────────────────
/** Où chaque émulateur range ses moteurs, pour tous les joueurs. Les absents n'ont pas de réglage de vibration. */
const MOTORS: Record<string, { file: string; section: string; key: string; off: string }[]> = {
  dolphin: [1, 2, 3, 4].flatMap((n) => [{ file: 'pad', section: `GCPad${n}`, key: 'Rumble/Motor', off: '' }, { file: 'wiimote', section: `Wiimote${n}`, key: 'Rumble/Motor', off: '' }]),
  eden: [{ file: 'main', section: 'Controls', key: 'vibration_enabled', off: 'false' }]
}
MOTORS.pcsx2 = MOTORS.duckstation = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => ['LargeMotor', 'SmallMotor'].map((key) => ({ file: 'main', section: `Pad${n}`, key, off: '' })))

/** Coupe la vibration : les moteurs prévus par le profil, et ceux déjà réglés dans l'émulateur. */
export function silence(driver: string | null, lines: PadLine[], get: PadContext['get']): PadLine[] {
  const motors = MOTORS[driver ?? ''] ?? []
  const kept = lines.filter((l) => !motors.some((m) => m.file === l.file && m.section === l.section && m.key === l.key))
  return [...kept, ...motors.filter((m) => m.off || get(m.file, m.section, m.key)).map(({ off, ...at }) => ({ ...at, value: off, wins: true }))]
}
