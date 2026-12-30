import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { createInterface } from 'node:readline'
import {
  choiceKey, cleanData, cleanLayout, consoleScope, directions, familyOf, FAMILY_NAMES, fitsTarget, isInput, padDefaults, padKey, targetById, targetsOf,
  type GamePad, type PadCheck, type PadChoice, type PadData, type PadFamily, type PadInfo, type PadLayout, type PadNews, type PadPrefs, type PadProfile, type PadState, type PadStatus, type PadsView, type PadTarget, type SeenPad
} from '@shared/pads'
import { DOLPHIN_ORIGINAL, EXACT, type PointerAim } from '@shared/pointer'
import type { Emulator, Game } from '@shared/types'
import { SELF_PADS } from '@shared/tuning-drivers'
import { gameCode } from './codes'
import type { Library } from './database'
import { UserError } from './errors'
import { DOLPHIN_KEYBOARD, KEYBOARD, PAD_WRITERS, pointerLines, silence, writePad, type PadContext, type PadLine } from './pad-writers'
import type { TuningManager } from './tuning'

type Log = (text: string, error?: unknown) => void
type Get = (file: string, section: string, key: string) => string | null

/** Lecteur de manettes (src/native/manettes.cs) : un programme à part, pour ne jamais ralentir ni bloquer RETRO HUB. */
export class PadReader {
  private readonly children = new Set<ChildProcess>()
  private recent = new Map<string, { at: number; pads: Promise<PadInfo[]> }>()
  constructor(private readonly exe: string | null, private readonly log: Log) {}

  private open(args: string[], onLine: (verb: string, value: string) => void, onEnd: (problem: string | null) => void): ChildProcess {
    if (!this.exe) throw new UserError('NO_READER', 'Le lecteur de manettes est introuvable. Réinstallez RETRO HUB.')
    const child = spawn(this.exe, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    this.children.add(child)
    let ended = false
    const end = (problem: string | null): void => { if (!ended) { ended = true; this.children.delete(child); onEnd(problem) } }
    child.stdin!.on('error', () => {})
    child.on('error', (error) => end(error.message))
    // « close » et non « exit » : les dernières lignes ont alors été lues.
    child.on('close', () => end(null))
    createInterface({ input: child.stdout! }).on('line', (line) => { const cut = line.indexOf(' '); onLine(cut < 0 ? line : line.slice(0, cut), cut < 0 ? '' : line.slice(cut + 1)) })
    return child
  }

  /** Manettes branchées, avec les réglages de SDL d'un émulateur donné. Réponse gardée deux secondes. */
  list(hints: string[]): Promise<PadInfo[]> {
    const name = hints.join(' ')
    const known = this.recent.get(name)
    if (known && Date.now() - known.at < 2000) return known.pads
    const pads = new Promise<PadInfo[]>((resolve, reject) => {
      let found: PadInfo[] | null = null, problem = ''
      const child = this.open(['liste', ...hints], (verb, value) => {
        if (verb === 'pads') try { found = JSON.parse(value) as PadInfo[] } catch { problem = 'réponse illisible' }
        if (verb === 'erreur') problem = value
      }, (error) => { clearTimeout(timer); if (found) resolve(found); else reject(new UserError('PADS_UNREADABLE', `Windows n’a pas pu lire les manettes : ${error || problem || 'aucune réponse'}.`)) })
      const timer = setTimeout(() => { problem = 'le délai est dépassé'; child.kill() }, 10_000)
    })
    this.recent.set(name, { at: Date.now(), pads })
    pads.catch(() => this.recent.delete(name))
    return pads
  }

  /** « direct » pour l'onglet Manettes, « veille » pendant une partie. */
  follow(mode: 'direct' | 'veille', onLine: (verb: string, value: string) => void, onEnd: (problem: string | null) => void): { tell(order: string): void; stop(): void } {
    let stopped = false
    const child = this.open([mode], (verb, value) => { if (!stopped) onLine(verb, value) }, (problem) => { if (!stopped) { this.log(`Lecteur de manettes arrêté (${mode})`, problem); onEnd(problem) } })
    return { tell: (order) => { if (child.stdin!.writable) child.stdin!.write(`${order}\n`) }, stop: () => { stopped = true; child.stdin!.end() } }
  }
  /** Stylet : le joystick déplace la souris dans la fenêtre du jeu, un bouton la clique. Rien ne bouge ailleurs. */
  touch(exe: string, { key, index, hints, x, y, press, speed }: Touch, onEnd: (problem: string | null) => void): () => void {
    let stopped = false
    const child = this.open(['stylet', exe, key, String(index), x, y, press.join(',') || '-', String(speed), ...hints], (verb, value) => { if (verb === 'erreur') this.log('Stylet', value) }, (problem) => { if (!stopped) onEnd(problem) })
    return () => { stopped = true; child.stdin!.end() }
  }
  dispose(): void { for (const child of this.children) child.kill() }
}
/** « x » et « y » : entrées qui vont vers la droite et vers le bas, puis vers la gauche et le haut. */
interface Touch { key: string; index: number; hints: string[]; x: string; y: string; press: string[]; speed: number }

/** Ce qui a été décidé pour une manette dans un émulateur. */
interface Choice { using: GamePad['using']; note: string; profile: PadProfile | null; data: PadData }
interface Decision extends GamePad { info: PadInfo | null; all: PadInfo[]; data: PadData | null; seats: { player: number; info: PadInfo; chosen: Choice }[] }
interface Used { key: string; name: string; aim: PointerAim | null; touch: Touch | null }
export interface PadEvents { lost(gameId: number, name: string): void; back(gameId: number, name: string): void; other(gameId: number): void }

const MAX_PROFILES = 200
/** Fichier de profils échangé entre deux ordinateurs. */
export const PADS_EXTENSION = 'rhpads'

/** Manettes : détection, profils par manette émulée, choix automatique au lancement et surveillance pendant la partie. */
export class PadManager {
  private live: ReturnType<PadReader['follow']> | null = null
  private readonly used = new Map<number, Used>()
  private readonly watches = new Map<number, () => void>()
  private readonly touches = new Map<number, () => void>()

  constructor(
    private readonly library: Library, private readonly tuning: TuningManager, private readonly reader: PadReader,
    private readonly prefs: () => PadPrefs, private readonly send: (news: PadNews) => void, private readonly events: PadEvents, private readonly log: Log
  ) {}

  // ─── Onglet Manettes ─────────────────────────────────────
  view(): PadsView {
    return {
      problem: null, profiles: this.library.padProfiles(), choices: this.library.padChoices(), layouts: this.library.padLayouts(), seen: this.library.seenPads(), prefs: this.prefs(),
      emulators: this.library.emulators().map((e) => { const driver = this.tuning.driver(e)?.id ?? null; const platforms = e.platforms.map((p) => p.platformId); return { id: e.id, name: e.name, driver, self: this.tuning.presetId(e) in SELF_PADS, platforms, targets: targetsOf(driver).filter((t) => t.platforms.some((p) => platforms.includes(p))).map((t) => t.id) } })
    }
  }
  follow(on: boolean): void {
    if (!on) { this.live?.stop(); this.live = null; return }
    if (this.live) { this.live.stop(); this.live = null }
    try {
      this.live = this.reader.follow('direct', (verb, value) => {
        try {
          if (verb === 'pads') { const pads = JSON.parse(value) as PadInfo[]; this.note(pads); this.send({ pads }) }
          else if (verb === 'etat') this.send({ state: JSON.parse(value) as PadState })
          else if (verb === 'erreur') this.send({ problem: `Windows n’a pas pu lire les manettes : ${value}.` })
        } catch (error) { this.log('Lecture des manettes', error) }
      }, () => { this.live = null; this.send({ problem: 'La lecture des manettes s’est arrêtée. Rouvrez cet onglet pour la relancer.' }) })
    } catch (error) { this.send({ problem: (error as Error).message }) }
  }
  rumble(id: number): void { if (this.prefs().rumble) this.live?.tell(`vibre ${id}`) }
  private static seen(pad: PadInfo): SeenPad { return { key: padKey(pad), name: pad.name || FAMILY_NAMES[familyOf(pad)], family: familyOf(pad), known: pad.known } }
  private note(pads: PadInfo[]): void {
    const known = new Map(this.library.seenPads().map((p) => [p.key, JSON.stringify(p)]))
    for (const pad of pads.map(PadManager.seen)) if (known.get(pad.key) !== JSON.stringify(pad)) this.library.notePad(pad)
  }

  // ─── Profils ─────────────────────────────────────────────
  private static check(profile: Omit<PadProfile, 'id'>): { target: PadTarget; family: PadFamily; name: string } {
    const target = targetById(profile?.target), name = typeof profile?.name === 'string' ? profile.name.trim().slice(0, 40) : ''
    if (!target || !Object.hasOwn(FAMILY_NAMES, profile.family)) throw new UserError('INVALID', 'Profil de manette inconnu.')
    if (!name) throw new UserError('INVALID', 'Donnez un nom au profil.')
    return { target, family: profile.family, name }
  }
  save(id: number | null, profile: Omit<PadProfile, 'id'>, key: string | null): number {
    const { target, family, name } = PadManager.check(profile)
    const all = this.library.padProfiles()
    const old = id === null ? null : all.find((p) => p.id === id)
    if (id !== null && (!old || old.target !== target.id)) throw new UserError('INVALID', 'Ce profil n’existe plus.')
    if (all.some((p) => p.id !== id && p.target === target.id && p.family === (old?.family ?? family) && p.name.toLowerCase() === name.toLowerCase())) throw new UserError('INVALID', `Un profil « ${name} » existe déjà pour cette manette.`)
    if (!old && all.length >= MAX_PROFILES) throw new UserError('INVALID', `${MAX_PROFILES} profils au maximum.`)
    const data = cleanData(target, profile.data)
    if (old) { this.library.updatePadProfile(old.id, name, data); return old.id }
    const created = this.library.addPadProfile({ target: target.id, family, name, data })
    if (key) this.library.setPadChoice(target.id, key, created)
    return created
  }
  /** « wide » : pour toute la console, donc chaque émulateur qui n'a pas son propre choix. */
  choose(targetId: string, key: string, choice: PadChoice, wide = false): void {
    const target = targetById(targetId)
    if (!target || !this.library.seenPads().some((p) => p.key === key)) throw new UserError('INVALID', 'Manette inconnue.')
    this.library.setPadChoice(wide ? consoleScope(target) : target.id, key, this.cleanChoice(target, choice))
  }
  /** Place des boutons d'un modèle ; null rend celle que connaît Windows. */
  setLayout(key: string, layout: PadLayout | null): void {
    if (!this.library.seenPads().some((p) => p.key === key)) throw new UserError('INVALID', 'Manette inconnue.')
    const clean = layout && cleanLayout(layout)
    this.library.setPadLayout(key, clean && (Object.keys(clean.binds).length || Object.keys(clean.sticks).length) ? clean : null)
  }
  private cleanChoice(target: PadTarget, choice: PadChoice): PadChoice {
    if (choice === 'auto' || choice === 'emulator' || this.library.padProfiles().some((p) => p.id === choice && fitsTarget(p, target))) return choice
    throw new UserError('INVALID', 'Ce profil n’existe plus.')
  }
  exportText(ids: number[]): string {
    const chosen = this.library.padProfiles().filter((p) => ids.includes(p.id))
    if (!chosen.length) throw new UserError('INVALID', 'Aucun profil à enregistrer.')
    // Les jeux qui emploient ces profils voyagent avec eux, reconnus par leur numéro.
    const games = this.library.codePads().flatMap((g) => { const profile = chosen.findIndex((p) => p.id === g.choice); return profile < 0 ? [] : [{ code: g.code, title: g.title, target: g.target, profile }] })
    return JSON.stringify({ format: 'retro-hub-manettes', version: 1, profiles: chosen.map(({ target, family, name, data }) => ({ target, family, name, data })), games }, null, 2)
  }
  /** Ajoute les profils d'un fichier sans jamais en remplacer un. */
  importText(text: string): number {
    let read: { format?: unknown; profiles?: unknown; games?: unknown } = {}
    try { read = JSON.parse(text.replace(/^\uFEFF/, '')) as typeof read } catch { /* refusé juste après */ }
    if (read?.format !== 'retro-hub-manettes' || !Array.isArray(read.profiles)) throw new UserError('INVALID', 'Ce fichier ne contient pas de profils de manette RETRO HUB.')
    const incoming = (read.profiles as Omit<PadProfile, 'id'>[]).slice(0, MAX_PROFILES).map((p) => ({ ...PadManager.check(p), raw: p.data }))
    return this.library.transaction(() => {
      let added = 0
      const ids: number[] = []
      for (const { target, family, name, raw } of incoming) {
        const data = cleanData(target, raw)
        const same = this.library.padProfiles().filter((p) => p.target === target.id && p.family === family)
        const twin = same.find((p) => JSON.stringify(p.data) === JSON.stringify(data) && p.name === name)
        if (twin) { ids.push(twin.id); continue }
        if (this.library.padProfiles().length >= MAX_PROFILES) throw new UserError('INVALID', `${MAX_PROFILES} profils au maximum.`)
        let free = name
        for (let n = 2; same.some((p) => p.name.toLowerCase() === free.toLowerCase()); n++) free = `${name.slice(0, 34)} (${n})`
        ids.push(this.library.addPadProfile({ target: target.id, family, name: free, data }))
        added++
      }
      const known = new Set(this.library.codePads().map((g) => g.code))
      for (const g of (Array.isArray(read.games) ? read.games : []).slice(0, 1000) as Record<string, unknown>[]) {
        if (typeof g?.code !== 'string' || !/^[a-z0-9-]{0,20}:.{1,120}$/.test(g.code) || known.has(g.code) || typeof g.profile !== 'number' || ids[g.profile] === undefined) continue
        this.library.setCodePad(g.code, String(g.title ?? '').slice(0, 120), { target: typeof g.target === 'string' && targetById(g.target) ? g.target : null, choice: ids[g.profile]!, aim: null })
      }
      return added
    })
  }

  // ─── Choix pour un jeu ───────────────────────────────────
  /** Qui joue avec quoi : les modèles choisis d'abord, puis les manettes restantes dans l'ordre. */
  private seats(all: PadInfo[], target: PadTarget): PadInfo[] {
    const { preferred, others } = this.prefs(), choices = this.library.padChoices()
    const wanted = [preferred, ...others].slice(0, target.players ?? 1), seats: (PadInfo | null)[] = wanted.map(() => null)
    const free = [...all], take = (test: (p: PadInfo) => boolean): PadInfo | null => { const i = free.findIndex(test); return i < 0 ? null : free.splice(i, 1)[0]! }
    wanted.forEach((key, i) => { if (key && key !== '-') seats[i] = take((p) => padKey(p) === key) })
    // Un modèle réservé à un autre joueur ne passe pas devant.
    seats[0] ??= take((p) => typeof (choices[choiceKey(target.id, padKey(p))] ?? choices[choiceKey(consoleScope(target), padKey(p))]) === 'number') ?? take(() => true)
    if (!seats[0]) { const i = seats.findIndex((p) => p !== null); if (i > 0) { seats[0] = seats[i]!; seats[i] = null } }
    wanted.forEach((key, i) => { if (i && !seats[i] && key === '') seats[i] = take(() => true) })
    return seats.map((p) => p!)
  }
  /** Du plus précis au plus général : jeu, émulateur, console, puis place des boutons de la manette. */
  private choiceFor(emulator: Emulator, target: PadTarget, ctx: PadContext, own: PadChoice | null): Choice {
    const { pad: info, get } = ctx, writer = PAD_WRITERS[target.driver]!, pad = PadManager.seen(info)
    const choices = this.library.padChoices(), fits = this.fits(target, pad.family), layout = this.library.padLayouts()[pad.key] ?? null
    const valid = (choice: PadChoice | null | undefined): PadChoice | null => (typeof choice === 'number' ? (fits.some((p) => p.id === choice) ? choice : null) : choice ?? null)
    const choice = valid(own) ?? valid(choices[choiceKey(target.id, pad.key)]) ?? valid(choices[choiceKey(consoleScope(target), pad.key)]) ?? 'auto'
    const base = { profile: null, data: padDefaults(target, pad.family, info.known, layout) }
    if (choice === 'emulator') return { ...base, using: 'emulator', note: `Réglages de ${emulator.name}.` }
    const blocked = this.tuning.blocked(emulator)
    if (blocked) return { ...base, using: 'blocked', note: blocked }
    const bound = writer.bound(ctx), refused = writer.refuse?.(ctx)
    if (refused) return { ...base, using: bound ? 'emulator' : 'blocked', note: refused }
    const profile = fits.find((p) => p.id === choice)
    if (profile) return { using: 'profile', note: '', profile, data: cleanData(target, profile.data) }
    if (!layout && (bound || get('wiimote', `Wiimote${(ctx.player ?? 0) + 1}`, 'Source') === '2')) return { ...base, using: 'emulator', note: `Manette déjà réglée dans ${emulator.name} : ses réglages sont gardés.` }
    if (!info.known && !layout) return { ...base, using: 'unset', note: 'Cette manette est inconnue : indiquez ses boutons dans l’onglet Manettes.' }
    return { ...base, using: 'default', note: layout ? 'Correspondance proposée, avec la place des boutons que vous avez indiquée.' : 'Correspondance proposée par RETRO HUB.' }
  }
  private fits(target: PadTarget, family: PadFamily): PadProfile[] { return this.library.padProfiles().filter((p) => p.family === family && fitsTarget(p, target)) }

  private readonly codes = new Map<string, Promise<string>>()
  private code(game: Game): Promise<string> { const id = `${game.id}|${game.path}|${game.platformId}|${game.title}`; if (!this.codes.has(id)) this.codes.set(id, gameCode(game)); return this.codes.get(id)! }
  /** Choix propre au jeu, ou celui retenu pour son numéro s'il vient d'être ajouté. */
  private async savedFor(game: Game): Promise<ReturnType<Library['gamePad']>> {
    const own = this.library.gamePad(game.id)
    if (own.target !== null || own.choice !== null || own.aim !== null) return own
    const code = await this.code(game)
    return this.library.codePads().find((g) => g.code === code) ?? own
  }
  private async keep(game: Game, patch: Parameters<Library['setGamePad']>[1]): Promise<void> {
    const { target, choice, aim } = { ...await this.savedFor(game), ...patch }
    this.library.setGamePad(game.id, { target, choice, aim })
    this.library.setCodePad(await this.code(game), game.title, { target, choice, aim })
  }

  private async decide(game: Game, emulator: Emulator, get: Get): Promise<Decision> {
    const found = this.tuning.driver(emulator), driver = found?.id ?? null
    const targets = targetsOf(driver, game.platformId)
    const saved = await this.savedFor(game)
    const none: Decision = { targets: targets.map((t) => t.id), target: null, pad: null, choice: null, using: 'none', profileName: '', profiles: [], others: [], pointer: driver === 'dolphin' && game.platformId === 'wii', calibrated: saved.aim !== null, note: '', info: null, all: [], data: null, seats: [] }
    const target = targets.find((t) => t.id === saved.target) ?? targets[0]
    if (!target) return { ...none, note: driver ? '' : this.tuning.presetId(emulator) in SELF_PADS ? `${emulator.name} reconnaît lui-même les manettes courantes : branchez-la avant de lancer.` : `RETRO HUB ne sait pas régler les manettes de ${emulator.name} : cela se fait dans cet émulateur.` }
    let all: PadInfo[]
    try { all = await this.reader.list(PAD_WRITERS[target.driver]!.hints) } catch (error) { this.log('Lecture des manettes', error); return { ...none, target: target.id, note: (error as Error).message } }
    this.note(all)
    if (!all.length) return { ...none, target: target.id, note: 'Aucune manette branchée.' }
    const at = (info: PadInfo, player: number): PadContext => ({ pad: info, all, get, aim: EXACT, player, style: found?.style })
    const seats = this.seats(all, target).flatMap((info, player) => (info ? [{ player, info, chosen: this.choiceFor(emulator, target, at(info, player), player ? null : saved.choice) }] : []))
    const { info, chosen } = seats[0]!, pad = PadManager.seen(info), fits = this.fits(target, pad.family)
    return {
      ...none, target: target.id, pad, choice: typeof saved.choice === 'number' && !fits.some((p) => p.id === saved.choice) ? null : saved.choice, profiles: fits.map(({ id, name }) => ({ id, name })), info, all, seats, data: chosen.data,
      using: chosen.using, note: chosen.note, profileName: chosen.profile?.name ?? '', others: seats.slice(1).map((s) => ({ player: s.player + 1, name: PadManager.seen(s.info).name, using: s.chosen.using }))
    }
  }
  async gamePad(game: Game, emulator: Emulator): Promise<GamePad> {
    const { info: _, all: __, data: ___, seats: ____, ...view } = await this.decide(game, emulator, this.tuning.reader(emulator))
    return view
  }
  /** Où en est une manette branchée, pour chaque émulateur qui offre cette manette émulée ou une de même forme. */
  async status(key: string, targetId: string): Promise<PadStatus[]> {
    const wanted = targetById(targetId), checks = this.library.padChecks(), list: PadStatus[] = []
    if (!wanted) throw new UserError('INVALID', 'Manette émulée inconnue.')
    for (const emulator of this.library.emulators()) {
      const found = this.tuning.driver(emulator), target = targetsOf(found?.id ?? null).find((t) => fitsTarget({ target: t.id }, wanted) && emulator.platforms.some((p) => t.platforms.includes(p.platformId)))
      if (!target) continue
      const base = { emulatorId: emulator.id, name: emulator.name, check: checks.find((c) => c.emulatorId === emulator.id && c.pad === key) ?? null }
      try {
        const all = await this.reader.list(PAD_WRITERS[target.driver]!.hints), info = all.find((p) => padKey(p) === key)
        if (!info) { list.push({ ...base, using: 'none', profileName: '', note: 'Windows ne montre pas cette manette à cet émulateur.' }); continue }
        const chosen = this.choiceFor(emulator, target, { pad: info, all, get: this.tuning.reader(emulator), aim: EXACT, style: found?.style }, null)
        list.push({ ...base, using: chosen.using, profileName: chosen.profile?.name ?? '', note: chosen.note })
      } catch (error) { list.push({ ...base, using: 'none', profileName: '', note: (error as Error).message }) }
    }
    return list
  }
  answer(emulatorId: number, key: string, answer: PadCheck['answer']): void {
    const check = this.library.padChecks().find((c) => c.emulatorId === emulatorId && c.pad === key)
    if (!check || (answer !== 'yes' && answer !== 'no' && answer !== null)) throw new UserError('INVALID', 'Aucune partie n’a encore été lancée avec cette manette.')
    this.library.setPadCheck({ ...check, answer })
  }
  private readonly pending = new Map<number, PadCheck[]>()
  private prepareChecks(game: Game, emulator: Emulator, d: Decision, lines: PadLine[]): void {
    let age = 0
    try { age = statSync(emulator.exePath).mtimeMs } catch { /* l'émulateur le dira au lancement */ }
    const old = this.library.padChecks()
    this.pending.set(game.id, d.seats.map(({ info, chosen, player }) => {
      const pad = padKey(info), writes = chosen.using === 'profile' || chosen.using === 'default'
      const print = createHash('sha1').update(JSON.stringify([age, d.target, chosen.using, player, writes ? chosen.data : null])).digest('hex').slice(0, 16)
      const state = writes ? 'written' as const : chosen.using === 'emulator' ? 'kept' as const : chosen.using === 'blocked' ? 'blocked' as const : 'unset' as const
      const before = old.find((c) => c.emulatorId === emulator.id && c.pad === pad)
      return { emulatorId: emulator.id, pad, at: Date.now(), game: game.title, state, lines: writes ? lines.length : 0, problem: writes || chosen.using === 'emulator' ? '' : chosen.note, print, answer: before?.print === print ? before.answer : null }
    }))
  }
  /** Appelé quand les fichiers de l'émulateur ont été écrits puis relus. */
  checked(game: Game, emulator: Emulator, wrong: string[] | 'busy'): void {
    for (const check of this.pending.get(game.id) ?? []) {
      const failed = check.state === 'written' && wrong.length > 0
      this.library.setPadCheck(!failed ? check : { ...check, answer: null, ...(wrong === 'busy' ? { state: 'busy', problem: `${emulator.name} servait déjà à un autre jeu : la manette n’a pas été réglée.` } : { state: 'failed', problem: `${wrong.length} réglage(s) absents du fichier de ${emulator.name} après écriture.` }) })
      if (failed && wrong !== 'busy') this.log(`Réglages de manette non retrouvés pour ${emulator.name} : ${wrong.join(', ')}`)
    }
    if (wrong !== 'busy' && wrong.length && this.pending.get(game.id)?.some((c) => c.state === 'written')) this.library.notify('error', 'Manette', `${emulator.name} n’a pas gardé les réglages de la manette. Voyez l’onglet Manettes.`)
    this.pending.delete(game.id)
  }
  async setGame(game: Game, patch: { target?: string; choice?: PadChoice | null }): Promise<void> {
    if (patch.target !== undefined) {
      if (!targetById(patch.target)) throw new UserError('INVALID', 'Manette émulée inconnue.')
      await this.keep(game, { target: patch.target, choice: null })
    }
    if (patch.choice !== undefined) await this.keep(game, { choice: patch.choice === null || typeof patch.choice !== 'number' ? patch.choice : this.library.padProfiles().some((p) => p.id === patch.choice) ? patch.choice : null })
  }

  // ─── Lancement ───────────────────────────────────────────
  /** Lignes à écrire dans les fichiers de l'émulateur pour cette partie. Un problème de manette n'empêche jamais de jouer. */
  async lines(game: Game, emulator: Emulator, raw: Get): Promise<PadLine[]> {
    this.used.delete(game.id)
    try {
      const wii = this.tuning.driver(emulator)?.id === 'dolphin' && game.platformId === 'wii'
      // Sans fichier de Wiimote, Dolphin emploie le clavier et la souris : on part de là.
      const keyboard = new Map(DOLPHIN_KEYBOARD)
      const missing = wii && raw('wiimote', 'Wiimote1', 'Device') === null && raw('wiimote', 'Wiimote1', 'Buttons/A') === null
      const get: Get = (file, section, key) => (missing && file === 'wiimote' && section === 'Wiimote1' ? keyboard.get(key) ?? null : raw(file, section, key))
      const { rumble, pointerSync, hideCursor } = this.prefs()
      const aim = pointerSync ? (await this.savedFor(game)).aim ?? EXACT : DOLPHIN_ORIGINAL
      const d = await this.decide(game, emulator, get)
      const lines: PadLine[] = d.seats.flatMap(({ player, info, chosen }) => (chosen.using === 'profile' || chosen.using === 'default'
        ? writePad(d.target!, chosen.data, { pad: info, all: d.all, get, aim, player, style: this.tuning.driver(emulator)?.style }) : []))
      this.prepareChecks(game, emulator, d, lines)
      let mouse = lines.some((l) => l.key === 'IR/Up' && l.value.includes(KEYBOARD))
      if (wii && !lines.some((l) => l.section === 'Wiimote1' && l.key === 'IR/Total Yaw') && get('wiimote', 'Wiimote1', 'Source') !== '2') {
        mouse = (get('wiimote', 'Wiimote1', 'IR/Up') ?? '').includes('Cursor')
        const put = (key: string, value: string): void => { lines.push({ file: 'wiimote', section: 'Wiimote1', key, value }) }
        if (pointerSync && mouse) {
          if (missing) for (const [key, value] of DOLPHIN_KEYBOARD) put(key, value)
          for (const [key, value] of pointerLines(aim, false)) put(key, value)
        }
      }
      if (wii && mouse && hideCursor) lines.push({ file: 'main', section: 'Interface', key: 'CursorVisibility', value: '0' })
      if (d.pad && d.using !== 'unset') this.used.set(game.id, { key: d.pad.key, name: d.pad.name, aim: null, touch: d.choice === 'emulator' ? null : PadManager.touchOf(d) })
      if (wii && mouse && pointerSync) this.used.set(game.id, { ...(this.used.get(game.id) ?? { key: '', name: '', touch: null }), aim })
      this.log(`Manette pour « ${game.title} » avec ${emulator.name} : ${d.pad ? `${d.pad.name} (${d.pad.key}), ${d.target}, ${d.using}${d.profileName && ` « ${d.profileName} »`}` : d.note || 'aucune'}, ${lines.length} ligne(s)${rumble ? '' : ', vibration coupée'}`)
      if (d.others.length) this.log(`Autres joueurs : ${d.others.map((o) => `${o.player} ${o.name} (${o.using})`).join(', ')}`)
      if (d.using === 'blocked') this.library.notify('info', 'Manette non réglée', d.note)
      if (d.using === 'unset') this.library.notify('info', 'Manette à régler', `${d.pad!.name} est branchée, mais ses boutons sont inconnus de RETRO HUB. Indiquez-les dans l’onglet Manettes.`)
      return rumble ? lines : silence(this.tuning.driver(emulator)?.id ?? null, lines, get)
    } catch (error) {
      this.log('Réglage de la manette', error)
      this.library.notify('error', 'Manette', `« ${game.title} » démarre sans le profil de la manette : ${(error as Error).message}`)
      return []
    }
  }
  private static touchOf(d: Decision): Touch | null {
    const target = targetById(d.target!)!, from = d.data?.binds.stylus?.[0]
    if (!from || !target.controls.some((c) => c.id === 'stylus')) return null
    const way = directions(from, d.data!.invert.stylus ?? '')
    return { key: d.pad!.key, index: Math.max(0, d.all.filter((p) => padKey(p) === d.pad!.key).findIndex((p) => p.id === d.info!.id)), hints: PAD_WRITERS[target.driver]!.hints, x: `${way.right},${way.left}`, y: `${way.down},${way.up}`, press: (d.data!.binds.touch ?? []).filter(isInput), speed: d.data!.speed }
  }
  /** Angles employés par la partie en cours, si son pointeur suit la souris. */
  pointer(gameId: number): PointerAim | null { return this.used.get(gameId)?.aim ?? null }
  async keepPointer(gameId: number, aim: PointerAim | null): Promise<void> { await this.keep(this.library.game(gameId), { aim }) }

  /** Surveille la manette de la partie sans l'ouvrir : l'émulateur la garde pour lui. */
  started(gameId: number, exe = ''): void {
    const pad = this.used.get(gameId)
    if (pad?.touch && exe && !this.touches.has(gameId)) try {
      this.touches.set(gameId, this.reader.touch(exe, pad.touch, (problem) => { this.touches.delete(gameId); this.log('Stylet arrêté', problem) }))
    } catch (error) { this.log('Stylet au joystick', error) }
    if (!pad?.key || this.watches.has(gameId)) return
    let baseline: string[] | null = null, wanted = '', gone = false, timer: NodeJS.Timeout | undefined
    try {
      const watch = this.reader.follow('veille', (verb, value) => {
        if (verb !== 'presentes') return
        const now = value ? value.split(',') : []
        if (!baseline) {
          baseline = now
          // Windows nomme parfois autrement une manette Xbox : on suit alors la seule qui est branchée.
          wanted = now.includes(pad.key) ? pad.key : now.length === 1 ? now[0]! : ''
          return
        }
        if (!wanted) return
        const count = (list: string[]): number => list.filter((k) => k === wanted).length
        clearTimeout(timer)
        if (count(now) < count(baseline)) {
          if (gone) { if (now.length >= baseline.length) this.events.other(gameId); return }
          // Une manette sans fil peut disparaître un instant : on attend d'en être sûr.
          timer = setTimeout(() => { gone = true; this.log(`Manette débranchée : ${pad.name}`); this.events.lost(gameId, pad.name); if (now.length >= baseline!.length) this.events.other(gameId) }, 1200)
        } else if (gone) { gone = false; this.log(`Manette rebranchée : ${pad.name}`); this.events.back(gameId, pad.name) }
      }, () => this.watches.delete(gameId))
      this.watches.set(gameId, () => { clearTimeout(timer); watch.stop() })
    } catch (error) { this.log('Surveillance de la manette', error) }
  }
  ended(gameId: number): void { this.touches.get(gameId)?.(); this.touches.delete(gameId); this.watches.get(gameId)?.(); this.watches.delete(gameId); this.used.delete(gameId) }
  dispose(): void { this.follow(false); for (const id of [...this.watches.keys(), ...this.touches.keys()]) this.ended(id); this.reader.dispose() }
}
