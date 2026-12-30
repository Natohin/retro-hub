/**
 * Pointeur de la Wii dans Dolphin.
 * Dolphin convertit la position de la souris en angles de la Wiimote, puis simule la caméra infrarouge ; le jeu en déduit la place de son curseur.
 * Avec ses angles d'origine (25° et 20°) et une barre de capteurs décalée de 10 cm, le curseur va environ 30 % trop loin et reste trop haut.
 * Les valeurs ci-dessous annulent exactement le calcul de la bibliothèque KPAD de Nintendo, employée par les jeux.
 */
export interface PointerAim { yaw: number; pitch: number; offset: number }

/** Moitié du champ de la caméra (42°) et distance simulée de la Wiimote, en centimètres. */
const HALF_VIEW = Math.tan((21 * Math.PI) / 180)
const DISTANCE = 200
/** KPAD agrandit la position vue par la caméra de 1,25 / (0,75 − 0,2), 0,2 étant la hauteur de la barre de capteurs. */
const LEVEL = 0.2
const GAIN = 1.25 / (0.75 - LEVEL)
const degrees = (tangent: number): number => (2 * Math.atan(tangent) * 180) / Math.PI
const tangent = (total: number): number => Math.tan((total * Math.PI) / 360)

export const EXACT: PointerAim = { yaw: degrees(HALF_VIEW / GAIN), pitch: degrees(HALF_VIEW / GAIN), offset: LEVEL * HALF_VIEW * DISTANCE }
export const DOLPHIN_ORIGINAL: PointerAim = { yaw: 25, pitch: 20, offset: 10 }

/** Où le jeu place son curseur (−1 à 1, vers le bas et la droite) pour une position de souris, s'il suit KPAD sans le modifier. */
export function gameCursor(aim: PointerAim, x: number, y: number): { x: number; y: number } {
  const camera = (angle: number): number => Math.tan(angle) / HALF_VIEW
  return {
    x: GAIN * camera(x * Math.atan(tangent(aim.yaw))),
    y: GAIN * (camera(y * Math.atan(tangent(aim.pitch))) + aim.offset / (DISTANCE * HALF_VIEW) - LEVEL)
  }
}

export interface PointerMark { mouse: { x: number; y: number }; cursor: { x: number; y: number } }
/**
 * Certains jeux déforment encore la position reçue. Deux repères (souris, curseur du jeu) suffisent pour retrouver les bons réglages.
 * Renvoie null si les repères sont trop proches ou incohérents.
 */
export function calibrate(aim: PointerAim, first: PointerMark, second: PointerMark): PointerAim | null {
  const gain = (axis: 'x' | 'y'): number => (second.cursor[axis] - first.cursor[axis]) / (second.mouse[axis] - first.mouse[axis])
  if (Math.abs(second.mouse.x - first.mouse.x) < 0.4 || Math.abs(second.mouse.y - first.mouse.y) < 0.4) return null
  const [gx, gy] = [gain('x'), gain('y')]
  if (![gx, gy].every((g) => Number.isFinite(g) && g > 0.2 && g < 5)) return null
  const shift = (first.cursor.y + second.cursor.y - gy * (first.mouse.y + second.mouse.y)) / 2
  // Un jeu qui agrandit la position agrandit aussi l'effet du décalage vertical.
  const scale = gy / (tangent(aim.pitch) / tangent(EXACT.pitch))
  const next = { yaw: degrees(tangent(aim.yaw) / gx), pitch: degrees(tangent(aim.pitch) / gy), offset: aim.offset - (shift * DISTANCE * HALF_VIEW) / (GAIN * scale) }
  return next.yaw > 2 && next.yaw < 120 && next.pitch > 2 && next.pitch < 120 && Math.abs(next.offset) <= 100 ? next : null
}
