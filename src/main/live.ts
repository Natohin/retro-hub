import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, globalShortcut, screen } from 'electron'
import { fromLevel, toLevel, type LaunchPrefs, type LiveSession } from '@shared/tuning'
import type { Emulator, Game } from '@shared/types'
import type { Library } from './core/database'
import { Companion } from './core/companion'
import { UserError } from './core/errors'
import type { TuningManager } from './core/tuning'

const here = dirname(fileURLToPath(import.meta.url))
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

interface Live { game: Game; emulator: Emulator | null; companion: Companion | null; level: number; savedLevel: number; paused: boolean; fullscreen: boolean | null; closing: boolean }

/** Parties en cours : volume, pause, raccourcis de l'émulateur et menu affiché par-dessus le jeu. */
export class LiveGames {
  private readonly games = new Map<number, Live>()
  private overlay: BrowserWindow | null = null
  private open = false
  private shortcut = ''

  constructor(
    private readonly library: Library, private readonly tuning: TuningManager, private readonly prefs: () => LaunchPrefs,
    /** Compagnon prêt à démarrer ; null s'il n'a pas pu être installé. */
    readonly companionExe: string | null,
    private readonly devUrl: string | undefined, private readonly log: (text: string, error?: unknown) => void
  ) {}

  // ─── Suivi des parties ───────────────────────────────────
  started(game: Game, emulator: Emulator | null, pid: number): void {
    const noted = this.tuning.levelOf(game.id)
    const live: Live = { game, emulator, companion: null, level: noted?.level ?? 1, savedLevel: noted?.level ?? 1, paused: false, fullscreen: null, closing: false }
    this.games.delete(game.id)
    this.games.set(game.id, live)
    if (this.companionExe) try {
      live.companion = new Companion(this.companionExe, pid, noted?.windows ?? null, (verb, value) => {
        if (verb === 'ready') this.refresh()
        // Volume de Windows d'avant la partie : gardé pour le rendre même après un redémarrage de RETRO HUB.
        if (verb === 'original') this.tuning.noteWindows(game.id, Number(value))
        if (verb === 'sound' || verb === 'volume') {
          const level = Number(value)
          if (verb === 'sound' && noted?.relative && noted.windows === undefined) live.savedLevel = level
          live.level = level
          this.tuning.noteLevel(game.id, level)
          this.refresh()
        }
        if (verb === 'paused') { live.paused = value === '1'; this.refresh() }
        if (verb === 'menu') void this.show(true)
      })
      live.companion.tell(`${noted?.relative && noted.windows === undefined ? 'relative' : 'volume'} ${live.level}`)
      live.companion.tell(`pad ${this.prefs().menuPad}`)
    } catch (error) { this.log('Compagnon de partie', error) }
    this.followShortcut()
  }

  ended(gameId: number): void {
    const front = this.front()
    this.games.delete(gameId)
    if (front?.game.id === gameId && this.open) this.hide()
    this.followShortcut()
  }

  /** Après un changement des réglages globaux. */
  prefsChanged(): void {
    this.followShortcut()
    for (const { companion } of this.games.values()) companion?.tell(`pad ${this.prefs().menuPad}`)
  }
  private followShortcut(): void {
    const wanted = this.games.size ? this.prefs().menuKey : ''
    if (wanted === this.shortcut) return
    if (this.shortcut) globalShortcut.unregister(this.shortcut)
    this.shortcut = ''
    if (!wanted) return
    let ok = false
    try { ok = globalShortcut.register(wanted, () => void (this.open ? this.resume() : this.show(false))) } catch { /* combinaison refusée */ }
    if (ok) this.shortcut = wanted
    else this.library.notify('error', 'Menu pendant la partie', `Le raccourci ${wanted} est déjà pris par un autre programme. Choisissez-en un autre dans les réglages.`)
  }

  /** La partie lancée en dernier. */
  private front(): Live | null { return [...this.games.values()].at(-1) ?? null }
  private need(): Live { return this.front() ?? (() => { throw new UserError('NOT_RUNNING', 'Aucune partie en cours.') })() }
  private helper(live: Live): Companion {
    if (!live.companion?.ready) throw new UserError('NO_COMPANION', 'Le contrôle de la partie n’a pas pu démarrer sur cet ordinateur.')
    return live.companion
  }
  private refresh(): void { if (this.overlay && !this.overlay.isDestroyed()) this.overlay.webContents.send('rh:changed') }

  session(): LiveSession | null {
    const live = this.front()
    if (!live) return null
    const actions = live.emulator ? this.tuning.actions(live.emulator) : { fullscreen: null, live: [] }
    return {
      gameId: live.game.id, title: live.game.title, emulatorName: live.emulator?.name ?? 'l’émulateur', profileName: live.emulator ? this.tuning.profileName(live.game.id, live.emulator.id) : '',
      volume: fromLevel(live.level), savedVolume: fromLevel(live.savedLevel), paused: live.paused, fullscreen: live.fullscreen, canFullscreen: actions.fullscreen !== null, actions: actions.live, ready: live.companion?.ready ?? false, closing: live.closing
    }
  }

  // ─── Ordres ──────────────────────────────────────────────
  setVolume(volume: number): void {
    const live = this.need()
    live.level = toLevel(volume)
    this.helper(live).tell(`volume ${live.level}`)
  }
  /** Renvoie le volume à enregistrer pour ce jeu. */
  keepVolume(): { gameId: number; volume: number } {
    const live = this.need()
    live.savedLevel = live.level
    this.refresh()
    return { gameId: live.game.id, volume: fromLevel(live.level) }
  }
  async pause(on: boolean): Promise<void> { await this.helper(this.need()).ask(`pause ${on ? 1 : 0}`, 'paused') }

  async action(id: string): Promise<void> {
    const live = this.need()
    const helper = this.helper(live)
    const actions = live.emulator ? this.tuning.actions(live.emulator) : { fullscreen: null, live: [] }
    const keys = id === 'fullscreen' ? actions.fullscreen : actions.live.find((a) => a.id === id)?.keys
    if (!keys) throw new UserError('INVALID', 'Cette action n’existe pas pour cet émulateur.')
    this.tuning.touched(live.game.id, live.emulator!, id)
    const paused = live.paused
    // Un jeu figé ne lit pas le clavier : il est réveillé le temps de recevoir la touche.
    if (paused) await helper.ask('pause 0', 'paused')
    const answer = await helper.ask(`keys ${keys}`, 'keys')
    if (answer !== 'sent') throw new UserError('NOT_SENT', 'Windows n’a pas laissé RETRO HUB envoyer cette commande au jeu.')
    await wait(id === 'fullscreen' ? 700 : 250)
    if (id === 'fullscreen') {
      // Certains émulateurs (Dolphin) mettent plus d'une seconde à changer de mode.
      const before = live.fullscreen
      await this.place(live)
      for (let i = 0; i < 8 && live.fullscreen === before; i++) { await wait(250); await this.place(live) }
    }
    if (paused) await helper.ask('pause 1', 'paused')
    if (this.open) this.raise(live)
    this.refresh()
  }

  /** Demande d'abord une fermeture normale : l'émulateur enregistre et peut poser sa propre question. */
  async quit(force: boolean): Promise<void> {
    const live = this.need()
    const helper = this.helper(live)
    live.closing = true
    this.hide()
    await helper.ask(force ? 'kill' : 'close', force ? 'killed' : 'closing')
  }

  // ─── Menu ────────────────────────────────────────────────
  private async place(live: Live): Promise<void> {
    const [left, top, width, height, state] = (await live.companion?.ask('window', 'window'))?.split(' ') ?? []
    live.fullscreen = state ? state === 'full' : null
    const bounds = state ? screen.screenToDipRect(null, { x: Number(left), y: Number(top), width: Number(width), height: Number(height) }) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds
    this.overlay?.setBounds(bounds)
  }
  private raise(live: Live): void {
    if (!this.overlay) return
    this.overlay.setAlwaysOnTop(true, 'screen-saver')
    this.overlay.focus()
    // Windows refuse souvent qu'un programme prenne la main sur un jeu : le compagnon l'obtient pour nous.
    live.companion?.tell(`raise ${this.overlay.getNativeWindowHandle().readBigUInt64LE()}`)
  }

  private async window(): Promise<BrowserWindow> {
    if (this.overlay && !this.overlay.isDestroyed()) return this.overlay
    const created = new BrowserWindow({
      show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, title: 'RETRO HUB, partie en cours',
      webPreferences: { preload: join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }
    })
    created.removeMenu()
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    created.webContents.on('will-navigate', (event) => event.preventDefault())
    created.on('closed', () => { this.overlay = null; this.open = false })
    this.overlay = created
    await (this.devUrl ? created.loadURL(`${this.devUrl}/overlay.html`) : created.loadFile(join(here, '../renderer/overlay.html')))
    return created
  }

  /** « pad » : ouvert à la manette. Le jeu la lit aussi, il est donc figé le temps du menu. */
  async show(pad: boolean): Promise<void> {
    const live = this.front()
    if (!live || this.open) return
    this.open = true
    try {
      const window = await this.window()
      await this.place(live)
      if (pad || this.prefs().menuPauses) await live.companion?.ask('pause 1', 'paused')
      if (!this.games.has(live.game.id)) return this.hide()
      this.refresh()
      window.show()
      this.raise(live)
    } catch (error) { this.open = false; this.log('Menu de partie', error) }
  }
  private hide(): void { this.open = false; if (this.overlay && !this.overlay.isDestroyed()) this.overlay.hide() }

  /** Ferme le menu et rend la main au jeu, en le réveillant s'il était figé. */
  async resume(): Promise<void> {
    this.hide()
    await this.front()?.companion?.ask('focus', 'focus')
  }
  /** Ferme le menu pour ouvrir RETRO HUB ; un jeu figé le reste. */
  leave(): void { this.hide() }
  owns(frame: unknown): boolean { return this.overlay !== null && !this.overlay.isDestroyed() && frame === this.overlay.webContents.mainFrame }

  dispose(): void {
    if (this.shortcut) globalShortcut.unregister(this.shortcut)
    this.shortcut = ''
    if (this.overlay && !this.overlay.isDestroyed()) this.overlay.destroy()
  }
}
