import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { TuningDriver } from '@shared/tuning-drivers'

const SIGN = { compact: '=', spaced: ' = ', nocash: ' == ', json: '' } as const

/**
 * Fichier de réglages d'un émulateur. Tout ce qui n'est pas changé reste identique, octet par octet :
 * il est lu en latin1, qui conserve chaque octet, quel que soit le vrai codage.
 */
export class IniFile {
  private readonly lines: string[]
  /** Marque d'ordre des octets (PPSSPP en met une) : gardée, mais hors du premier titre de section. */
  private readonly mark: string
  private readonly eol: string

  constructor(readonly path: string, private readonly style: TuningDriver['style']) {
    const raw = readFileSync(path, 'latin1')
    this.mark = raw.startsWith('\xef\xbb\xbf') ? '\xef\xbb\xbf' : ''
    const text = raw.slice(this.mark.length)
    this.eol = text.includes('\r\n') ? '\r\n' : '\n'
    this.lines = text.split(/\r?\n/)
  }

  private parse(line: string): { key: string; value: string; start: number } | null {
    if (/^\s*[;#]/.test(line)) return null
    const sign = this.style === 'nocash' ? '==' : '='
    const at = line.indexOf(sign)
    if (at < 1) return null
    const rest = line.slice(at + sign.length)
    const start = at + sign.length + (rest.length - rest.trimStart().length)
    return { key: line.slice(0, at).trim(), value: line.slice(start).trimEnd(), start }
  }

  /** Lignes d'une section : du titre au titre suivant. La section '' est le début du fichier. */
  private range(section: string): [number, number] | null {
    let from = section === '' ? 0 : -1
    for (let i = 0; i < this.lines.length; i++) {
      const title = /^\s*\[(.+)\]\s*$/.exec(this.lines[i]!)?.[1]
      if (title === undefined) continue
      if (from >= 0) return [from, i]
      if (title === section) from = i + 1
    }
    return from >= 0 ? [from, this.lines.length] : null
  }

  private find(section: string, key: string): { index: number; value: string; start: number } | null {
    const range = this.range(section)
    for (let i = range?.[0] ?? 0; range && i < range[1]; i++) {
      const line = this.parse(this.lines[i]!)
      if (line?.key === key) return { index: i, value: line.value, start: line.start }
    }
    return null
  }

  get(section: string, key: string): string | null { return this.find(section, key)?.value ?? null }

  /** null retire la ligne. */
  set(section: string, key: string, value: string | null): void {
    const found = this.find(section, key)
    if (found) {
      if (value === null) this.lines.splice(found.index, 1)
      else this.lines[found.index] = this.lines[found.index]!.slice(0, found.start) + value
      return
    }
    if (value === null) return
    let range = this.range(section)
    if (!range) {
      while (this.lines.length && this.lines.at(-1) === '') this.lines.pop()
      this.lines.push(`[${section}]`, '')
      range = [this.lines.length - 1, this.lines.length - 1]
    }
    let at = range[1]
    while (at > range[0] && this.lines[at - 1]!.trim() === '') at--
    this.lines.splice(at, 0, `${key}${SIGN[this.style]}${value}`)
  }

  /** Retire une section vide, quand c'est RETRO HUB qui l'avait ajoutée. */
  dropEmpty(section: string): void {
    const range = this.range(section)
    if (!range || section === '' || this.lines.slice(...range).some((line) => line.trim() !== '')) return
    this.lines.splice(range[0] - 1, range[1] - range[0] + 1, ...(range[1] === this.lines.length ? [''] : []))
  }
  has(section: string): boolean { return this.range(section) !== null }

  entries(): { section: string; key: string; value: string }[] {
    let section = ''
    return this.lines.flatMap((text) => {
      const title = /^\s*\[(.+)\]\s*$/.exec(text)?.[1]
      if (title !== undefined) { section = title; return [] }
      const line = this.parse(text)
      return line ? [{ section, key: line.key, value: line.value }] : []
    })
  }

  save(): void {
    const temporary = `${this.path}.retrohub`
    writeFileSync(temporary, this.mark + this.lines.join(this.eol), 'latin1')
    renameSync(temporary, this.path)
  }
}

/**
 * Même chose pour un fichier JSON (Mesen). Section : « Snes.Port1.Mapping4 » ; valeur : le texte exact, guillemets compris.
 * Seules les lignes existantes changent, le reste du fichier n'est pas touché.
 */
export class JsonFile {
  private text: string
  constructor(readonly path: string) { this.text = readFileSync(path, 'latin1') }

  /** Parcourt le fichier et donne la place de chaque valeur simple. */
  private *walk(): Generator<{ section: string; key: string; start: number; end: number }> {
    const { text } = this, token = /"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g
    const path: string[] = [], lists: boolean[] = []
    let key = '', match: RegExpExecArray | null, wants = false
    while ((match = token.exec(text))) {
      const [word] = match
      if (word === '{' || word === '[') { if (lists.length) path.push(key); lists.push(word === '['); key = ''; wants = false }
      else if (word === '}' || word === ']') { lists.pop(); path.pop(); wants = false }
      else if (word === ':') wants = true
      else if (word === ',') wants = false
      else if (wants) { yield { section: path.join('.'), key, start: match.index, end: match.index + word.length }; wants = false }
      else if (!lists.at(-1) && word.startsWith('"')) key = word.slice(1, -1)
    }
  }
  private find(section: string, key: string): { start: number; end: number } | null { for (const at of this.walk()) if (at.section === section && at.key === key) return at; return null }
  get(section: string, key: string): string | null { const at = this.find(section, key); return at && this.text.slice(at.start, at.end) }
  set(section: string, key: string, value: string | null): void { const at = this.find(section, key); if (at && value !== null) this.text = this.text.slice(0, at.start) + value + this.text.slice(at.end) }
  dropEmpty(): void { /* aucune section n'est ajoutée */ }
  has(section: string): boolean { for (const at of this.walk()) if (at.section === section) return true; return false }
  entries(): { section: string; key: string; value: string }[] { return [...this.walk()].map(({ section, key, start, end }) => ({ section, key, value: this.text.slice(start, end) })) }
  save(): void { const temporary = `${this.path}.retrohub`; writeFileSync(temporary, this.text, 'latin1'); renameSync(temporary, this.path) }
}
export type SettingsFile = IniFile | JsonFile
export const settingsFile = (path: string, style: TuningDriver['style']): SettingsFile => (style === 'json' ? new JsonFile(path) : new IniFile(path, style))

/** Garde une copie du fichier tel qu'il était avant le premier changement fait par RETRO HUB. */
export function keepOriginal(path: string, copy: string): void { if (!existsSync(copy)) copyFileSync(path, copy) }
