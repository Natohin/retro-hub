import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Game, Platform } from '@shared/types'
import { buildArgs, checkTemplate, needsCore } from './args'
import type { Library } from './database'
import { UserError } from './errors'
import { read3dsHeader } from './n3ds'

const TICK_MS = 15_000
/** En dessous de cette durée, une fermeture avec un code d'erreur est un échec de lancement. */
const EARLY_EXIT_SECONDS = 10

export interface LaunchPlan { exe: string; args: string[]; emulatorName: string }

/** Démarre un programme sans passer par un interpréteur de commandes. */
export function start(exe: string, args: string[]): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd: dirname(exe), stdio: 'ignore', shell: false })
    child.once('spawn', () => resolve(child))
    child.once('error', (error) => reject(new UserError('SPAWN_FAILED', `Windows n’a pas pu démarrer ${exe} : ${error.message}`)))
  })
}

export class Launcher {
  private readonly running = new Map<number, { finish: () => void }>()

  constructor(
    private readonly library: Library,
    private readonly platforms: Platform[],
    private readonly onChanged: () => void,
    /** Appelé quand l'émulateur se ferme, une fois le temps de jeu enregistré. */
    private readonly onFinished: (gameId: number) => void = () => {},
    /** Permet au Modding Studio de fournir la copie modifiée du jeu. */
    private readonly romFor: (game: Game) => Promise<string> = async (game) => game.path
  ) {}

  runningIds(): number[] { return [...this.running.keys()] }

  plan(gameId: number, rom?: string): LaunchPlan {
    const game = this.library.game(gameId)
    const platform = this.platforms.find((p) => p.id === game.platformId)
    if (!platform) throw new UserError('NO_PLATFORM', `Indiquez d’abord la console de « ${game.title} » dans les paramètres du jeu.`)
    if (!existsSync(game.path)) throw new UserError('GAME_MISSING', `Le fichier du jeu est introuvable : ${game.path}`)

    const emulators = this.library.emulators()
    const emulator = game.emulatorId !== null
      ? emulators.find((e) => e.id === game.emulatorId)
      : emulators.find((e) => e.platforms.some((p) => p.platformId === platform.id && p.isDefault))
    if (!emulator) throw new UserError('NO_EMULATOR', `Aucun émulateur n’est configuré pour ${platform.name}.`)
    if (!existsSync(emulator.exePath)) throw new UserError('EMULATOR_MISSING', `${emulator.name} est introuvable : ${emulator.exePath}`)

    const template = game.launchArgs || emulator.args
    const problem = checkTemplate(template)
    if (problem) throw new UserError('BAD_ARGS', problem)
    const core = emulator.platforms.find((p) => p.platformId === platform.id)?.core ?? ''
    if (needsCore(template) && !(core && existsSync(core))) {
      throw new UserError('CORE_MISSING', `Choisissez le cœur ${emulator.name} à utiliser pour ${platform.name}.`)
    }
    return { exe: emulator.exePath, args: buildArgs(template, { rom: rom ?? game.path, core, exe: emulator.exePath }), emulatorName: emulator.name }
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
      child = await start(plan.exe, plan.args)
    } catch (error) {
      this.running.delete(gameId)
      throw error
    }
    if (game.platformId === '3ds' && (await read3dsHeader(rom))?.encrypted) {
      this.library.notify('info', `« ${game.title} » est chiffré`,
        `Si ${plan.emulatorName} reste sur un écran vide, c’est qu’il ne peut pas lire cette copie. Le lancement lui-même a fonctionné.`)
    }
    const session = this.library.startSession(gameId, plan.emulatorName)
    const startedAt = performance.now()
    const save = (): number => {
      const seconds = Math.round((performance.now() - startedAt) / 1000)
      this.library.setSessionSeconds(session, seconds)
      return seconds
    }
    // Enregistré régulièrement : le temps de jeu survit à une fermeture de RETRO HUB.
    const timer = setInterval(save, TICK_MS)
    const finish = (): number => { clearInterval(timer); this.running.delete(gameId); return save() }
    this.running.set(gameId, { finish })
    child.once('exit', (code) => {
      if (!this.running.has(gameId)) return
      const seconds = finish()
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
