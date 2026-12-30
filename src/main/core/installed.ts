import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { Emulator, Game, InstalledMod, InstalledMods } from '@shared/types'
import { UserError } from './errors'
import type { SettingsFile } from './ini'
import type { TuningManager } from './tuning'

const utf8 = (latin1: string): string => Buffer.from(latin1, 'latin1').toString('utf8')
const raw = (text: string): string => Buffer.from(text, 'utf8').toString('latin1')
const list = (path: string) => readdir(path, { withFileTypes: true }).catch(() => [])

// ─── Lime3DS ───────────────────────────────────────────────
/** Un code = [nom], puis ses lignes. Ce repère, et lui seul, l'active au lancement. */
const LIME_ON = '*lime3ds_enabled'
const LIME_OFF_SUFFIX = '.desactive'

interface Code { name: string; title: number; marks: number[]; size: number }
/** Même découpage que Lime3DS : un titre sans aucune ligne de code n'est pas un code. */
export function readLimeCodes(text: string): Code[] {
  const codes: Code[] = []
  text.split('\n').forEach((line, i) => {
    const clean = line.replace(/\0/g, '').trim()
    if (clean.length >= 2 && clean.startsWith('[')) codes.push({ name: clean.slice(1, -1), title: i, marks: [], size: 0 })
    else if (clean === LIME_ON) codes.at(-1)?.marks.push(i)
    else if (clean && !clean.startsWith('*')) { const last = codes.at(-1); if (last) last.size++ }
  })
  return codes.filter((c) => c.size > 0)
}
export function switchLimeCode(text: string, index: number, on: boolean): string {
  const code = readLimeCodes(text)[index]
  if (!code || (code.marks.length > 0) === on) return text
  const lines = text.split('\n')
  if (on) lines.splice(code.title + 1, 0, `${LIME_ON}${lines[code.title]!.endsWith('\r') ? '\r' : ''}`)
  else for (const at of code.marks.reverse()) lines.splice(at, 1)
  return lines.join('\n')
}

// ─── Eden ──────────────────────────────────────────────────
const EDEN = 'DisabledAddOns'
/** Caractères qu'Eden entoure de guillemets dans son fichier. */
const QUOTED = /[!#$%^&*|;'",<>?`~=]/
const unquote = (value: string): string => (value.length > 1 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value)
const EXEFS = new Set(['main', 'main.npdm', 'rtld', 'sdk', ...Array.from({ length: 10 }, (_, i) => `subsdk${i}`)])

/** Position du jeu dans la liste d'Eden, 0 s'il n'y est pas. */
const edenSlot = (ini: SettingsFile, titleId: string): number => {
  const wanted = BigInt(`0x${titleId}`).toString()
  const count = Number(ini.get(EDEN, 'size') ?? 0)
  for (let i = 1; i <= count; i++) if (ini.get(EDEN, `${i}\\title_id`) === wanted) return i
  return 0
}
export function edenDisabled(ini: SettingsFile, titleId: string): string[] {
  const slot = edenSlot(ini, titleId)
  const count = slot ? Number(ini.get(EDEN, `${slot}\\disabled\\size`) ?? 0) : 0
  return Array.from({ length: count }, (_, j) => utf8(unquote(ini.get(EDEN, `${slot}\\disabled\\${j + 1}\\d`) ?? ''))).filter(Boolean)
}
/** Ce qu'Eden garde désactivé (mises à jour, mods absents) reste dans la liste. */
export function switchEdenMod(ini: SettingsFile, titleId: string, name: string, on: boolean): void {
  const old = edenDisabled(ini, titleId)
  const next = on ? old.filter((n) => n !== name) : [...new Set([...old, name])]
  let slot = edenSlot(ini, titleId)
  if (!slot) {
    slot = Number(ini.get(EDEN, 'size') ?? 0) + 1
    ini.set(EDEN, 'size', String(slot))
    ini.set(EDEN, `${slot}\\title_id\\default`, 'false')
    ini.set(EDEN, `${slot}\\title_id`, BigInt(`0x${titleId}`).toString())
  }
  const before = Number(ini.get(EDEN, `${slot}\\disabled\\size`) ?? 0)
  ini.set(EDEN, `${slot}\\disabled\\size`, String(next.length))
  for (let j = 1; j <= Math.max(before, next.length); j++) {
    const value = next[j - 1]
    ini.set(EDEN, `${slot}\\disabled\\${j}\\d\\default`, value === undefined ? null : 'false')
    ini.set(EDEN, `${slot}\\disabled\\${j}\\d`, value === undefined ? null : raw(QUOTED.test(value) ? `"${value}"` : value))
  }
}
/** Noms des codes d'un fichier de triche Switch. */
const codeNames = (path: string): string[] => [...readFileSync(path, 'utf8').matchAll(/^\s*[[{](.+)[\]}]\s*$/gm)].map((m) => m[1]!.trim())

const plural = (n: number, word: string): string => `${n} ${word}${n > 1 ? 's' : ''}`

/** Mods et codes de triche que l'utilisateur a déjà installés dans ses émulateurs. Tout reste à sa place : RETRO HUB les montre et les active comme le ferait l'émulateur. */
export class InstalledModsManager {
  constructor(private readonly tuning: TuningManager, /** Copies des fichiers d'origine. */ private readonly originals: string) {}

  /** null : cet émulateur n'est pas pris en charge, ou le jeu n'a pas de numéro lisible. */
  private async place(game: Game, emulator: Emulator) {
    const driver = this.tuning.driver(emulator)
    if (driver?.id !== 'eden' && driver?.id !== 'lime3ds') return null
    const titleId = await this.tuning.titleId(game)
    const ini = titleId ? this.tuning.mainFile(emulator) : null
    if (!titleId || !ini) return null
    const user = join(dirname(ini.path), '..')
    if (driver.id === 'lime3ds') return { kind: 'lime' as const, titleId, ini, folder: join(user, 'load', 'mods', titleId), codes: join(user, 'cheats', `${titleId}.txt`) }
    const chosen = unquote(utf8(ini.get('Data%20Storage', 'load_directory') ?? ''))
    return { kind: 'eden' as const, titleId, ini, folder: join(chosen || join(user, 'load'), titleId), codes: '' }
  }

  async view(game: Game, emulator: Emulator): Promise<InstalledMods | null> {
    const place = await this.place(game, emulator)
    if (!place) return null
    const items = place.kind === 'lime' ? await this.lime(place) : await this.eden(place)
    return { emulatorName: emulator.name, items }
  }

  private async lime({ folder, codes }: { folder: string; codes: string }): Promise<InstalledMod[]> {
    const items: InstalledMod[] = existsSync(codes)
      ? readLimeCodes(readFileSync(codes, 'latin1')).map((c, i) => ({ id: `code:${i}:${utf8(c.name)}`, kind: 'code', name: utf8(c.name).replace(/^\[(.+)\]$/, '$1'), detail: plural(c.size, 'ligne'), enabled: c.marks.length > 0, problem: null, fixable: false })) : []
    for (const [path, enabled] of [[folder, true], [folder + LIME_OFF_SUFFIX, false]] as const) {
      const found = await list(path)
      if (found.length) items.push({ id: 'mod', kind: 'mod', name: 'Mod du jeu', detail: `Contient ${found.slice(0, 6).map((f) => f.name).join(', ')}`, enabled, problem: null, fixable: false })
    }
    return items
  }

  private async eden({ folder, ini, titleId }: { folder: string; ini: SettingsFile; titleId: string }): Promise<InstalledMod[]> {
    const off = new Set(edenDisabled(ini, titleId))
    const items: InstalledMod[] = []
    for (const entry of await list(folder)) {
      const path = join(folder, entry.name)
      const add = (kind: InstalledMod['kind'], detail: string, more: Partial<InstalledMod> = {}): void => { items.push({ id: `mod:${entry.name}`, kind, name: /^[0-9a-f]{16}$/i.test(entry.name) ? `Mod sans nom (${entry.name})` : entry.name, detail, enabled: !off.has(entry.name), problem: null, fixable: false, ...more }) }
      if (!entry.isDirectory()) { if (/^cheat_.+/.test(entry.name)) add('code', codeNames(path).join(', ')); continue }
      const parts = new Map((await list(path)).filter((d) => d.isDirectory()).map((d) => [d.name.toLowerCase(), d.name]))
      const inside = async (name: string) => (parts.has(name) ? list(join(path, parts.get(name)!)) : [])
      const does: string[] = []
      const exefs = (await inside('exefs')).filter((f) => f.isFile())
      if (exefs.some((f) => /\.(ips|pchtxt)$/.test(f.name) || EXEFS.has(f.name))) does.push('modifie le programme du jeu')
      if ((await inside('romfs')).length || (await inside('romfslite')).length || (await inside('romfs_ext')).length) does.push('remplace des fichiers du jeu')
      const cheats = (await inside('cheats')).filter((f) => /^[0-9a-f]{16}\.txt$/i.test(f.name))
      if (cheats.length) does.push(`codes : ${cheats.flatMap((f) => codeNames(join(path, parts.get('cheats')!, f.name))).join(', ')}`)
      const text = does.join(', ')
      if (does.length) { add(cheats.length && does.length === 1 ? 'code' : 'mod', text[0]!.toUpperCase() + text.slice(1)); continue }
      // Codes posés un niveau trop haut : Eden ne les lit pas et ne les montre pas.
      const loose = entry.name.toLowerCase() === 'cheats' ? (await list(path)).filter((f) => /^[0-9a-f]{16}\.txt$/i.test(f.name)) : []
      const names = loose.flatMap((f) => codeNames(join(path, f.name)))
      if (names.length) add('code', `Codes : ${names.join(', ')}`, { name: 'Codes de triche', enabled: false, problem: 'Eden ne les lit pas : ils sont rangés un dossier trop haut.', fixable: true })
      else if ((await list(path)).length) add('mod', 'Rien d’utilisable à l’intérieur', { enabled: false, problem: 'Eden ne le charge pas : ses fichiers ne sont pas rangés comme il l’attend.' })
    }
    return items
  }

  private async open(game: Game, emulator: Emulator, id: string) {
    const place = await this.place(game, emulator)
    const item = place && (await this.view(game, emulator))?.items.find((i) => i.id === id)
    if (!place || !item) throw new UserError('NOT_FOUND', 'Ce mod ou ce code n’est plus là. Rouvrez la page.')
    await this.tuning.requireClosed(emulator)
    return { place, item }
  }

  async set(game: Game, emulator: Emulator, id: string, on: boolean): Promise<void> {
    const { place, item } = await this.open(game, emulator, id)
    if (item.problem) throw new UserError('INVALID', item.problem)
    if (item.enabled === on) return
    if (place.kind === 'eden') {
      this.tuning.secure(place.ini.path)
      switchEdenMod(place.ini, place.titleId, id.slice('mod:'.length), on)
      place.ini.save()
    } else if (id === 'mod') {
      const [from, to] = on ? [place.folder + LIME_OFF_SUFFIX, place.folder] : [place.folder, place.folder + LIME_OFF_SUFFIX]
      if (existsSync(to)) throw new UserError('INVALID', `Un autre dossier porte déjà ce nom : ${to}`)
      try { renameSync(from, to) } catch (error) { throw new UserError('INVALID', `Impossible de renommer le dossier du mod : ${(error as Error).message}`) }
    } else {
      this.keep(place.codes)
      const temporary = `${place.codes}.retrohub`
      writeFileSync(temporary, switchLimeCode(readFileSync(place.codes, 'latin1'), Number(id.split(':')[1]), on), 'latin1')
      renameSync(temporary, place.codes)
    }
  }

  /** Déplace les codes là où Eden les cherche : <jeu>/<nom du mod>/cheats/. */
  async fix(game: Game, emulator: Emulator, id: string): Promise<void> {
    const { place, item } = await this.open(game, emulator, id)
    if (!item.fixable) throw new UserError('INVALID', 'Rien à corriger ici.')
    const target = join(place.folder, 'Codes de triche')
    if (existsSync(join(target, 'cheats'))) throw new UserError('INVALID', `Ce dossier existe déjà : ${target}`)
    mkdirSync(target, { recursive: true })
    renameSync(join(place.folder, id.slice('mod:'.length)), join(target, 'cheats'))
  }

  async folder(game: Game, emulator: Emulator): Promise<string> {
    const place = await this.place(game, emulator)
    const found = place && [place.folder, place.folder + LIME_OFF_SUFFIX, ...(place.codes ? [dirname(place.codes)] : [])].find((p) => existsSync(p))
    if (!found) throw new UserError('NOT_FOUND', 'Aucun dossier de mods pour ce jeu.')
    return found
  }

  private keep(path: string): void {
    const copy = join(this.originals, `codes-${basename(path)}`)
    mkdirSync(this.originals, { recursive: true })
    if (!existsSync(copy)) copyFileSync(path, copy)
  }
}
