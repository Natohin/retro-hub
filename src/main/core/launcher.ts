import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import type { Emulator, Game, Platform } from '@shared/types'
import { buildArgs, checkTemplate, needsCore } from './args'
import type { Library } from './database'
import { UserError } from './errors'
import { read3dsHeader } from './n3ds'

const TICK_MS = 15_000
/** En dessous de cette durée, une fermeture avec un code d'erreur est un échec de lancement. */
const EARLY_EXIT_SECONDS = 10

export interface LaunchPlan { exe: string; args: string[]; emulatorName: string; emulator: Emulator }

/** Travail autour d'une partie : réglages avant le lancement, suivi pendant, remise en état après. */
export interface LaunchHooks {
  /** Renvoie des arguments à ajouter. */
  prepare(game: Game, emulator: Emulator): Promise<string[]>
  started(game: Game, emulator: Emulator | null, pid: number): void
  ended(gameId: number): void
}
const NO_HOOKS: LaunchHooks = { prepare: async () => [], started: () => {}, ended: () => {} }

/** Partie en cours, notée sur le disque pour être reconnue si RETRO HUB est fermé puis rouvert. */
interface Ongoing { gameId: number; session: number; pid: number; exe: string; startedAt: number }
const POLL_MS = 2000

/** Vrai si ce numéro de processus est toujours celui de cet émulateur : Windows réutilise les numéros. */
function isStill({ pid, exe }: Ongoing): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15_000 }, (error, out) =>
      resolve(!error && out.toLowerCase().includes(`"${basename(exe).toLowerCase()}","${pid}"`)))
  })
}
const seen = new Map<string, { at: number; open: boolean }>()
/** Vrai si ce programme est ouvert, par RETRO HUB ou non. Réponse gardée une seconde. */
export function isProgramOpen(exe: string): Promise<boolean> {
  const name = basename(exe).toLowerCase()
  const known = seen.get(name)
  if (known && Date.now() - known.at < 1000) return Promise.resolve(known.open)
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FI', `IMAGENAME eq ${basename(exe)}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15_000 }, (error, out) => {
      const open = !error && out.toLowerCase().includes(`"${name}"`)
      seen.set(name, { at: Date.now(), open })
      resolve(open)
    })
  })
}
const isAlive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' } }

/**
 * Démarre un programme sans passer par un interpréteur de commandes.
 * « detached » : sans lui, Windows fermerait le jeu en même temps que RETRO HUB.
 */
export function start(exe: string, args: string[]): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd: dirname(exe), stdio: 'ignore', shell: false, detached: true })
    child.unref()
    child.once('spawn', () => resolve(child))
    child.once('error', (error) => reject(new UserError('SPAWN_FAILED', `Windows n’a pas pu démarrer ${exe} : ${error.message}`)))
  })
}

export class Launcher {
  private readonly running = new Map<number, { finish: () => void }>()
  private ongoing: Ongoing[] = []

  constructor(
    private readonly library: Library,
    private readonly platforms: Platform[],
    private readonly onChanged: () => void,
    /** Appelé quand l'émulateur se ferme, une fois le temps de jeu enregistré. */
    private readonly onFinished: (gameId: number) => void = () => {},
    /** Permet au Modding Studio de fournir la copie modifiée du jeu. */
    private readonly romFor: (game: Game) => Promise<string> = async (game) => game.path,
    /** Fichier où noter les parties en cours. */
    private readonly journal: string | null = null,
    private readonly hooks: LaunchHooks = NO_HOOKS
  ) {}

  private note(ongoing: Ongoing[]): void {
    this.ongoing = ongoing
    if (this.journal) try { writeFileSync(this.journal, JSON.stringify(ongoing)) } catch { /* le jeu passe avant ce suivi */ }
  }

  /** Au démarrage : reprend le suivi des jeux restés ouverts, et termine proprement ceux fermés entre-temps. */
  async resume(): Promise<void> {
    let noted: Ongoing[] = []
    try { noted = this.journal ? JSON.parse(readFileSync(this.journal, 'utf8')) as Ongoing[] : [] } catch { return }
    if (!Array.isArray(noted) || !noted.length) return
    const known = new Set(this.library.gameFiles().map((g) => g.id))
    const valid = noted.filter((o) => known.has(o?.gameId) && [o.pid, o.session, o.startedAt].every(Number.isSafeInteger) && typeof o.exe === 'string' && !this.running.has(o.gameId))
    // Réservés avant l'attente : le jeu ne peut pas être lancé une seconde fois pendant la vérification.
    for (const o of valid) this.running.set(o.gameId, { finish: () => {} })
    this.note([...this.ongoing, ...valid])
    const ended = (o: Ongoing): void => {
      this.running.delete(o.gameId)
      this.note(this.ongoing.filter((other) => other.session !== o.session))
      this.hooks.ended(o.gameId)
      this.onChanged()
      this.onFinished(o.gameId)
    }
    await Promise.all(valid.map(async (o) => {
      // Fermé pendant l'absence de RETRO HUB : l'heure de fin est inconnue, le temps déjà noté est gardé.
      if (!await isStill(o)) return ended(o)
      const finish = this.track(o)
      this.hooks.started(this.library.game(o.gameId), this.library.emulators().find((e) => e.exePath === o.exe) ?? null, o.pid)
      const poll = setInterval(() => {
        if (!this.running.has(o.gameId)) return clearInterval(poll)
        if (isAlive(o.pid)) return
        clearInterval(poll)
        finish()
        ended(o)
      }, POLL_MS)
    }))
    this.onChanged()
  }

  /** Enregistre régulièrement le temps de jeu : il survit à une fermeture de RETRO HUB. */
  private track(o: Ongoing): () => number {
    const save = (): number => {
      const seconds = Math.max(0, Math.round((Date.now() - o.startedAt) / 1000))
      this.library.setSessionSeconds(o.session, seconds)
      return seconds
    }
    const timer = setInterval(save, TICK_MS)
    const finish = (): number => { clearInterval(timer); this.running.delete(o.gameId); return save() }
    this.running.set(o.gameId, { finish })
    return finish
  }

  runningIds(): number[] { return [...this.running.keys()] }

  /** Émulateur choisi pour ce jeu, sinon celui de sa console ; null si aucun. */
  emulatorFor(game: Game): Emulator | null {
    const emulators = this.library.emulators()
    return (game.emulatorId !== null ? emulators.find((e) => e.id === game.emulatorId)
      : emulators.find((e) => e.platforms.some((p) => p.platformId === game.platformId && p.isDefault))) ?? null
  }

  plan(gameId: number, rom?: string): LaunchPlan {
    const game = this.library.game(gameId)
    const platform = this.platforms.find((p) => p.id === game.platformId)
    if (!platform) throw new UserError('NO_PLATFORM', `Indiquez d’abord la console de « ${game.title} » dans les paramètres du jeu.`)
    if (!existsSync(game.path)) throw new UserError('GAME_MISSING', `Le fichier du jeu est introuvable : ${game.path}`)

    const emulator = this.emulatorFor(game)
    if (!emulator) throw new UserError('NO_EMULATOR', `Aucun émulateur n’est configuré pour ${platform.name}.`)
    if (!existsSync(emulator.exePath)) throw new UserError('EMULATOR_MISSING', `${emulator.name} est introuvable : ${emulator.exePath}`)

    const template = game.launchArgs || emulator.args
    const problem = checkTemplate(template)
    if (problem) throw new UserError('BAD_ARGS', problem)
    const core = emulator.platforms.find((p) => p.platformId === platform.id)?.core ?? ''
    if (needsCore(template) && !(core && existsSync(core))) {
      throw new UserError('CORE_MISSING', `Choisissez le cœur ${emulator.name} à utiliser pour ${platform.name}.`)
    }
    return { exe: emulator.exePath, args: buildArgs(template, { rom: rom ?? game.path, core, exe: emulator.exePath }), emulatorName: emulator.name, emulator }
  }

  async play(gameId: number): Promise<void> {
    if (this.running.has(gameId)) throw new UserError('ALREADY_RUNNING', 'Ce jeu est déjà en cours.')
    this.plan(gameId)
    const game = this.library.game(gameId)
    // Réservé avant l'attente : un double clic ne lance pas deux émulateurs.
    this.running.set(gameId, { finish: () => {} })
    let child: ChildProcess
    let plan: LaunchPlan
    let rom: string
    try {
      rom = await this.romFor(game)
      plan = this.plan(gameId, rom)
      child = await start(plan.exe, [...await this.hooks.prepare(game, plan.emulator), ...plan.args])
    } catch (error) {
      this.hooks.ended(gameId)
      this.running.delete(gameId)
      throw error
    }
    if (game.platformId === '3ds' && (await read3dsHeader(rom))?.encrypted) {
      this.library.notify('info', `« ${game.title} » est chiffré`,
        `Si ${plan.emulatorName} reste sur un écran vide, c’est qu’il ne peut pas lire cette copie. Le lancement lui-même a fonctionné.`)
    }
    const ongoing: Ongoing = { gameId, session: this.library.startSession(gameId, plan.emulatorName), pid: child.pid!, exe: plan.exe, startedAt: Date.now() }
    const finish = this.track(ongoing)
    this.note([...this.ongoing, ongoing])
    this.hooks.started(game, plan.emulator, ongoing.pid)
    child.once('exit', (code) => {
      if (!this.running.has(gameId)) return
      const seconds = finish()
      this.note(this.ongoing.filter((other) => other !== ongoing))
      this.hooks.ended(gameId)
      if (code !== 0 && seconds < EARLY_EXIT_SECONDS) {
        this.library.notify('error', `${plan.emulatorName} s’est fermé aussitôt`,
          `Code ${code ?? 'inconnu'}. Vérifiez les arguments, le BIOS éventuel et le format du jeu.`)
      }
      this.onChanged()
      this.onFinished(gameId)
    })
    this.onChanged()
  }

  /** À la fermeture de RETRO HUB : le jeu continue, son temps est enregistré jusqu'ici. */
  dispose(): void { for (const session of [...this.running.values()]) session.finish() }
}
