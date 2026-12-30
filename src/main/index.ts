import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } from 'electron'
import { API_METHODS, MENU_METHODS } from '@shared/api'
import { BUILTIN_PRESETS } from '@shared/emulator-presets'
import { BUILTIN_PLATFORMS } from '@shared/platforms'
import { BUILTIN_THEMES } from '@shared/themes'
import type { Result } from '@shared/types'
import { Config, findHome, loadPlatforms, loadPresets, loadThemes, MARKER, prepareHome } from './core/config'
import { CoverFinder } from './core/covers'
import { Library } from './core/database'
import { ARCHIVES, Detector } from './core/detect'
import { UserError } from './core/errors'
import { isProgramOpen, Launcher } from './core/launcher'
import { placeCompanion } from './core/companion'
import { TuningManager } from './core/tuning'
import { PadManager, PadReader } from './core/pads'
import { ModManager } from './core/mods'
import { Unpacker } from './core/packed'
import { PluginManager } from './core/plugins'
import { SaveManager } from './core/saves'
import { Scanner } from './core/scanner'
import { FolderWatcher } from './core/watcher'
import { createHandlers } from './handlers'
import { LiveGames } from './live'
import { log, openLog } from './log'
import { SandboxHost } from './plugin-host'

const here = dirname(fileURLToPath(import.meta.url))
const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
let window: BrowserWindow | null = null

protocol.registerSchemesAsPrivileged([
  { scheme: 'rh-cover', privileges: { standard: true, secure: true } }, { scheme: 'rh-plugin', privileges: { standard: true, secure: true } }
])

/** Version installée hors du dossier RETRO HUB : l'utilisateur désigne ce dossier une seule fois. */
async function askHome(): Promise<string | null> {
  const pointer = join(app.getPath('appData'), 'RETRO HUB', 'emplacement.txt')
  if (existsSync(pointer)) {
    const saved = readFileSync(pointer, 'utf8').trim()
    if (existsSync(join(saved, MARKER))) return saved
  }
  const { response } = await dialog.showMessageBox({
    type: 'question', title: 'RETRO HUB', message: 'Où se trouve votre dossier RETRO HUB ?',
    detail: 'Choisissez un dossier RETRO HUB existant, ou un dossier vide qui accueillera la base, les jeux et les sauvegardes.',
    buttons: ['Choisir un dossier…', 'Quitter'], cancelId: 1
  })
  if (response === 1) return null
  const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
  if (canceled || !filePaths[0]) return null
  mkdirSync(dirname(pointer), { recursive: true })
  writeFileSync(pointer, filePaths[0])
  return filePaths[0]
}

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1360, height: 840, minWidth: 820, minHeight: 560, show: false, title: 'RETRO HUB', backgroundColor: '#0a0d14',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0a0d14', symbolColor: '#aeb7c6', height: 56 },
    icon: join(app.getAppPath(), 'assets', 'icons', 'icon.png'),
    webPreferences: { preload: join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  created.removeMenu()
  created.once('ready-to-show', () => created.show())
  created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  created.webContents.on('will-navigate', (event) => event.preventDefault())
  created.webContents.on('render-process-gone', (_e, details) => log(`Interface interrompue : ${details.reason}`))
  if (devUrl) {
    created.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') created.webContents.toggleDevTools()
    })
    void created.loadURL(devUrl)
  } else void created.loadFile(join(here, '../renderer/index.html'))
  return created
}

async function main(home: string): Promise<void> {
  prepareHome(home)
  openLog(home)
  const problems: string[] = []
  const config = new Config(home)
  if (config.problem) problems.push(config.problem)
  const platforms = loadPlatforms(home, BUILTIN_PLATFORMS, problems)
  const presets = loadPresets(home, BUILTIN_PRESETS, problems)
  const library = new Library(join(home, 'database', 'retrohub.db'))
  if (library.safetyCopy) log(`Base mise à niveau, copie conservée : ${library.safetyCopy}`)
  if (config.legacy.displayName) library.updateProfile(1, config.legacy.displayName, library.profile(1).color)
  if (config.legacy.coverSize) library.updatePrefs({ coverSize: config.legacy.coverSize }, 1)
  const { activeProfile } = config.get()
  library.profileId = (library.profiles().find((p) => p.id === activeProfile) ?? library.profiles()[0]!).id
  loadThemes(home, BUILTIN_THEMES, problems)
  const themes = () => loadThemes(home, BUILTIN_THEMES, [])
  for (const problem of problems) { log(problem); library.notify('error', 'Configuration', problem) }

  const send = (channel: string, payload?: unknown): void => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
  }
  let overlay = ''
  const applyTheme = (): void => {
    const { theme, background } = library.profile().prefs
    const { colors } = themes().find((t) => t.id === theme) ?? BUILTIN_THEMES[0]!
    // Avec une image de fond, elle continue sous les boutons de la fenêtre.
    const color = background ? '#00000000' : colors.bg
    const symbolColor = background ? colors.text : colors.muted
    if (!window || window.isDestroyed() || overlay === color + symbolColor + colors.bg) return
    overlay = color + symbolColor + colors.bg
    window.setTitleBarOverlay({ color, symbolColor, height: 56 })
    window.setBackgroundColor(colors.bg)
  }
  const changed = (): void => { applyTheme(); followFolders(); send('rh:changed') }
  const detector = new Detector(platforms)
  const background = (name: string) => (error: unknown): void => log(name, error)
  const gameWatcher = new FolderWatcher((folders) => handlers.scanFolders(folders).catch(background('Ajout automatique des jeux')), (path) => detector.isCandidate(path))
  const emulatorWatcher = new FolderWatcher((folders) => handlers.addEmulators(folders).then(() => {}, background('Ajout automatique des émulateurs')), (path) => extname(path).toLowerCase() === '.exe')
  const followFolders = (): void => {
    const { autoAdd, gamesDir, emulatorDirs } = config.get()
    gameWatcher.follow(autoAdd ? [gamesDir, ...library.folders().map((f) => f.path)] : [])
    emulatorWatcher.follow(autoAdd ? [join(home, 'emulators'), ...emulatorDirs] : [])
  }
  const scanner = new Scanner(library, detector, (progress) => send('rh:scan', progress), ['mods', 'plugins', 'node_modules', 'release'].map((name) => join(home, name)))
  const gameExtensions = new Set([...ARCHIVES, ...platforms.flatMap((p) => [...p.extensions, ...p.sharedExtensions])])
  const isRunning = (id: number): boolean => launcher.runningIds().includes(id)
  const mods = new ModManager(library, join(home, 'mods'), gameExtensions, isRunning)
  try {
    const recovered = await mods.recover()
    if (recovered.length) library.notify('info', 'Mods', `Une installation de mods avait été interrompue. Les fichiers d’origine sont rétablis : ${recovered.join(', ')}.`)
  } catch (error) {
    log('Reprise des mods', error)
    library.notify('error', 'Mods', `Des fichiers d’origine n’ont pas pu être rétablis : ${(error as Error).message}`)
  }
  const saves: SaveManager = new SaveManager(library, () => config.get(), gameExtensions, isRunning, (id) => mods.buildDirs(id))
  const plugins = new PluginManager(library, join(home, 'plugins'), new SandboxHost(join(here, '../preload/plugin.cjs')), platforms, changed, (path) => shell.trashItem(path))
  const unpacker = new Unpacker(library, platforms, () => config.get().gamesDir, detector.pickPacked, changed)
  const tuning = new TuningManager(library, presets, () => config.get().launch,
    { appdata: app.getPath('appData'), localappdata: process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local'), documents: app.getPath('documents') },
    join(home, 'database', 'reglages-en-cours.json'), join(home, 'database', 'reglages-origine'), isProgramOpen)
  const native = (name: string): string => (app.isPackaged ? join(process.resourcesPath, 'native', name) : join(app.getAppPath(), 'out', 'native', name))
  const live: LiveGames = new LiveGames(library, tuning, () => config.get().launch, placeCompanion(native('partie.exe'), join(app.getPath('userData'), 'outils')), devUrl, log,
    { aim: (id) => pads.pointer(id), keep: (id, aim) => { pads.keepPointer(id, aim).catch(background('Calage du pointeur')) } })
  // RETROHUB_PADS : lecteur de remplacement, pour les essais sans manette.
  const readerExe = process.env.RETROHUB_PADS ?? native('manettes.exe')
  const pads: PadManager = new PadManager(library, tuning, new PadReader(existsSync(readerExe) ? readerExe : null, log), () => config.get().pads, (news) => send('rh:pads', news), {
    lost: (id, name) => {
      if (config.get().pads.pauseOnLoss) live.padLost(id, name).catch(background('Manette débranchée'))
      else { library.notify('info', 'Manette débranchée', `${name} ne répond plus.`); send('rh:changed') }
    },
    back: (id) => { live.padBack(id).catch(background('Manette rebranchée')) },
    other: (id) => live.padOther(id)
  }, log)
  if (!live.companionExe) log('Compagnon de partie introuvable : volume, pause et menu de partie indisponibles')
  const launcher: Launcher = new Launcher(library, platforms, changed, (gameId) => {
    plugins.emitGame('game-finished', gameId)
    if (config.get().minimizeOnLaunch && window?.isMinimized()) window.restore()
    handlers.fillSaveDirs()
    handlers.refreshShare().catch(background('Page de profil'))
    if (!config.get().autoBackup) return
    saves.autoBackup(gameId).catch((error: Error) => {
      log('Copie automatique', error)
      library.notify('error', 'Copie automatique impossible', error.message)
    }).finally(changed)
  }, async (game) => {
    // Une copie modifiée par un mod est déjà prête à l'emploi.
    const path = await mods.launchPath(game)
    return path === game.path ? unpacker.ready(game) : path
  }, join(home, 'database', 'parties-en-cours.json'), {
    prepare: (game, emulator) => tuning.prepare(game, emulator, live.companionExe !== null, (get) => pads.lines(game, emulator, get), (wrong) => pads.checked(game, emulator, wrong)),
    started: (game, emulator, pid) => { live.started(game, emulator, pid); pads.started(game.id, emulator?.exePath) },
    ended: (gameId) => {
      pads.ended(gameId)
      live.ended(gameId)
      try { tuning.finish(gameId) } catch (error) {
        log('Remise des réglages', error)
        library.notify('error', 'Réglages de l’émulateur', `Vos réglages habituels n’ont pas pu être remis : ${(error as Error).message}. RETRO HUB réessaiera à son prochain démarrage.`)
      }
    }
  })
  const handlers = createHandlers({
    home, config, library, scanner, covers: new CoverFinder(join(home, 'database', 'covers', 'listes')), launcher, unpacker, gameExtensions, saves, mods, plugins, tuning, pads, live, platforms, presets, changed, themes,
    window: () => window ?? BrowserWindow.getAllWindows()[0]!
  })

  launcher.resume().then(() => tuning.recover(launcher.runningIds())).catch(background('Reprise des parties en cours'))

  for (const method of API_METHODS) {
    ipcMain.handle(`rh:${method}`, async (event, ...args: unknown[]): Promise<Result<unknown>> => {
      if (event.senderFrame !== window?.webContents.mainFrame && !(live.owns(event.senderFrame) && MENU_METHODS.has(method))) return { ok: false, code: 'FORBIDDEN', message: 'Appel refusé.' }
      try {
        return { ok: true, value: await (handlers[method] as (...a: unknown[]) => Promise<unknown>)(...args) }
      } catch (error) {
        if (error instanceof UserError) return { ok: false, code: error.code, message: error.message }
        log(`Erreur dans ${method}`, error)
        return { ok: false, code: 'UNEXPECTED', message: `Erreur inattendue : ${(error as Error).message}` }
      }
    })
  }
  // L'interface ne connaît que l'identifiant du jeu, jamais un chemin de fichier arbitraire.
  protocol.handle('rh-cover', async (request) => {
    const { hostname, pathname } = new URL(request.url)
    const id = Number(pathname.slice(1))
    const { background } = library.profile().prefs
    const picture = hostname === 'avatar' || hostname === 'banner' ? library.profiles().find((p) => p.id === id)?.[hostname] : null
    const cover = hostname === 'background' ? background && join(home, 'config', 'backgrounds', basename(background))
      : hostname === 'game' ? library.cover(id) : picture && join(home, 'config', 'profils', basename(picture))
    if (!cover || !existsSync(cover)) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(cover).toString())
  })
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

  window = createWindow()
  // Le menu de partie, invisible, garderait sinon RETRO HUB ouvert.
  window.on('closed', () => live.dispose())
  applyTheme()
  window.webContents.once('did-finish-load', () => {
    const { autoAdd, scanOnStart, searchPc } = config.get()
    followFolders()
    if (autoAdd) handlers.addEmulators().catch(background('Recherche des émulateurs'))
    // Rattrape ce qui a changé pendant que RETRO HUB était fermé.
    const scanned = autoAdd || scanOnStart ? handlers.scanFolders().catch(background('Scan au démarrage')) : Promise.resolve()
    void scanned.then(() => handlers.countInstalledMods()).catch(background('Mods des émulateurs'))
    if (searchPc) void scanned.then(() => handlers.searchPc()).catch(background('Recherche sur l’ordinateur'))
  })
  window.webContents.once('did-finish-load', () => {
    handlers.refreshShare().catch(background('Page de profil'))
    plugins.startAccepted().catch((error) => log('Plugins', error))
    // Au démarrage de Windows, internet n'est pas toujours prêt : nouvel essai une minute après, puis toutes les six heures.
    const lookForUpdate = (): void => {
      const again = (minutes: number): void => { setTimeout(lookForUpdate, minutes * 60_000).unref() }
      if (!config.get().checkUpdates || !config.get().updateSource) return again(360)
      handlers.checkUpdate().then(() => again(360), (error) => { log('Recherche de mise à jour', error); again(retries++ < 5 ? 1 : 360) })
    }
    let retries = 0
    lookForUpdate()
  })
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('will-quit', () => {
    gameWatcher.close()
    emulatorWatcher.close()
    scanner.cancel()
    launcher.dispose()
    unpacker.dispose()
    plugins.stopAll()
    pads.dispose()
    library.close()
  })
  log(`RETRO HUB ${app.getVersion()} démarré dans ${home}`)
}

app.on('window-all-closed', () => app.quit())
process.on('unhandledRejection', (error) => log('Promesse rejetée', error))

// app.setPath('userData') doit précéder « ready » : on cherche donc le dossier dès maintenant.
const known = process.env.RETROHUB_HOME || findHome(app.isPackaged ? dirname(process.execPath) : app.getAppPath())
if (known) app.setPath('userData', join(known, 'config', 'electron'))

if (!app.requestSingleInstanceLock()) app.quit()
else {
  void app.whenReady().then(async () => {
    try {
      const home = known || (app.isPackaged ? await askHome() : app.getAppPath())
      if (home) await main(home)
      else app.quit()
    } catch (error) {
      log('Démarrage impossible', error)
      dialog.showErrorBox('RETRO HUB ne peut pas démarrer', (error as Error).message)
      app.exit(1)
    }
  })
}
