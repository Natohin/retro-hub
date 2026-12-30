/**
 * Manettes : ce qu'une manette physique sait faire, ce qu'attend chaque manette émulée, et comment relier les deux.
 * Une entrée physique est nommée par sa position, comme dans SDL : « south » est la croix d'une PlayStation, le A d'une Xbox et le B d'une Switch.
 * Pour gérer un émulateur de plus : une entrée dans PAD_TARGETS et un traducteur dans src/main/core/pad-writers.ts.
 */

export type PadFamily = 'xbox' | 'playstation' | 'nintendo' | 'joycon-left' | 'joycon-right' | 'joycon-pair' | 'generic'
export const FAMILY_NAMES: Record<PadFamily, string> = {
  xbox: 'Manette Xbox', playstation: 'Manette PlayStation', nintendo: 'Manette Switch', 'joycon-left': 'Joy-Con gauche', 'joycon-right': 'Joy-Con droit', 'joycon-pair': 'Paire de Joy-Con', generic: 'Manette générique'
}

/** Manette telle que la décrit le lecteur (src/native/manettes.cs). */
export interface PadInfo {
  id: number
  name: string
  guid: string
  vid: number
  pid: number
  type: number
  /** SDL connaît la place de ses boutons. Sinon, seuls des numéros bruts sont disponibles. */
  known: boolean
  mapping: string
  player: number
  wireless: boolean
  /** -1 : inconnue. */
  battery: number
  motion: boolean
  axes: number
  buttons: number
  hats: number
  /** Numéro dans l'ancienne interface de Windows (Snes9x) ; -1 : absente. */
  winmm?: number
}
export interface PadState { id: number; b: number; a: number[]; rb: number[]; ra: number[]; rh: number[] }

const hex = (n: number): string => n.toString(16).padStart(4, '0')
/** Modèle de manette : deux manettes identiques partagent leurs profils. */
export const padKey = (pad: Pick<PadInfo, 'vid' | 'pid' | 'guid'>): string => (pad.vid ? `${hex(pad.vid)}:${hex(pad.pid)}` : pad.guid.slice(8))
export function familyOf(pad: Pick<PadInfo, 'type' | 'known' | 'vid'>): PadFamily {
  if (!pad.known) return 'generic'
  return ({ 2: 'xbox', 3: 'xbox', 4: 'playstation', 5: 'playstation', 6: 'playstation', 7: 'nintendo', 8: 'joycon-left', 9: 'joycon-right', 10: 'joycon-pair' } as Record<number, PadFamily>)[pad.type] ?? 'generic'
}
export const isNintendo = (family: PadFamily): boolean => family === 'nintendo' || family.startsWith('joycon')

// ─── Entrées physiques ─────────────────────────────────────
export const BUTTONS = ['south', 'east', 'west', 'north', 'back', 'guide', 'start', 'l3', 'r3', 'lb', 'rb', 'up', 'down', 'left', 'right', 'misc1', 'paddle1', 'paddle2', 'paddle3', 'paddle4', 'touchpad'] as const
export const HALF_AXES = ['lx-', 'lx+', 'ly-', 'ly+', 'rx-', 'rx+', 'ry-', 'ry+', 'lt', 'rt'] as const
const NAMED = new Set<string>([...BUTTONS, ...HALF_AXES])
/** Numéros bruts des manettes que SDL ne connaît pas : b3, a1+, h0n. */
const RAW = /^(?:b\d{1,3}|a\d{1,2}[+-]|h\d[nesw])$/
const RAW_STICK = /^p(\d{1,2})\.(\d{1,2})$/
export const isInput = (value: unknown): value is string => typeof value === 'string' && (NAMED.has(value) || RAW.test(value))
export const isStick = (value: unknown): value is string => typeof value === 'string' && (value === 'ls' || value === 'rs' || value === 'dpad' || RAW_STICK.test(value))

export interface Directions { up: string; down: string; left: string; right: string }
export type Invert = '' | 'x' | 'y' | 'xy'
/** Les quatre directions d'un joystick. Pour SDL, l'axe vertical est négatif vers le haut. */
export function directions(stick: string, invert: Invert = ''): Directions {
  const raw = RAW_STICK.exec(stick)
  const d: Directions = stick === 'dpad' ? { up: 'up', down: 'down', left: 'left', right: 'right' }
    : raw ? { up: `a${raw[2]}-`, down: `a${raw[2]}+`, left: `a${raw[1]}-`, right: `a${raw[1]}+` }
      : { up: `${stick[0]}y-`, down: `${stick[0]}y+`, left: `${stick[0]}x-`, right: `${stick[0]}x+` }
  return { up: invert.includes('y') ? d.down : d.up, down: invert.includes('y') ? d.up : d.down, left: invert.includes('x') ? d.right : d.left, right: invert.includes('x') ? d.left : d.right }
}

const COMMON: Record<string, string> = {
  up: 'Croix haut', down: 'Croix bas', left: 'Croix gauche', right: 'Croix droite', 'lx-': 'Stick gauche ←', 'lx+': 'Stick gauche →', 'ly-': 'Stick gauche ↑', 'ly+': 'Stick gauche ↓', 'rx-': 'Stick droit ←', 'rx+': 'Stick droit →', 'ry-': 'Stick droit ↑', 'ry+': 'Stick droit ↓',
  l3: 'Clic stick gauche', r3: 'Clic stick droit', paddle1: 'Palette 1', paddle2: 'Palette 2', paddle3: 'Palette 3', paddle4: 'Palette 4', touchpad: 'Pavé tactile', misc1: 'Bouton de partage',
  ls: 'Stick gauche', rs: 'Stick droit', dpad: 'Croix directionnelle'
}
const LABELS: Record<'xbox' | 'playstation' | 'nintendo' | 'generic', Record<string, string>> = {
  xbox: { south: 'A', east: 'B', west: 'X', north: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', back: 'Affichage', start: 'Menu', guide: 'Xbox' },
  playstation: { south: 'Croix', east: 'Rond', west: 'Carré', north: 'Triangle', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', l3: 'L3', r3: 'R3', back: 'Share / Create', start: 'Options', guide: 'PS', misc1: 'Micro' },
  nintendo: { south: 'B', east: 'A', west: 'Y', north: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', back: '−', start: '+', guide: 'Home', misc1: 'Capture' },
  generic: { south: 'Bouton du bas', east: 'Bouton de droite', west: 'Bouton de gauche', north: 'Bouton du haut', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', back: 'Select', start: 'Start', guide: 'Bouton central' }
}
export function inputLabel(family: PadFamily, input: string): string {
  const own = LABELS[isNintendo(family) ? 'nintendo' : (family as 'xbox' | 'playstation' | 'generic')]
  if (own[input] ?? COMMON[input]) return (own[input] ?? COMMON[input])!
  const stick = RAW_STICK.exec(input)
  if (stick) return `Axes ${Number(stick[1]) + 1} et ${Number(stick[2]) + 1}`
  const [, kind, n, way = ''] = /^([bah])(\d+)(.?)$/.exec(input) ?? []
  return kind === 'b' ? `Bouton ${Number(n) + 1}` : kind === 'a' ? `Axe ${Number(n) + 1} ${way === '-' ? '−' : '+'}` : kind === 'h' ? `Croix ${({ n: '↑', e: '→', s: '↓', w: '←' } as Record<string, string>)[way]}` : input
}

/** Force d'une entrée, de 0 à 1, d'après l'état envoyé par le lecteur. */
export function strength(state: PadState, input: string): number {
  const button = (BUTTONS as readonly string[]).indexOf(input)
  if (button >= 0) return (state.b >>> button) & 1
  const axis = ['lx', 'ly', 'rx', 'ry', 'lt', 'rt'].indexOf(input.slice(0, 2))
  const half = (value: number, sign: string): number => Math.min(1, Math.max(0, (sign === '-' ? -value : value) / 32767))
  if (axis >= 0) return half(state.a[axis] ?? 0, input.slice(2))
  const [, kind, n, way = ''] = /^([bah])(\d+)(.?)$/.exec(input) ?? []
  if (kind === 'b') return state.rb.includes(Number(n)) ? 1 : 0
  if (kind === 'a') return half(state.ra[Number(n)] ?? 0, way)
  if (kind === 'h') return (state.rh[Number(n)] ?? 0) & ({ n: 1, e: 2, s: 4, w: 8 } as Record<string, number>)[way]! ? 1 : 0
  return 0
}
/** Entrées actives, à comparer à celles du repos : un axe de gâchette inconnu repose parfois à fond d'un côté. */
export function pressed(state: PadState, known: boolean): string[] {
  const named = known ? [...BUTTONS, ...HALF_AXES] : [...state.rb.map((b) => `b${b}`), ...state.ra.flatMap((_, i) => [`a${i}+`, `a${i}-`]), ...state.rh.flatMap((_, i) => ['n', 'e', 's', 'w'].map((d) => `h${i}${d}`))]
  return named.filter((input) => strength(state, input) > 0.6)
}

// ─── Manettes émulées ──────────────────────────────────────
export interface PadControl { id: string; label: string; group: string; kind: 'button' | 'stick'; /** Joué par RETRO HUB lui-même : l'émulateur n'a pas cette commande. */ own?: true }
export interface PadTarget {
  id: string
  /** Pilote de réglages (tuning-drivers.ts). */
  driver: string
  name: string
  platforms: string[]
  /** Manettes émulées qui se partagent leurs profils, d'un émulateur à l'autre ; par défaut, elle seule. */
  shape?: string
  /** Joueurs que RETRO HUB sait régler. */
  players?: number
  controls: PadControl[]
  /** Correspondance proposée ; « nintendo » pour les manettes dont A est à droite. */
  defaults: Record<string, string>
  nintendo?: Record<string, string>
  /** Zones mortes réglables : une par joystick, une seule pour les deux, ou aucune. */
  dead: 'each' | 'one' | null
  /** Zone morte d'origine, en pour cent. */
  deadDefault: number
  invert: boolean
  /** Un joystick émulé peut suivre la croix ou n'accepte que de vrais joysticks. */
  stickFromPad: boolean
  /** Nombre de boutons physiques admis par commande. */
  most: number
  /** Pointeur de la Wii. */
  pointer?: true
  note?: string
}
export type PointerSource = 'stick' | 'mouse' | 'gyro'
export interface PadData {
  binds: Record<string, string[]>
  /** Par joystick émulé, en pour cent. */
  dead: Record<string, number>
  invert: Record<string, Invert>
  pointer: PointerSource
  /** Vitesse du pointeur au joystick, en pour cent. */
  speed: number
}
export interface PadProfile { id: number; target: string; family: PadFamily; name: string; data: PadData }

/** « id:Libellé » séparés par des virgules. */
const buttons = (group: string, text: string): PadControl[] => text.split(',').map((item) => { const cut = item.indexOf(':'); return { id: item.slice(0, cut), label: item.slice(cut + 1), group, kind: 'button' } })
const sticks = (text: string): PadControl[] => buttons('Joysticks', text).map((c) => ({ ...c, kind: 'stick' }))
const CROSS = buttons('Croix', 'up:Haut,down:Bas,left:Gauche,right:Droite')
const cross = 'up=up;down=down;left=left;right=right'
const crossOrStick = 'up=up ly-;down=down ly+;left=left lx-;right=right lx+'
const map = (text: string): Record<string, string> => Object.fromEntries(text.split(';').filter(Boolean).map((pair) => { const cut = pair.indexOf('='); return [pair.slice(0, cut), pair.slice(cut + 1)] }))

/** Sur DS, 3DS, GBA et Switch, A est à droite et B en bas : même place sur toutes les manettes. */
const TOUCH: PadControl[] = [{ id: 'stylus', label: 'Déplacer le stylet', group: 'Écran tactile', kind: 'stick', own: true }, { id: 'touch', label: 'Toucher l’écran', group: 'Écran tactile', kind: 'button', own: true }]
const DS = [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,l:L,r:R,start:Start,select:Select'), ...CROSS, ...TOUCH]
const dsMap = map(`a=east;b=south;x=north;y=west;l=lb;r=rb;start=start;select=back;${crossOrStick};stylus=rs;touch=rt r3`)
const PLAYSTATION = [...buttons('Boutons', 'cross:Croix,circle:Rond,square:Carré,triangle:Triangle,l1:L1,r1:R1,l2:L2,r2:R2,l3:L3,r3:R3,start:Start,select:Select'), ...CROSS, ...sticks('left-stick:Joystick gauche,right-stick:Joystick droit')]
const psMap = map(`cross=south;circle=east;square=west;triangle=north;l1=lb;r1=rb;l2=lt;r2=rt;l3=l3;r3=r3;start=start;select=back;${cross};left-stick=ls;right-stick=rs`)
const N3DS = [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,l:L,r:R,zl:ZL,zr:ZR,start:Start,select:Select,home:Home'), ...CROSS, ...sticks('left-stick:Pad circulaire,right-stick:Joystick C'), ...TOUCH]
const n3dsMap = map(`a=east;b=south;x=north;y=west;l=lb;r=rb;zl=lt;zr=rt;start=start;select=back;home=guide;${cross};left-stick=ls;right-stick=rs`)
const base = { dead: null, deadDefault: 10, invert: false, stickFromPad: false, most: 1 } as const
const dolphin = { driver: 'dolphin', dead: 'each', deadDefault: 8, invert: true, stickFromPad: true, most: 3, players: 4 } as const

export const PAD_TARGETS: PadTarget[] = [
  {
    ...dolphin, id: 'wii-nunchuk', name: 'Wiimote et Nunchuk', platforms: ['wii'], pointer: true,
    controls: [
      ...buttons('Wiimote', 'a:A,b:B (gâchette),1:1,2:2,minus:−,plus:+,home:Home,shake:Secouer la Wiimote,recenter:Recentrer le pointeur'), ...buttons('Croix', 'up:Haut,down:Bas,left:Gauche,right:Droite'),
      ...buttons('Nunchuk', 'c:C,z:Z,shake-nunchuk:Secouer le Nunchuk'), ...sticks('stick:Joystick du Nunchuk,pointer:Pointeur')
    ],
    defaults: map(`a=south;b=rt east;1=west;2=north;minus=back;plus=start;home=guide;shake=rb;recenter=r3;c=lb;z=lt;shake-nunchuk=l3;${cross};stick=ls;pointer=rs`), nintendo: map('a=east;b=rt south')
  },
  {
    ...dolphin, id: 'wii-side', name: 'Wiimote à l’horizontale', platforms: ['wii'],
    controls: [...buttons('Wiimote', '1:1,2:2,a:A,b:B (gâchette),minus:−,plus:+,home:Home,shake:Secouer la Wiimote'), ...CROSS, ...sticks('tilt:Incliner (volant)')],
    defaults: map(`1=west;2=south;a=east;b=north rt;minus=back;plus=start;home=guide;shake=rb;${cross};tilt=ls`),
    note: 'Pour les jeux qui se jouent avec la Wiimote tenue comme une manette NES ou comme un volant.'
  },
  {
    ...dolphin, id: 'wii-classic', name: 'Manette classique', platforms: ['wii'],
    controls: [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,l:L,r:R,zl:ZL,zr:ZR,minus:−,plus:+,home:Home'), ...CROSS, ...sticks('left-stick:Joystick gauche,right-stick:Joystick droit')],
    defaults: map(`a=east;b=south;x=north;y=west;l=lt;r=rt;zl=lb;zr=rb;minus=back;plus=start;home=guide;${cross};left-stick=ls;right-stick=rs`),
    note: 'Le jeu doit accepter la manette classique : tous les jeux Wii ne la gèrent pas.'
  },
  {
    ...dolphin, id: 'gamecube', name: 'Manette GameCube', platforms: ['gamecube', 'wii'],
    controls: [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,z:Z,l:L,r:R,start:Start'), ...CROSS, ...sticks('left-stick:Joystick,right-stick:Joystick C')],
    defaults: map(`a=south;b=west;x=east;y=north;z=rb;l=lt;r=rt;start=start;${cross};left-stick=ls;right-stick=rs`), nintendo: map('a=east;b=south;x=north;y=west')
  },
  {
    ...base, id: 'switch', driver: 'eden', name: 'Manette Switch Pro', platforms: ['switch'], dead: 'each', deadDefault: 15, invert: true, players: 4,
    controls: [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,l:L,r:R,zl:ZL,zr:ZR,plus:+,minus:−,l3:Clic joystick gauche,r3:Clic joystick droit,home:Home,capture:Capture'), ...CROSS, ...sticks('left-stick:Joystick gauche,right-stick:Joystick droit')],
    defaults: map(`a=east;b=south;x=north;y=west;l=lb;r=rb;zl=lt;zr=rt;plus=start;minus=back;l3=l3;r3=r3;home=guide;capture=misc1;${cross};left-stick=ls;right-stick=rs`)
  },
  {
    ...base, id: '3ds', shape: '3ds', driver: 'lime3ds', name: 'Commandes 3DS', platforms: ['3ds'], dead: 'each',
    controls: N3DS, defaults: n3dsMap,
    note: 'Lime3DS ne sait pas inverser un axe de joystick.'
  },
  ...(['azahar', 'citra'] as const).map((driver): PadTarget => ({
    ...base, id: `3ds-${driver}`, shape: '3ds', driver, name: 'Commandes 3DS', platforms: ['3ds'], dead: 'each', controls: N3DS, defaults: n3dsMap, note: 'Cet émulateur ne sait pas inverser un axe de joystick.'
  })),
  ...(['mesen', 'snes9x'] as const).map((driver): PadTarget => ({
    ...base, id: `snes-${driver}`, shape: 'snes', driver, name: 'Manette Super Nintendo', platforms: ['snes'], players: 2, controls: [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,l:L,r:R,start:Start,select:Select'), ...CROSS],
    defaults: map(`a=east;b=south;x=north;y=west;l=lb;r=rb;start=start;select=back;${cross}`), note: driver === 'mesen' ? 'Mesen garde aussi ses propres touches : le profil s’ajoute à elles.' : 'Snes9x n’accepte qu’un bouton par commande.'
  })),
  {
    ...base, id: 'nes', driver: 'mesen', name: 'Manette NES', platforms: ['nes'], players: 2, controls: [...buttons('Boutons', 'a:A,b:B,start:Start,select:Select'), ...CROSS], defaults: map(`a=east;b=south;start=start;select=back;${cross}`)
  },
  {
    ...base, id: 'gba-mesen', shape: 'gba', driver: 'mesen', name: 'Commandes Game Boy', platforms: ['gba', 'gb', 'gbc'],
    controls: [...buttons('Boutons', 'a:A,b:B,l:L,r:R,start:Start,select:Select'), ...CROSS], defaults: map(`a=east;b=south;l=lb;r=rb;start=start;select=back;${cross}`)
  },
  {
    ...base, id: 'sms', driver: 'mesen', name: 'Manette Master System', platforms: ['mastersystem'], players: 2, controls: [...buttons('Boutons', 'b:1,a:2,start:Pause'), ...CROSS], defaults: map(`b=south;a=east;start=start;${cross}`)
  },
  { ...base, id: 'ds-melon', shape: 'ds', driver: 'melonds', name: 'Commandes DS', platforms: ['nds'], controls: DS, defaults: dsMap, most: 2, note: 'melonDS accepte un bouton et un axe par commande.' },
  { ...base, id: 'ds-desmume', shape: 'ds', driver: 'desmume', name: 'Commandes DS', platforms: ['nds'], controls: DS, defaults: { ...dsMap, ...map(cross) }, note: 'DeSmuME n’accepte qu’un bouton par commande.' },
  {
    ...base, id: 'gba', shape: 'gba', driver: 'mgba', name: 'Commandes Game Boy', platforms: ['gba', 'gb', 'gbc'], most: 3,
    controls: [...buttons('Boutons', 'a:A,b:B,l:L,r:R,start:Start,select:Select'), ...CROSS], defaults: map(`a=east;b=south;l=lb;r=rb;start=start;select=back;${crossOrStick}`)
  },
  {
    ...base, id: 'nogba', shape: 'ds', driver: 'nogba', name: 'Boutons de No$GBA', platforms: ['gba', 'nds'], controls: [...buttons('Boutons', 'a:A,b:B,x:X,y:Y,l:L,r:R,start:Start,select:Select'), ...TOUCH],
    defaults: map('a=east;b=south;x=north;y=west;l=lb;r=rb;start=start;select=back;stylus=rs;touch=rt r3'), note: 'No$GBA lit la croix et le joystick lui-même : seuls ses boutons se changent.'
  },
  { ...base, id: 'ps1', driver: 'duckstation', name: 'DualShock (PlayStation)', platforms: ['ps1'], players: 2, dead: 'one', deadDefault: 0, invert: true, stickFromPad: true, controls: PLAYSTATION, defaults: psMap },
  { ...base, id: 'ps2', driver: 'pcsx2', name: 'DualShock 2 (PlayStation 2)', platforms: ['ps2'], players: 2, dead: 'one', deadDefault: 0, invert: true, stickFromPad: true, controls: PLAYSTATION, defaults: psMap },
  {
    ...base, id: 'psp', driver: 'ppsspp', name: 'Commandes PSP', platforms: ['psp'], invert: true, stickFromPad: true, most: 3,
    controls: [...buttons('Boutons', 'cross:Croix,circle:Rond,square:Carré,triangle:Triangle,l:L,r:R,start:Start,select:Select,home:Home'), ...CROSS, ...sticks('left-stick:Joystick')],
    defaults: map(`cross=south;circle=east;square=west;triangle=north;l=lb;r=rb;start=start;select=back;home=;${cross};left-stick=ls`), note: 'La zone morte se règle dans PPSSPP.'
  }
]
export const targetById = (id: string): PadTarget | undefined => PAD_TARGETS.find((t) => t.id === id)
export const targetsOf = (driver: string | null, platform?: string | null): PadTarget[] => PAD_TARGETS.filter((t) => t.driver === driver && (!platform || t.platforms.includes(platform)))

export const shapeOf = (target: PadTarget): string => target.shape ?? target.id
/** Un profil sert à toutes les manettes émulées de même forme. */
export const fitsTarget = (profile: Pick<PadProfile, 'target'>, target: PadTarget): boolean => { const own = targetById(profile.target); return !!own && shapeOf(own) === shapeOf(target) }
/** Commandes que l'émulateur connaît, sans celles que joue RETRO HUB. */
const mostOf = (target: PadTarget, c: PadControl): number => (c.kind === 'stick' ? 1 : c.own ? 2 : target.most)
export const mostFor = mostOf

/** Place réelle des boutons d'un modèle, indiquée par l'utilisateur : le niveau le plus général, valable sur toutes les consoles. */
export interface PadLayout { binds: Record<string, string>; sticks: Partial<Record<'ls' | 'rs', string>>; invert: Partial<Record<'ls' | 'rs', Invert>> }
const LAYOUT_KEYS: readonly string[] = ['south', 'east', 'west', 'north', 'lb', 'rb', 'lt', 'rt', 'l3', 'r3', 'back', 'start', 'guide', 'up', 'down', 'left', 'right']
export function cleanLayout(raw: unknown): PadLayout {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Partial<PadLayout>, part = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {})
  const pick = <T,>(value: unknown, keys: readonly string[], ok: (v: unknown) => boolean): Record<string, T> => Object.fromEntries(keys.filter((k) => ok(part(value)[k])).map((k) => [k, part(value)[k] as T]))
  return { binds: pick(from.binds, LAYOUT_KEYS, isInput), sticks: pick(from.sticks, ['ls', 'rs'], isStick), invert: pick(from.invert, ['ls', 'rs'], (v) => v === 'x' || v === 'y' || v === 'xy') }
}
/** Correspondance proposée, en suivant la place des boutons indiquée pour ce modèle. */
export function padDefaults(target: PadTarget, family: PadFamily, known: boolean, layout: PadLayout | null = null): PadData {
  if (!layout) return defaultData(target, family, known)
  const data = defaultData(target, family)
  const stick = (id: 'ls' | 'rs'): string | undefined => layout.sticks[id] ?? (known ? id : undefined)
  const place = (input: string): string | undefined => {
    const [, side, axis, sign] = /^([lr])([xy])([+-])$/.exec(input) ?? []
    if (!side) return layout.binds[input] ?? (known ? input : undefined)
    const id = side === 'l' ? 'ls' as const : 'rs' as const, from = stick(id)
    return from && directions(from, layout.invert[id])[axis === 'x' ? (sign === '-' ? 'left' : 'right') : sign === '-' ? 'up' : 'down']
  }
  const invert: Record<string, Invert> = {}
  const binds = Object.fromEntries(target.controls.map((c) => [c.id, data.binds[c.id]!.flatMap((input) => {
    if (c.kind === 'button') return place(input) ?? []
    if (input !== 'ls' && input !== 'rs') return known ? input : []
    if ((target.invert || c.own) && layout.invert[input]) invert[c.id] = layout.invert[input]!
    return stick(input) ?? []
  })]))
  return { ...data, binds, invert }
}

const POINTERS: PointerSource[] = ['stick', 'mouse', 'gyro']
/** Correspondance proposée pour un genre de manette. Une manette inconnue de SDL n'en a pas : ses boutons n'ont pas de place connue. */
export function defaultData(target: PadTarget, family: PadFamily, known = true): PadData {
  const source = { ...target.defaults, ...(isNintendo(family) && target.nintendo) }
  return {
    binds: Object.fromEntries(target.controls.map((c) => [c.id, known ? (source[c.id] ?? '').split(' ').filter(Boolean).slice(0, mostOf(target, c)) : []])),
    dead: Object.fromEntries(target.controls.filter((c) => c.kind === 'stick').map((c) => [c.id, target.deadDefault])), invert: {}, pointer: 'stick', speed: 100
  }
}
/** Ne garde que ce que la manette émulée prévoit : sert aussi aux profils importés. */
export function cleanData(target: PadTarget, raw: unknown): PadData {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof PadData, unknown>>
  const part = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value as Record<string, unknown> : {})
  const number = (value: unknown, min: number, max: number, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : fallback)
  const stick = target.controls.filter((c) => c.kind === 'stick')
  return {
    binds: Object.fromEntries(target.controls.map((c) => {
      // Un profil d'avant l'écran tactile au joystick reçoit la proposition.
      const list = part(from.binds)[c.id] ?? (c.own ? (target.defaults[c.id] ?? '').split(' ') : [])
      const fits = c.kind === 'button' ? isInput : (value: unknown): value is string => isStick(value) && (value !== 'dpad' || target.stickFromPad)
      return [c.id, [...new Set((Array.isArray(list) ? list : []).filter(fits))].slice(0, mostOf(target, c))]
    })),
    dead: Object.fromEntries(stick.map((c) => [c.id, target.dead ? number(part(from.dead)[c.id], 0, 50, target.deadDefault) : target.deadDefault])),
    invert: Object.fromEntries(stick.filter((c) => target.invert || c.own).flatMap((c) => { const v = part(from.invert)[c.id]; return v === 'x' || v === 'y' || v === 'xy' ? [[c.id, v]] : [] })),
    pointer: target.pointer && POINTERS.includes(from.pointer as PointerSource) ? from.pointer as PointerSource : 'stick', speed: number(from.speed, 20, 300, 100)
  }
}

// ─── Ce que voit l'interface ───────────────────────────────
/** « auto » : réglage de l'émulateur s'il connaît déjà la manette, sinon correspondance proposée. */
export type PadChoice = 'auto' | 'emulator' | number
export interface PadPrefs {
  /** Laisse les jeux faire vibrer la manette. */
  rumble: boolean
  /** Fige le jeu quand la manette se débranche. */
  pauseOnLoss: boolean
  /** Modèle à prendre quand plusieurs manettes sont branchées ; vide : la première. */
  preferred: string
  /** Modèles des joueurs 2, 3 et 4 ; vide : la manette suivante, « - » : personne. */
  others: string[]
  /** Aligne le pointeur de la Wii sur la souris. */
  pointerSync: boolean
  /** Cache la flèche de Windows dans Dolphin. */
  hideCursor: boolean
}
export const DEFAULT_PAD_PREFS: PadPrefs = { rumble: true, pauseOnLoss: true, preferred: '', others: ['', '', ''], pointerSync: true, hideCursor: false }
export const cleanPadPrefs = (raw: Partial<PadPrefs> | undefined): PadPrefs => ({
  rumble: raw?.rumble !== false, pauseOnLoss: raw?.pauseOnLoss !== false, preferred: typeof raw?.preferred === 'string' ? raw.preferred.slice(0, 40) : '', others: [0, 1, 2].map((i) => { const v: unknown = Array.isArray(raw?.others) ? raw.others[i] : ''; return typeof v === 'string' ? v.slice(0, 40) : '' }), pointerSync: raw?.pointerSync !== false, hideCursor: raw?.hideCursor === true
})
/** Ce qui s'est passé au dernier lancement avec cette manette et cet émulateur. */
export interface PadCheck {
  emulatorId: number
  pad: string
  at: number
  game: string
  /** written : réglages écrits puis relus ; kept : ceux de l'émulateur, gardés. */
  state: 'written' | 'kept' | 'failed' | 'busy' | 'blocked' | 'unset'
  lines: number
  problem: string
  /** Réponse du joueur : seul lui sait si le jeu a réagi. Elle s'efface dès que les réglages changent. */
  answer: 'yes' | 'no' | null
  print: string
}
/** Où en est une manette avec un émulateur, avant même de lancer un jeu. */
export interface PadStatus { emulatorId: number; name: string; using: GamePad['using']; profileName: string; note: string; check: PadCheck | null }
export interface SeenPad { key: string; name: string; family: PadFamily; known: boolean }
export interface PadsView {
  /** Pourquoi les manettes ne peuvent pas être lues ; null si tout va bien. */
  problem: string | null
  /** « self » : l'émulateur reconnaît lui-même les manettes courantes. */
  emulators: { id: number; name: string; driver: string | null; self: boolean; targets: string[]; platforms: string[] }[]
  profiles: PadProfile[]
  /** Place des boutons indiquée pour un modèle. */
  layouts: Record<string, PadLayout>
  /** « manette émulée|modèle » → choix pour cet émulateur ; « console:forme|modèle » → choix pour toute la console. */
  choices: Record<string, PadChoice>
  seen: SeenPad[]
  prefs: PadPrefs
}
/** Envoyé pendant que l'onglet Manettes est ouvert. */
export type PadNews = { pads: PadInfo[] } | { state: PadState } | { problem: string }
export const choiceKey = (target: string, key: string): string => `${target}|${key}`
export const consoleScope = (target: PadTarget): string => `console:${shapeOf(target)}`

/** Ce qui servira au prochain lancement d'un jeu. */
export interface GamePad {
  /** Manettes émulées possibles pour ce jeu. */
  targets: string[]
  target: string | null
  /** Manette branchée retenue ; null sans manette. */
  pad: SeenPad | null
  /** Choix propre au jeu ; null : celui de la manette. */
  choice: PadChoice | null
  using: 'profile' | 'default' | 'emulator' | 'unset' | 'blocked' | 'none'
  profileName: string
  profiles: { id: number; name: string }[]
  /** Manettes des autres joueurs. */
  others: { player: number; name: string; using: GamePad['using'] }[]
  /** Pointeur Wii calé pour ce jeu. */
  pointer: boolean
  calibrated: boolean
  note: string
}
