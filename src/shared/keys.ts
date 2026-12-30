/** Codes de touches des émulateurs. Chacun a les siens : Qt, Windows ou DirectInput. */
export type KeyStyle = 'qt' | 'qt-param' | 'windows' | 'dinput'
export interface PressedKey { key: string; code: string; keyCode: number }

const QT: Record<string, number> = {
  Escape: 16777216, Tab: 16777217, Backspace: 16777219, Enter: 16777220, NumpadEnter: 16777221, Insert: 16777222, Delete: 16777223, Pause: 16777224, Home: 16777232, End: 16777233,
  ArrowLeft: 16777234, ArrowUp: 16777235, ArrowRight: 16777236, ArrowDown: 16777237, PageUp: 16777238, PageDown: 16777239, Shift: 16777248, Control: 16777249, Alt: 16777251, CapsLock: 16777252
}
const DINPUT: Record<string, string> = {
  Enter: 'RETURN', Escape: 'ESCAPE', Tab: 'TAB', Backspace: 'BACK', Space: 'SPACE', ArrowLeft: 'LEFT', ArrowUp: 'UP', ArrowRight: 'RIGHT', ArrowDown: 'DOWN', ShiftLeft: 'LSHIFT', ShiftRight: 'RSHIFT',
  ControlLeft: 'LCONTROL', ControlRight: 'RCONTROL', AltLeft: 'LMENU', AltRight: 'RMENU', Insert: 'INSERT', Delete: 'DELETE', Home: 'HOME', End: 'END', PageUp: 'PRIOR', PageDown: 'NEXT', NumpadEnter: 'NUMPADENTER'
}
const FRENCH: Record<string, string> = {
  Escape: 'Échap', Tab: 'Tabulation', Backspace: 'Retour arrière', Enter: 'Entrée', NumpadEnter: 'Entrée (pavé)', Insert: 'Inser', Delete: 'Suppr', Home: 'Début', End: 'Fin', ArrowLeft: '←', ArrowUp: '↑', ArrowRight: '→', ArrowDown: '↓',
  PageUp: 'Page préc.', PageDown: 'Page suiv.', Shift: 'Maj', Control: 'Ctrl', Alt: 'Alt', CapsLock: 'Verr. maj', Space: 'Espace', Pause: 'Pause',
  ShiftLeft: 'Maj gauche', ShiftRight: 'Maj droite', ControlLeft: 'Ctrl gauche', ControlRight: 'Ctrl droite', AltLeft: 'Alt', AltRight: 'Alt Gr'
}
const VK: Record<number, string> = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 19: 'Pause', 20: 'CapsLock', 27: 'Escape', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home',
  37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 45: 'Insert', 46: 'Delete'
}

function qtCode({ key, code }: PressedKey): number | null {
  const fn = /^F(\d{1,2})$/.exec(key)
  if (fn) return 16777263 + Number(fn[1])
  if (key === ' ') return 32
  if (key.length === 1) return key.toUpperCase().codePointAt(0)!
  return QT[code] ?? QT[key] ?? null
}
/** Nom d'une touche Qt, pour l'affichage et pour l'envoi d'un raccourci. */
export function qtName(code: number): string | null {
  if (code > 0 && code < 32) return null
  if (code >= 16777264 && code <= 16777298) return `F${code - 16777263}`
  if (code === 32) return 'Space'
  if (code > 32 && code < 0x3000) return String.fromCodePoint(code)
  return Object.entries(QT).find(([, value]) => value === code)?.[0] ?? null
}

/** Valeur à écrire pour une touche du clavier ; null si l'émulateur ne peut pas la recevoir. */
export function encodeKey(style: KeyStyle, pressed: PressedKey): string | null {
  if (style === 'windows') return pressed.keyCode > 0 ? String(pressed.keyCode) : null
  if (style === 'dinput') {
    // DirectInput nomme l'emplacement de la touche, comme sur un clavier américain.
    const name = /^(?:Key|Digit)(\w)$/.exec(pressed.code)?.[1] ?? /^F\d{1,2}$/.exec(pressed.code)?.[0] ?? DINPUT[pressed.code] ?? (/^Numpad(\d)$/.exec(pressed.code)?.[1]?.replace(/^/, 'NUMPAD'))
    return name ? `\`${name}\`` : null
  }
  const code = qtCode(pressed)
  return code === null ? null : style === 'qt' ? String(code) : `"engine:keyboard,code:${code},toggle:0"`
}

/**
 * Boutons de la disposition standard des navigateurs, dans l'ordre de SDL.
 * Cet ordre dépend du pilote de la manette, inscrit dans son identifiant : 68 (HIDAPI) ou 78 (XInput).
 */
const HIDAPI: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 9, 5: 10, 8: 4, 9: 6, 10: 7, 11: 8, 12: 11, 13: 12, 14: 13, 15: 14, 16: 5 }
const XINPUT: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 8: 6, 9: 7, 10: 8, 11: 9, 16: 10 }
/** Reprend la manette déjà connue de l'émulateur (son identifiant y est écrit) et change seulement le bouton. */
export function encodePad(button: number, known: string | undefined): string | null {
  const pad = /guid:([0-9a-f]{32})/i.exec(known ?? '')?.[1]
  if (!pad) return null
  const port = /port:(\d+)/.exec(known!)?.[1] ?? '0'
  const driver = pad.slice(28, 30)
  if (driver !== '68' && driver !== '78') return null
  const axis = button === 6 ? (driver === '68' ? 4 : 2) : button === 7 ? 5 : null
  if (axis !== null) return `"engine:sdl,port:${port},guid:${pad},axis:${axis},direction:+,threshold:0.500000,invert:+"`
  const hat = driver === '78' ? ({ 12: 'up', 13: 'down', 14: 'left', 15: 'right' } as Record<number, string>)[button] : undefined
  if (hat) return `"engine:sdl,port:${port},guid:${pad},hat:0,direction:${hat}"`
  const index = (driver === '68' ? HIDAPI : XINPUT)[button]
  return index === undefined ? null : `"engine:sdl,port:${port},guid:${pad},button:${index}"`
}

/** Libellé lisible d'une touche enregistrée. */
export function describeBinding(style: KeyStyle, raw: string): string {
  const value = raw.replace(/^"|"$/g, '')
  if (value === '' || value === '-1' || value === '[empty]' || (style !== 'dinput' && value === '0')) return 'Aucune'
  const french = (name: string | null): string => (name ? FRENCH[name] ?? name : `Touche ${value}`)
  if (style === 'windows') {
    const code = Number(value)
    if (code >= 32768) return `Manette, commande ${code - 32768}`
    if (code >= 112 && code <= 135) return `F${code - 111}`
    return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ? String.fromCharCode(code) : french(VK[code] ?? null)
  }
  if (style === 'dinput') {
    const name = /^`(\w+)`$/.exec(value)?.[1]
    return name ? FRENCH[Object.entries(DINPUT).find(([, v]) => v === name)?.[0] ?? ''] ?? name : value
  }
  if (style === 'qt-param' || /engine:/.test(value)) {
    const code = /engine:keyboard/.test(value) && /code:(\d+)/.exec(value)?.[1]
    if (code) return Number(code) ? french(qtName(Number(code))) : 'Aucune'
    const button = /button:(\d+)/.exec(value)?.[1] ?? null
    const axis = /axis:(\d+)/.exec(value)?.[1] ?? null
    return button !== null ? `Manette, bouton ${button}` : axis !== null ? `Manette, axe ${axis}` : /hat:/.test(value) ? 'Manette, croix' : 'Personnalisée'
  }
  return french(qtName(Number(value)))
}
