import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import {
  choiceKey, cleanData, defaultData, familyOf, FAMILY_NAMES, padKey, targetById, targetsOf,
  type GamePad, type PadChoice, type PadFamily, type PadInfo, type PadNews, type PadPrefs, type PadProfile, type PadState, type PadsView, type PadTarget, type SeenPad
} from '@shared/pads'
import { DOLPHIN_ORIGINAL, EXACT, type PointerAim } from '@shared/pointer'
import type { Emulator, Game } from '@shared/types'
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
  dispose(): void { for (const child of this.children) child.kill() }
}

/** Ce qui a été décidé pour un jeu. */
interface Decision extends GamePad { info: PadInfo | null; all: PadInfo[]; profile: PadProfile | null }
interface Used { key: string; name: string; aim: PointerAim | null }
export interface PadEvents { lost(gameId: number, name: string): void; back(gameId: number, name: string): void; other(gameId: number): void }

const MAX_PROFILES = 200
/** Fichier de profils échangé entre deux ordinateurs. */
export const PADS_EXTENSION = 'rhpads'

/** Manettes : détection, profils par manette émulée, choix automatique au lancement et surveillance pendant la partie. */
export class PadManager {
  private live: ReturnType<PadReader['follow']> | null = null
  private readonly used = new Map<number, Used>()
  private readonly watches = new Map<number, () => void>()

  constructor(
    private readonly library: Library, private readonly tuning: TuningManager, private readonly reader: PadReader,
    private readonly prefs: () => PadPrefs, private readonly send: (news: PadNews) => void, private readonly events: PadEvents, private readonly log: Log
  ) {}

  // ─── Onglet Manettes ─────────────────────────────────────
  view(): PadsView {
    return {
      problem: null, profiles: this.library.padProfiles(), choices: this.library.padChoices(), seen: this.library.seenPads(), prefs: this.prefs(),
      emulators: this.library.emulators().map((e) => { const driver = this.tuning.driver(e)?.id ?? null; const platforms = e.platforms.map((p) => p.platformId); return { id: e.id, name: e.name, driver, platforms, targets: targetsOf(driver).filter((t) => t.platforms.some((p) => platforms.includes(p))).map((t) => t.id) } })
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
  choose(target: string, key: string, choice: PadChoice): void {
    if (!targetById(target) || !this.library.seenPads().some((p) => p.key === key)) throw new UserError('INVALID', 'Manette inconnue.')
    this.library.setPadChoice(target, key, this.cleanChoice(target, choice))
  }
  private cleanChoice(target: string, choice: PadChoice): PadChoice {
    if (choice === 'auto' || choice === 'emulator' || this.library.padProfiles().some((p) => p.id === choice && p.target === target)) return choice
    throw new UserError('INVALID', 'Ce profil n’existe plus.')
  }
  exportText(ids: number[]): string {
    const profiles = this.library.padProfiles().filter((p) => ids.includes(p.id)).map(({ target, family, name, data }) => ({ target, family, name, data }))
    if (!profiles.length) throw new UserError('INVALID', 'Aucun profil à enregistrer.')
    return JSON.stringify({ format: 'retro-hub-manettes', version: 1, profiles }, null, 2)
  }
  /** Ajoute les profils d'un fichier sans jamais en remplacer un. */
  importText(text: string): number {
    let read: { format?: unknown; profiles?: unknown } = {}
    try { read = JSON.parse(text.replace(/^\uFEFF/, '')) as typeof read } catch { /* refusé juste après */ }
    if (read?.format !== 'retro-hub-manettes' || !Array.isArray(read.profiles)) throw new UserError('INVALID', 'Ce fichier ne contient pas de profils de manette RETRO HUB.')
    const incoming = (read.profiles as Omit<PadProfile, 'id'>[]).slice(0, MAX_PROFILES).map((p) => ({ ...PadManager.check(p), raw: p.data }))
    return this.library.transaction(() => {
      let added = 0
      for (const { target, family, name, raw } of incoming) {
        const data = cleanData(target, raw)
        const same = this.library.padProfiles().filter((p) => p.target === target.id && p.family === family)
        if (same.some((p) => JSON.stringify(p.data) === JSON.stringify(data) && p.name === name)) continue
        if (this.library.padProfiles().length >= MAX_PROFILES) throw new UserError('INVALID', `${MAX_PROFILES} profils au maximum.`)
        let free = name
        for (let n = 2; same.some((p) => p.name.toLowerCase() === free.toLowerCase()); n++) free = `${name.slice(0, 34)} (${n})`
        this.library.addPadProfile({ target: target.id, family, name: free, data })
        added++
      }
      return added
    })
  }

  // ─── Choix pour un jeu ───────────────────────────────────
  private async decide(game: Game, emulator: Emulator, get: Get): Promise<Decision> {
    const driver = this.tuning.driver(emulator)?.id ?? null
    const targets = targetsOf(driver, game.platformId)
    const saved = this.library.gamePad(game.id)
    const none: Decision = { targets: targets.map((t) => t.id), target: null, pad: null, choice: null, using: 'none', profileName: '', profiles: [], pointer: driver === 'dolphin' && game.platformId === 'wii', calibrated: saved.aim !== null, note: '', info: null, all: [], profile: null }
    const target = targets.find((t) => t.id === saved.target) ?? targets[0]
    if (!target) return { ...none, note: driver ? '' : `${emulator.name} gère lui-même ses manettes.` }
    const blocked = this.tuning.blocked(emulator)
    if (blocked) return { ...none, target: target.id, using: 'blocked', note: blocked }
    const writer = PAD_WRITERS[target.driver]!
    let all: PadInfo[]
    try { all = await this.reader.list(writer.hints) } catch (error) { this.log('Lecture des manettes', error); return { ...none, target: target.id, note: (error as Error).message } }
    this.note(all)
    if (!all.length) return { ...none, target: target.id, note: 'Aucune manette branchée.' }
    const choices = this.library.padChoices(), profiles = this.library.padProfiles().filter((p) => p.target === target.id)
    const info = all.find((p) => padKey(p) === this.prefs().preferred) ?? all.find((p) => typeof choices[choiceKey(target.id, padKey(p))] === 'number') ?? all[0]!
    const pad = PadManager.seen(info)
    const fits = profiles.filter((p) => p.family === pad.family)
    const valid = (choice: PadChoice | null | undefined): PadChoice | null => (typeof choice === 'number' ? (fits.some((p) => p.id === choice) ? choice : null) : choice ?? null)
    const own = valid(saved.choice)
    const choice = own ?? valid(choices[choiceKey(target.id, pad.key)]) ?? 'auto'
    const base = { ...none, target: target.id, pad, choice: own, profiles: fits.map(({ id, name }) => ({ id, name })), info, all }
    const style = this.tuning.driver(emulator)?.style, ctx: PadContext = { pad: info, all, get, aim: EXACT, style }
    if (choice === 'emulator') return { ...base, using: 'emulator', note: `Réglages de ${emulator.name}.` }
    const refused = writer.refuse?.(ctx)
    if (refused) return { ...base, using: 'emulator', note: refused }
    const profile = fits.find((p) => p.id === choice)
    if (profile) return { ...base, using: 'profile', profileName: profile.name, profile }
    if (writer.bound(ctx) || get('wiimote', 'Wiimote1', 'Source') === '2') return { ...base, using: 'emulator', note: `Manette déjà réglée dans ${emulator.name} : ses réglages sont gardés.` }
    if (!info.known) return { ...base, using: 'unset', note: 'Cette manette est inconnue : indiquez ses boutons dans l’onglet Manettes.' }
    return { ...base, using: 'default', note: 'Correspondance proposée par RETRO HUB.' }
  }
  async gamePad(game: Game, emulator: Emulator): Promise<GamePad> {
    const { info: _, all: __, profile: ___, ...view } = await this.decide(game, emulator, this.tuning.reader(emulator))
    return view
  }
  setGame(game: Game, patch: { target?: string; choice?: PadChoice | null }): void {
    if (patch.target !== undefined) {
      if (!targetById(patch.target)) throw new UserError('INVALID', 'Manette émulée inconnue.')
      this.library.setGamePad(game.id, { target: patch.target, choice: null })
    }
    if (patch.choice !== undefined) this.library.setGamePad(game.id, { choice: patch.choice === null || typeof patch.choice !== 'number' ? patch.choice : this.library.padProfiles().some((p) => p.id === patch.choice) ? patch.choice : null })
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
      const aim = pointerSync ? this.library.gamePad(game.id).aim ?? EXACT : DOLPHIN_ORIGINAL
      const d = await this.decide(game, emulator, get)
      const lines: PadLine[] = d.info && (d.using === 'profile' || d.using === 'default')
        ? writePad(d.target!, d.profile?.data ?? defaultData(targetById(d.target!)!, d.pad!.family), { pad: d.info, all: d.all, get, aim, style: this.tuning.driver(emulator)?.style }) : []
      let mouse = lines.some((l) => l.key === 'IR/Up' && l.value.includes(KEYBOARD))
      if (wii && !lines.some((l) => l.key === 'IR/Total Yaw') && get('wiimote', 'Wiimote1', 'Source') !== '2') {
        mouse = (get('wiimote', 'Wiimote1', 'IR/Up') ?? '').includes('Cursor')
        const put = (key: string, value: string): void => { lines.push({ file: 'wiimote', section: 'Wiimote1', key, value }) }
        if (pointerSync && mouse) {
          if (missing) for (const [key, value] of DOLPHIN_KEYBOARD) put(key, value)
          for (const [key, value] of pointerLines(aim, false)) put(key, value)
        }
      }
      if (wii && mouse && hideCursor) lines.push({ file: 'main', section: 'Interface', key: 'CursorVisibility', value: '0' })
      if (d.pad && d.using !== 'unset') this.used.set(game.id, { key: d.pad.key, name: d.pad.name, aim: null })
      if (wii && mouse && pointerSync) this.used.set(game.id, { ...(this.used.get(game.id) ?? { key: '', name: '' }), aim })
      this.log(`Manette pour « ${game.title} » avec ${emulator.name} : ${d.pad ? `${d.pad.name} (${d.pad.key}), ${d.target}, ${d.using}${d.profileName && ` « ${d.profileName} »`}` : d.note || 'aucune'}, ${lines.length} ligne(s)${rumble ? '' : ', vibration coupée'}`)
      if (d.using === 'unset') this.library.notify('info', 'Manette à régler', `${d.pad!.name} est branchée, mais ses boutons sont inconnus de RETRO HUB. Indiquez-les dans l’onglet Manettes.`)
      return rumble ? lines : silence(this.tuning.driver(emulator)?.id ?? null, lines, get)
    } catch (error) {
      this.log('Réglage de la manette', error)
      this.library.notify('error', 'Manette', `« ${game.title} » démarre sans le profil de la manette : ${(error as Error).message}`)
      return []
    }
  }
  /** Angles employés par la partie en cours, si son pointeur suit la souris. */
  pointer(gameId: number): PointerAim | null { return this.used.get(gameId)?.aim ?? null }
  keepPointer(gameId: number, aim: PointerAim | null): void { this.library.setGamePad(gameId, { aim }) }

  /** Surveille la manette de la partie sans l'ouvrir : l'émulateur la garde pour lui. */
  started(gameId: number): void {
    const pad = this.used.get(gameId)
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
  ended(gameId: number): void { this.watches.get(gameId)?.(); this.watches.delete(gameId); this.used.delete(gameId) }
  dispose(): void { this.follow(false); for (const id of [...this.watches.keys()]) this.ended(id); this.reader.dispose() }
}
