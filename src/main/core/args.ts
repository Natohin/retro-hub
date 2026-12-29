import { basename, dirname, extname } from 'node:path'

const HAS_GAME = /\{(rom|romName|romFile)\}/

/** Découpe une ligne d'arguments en respectant les guillemets doubles. */
export function tokenize(template: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quoted = false
  let started = false
  for (const char of template) {
    if (char === '"') { quoted = !quoted; started = true }
    else if (/\s/.test(char) && !quoted) {
      if (started) tokens.push(current)
      current = ''
      started = false
    } else { current += char; started = true }
  }
  if (quoted) throw new Error('Un guillemet n’est pas refermé dans les arguments.')
  if (started) tokens.push(current)
  return tokens
}

export function checkTemplate(template: string): string | null {
  try { tokenize(template) } catch (error) { return (error as Error).message }
  return HAS_GAME.test(template) ? null : 'Les arguments doivent contenir {rom}, {romName} ou {romFile} pour désigner le jeu.'
}

export const needsCore = (template: string): boolean => template.includes('{core}')

/**
 * Construit la liste d'arguments. Le remplacement a lieu après le découpage :
 * un chemin contenant des espaces ou des guillemets reste un seul argument.
 */
export function buildArgs(template: string, context: { rom: string; core: string; exe: string }): string[] {
  const values: Record<string, string> = {
    rom: context.rom,
    romDir: dirname(context.rom),
    romFile: basename(context.rom),
    romName: basename(context.rom, extname(context.rom)),
    core: context.core,
    emulatorDir: dirname(context.exe)
  }
  return tokenize(template).map((token) => token.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole))
}
