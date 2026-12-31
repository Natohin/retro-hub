import { buildCard, CARD_EXTENSION, lastPlayed, MAX_BIO, MAX_SHOWCASE, readCard, trimCard, writeCard, type ProfileCard } from '@shared/card'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile as writeFileAsync } from 'node:fs/promises'
import { basename, dirname, extname, join, relative } from 'node:path'
import { app, clipboard, dialog, nativeImage, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import type { RetroHubApi } from '@shared/api'
import { publicCard, renderPage } from '@shared/page'
import { cleanPrefs, isUsableShortcut } from '@shared/prefs'
import { cleanPadPrefs } from '@shared/pads'
import { COLOR_LABELS, isColor } from '@shared/themes'
import { cleanLaunch, VOLUME } from '@shared/tuning'
import type { Emulator, Game, ModRequirement, ThemeColors, Theme, EmulatorCandidate, EmulatorInput, EmulatorPreset, GameEdit, Platform, ScanResult, UpdateInfo } from '@shared/types'
import { checkTemplate, needsCore } from './core/args'
import { OFFICIAL_UPDATES, type Config } from './core/config'
import type { CoverFinder } from './core/covers'
import type { Library } from './core/database'
import { listDisks, searchDisks } from './core/disks'
import { checkEmulator, findEmulators, matchPreset, suggestSaveDirs } from './core/emulators'
import { slug, type ModManager } from './core/mods'
import type { Unpacker } from './core/packed'
import { PATCH_EXTENSIONS } from './core/patches'
import type { PluginManager } from './core/plugins'
import { InstalledModsManager } from './core/installed'
import { checkSource, downloadUpdate, findUpdate, isIntact } from './core/updates'
import { UserError } from './core/errors'
import { ProfileSharer, type SharedFile } from './core/share'
import { start, type Launcher } from './core/launcher'
import type { SaveManager } from './core/saves'
import type { Scanner } from './core/scanner'
import type { TuningManager } from './core/tuning'
import { PADS_EXTENSION, type PadManager } from './core/pads'
import type { LiveGames } from './live'
import { log } from './log'

export interface Services {
  home: string
  config: Config
  library: Library
  scanner: Scanner
  covers: CoverFinder
  launcher: Launcher
  unpacker: Unpacker
  gameExtensions: Set<string>
  saves: SaveManager
  mods: ModManager
  plugins: PluginManager
  tuning: TuningManager
  pads: PadManager
  live: LiveGames
  themes: () => Theme[]
  platforms: Platform[]
  presets: EmulatorPreset[]
  window: () => BrowserWindow
  changed: () => void
}

const fail = (message: string): never => { throw new UserError('INVALID', message) }
const integer = (value: unknown): number => (Number.isSafeInteger(value) ? (value as number) : fail('Identifiant invalide.'))
const text = (value: unknown, label: string, max: number): string =>
  typeof value === 'string' && value.length <= max ? value.trim() : fail(`${label} : ${max} caractères au maximum.`)

/** Tâches de fond, inaccessibles depuis l'interface. */
export interface Background {
  scanFolders(folders?: string[]): Promise<void>
  addEmulators(folders?: string[]): Promise<number>
  refreshShare(): Promise<void>
  countInstalledMods(): Promise<void>
  fillSaveDirs(): void
}

export function createHandlers(s: Services): RetroHubApi & Background {
  const { library, config, scanner, launcher, platforms, presets, saves, mods, plugins, tuning, live, pads } = s
  const installed = new InstalledModsManager(tuning, join(s.home, 'database', 'reglages-origine'))
  let installedCounts: Record<number, number> = {}
  let downloading: Promise<true> | null = null
  let update: { source: string; info: UpdateInfo; path: string | null } | null = null

  const pick = async (options: OpenDialogOptions): Promise<string[] | null> => {
    const { canceled, filePaths } = await dialog.showOpenDialog(s.window(), options)
    return canceled || filePaths.length === 0 ? null : filePaths
  }
  const picturesDir = join(s.home, 'config', 'profils')
  const jpeg = (data: Buffer): string => `data:image/jpeg;base64,${data.toString('base64')}`
  const ownCard = (coverOf: (game: Game) => string | null): ProfileCard => buildCard(library.profile(), library.games(), library.sessions(false), coverOf)
  const pickFolder = async (title: string, defaultPath: string): Promise<string | null> =>
    (await pick({ title, defaultPath, properties: ['openDirectory', 'createDirectory'] }))?.[0] ?? null

  const guardScan = (): void => { if (scanner.progress.running) throw new UserError('BUSY', 'Un scan est déjà en cours.') }
  const report = async (work: Promise<ScanResult>, quiet = false): Promise<ScanResult> => {
    const result = await work
    result.errors.forEach((error) => log(error))
    if (result.errors.length && !quiet) {
      const more = result.errors.length > 3 ? ` (et ${result.errors.length - 3} autres dans les journaux)` : ''
      library.notify('error', 'Certains fichiers n’ont pas pu être lus', result.errors.slice(0, 3).join('\n') + more)
    }
    if (result.added) library.notify('success', 'Bibliothèque mise à jour', `${result.added} jeu(x) ajouté(s).`)
    s.changed()
    if (result.added || quiet) void fillCovers()
    return result
  }
  const gameFolders = (): string[] => [...new Set([config.get().gamesDir, ...library.folders().map((f) => f.path)])]
  const scanEverything = (): Promise<ScanResult> => report(scanner.scan(gameFolders()))

  // ─── Jaquettes ───────────────────────────────────────────
  const storeCover = async (id: number, data: Buffer): Promise<void> => {
    let image = nativeImage.createFromBuffer(data)
    if (image.isEmpty()) return
    if (image.getSize().height > 640) image = image.resize({ height: 640, quality: 'best' })
    await mkdir(coversDir, { recursive: true })
    const target = join(coversDir, `${id}-${Date.now()}.png`)
    await writeFileAsync(target, image.toPNG())
    await dropCover(id)
    library.setCover(id, target)
  }
  let filling: Promise<void> | null = null
  let again = false
  /** Une recherche à la fois ; une demande arrivée entre-temps relance un tour. */
  const fillCovers = (): Promise<void> => {
    if (!config.get().autoCovers) return Promise.resolve()
    if (filling) { again = true; return filling }
    filling = (async () => {
      do {
        again = false
        const waiting = library.withoutCover()
        const worker = async (): Promise<void> => {
          for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
            let game
            try { game = library.game(id) } catch { continue }
            if (!s.covers.supports(game.platformId)) continue
            const data = await s.covers.find(game)
            // Pendant le téléchargement, le jeu a pu être retiré ou recevoir une image choisie à la main.
            if (data && library.withoutCover().includes(id)) { await storeCover(id, data); s.changed() }
          }
        }
        await Promise.all([worker(), worker(), worker()])
      } while (again)
    })().catch((error) => log('Recherche de jaquettes', error)).finally(() => { filling = null })
    return filling
  }

  // ─── Émulateurs trouvés seuls ────────────────────────────
  const emulatorFolders = (): string[] => [join(s.home, 'emulators'), ...config.get().emulatorDirs]
  const mentioned = new Set<string>()
  const addEmulators = async (folders = emulatorFolders()): Promise<number> =>
    registerEmulators((await Promise.all(folders.map((folder) => findEmulators(folder, presets)))).flat())
  const registerEmulators = async (candidates: EmulatorCandidate[]): Promise<number> => {
    const added: string[] = []
    for (const candidate of candidates) {
      const key = candidate.exePath.toLowerCase()
      const existing = library.emulators()
      if (existing.some((e) => e.exePath.toLowerCase() === key) || config.get().ignoredEmulators.some((path) => path.toLowerCase() === key)) continue
      const consoles = candidate.platforms.filter((id) => platforms.some((p) => p.id === id))
      if (needsCore(candidate.args) || consoles.length === 0) {
        if (!mentioned.has(key) && !library.notifications().some((n) => n.title === `${candidate.name} détecté`)) library.notify('info', `${candidate.name} détecté`, 'Ouvrez Émulateurs pour choisir ses cœurs et terminer sa configuration.')
        mentioned.add(key)
        continue
      }
      let name = candidate.name
      for (let n = 2; existing.some((e) => e.name.toLowerCase() === name.toLowerCase()); n++) name = `${candidate.name} (${n})`
      // Jamais imposé : il ne devient l'émulateur par défaut que des consoles qui n'en ont pas.
      library.saveEmulator(null, { name, exePath: candidate.exePath, args: candidate.args, savesDirs: candidate.savesDirs, platforms: consoles.map((id) => ({ platformId: id, core: '', isDefault: false })) })
      added.push(name)
    }
    if (added.length) library.notify('success', 'Émulateur ajouté', added.join(', '))
    s.changed()
    return added.length
  }

  // ─── Recherche sur tout l'ordinateur ─────────────────────
  let searchingPc = false
  const searchPc = async (): Promise<void> => {
    if (searchingPc) return
    searchingPc = true
    s.changed()
    try {
      const roots = await listDisks()
      const found = await searchDisks({
        roots, excluded: [s.home, config.get().savesDir], extensions: [...s.gameExtensions], programs: presets.flatMap((p) => p.executables)
      })
      while (scanner.progress.running) await new Promise((done) => setTimeout(done, 300))
      await report(scanner.scanFound(found.games, roots), true)
      await registerEmulators(await withoutCopies(found.programs))
    } finally { searchingPc = false; s.changed() }
  }
  /** Même programme copié à plusieurs endroits : le premier suffit. */
  const withoutCopies = async (paths: string[]): Promise<EmulatorCandidate[]> => {
    const print = async (path: string): Promise<string> => { try { return `${basename(path).toLowerCase()}|${(await stat(path)).size}` } catch { return path } }
    const taken = new Set(await Promise.all([...library.emulators().map((e) => e.exePath), ...config.get().ignoredEmulators].map(print)))
    const kept: EmulatorCandidate[] = []
    for (const path of paths) {
      const key = await print(path)
      if (!taken.has(key)) kept.push(matchPreset(path, presets))
      taken.add(key)
    }
    return kept
  }

  const platformId = (value: unknown): string =>
    platforms.some((p) => p.id === value) ? (value as string) : fail('Console inconnue.')
  const emulatorInput = (input: EmulatorInput): EmulatorInput => {
    if (!input || !Array.isArray(input.platforms)) return fail('Configuration d’émulateur invalide.')
    return {
      name: text(input.name, 'Nom', 80), exePath: text(input.exePath, 'Chemin', 1000), args: text(input.args, 'Arguments', 1000),
      savesDirs: Array.isArray(input.savesDirs) ? [...new Set(input.savesDirs.map((d) => text(d, 'Dossier', 1000)).filter(Boolean))].slice(0, 10) : [],
      platforms: [...new Map(input.platforms.map((p) => [platformId(p.platformId),
        { platformId: p.platformId, core: text(p.core, 'Cœur', 1000), isDefault: p.isDefault === true }])).values()]
    }
  }

  const played = (id: unknown): [Game, Emulator] => {
    const game = library.game(integer(id))
    return [game, launcher.emulatorFor(game) ?? fail('Aucun émulateur n’est configuré pour ce jeu.')]
  }
  const gameView = (id: number) => tuning.gameView(...played(id), launcher.runningIds().includes(id))
  const setting = (value: unknown): string | null => (value === null ? null : text(value, 'Valeur', 1000))
  const profileName = (value: unknown): string => text(value, 'Nom du profil', 40) || fail('Donnez un nom au profil.')

  const profileInput = (name: unknown, color: unknown): [string, string] =>
    [text(name, 'Nom', 40) || fail('Donnez un nom au profil.'), isColor(color) ? color : fail('Couleur invalide.')]
  const requirements = (value: unknown): ModRequirement[] =>
    (Array.isArray(value) ? value : fail('Dépendances invalides.')).slice(0, 50).map((r: ModRequirement) => ({ key: slug(text(r.key, 'Dépendance', 80)), minVersion: text(r.minVersion, 'Version', 30) }))
  const requireIdle = (): void => { if (launcher.runningIds().length) throw new UserError('BUSY', 'Fermez le jeu en cours avant de changer de profil.') }

  const backgroundsDir = join(s.home, 'config', 'backgrounds')
  const dropBackground = async (): Promise<void> => {
    const { background } = library.profile().prefs
    if (background) await rm(join(backgroundsDir, basename(background)), { force: true })
  }

  const coversDir = join(s.home, 'database', 'covers')
  /** N'efface que les copies faites par RETRO HUB, jamais une image de l'utilisateur. */
  const dropCover = async (id: number): Promise<void> => {
    const cover = library.cover(id)
    if (cover && relative(coversDir, dirname(cover)) === '') await rm(cover, { force: true })
  }

  /** Ajoute à une carte les images à emporter. Seuls les jeux les plus visibles ont leur jaquette. */
  const illustrated = async (card: ProfileCard): Promise<ProfileCard> => {
    const profile = library.profile()
    const picture = async (file: string | null): Promise<string | null> => {
      try { return file && jpeg(await readFile(join(picturesDir, basename(file)))) } catch { return null }
    }
    const byTitle = new Map(library.games().map((g) => [`${g.platformId}:${g.title}`, g]))
    const games = card.games.map((entry, i) => {
      const game = i < 24 || card.showcase.includes(i) ? byTitle.get(`${entry.platformId}:${entry.title}`) : null
      const cover = game && library.cover(game.id)
      const image = cover ? nativeImage.createFromPath(cover) : null
      return image && !image.isEmpty() ? { ...entry, cover: jpeg(image.resize({ width: 170, quality: 'best' }).toJPEG(80)) } : entry
    })
    return { ...card, games, avatar: await picture(profile.avatar), banner: await picture(profile.banner) }
  }

  // ─── Lien public du profil ───────────────────────────────
  const sharer = new ProfileSharer()
  let sharing: Promise<unknown> = Promise.resolve()
  /** Une publication à la fois : sinon, une mise à jour commencée avant un changement de choix pourrait passer après lui. */
  const shareProfile = (force: boolean, hideStats?: boolean): Promise<string> => {
    const next = sharing.then(() => putProfile(force, hideStats))
    sharing = next.catch(() => {})
    return next
  }
  const putProfile = async (force: boolean, choice?: boolean): Promise<string> => {
    const { uid, name } = library.profile()
    const current = config.get().shares[uid]
    const hideStats = choice ?? current?.hideStats ?? false
    const card = await illustrated(publicCard(trimCard(ownCard(() => null)), hideStats))
    const hash = createHash('sha256').update(JSON.stringify({ ...card, issuedAt: 0 })).digest('hex')
    if (current && !force && current.hash === hash) return current.url
    const used = new Set(Object.values(config.get().shares).map((share) => share.slug))
    const base = slug(name) || 'profil'
    // L'adresse est choisie une fois pour toutes : changer de nom ne casse pas le lien déjà donné.
    const folder = current?.slug ?? (used.has(base) ? `${base}-${uid.slice(0, 6)}` : base)
    const url = await sharer.publish(folder, (address) => {
      const files: SharedFile[] = [{ name: 'index.html', data: renderPage(card, platforms, address, hideStats) }]
      if (card.avatar) files.push({ name: 'photo.jpg', data: Buffer.from(card.avatar.slice(card.avatar.indexOf(',') + 1), 'base64') })
      return files
    })
    config.update({ shares: { ...config.get().shares, [uid]: { slug: folder, url, hash, hideStats } } })
    s.changed()
    return url
  }
  const unshare = async (uid: string): Promise<void> => {
    const { [uid]: share, ...others } = config.get().shares
    if (!share) return
    await sharer.withdraw(share.slug)
    config.update({ shares: others })
    s.changed()
  }
  const shareHidesStats = (): boolean => config.get().shares[library.profile().uid]?.hideStats ?? false
  const shareUrl = (): string | null => config.get().shares[library.profile().uid]?.url ?? null

  return {
    /** Met la page en ligne à jour si le profil est partagé et a changé. */
    async refreshShare() { if (shareUrl()) await shareProfile(false) },
    async scanFolders(folders = gameFolders()) {
      while (scanner.progress.running) await new Promise((done) => setTimeout(done, 300))
      await report(scanner.scan(folders), true)
    },
    addEmulators,
    /** Un émulateur ajouté avant sa première utilisation n'avait pas encore de dossier de sauvegardes. */
    fillSaveDirs() {
      for (const e of library.emulators()) {
        if (e.savesDirs.length) continue
        const savesDirs = suggestSaveDirs(e.exePath, matchPreset(e.exePath, presets).presetId)
        if (savesDirs.length) library.saveEmulator(e.id, { ...e, savesDirs })
      }
    },
    async findCovers(id) {
      if (id === null) {
        const before = library.withoutCover().length
        if (!config.get().autoCovers) fail('Activez d’abord la recherche des jaquettes.')
        await fillCovers()
        return before - library.withoutCover().length
      }
      const game = library.game(integer(id))
      if (!s.covers.supports(game.platformId)) fail('La base de jaquettes ne couvre pas cette console. Choisissez une image vous-même.')
      let data: Buffer | null = null
      try { data = await s.covers.find(game) } catch (error) { log('Recherche de jaquette', error); throw new UserError('OFFLINE', 'La base de jaquettes ne répond pas. Vérifiez votre connexion internet.') }
      if (!data) return 0
      await storeCover(id, data)
      s.changed()
      return 1
    },
    async addEmulatorFolder() {
      const folder = await pickFolder('Dossier où vous installez vos émulateurs', join(s.home, 'emulators'))
      if (!folder) return null
      const dirs = config.get().emulatorDirs
      if (!dirs.some((d) => d.toLowerCase() === folder.toLowerCase())) config.update({ emulatorDirs: [...dirs, folder] })
      return addEmulators([folder])
    },
    async removeEmulatorFolder(path) { config.update({ emulatorDirs: config.get().emulatorDirs.filter((d) => d !== path) }); s.changed() },
    async snapshot() {
      return {
        version: app.getVersion(), home: s.home, platforms, games: library.games(), emulators: library.emulators(), folders: library.folders(),
        ignoredCount: library.ignored().length, notifications: library.notifications(), settings: config.get(),
        moddedGameIds: mods.moddedGames(), modCounts: mods.modCounts(), installedCounts, update: update?.info ?? null, profiles: library.profiles(), categories: library.categories(), themes: s.themes(),
        scan: scanner.progress, searchingPc, shareUrl: shareUrl(), shareHidesStats: shareHidesStats(), preparing: s.unpacker.current, runningGameIds: launcher.runningIds()
      }
    },
    async importFiles() {
      guardScan()
      const extensions = [...new Set(platforms.flatMap((p) => [...p.extensions, ...p.sharedExtensions])), 'zip', '7z', 'rar']
      const files = await pick({
        title: 'Ajouter des jeux', defaultPath: config.get().gamesDir, properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Jeux', extensions }]
      })
      return files && report(scanner.importPaths(files))
    },
    async importPaths(paths) {
      guardScan()
      if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string' && p)) fail('Fichiers invalides.')
      return report(scanner.importPaths(paths))
    },
    async addFolder() {
      guardScan()
      const folder = await pickFolder('Choisir un dossier de jeux à surveiller', config.get().gamesDir)
      if (!folder) return null
      library.addFolder(folder)
      return report(scanner.scan([folder]))
    },
    async removeFolder(id) { library.removeFolder(integer(id)); s.changed() },
    async relocateFolder(id) {
      const folder = library.folders().find((f) => f.id === integer(id)) ?? fail('Dossier inconnu.')
      const target = await pickFolder(`Nouvel emplacement de ${folder.path}`, dirname(folder.path))
      if (!target) return null
      library.replaceFolder(folder.id, target)
      const moved = library.relocate(folder.path, target)
      s.changed()
      return moved
    },
    async scanAll() { guardScan(); return scanEverything() },
    async searchPc() { await searchPc() },
    async cancelScan() { scanner.cancel() },

    async updateGame(id, edit: GameEdit) {
      const title = text(edit.title, 'Titre', 200) || fail('Le titre est obligatoire.')
      const year = edit.year === null ? null : integer(edit.year)
      if (year !== null && (year < 1950 || year > 2100)) fail('L’année doit être comprise entre 1950 et 2100.')
      const launchArgs = text(edit.launchArgs, 'Arguments', 1000)
      const problem = launchArgs && checkTemplate(launchArgs)
      if (problem) fail(problem)
      library.updateGame(integer(id), {
        title, year, launchArgs, platformId: edit.platformId === null ? null : platformId(edit.platformId),
        region: text(edit.region, 'Région', 40), publisher: text(edit.publisher, 'Éditeur', 120), genre: text(edit.genre, 'Genre', 80),
        description: text(edit.description, 'Description', 5000),
        emulatorId: edit.emulatorId === null ? null : library.emulator(integer(edit.emulatorId)).id
      })
      s.changed()
      return true
    },
    async setFavorite(id, favorite) { library.setFavorite(integer(id), favorite === true); s.changed() },
    async removeGame(id) {
      if (launcher.runningIds().includes(integer(id))) fail('Fermez le jeu avant de le retirer.')
      await mods.forget(id)
      await dropCover(id)
      library.removeGame(id)
      s.changed()
    },
    async clearIgnored() { const count = library.clearIgnored(); s.changed(); return count },
    async chooseCover(id) {
      const game = library.game(integer(id))
      const image = (await pick({
        title: `Jaquette de ${game.title}`, defaultPath: dirname(game.path), properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
      }))?.[0]
      if (!image) return false
      mkdirSync(coversDir, { recursive: true })
      const target = join(coversDir, `${game.id}-${Date.now()}${extname(image).toLowerCase()}`)
      await copyFile(image, target)
      await dropCover(id)
      library.setCover(id, target)
      s.changed()
      return true
    },
    async clearCover(id) { await dropCover(integer(id)); library.setCover(id, null); library.allowAutoCover(id, false); s.changed() },
    async revealGame(id) {
      const { path } = library.game(integer(id))
      if (!existsSync(path)) throw new UserError('GAME_MISSING', `Le fichier du jeu est introuvable : ${path}`)
      shell.showItemInFolder(path)
    },
    async play(id) {
      await launcher.play(integer(id))
      plugins.emitGame('game-started', id)
      if (config.get().minimizeOnLaunch) s.window().minimize()
    },

    async pickEmulator() {
      const exe = (await pick({
        title: 'Choisir l’exécutable de l’émulateur', defaultPath: join(s.home, 'emulators'), properties: ['openFile'],
        filters: [{ name: 'Programmes', extensions: ['exe'] }]
      }))?.[0]
      return exe ? matchPreset(exe, presets) : null
    },
    async detectEmulators(chooseFolder) {
      const local = join(s.home, 'emulators')
      const folder = chooseFolder ? await pickFolder('Dossier contenant des émulateurs', local) : local
      if (!folder) return null
      const known = new Set(library.emulators().map((e) => e.exePath.toLowerCase()))
      return (await findEmulators(folder, presets)).filter((c) => !known.has(c.exePath.toLowerCase()))
    },
    async pickCore(exePath) {
      const cores = join(dirname(text(exePath, 'Chemin', 1000)), 'cores')
      return (await pick({
        title: 'Choisir le cœur RetroArch', ...(existsSync(cores) && { defaultPath: cores }), properties: ['openFile'],
        filters: [{ name: 'Cœurs libretro', extensions: ['dll'] }]
      }))?.[0] ?? null
    },
    async saveEmulator(id, raw) {
      const input = emulatorInput(raw)
      if (!input.name) fail('Donnez un nom à l’émulateur.')
      if (extname(input.exePath).toLowerCase() !== '.exe' || !existsSync(input.exePath)) fail('Choisissez un exécutable .exe existant.')
      const problem = checkTemplate(input.args)
      if (problem) fail(problem)
      if (input.platforms.length === 0) fail('Associez au moins une console.')
      const saved = library.saveEmulator(id === null ? null : integer(id), input)
      config.update({ ignoredEmulators: config.get().ignoredEmulators.filter((p) => p.toLowerCase() !== input.exePath.toLowerCase()) })
      s.changed()
      return saved
    },
    async deleteEmulator(id) {
      const { exePath } = library.emulator(integer(id))
      library.deleteEmulator(id)
      config.update({ ignoredEmulators: [...config.get().ignoredEmulators, exePath] })
      s.changed()
    },
    async testEmulator(input) { return checkEmulator(emulatorInput(input), platforms) },
    async openEmulator(id) {
      const { exePath } = library.emulator(integer(id))
      if (!existsSync(exePath)) fail(`Exécutable introuvable : ${exePath}`)
      await start(exePath, [])
    },

    async emulatorTuning(id) { return tuning.emulatorView(integer(id)) },
    async setEmulatorTuning(id, option, value) { await tuning.setEmulator(integer(id), text(option, 'Réglage', 200), setting(value)); return tuning.emulatorView(id) },
    async resetEmulatorTuning(id) { await tuning.resetEmulator(integer(id)); return tuning.emulatorView(id) },
    async emulatorRaw(id) { return tuning.rawLines(integer(id)) },
    async setEmulatorRaw(id, file, section, key, value) {
      await tuning.setRaw(integer(id), text(file, 'Fichier', 40), text(section, 'Section', 200), text(key, 'Clé', 300), setting(value))
      return tuning.rawLines(id)
    },
    async gameTuning(id) { return gameView(id) },
    async setGameTuning(id, layer, option, value) { tuning.setGame(...played(id), layer === 'game' ? layer : integer(layer), text(option, 'Réglage', 200), setting(value)); return gameView(id) },
    async resetGameTuning(id) { tuning.resetGame(...played(id)); return gameView(id) },
    async selectGameProfile(id, profile) { tuning.selectProfile(...played(id), integer(profile)); return gameView(id) },
    async createGameProfile(id, name, from) {
      const [game, emulator] = played(id)
      tuning.selectProfile(game, emulator, tuning.createProfile(game, emulator, profileName(name), from === null ? null : integer(from)))
      return gameView(id)
    },
    async renameGameProfile(id, profile, name) { tuning.renameProfile(...played(id), integer(profile), profileName(name)); return gameView(id) },
    async resetGameProfile(id, profile) { tuning.resetProfile(...played(id), integer(profile)); return gameView(id) },
    async deleteGameProfile(id, profile) { tuning.deleteProfile(...played(id), integer(profile)); return gameView(id) },

    async liveSession() { return live.session() },
    async setLiveVolume(volume) { live.setVolume(Math.min(100, Math.max(0, integer(volume)))) },
    async keepLiveVolume() {
      const { gameId, volume } = live.keepVolume()
      const [game, emulator] = played(gameId)
      const { volume: current, activeId } = await gameView(gameId)
      tuning.setGame(game, emulator, current.source === 'profile' ? activeId : 'game', VOLUME, String(volume))
    },
    async pauseGame(on) { await live.pause(on === true) },
    async liveAction(id) { await live.action(text(id, 'Action', 40)) },
    async quitGame(force) { await live.quit(force === true) },
    async openMenu() { await live.show(false) },
    async closeMenu() { await live.resume() },
    async showTuning(id) {
      library.game(integer(id))
      live.leave()
      const window = s.window()
      if (window.isMinimized()) window.restore()
      window.focus()
      window.webContents.send('rh:tuning', id)
    },

    async pads() { return pads.view() },
    async followPads(on) { pads.follow(on === true) },
    async rumblePad(id) { pads.rumble(integer(id)) },
    async savePadProfile(id, profile, key) { const saved = pads.save(id === null ? null : integer(id), profile, key === null ? null : text(key, 'Manette', 60)); s.changed(); return saved },
    async deletePadProfile(id) { library.deletePadProfile(integer(id)); s.changed(); return true },
    async setPadChoice(target, key, choice, wide) { pads.choose(text(target, 'Manette émulée', 40), text(key, 'Manette', 60), choice, wide === true); s.changed(); return true },
    async setPadLayout(key, layout) { pads.setLayout(text(key, 'Manette', 60), layout); s.changed(); return true },
    async padStatus(key, target) { return pads.status(text(key, 'Manette', 60), text(target, 'Manette émulée', 40)) },
    async answerPadCheck(id, key, answer) { pads.answer(integer(id), text(key, 'Manette', 60), answer); return true },
    async forgetPad(key) { library.forgetPad(text(key, 'Manette', 60)); s.changed(); return true },
    async exportPadProfiles(ids) {
      const content = pads.exportText(ids.map(integer))
      const { canceled, filePath } = await dialog.showSaveDialog(s.window(), { title: 'Enregistrer les profils de manette', defaultPath: `manettes.${PADS_EXTENSION}`, filters: [{ name: 'Profils de manette RETRO HUB', extensions: [PADS_EXTENSION] }] })
      if (canceled || !filePath) return null
      await writeFileAsync(filePath, content)
      return filePath
    },
    async importPadProfiles() {
      const path = (await pick({ title: 'Choisir des profils de manette', properties: ['openFile'], filters: [{ name: 'Profils de manette RETRO HUB', extensions: [PADS_EXTENSION] }] }))?.[0]
      if (!path) return null
      if ((await stat(path)).size > 2 * 1024 * 1024) fail('Ce fichier est trop gros pour des profils de manette.')
      const added = pads.importText(await readFile(path, 'utf8'))
      s.changed()
      return added
    },
    async gamePad(id) { return pads.gamePad(...played(id)) },
    async setGamePad(id, patch) { const [game, emulator] = played(id); await pads.setGame(game, patch ?? {}); return pads.gamePad(game, emulator) },
    async resetPointer(id) { const [game, emulator] = played(id); await pads.keepPointer(game.id, null); return pads.gamePad(game, emulator) },
    async startPointer() { live.startPointer() },
    async markPointer(x, y) { return live.markPointer(Number(x), Number(y)) },

    async updateSettings(patch) {
      if (patch.pads) config.update({ pads: cleanPadPrefs({ ...config.get().pads, ...patch.pads }) })
      for (const key of ['autoBackup', 'scanOnStart', 'minimizeOnLaunch', 'checkUpdates', 'autoAdd', 'autoCovers', 'searchPc'] as const) {
        if (patch[key] !== undefined) config.update({ [key]: patch[key] === true })
      }
      if (patch.keepBackups !== undefined) config.update({ keepBackups: Math.min(100, Math.max(1, integer(patch.keepBackups))) })
      if (patch.launch) {
        const launch = cleanLaunch({ ...config.get().launch, ...patch.launch })
        if (launch.menuKey && !isUsableShortcut(launch.menuKey)) fail('Utilisez Ctrl ou Alt avec une touche, ou une touche de fonction.')
        config.update({ launch })
        live.prefsChanged()
      }
      s.changed()
      if (patch.autoCovers === true) void fillCovers()
    },

    async createProfile(name, color) { const id = library.createProfile(...profileInput(name, color)); s.changed(); return id },
    async updateProfile(id, name, color) { library.updateProfile(integer(id), ...profileInput(name, color)); s.changed(); return true },
    async switchProfile(id) {
      requireIdle()
      library.profileId = library.profile(integer(id)).id
      config.update({ activeProfile: library.profileId })
      s.changed()
    },
    async deleteProfile(id) {
      requireIdle()
      const others = library.profiles().filter((p) => p.id !== integer(id))
      if (others.length === 0) fail('Gardez au moins un profil.')
      const { uid, prefs: { background }, avatar, banner } = library.profile(id)
      await unshare(uid)
      library.deleteProfile(id)
      for (const file of [avatar, banner]) if (file) await rm(join(picturesDir, basename(file)), { force: true })
      if (background) await rm(join(backgroundsDir, basename(background)), { force: true })
      if (library.profileId === id) {
        library.profileId = others[0]!.id
        config.update({ activeProfile: library.profileId })
      }
      s.changed()
    },
    async profileCard() { return ownCard((g) => (g.hasCover ? `rh-cover://game/${g.id}?v=${g.coverVersion}` : null)) },
    async pickPicture() {
      const path = (await pick({ title: 'Choisir une image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] }))?.[0]
      if (!path) return null
      if ((await stat(path)).size > 30 * 1024 * 1024) fail('Cette image est trop lourde : 30 Mo au maximum.')
      const type = extname(path).slice(1).toLowerCase()
      return `data:image/${type === 'jpg' ? 'jpeg' : type};base64,${(await readFile(path)).toString('base64')}`
    },
    async customizeProfile(edit) {
      const [name, color] = profileInput(edit.name, edit.color)
      const bio = text(edit.bio, 'Présentation', MAX_BIO)
      const showcase = [...new Set(edit.showcase.map(integer))]
      if (showcase.length > MAX_SHOWCASE) fail(`La vitrine contient ${MAX_SHOWCASE} jeux au maximum.`)
      const old = library.profile()
      const written: string[] = []
      const store = async (kind: 'avatar' | 'banner'): Promise<string | null> => {
        const value = edit[kind]
        if (value === undefined) return old[kind]
        if (value === null) return null
        const data = Buffer.from(/^data:image\/jpeg;base64,(.+)$/.exec(value)?.[1] ?? '', 'base64')
        if (data.length > 400_000 || nativeImage.createFromBuffer(data).isEmpty()) fail('Cette image ne peut pas être utilisée.')
        const file = `${old.id}-${kind}-${Date.now()}.jpg`
        await mkdir(picturesDir, { recursive: true })
        await writeFileAsync(join(picturesDir, file), data)
        written.push(file)
        return file
      }
      const forget = (files: (string | null)[]): Promise<unknown> => Promise.all(files.map((f) => f && rm(join(picturesDir, basename(f)), { force: true })))
      let next
      try {
        next = { name, color, bio, showcase, avatar: await store('avatar'), banner: await store('banner') }
        library.customizeProfile(next)
      } catch (error) { await forget(written); throw error }
      await forget([old.avatar !== next.avatar ? old.avatar : null, old.banner !== next.banner ? old.banner : null])
      s.changed()
      if (shareUrl()) shareProfile(false).catch((error) => log('Page de profil', error))
      return true
    },
    async exportCard() {
      const profile = library.profile()
      const { canceled, filePath } = await dialog.showSaveDialog(s.window(), {
        title: 'Enregistrer ma carte de profil', defaultPath: `${slug(profile.name) || 'profil'}.${CARD_EXTENSION}`, filters: [{ name: 'Carte de profil RETRO HUB', extensions: [CARD_EXTENSION] }]
      })
      if (canceled || !filePath) return null
      await writeFileAsync(filePath, writeCard(await illustrated(trimCard(ownCard(() => null)))))
      return filePath
    },
    async shareProfile(hideStats) { return shareProfile(true, hideStats === undefined ? undefined : hideStats === true) },
    async stopSharing() { await unshare(library.profile().uid) },
    async copyShareLink() { clipboard.writeText(shareUrl() ?? fail('Ce profil n’a pas de lien.')) },
    async openShareLink() { await shell.openExternal(shareUrl() ?? fail('Ce profil n’a pas de lien.')) },
    async importCards(paths) {
      const files = paths ?? await pick({ title: 'Choisir la carte d’un ami', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Carte de profil RETRO HUB', extensions: [CARD_EXTENSION] }] })
      let last: { id: number; name: string; updated: boolean } | null = null
      for (const file of files ?? []) {
        const card = (await stat(file)).size <= 12 * 1024 * 1024 ? readCard(await readFile(file, 'utf8')) : null
        if (!card) return fail(`« ${basename(file)} » n’est pas une carte de profil RETRO HUB.`)
        if (library.profile().uid === card.uid) return fail('C’est votre propre carte. Envoyez-la à un ami, puis ajoutez la sienne ici.')
        const known = library.friends().find((f) => f.card.uid === card.uid)
        if (known && known.card.issuedAt > card.issuedAt) return fail(`Vous avez déjà une carte plus récente de ${known.card.name}.`)
        library.saveFriend(card)
        last = { id: library.friends().find((f) => f.card.uid === card.uid)!.id, name: card.name, updated: known !== undefined }
      }
      if (last) s.changed()
      return last
    },
    async friends() {
      return library.friends().map(({ id, card: c }) => ({ id, name: c.name, color: c.color, avatar: c.avatar, issuedAt: c.issuedAt, seconds: c.seconds, last: lastPlayed(c) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    },
    async friendCard(id) { return library.friends().find((f) => f.id === id)?.card ?? fail('Cet ami n’est plus dans votre liste.') },
    async removeFriend(id) { library.removeFriend(integer(id)); s.changed() },
    async updatePrefs(patch) {
      const current = library.profile().prefs
      const next = cleanPrefs({ ...current, ...patch, background: current.background })
      if (!s.themes().some((t) => t.id === next.theme)) fail('Ce thème n’existe plus.')
      const used = Object.values(next.shortcuts).filter(Boolean)
      if (used.some((key) => !isUsableShortcut(key))) fail('Un raccourci doit contenir Ctrl ou Alt, ou être une touche de fonction.')
      if (new Set(used).size !== used.length) fail('Ce raccourci est déjà utilisé par une autre action.')
      library.updatePrefs(next)
      s.changed()
    },
    async chooseBackground() {
      const image = (await pick({
        title: 'Choisir une image d’arrière-plan', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
      }))?.[0]
      if (!image) return false
      const name = `${library.profileId}-${Date.now()}${extname(image).toLowerCase()}`
      await copyFile(image, join(backgroundsDir, name))
      await dropBackground()
      // Première image : le voile d'origine la cacherait presque entièrement.
      const { background, backgroundDim } = library.profile().prefs
      library.updatePrefs({ background: name, ...(background === null && backgroundDim === 80 ? { backgroundDim: 65 } : {}) })
      s.changed()
      return true
    },
    async clearBackground() { await dropBackground(); library.updatePrefs({ background: null }); s.changed() },
    async saveTheme(rawName, raw) {
      const name = text(rawName, 'Nom', 40) || fail('Donnez un nom au thème.')
      const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'theme'
      const colors = Object.fromEntries(Object.keys(COLOR_LABELS).map((key) => {
        const value = raw?.[key as keyof ThemeColors]
        return [key, isColor(value) ? value : fail(`Couleur « ${COLOR_LABELS[key as keyof ThemeColors]} » invalide.`)]
      }))
      const taken = new Set(s.themes().map((t) => t.id))
      let id = slug
      for (let n = 2; taken.has(id) || existsSync(join(s.home, 'config', 'themes', `${id}.json`)); n++) id = `${slug}-${n}`
      writeFileSync(join(s.home, 'config', 'themes', `${id}.json`), `${JSON.stringify({ id, name, colors }, null, 2)}\n`)
      library.updatePrefs({ theme: id })
      s.changed()
      return id
    },
    async deleteTheme(id) {
      const theme = s.themes().find((t) => t.id === id && !t.builtin) ?? fail('Ce thème ne peut pas être supprimé.')
      const file = join(s.home, 'config', 'themes', `${theme.id}.json`)
      let own = false
      try { own = (JSON.parse(readFileSync(file, 'utf8')) as { id?: unknown }).id === theme.id } catch { /* fichier d'un autre nom */ }
      if (!own) fail('Ce thème a été ajouté à la main : supprimez son fichier dans config\\themes.')
      await rm(file)
      s.changed()
    },

    async createCategory(name) { const id = library.createCategory(text(name, 'Nom', 40) || fail('Donnez un nom à la catégorie.')); s.changed(); return id },
    async renameCategory(id, name) { library.renameCategory(integer(id), text(name, 'Nom', 40) || fail('Donnez un nom à la catégorie.')); s.changed() },
    async deleteCategory(id) { library.deleteCategory(integer(id)); s.changed() },
    async setGameCategories(gameId, ids) {
      if (!Array.isArray(ids)) fail('Catégories invalides.')
      library.setGameCategories(library.game(integer(gameId)).id, ids.map(integer))
      s.changed()
    },
    async sessions(allProfiles) { return library.sessions(allProfiles === true) },

    async saveOverview() { return saves.overview() },
    async gameSaves(gameId) { return saves.forGame(integer(gameId)) },
    async linkSave(gameId, folder) {
      const game = library.game(integer(gameId))
      const start = library.emulators().find((e) => e.platforms.some((p) => p.platformId === game.platformId))
      const path = (await pick({
        title: `${folder ? 'Dossier' : 'Fichier'} de sauvegarde de ${game.title}`, properties: [folder ? 'openDirectory' : 'openFile'],
        defaultPath: start?.savesDirs[0] ?? (start ? dirname(start.exePath) : dirname(game.path))
      }))?.[0]
      if (!path) return false
      saves.link(game.id, path)
      s.changed()
      return true
    },
    async unlinkSave(gameId, path) { library.unlinkSave(integer(gameId), text(path, 'Chemin', 1000)); s.changed() },
    async createBackup(gameId, label) { const id = await saves.backup(integer(gameId), text(label, 'Nom', 80)); s.changed(); return id },
    async previewRestore(id) { return saves.preview(integer(id)) },
    async restoreBackup(id) {
      try { return await saves.restore(integer(id)) } finally { s.changed() }
    },
    async deleteBackup(id) { await saves.delete(integer(id)); s.changed() },
    async revealBackup(id) {
      const folder = saves.path(integer(id))
      if (!existsSync(folder)) fail(`Copie introuvable : ${folder}`)
      shell.showItemInFolder(folder)
    },
    async installedMods(gameId) {
      const game = library.game(integer(gameId))
      const emulator = launcher.emulatorFor(game)
      const found = emulator && await installed.view(game, emulator)
      const count = found?.items.length ?? 0
      if (count !== (installedCounts[game.id] ?? 0)) { installedCounts = { ...installedCounts, [game.id]: count }; s.changed() }
      return found
    },
    async setInstalledMod(gameId, id, on) { await installed.set(...played(gameId), text(id, 'Mod', 500), on === true); s.changed(); return true },
    async fixInstalledMod(gameId, id) { await installed.fix(...played(gameId), text(id, 'Mod', 500)); s.changed(); return true },
    async openInstalledMods(gameId) { const problem = await shell.openPath(await installed.folder(...played(gameId))); if (problem) fail(`Ouverture impossible : ${problem}`) },
    async countInstalledMods() {
      const counts: Record<number, number> = {}
      for (const game of library.games()) {
        if (game.missing) continue
        const emulator = launcher.emulatorFor(game)
        const count = emulator ? (await installed.view(game, emulator).catch(() => null))?.items.length ?? 0 : 0
        if (count) counts[game.id] = count
      }
      if (JSON.stringify(counts) !== JSON.stringify(installedCounts)) { installedCounts = counts; s.changed() }
    },
    async modding(gameId) { return mods.state(library.game(integer(gameId)).id) },
    async inspectMod(folder) {
      const source = (await pick(folder ? { title: 'Dossier du mod', properties: ['openDirectory'] } : {
        title: 'Choisir un mod', properties: ['openFile'], filters: [{ name: 'Patches et archives', extensions: [...PATCH_EXTENSIONS, 'zip'] }, { name: 'Tous les fichiers', extensions: ['*'] }]
      }))?.[0]
      return source ? mods.inspect(source) : null
    },
    async pickModTarget(gameId) {
      const game = library.game(integer(gameId))
      const emulator = library.emulators().find((e) => e.platforms.some((p) => p.platformId === game.platformId))
      return pickFolder('Dossier où installer les fichiers du mod', dirname(emulator?.exePath ?? game.path))
    },
    async addMod(gameId, draft, targetDir) {
      const id = await mods.add(integer(gameId), {
        ...draft, source: text(draft.source, 'Chemin', 1000) || fail('Mod invalide.'), name: text(draft.name, 'Nom', 120) || fail('Donnez un nom au mod.'), key: text(draft.key, 'Identifiant', 120),
        version: text(draft.version, 'Version', 30) || fail('Indiquez une version.'), author: text(draft.author, 'Auteur', 200), description: text(draft.description, 'Description', 2000),
        requires: requirements(draft.requires), conflicts: (Array.isArray(draft.conflicts) ? draft.conflicts : []).slice(0, 50).map((c) => slug(text(c, 'Conflit', 120)))
      }, text(targetDir, 'Dossier', 1000))
      s.changed()
      return id
    },
    async updateMod(gameId, modId, edit) {
      mods.update(integer(gameId), integer(modId), {
        name: text(edit.name, 'Nom', 120) || fail('Donnez un nom au mod.'), version: text(edit.version, 'Version', 30) || fail('Indiquez une version.'),
        author: text(edit.author, 'Auteur', 200), description: text(edit.description, 'Description', 2000), requires: requirements(edit.requires)
      })
      s.changed()
      return true
    },
    async deleteMod(gameId, modId) { await mods.remove(integer(gameId), integer(modId)); s.changed() },
    async saveModProfile(gameId, id, name, modIds) {
      if (!Array.isArray(modIds)) fail('Mods invalides.')
      const saved = mods.saveProfile(integer(gameId), id === null ? null : integer(id), text(name, 'Nom', 60) || fail('Donnez un nom au profil.'), modIds.map(integer))
      s.changed()
      return saved
    },
    async deleteModProfile(gameId, id) { mods.deleteProfile(integer(gameId), integer(id)); s.changed() },
    async checkMods(gameId, modIds) { return mods.check(integer(gameId), (Array.isArray(modIds) ? modIds : fail('Mods invalides.')).map(integer)) },
    async applyMods(gameId, id) {
      try { return await mods.apply(integer(gameId), id === null ? null : integer(id)) } finally { s.changed() }
    },
    async romInfo(gameId) { return mods.info(integer(gameId)) },
    async createPatch(gameId) {
      const game = library.game(integer(gameId))
      const modified = (await pick({ title: `Version modifiée de ${game.title}`, properties: ['openFile'], defaultPath: dirname(game.path) }))?.[0]
      if (!modified) return null
      const { canceled, filePath } = await dialog.showSaveDialog(s.window(), { title: 'Enregistrer le patch', defaultPath: `${slug(game.title)}.bps`, filters: [{ name: 'Patch BPS', extensions: ['bps'] }] })
      if (canceled || !filePath) return null
      if ([modified, game.path].some((p) => p.toLowerCase() === filePath.toLowerCase())) fail('Choisissez un autre nom : ce fichier est un jeu.')
      await mods.createPatch(game.id, modified, filePath)
      return filePath
    },
    async plugins() { return plugins.list() },
    async inspectPlugin(folder) {
      const source = (await pick(folder ? { title: 'Dossier du plugin', properties: ['openDirectory'] } : { title: 'Choisir un plugin', properties: ['openFile'], filters: [{ name: 'Plugin RETRO HUB', extensions: ['zip'] }] }))?.[0]
      return source ? plugins.inspect(source) : null
    },
    async installPlugin(source, replace) { return plugins.install(text(source, 'Chemin', 1000), replace === true) },
    async enablePlugin(id, fingerprint) { await plugins.enable(text(id, 'Plugin', 60), text(fingerprint, 'Empreinte', 64)); return true },
    async disablePlugin(id) { return plugins.disable(text(id, 'Plugin', 60)) },
    async uninstallPlugin(id) { await plugins.uninstall(text(id, 'Plugin', 60)); return true },
    async runPluginCommand(id, command) { return plugins.runCommand(text(id, 'Plugin', 60), text(command, 'Commande', 60)) },

    async databaseStatus() { return library.status() },
    async optimizeDatabase() { library.optimize(); return library.status() },
    async exportDatabase() {
      const { canceled, filePath } = await dialog.showSaveDialog(s.window(), {
        title: 'Enregistrer une copie de la base', defaultPath: `retrohub-${new Date().toISOString().slice(0, 10)}.db`, filters: [{ name: 'Base SQLite', extensions: ['db'] }]
      })
      if (canceled || !filePath) return null
      if (relative(join(s.home, 'database', 'retrohub.db'), filePath) === '') fail('Choisissez un autre nom : ce fichier est la base utilisée.')
      const temporary = `${filePath}.${Date.now()}.tmp`
      try { library.exportTo(temporary); await rename(temporary, filePath) } catch (error) { await rm(temporary, { force: true }); throw new UserError('EXPORT_FAILED', `Copie impossible : ${(error as Error).message}`) }
      return filePath
    },
    async setUpdateSource(source) { config.update({ updateSource: checkSource(text(source, 'Adresse', 1000)) || OFFICIAL_UPDATES }); update = null; s.changed(); return true },
    async pickUpdateFolder() { return pickFolder('Dossier contenant les mises à jour', config.get().updateSource || s.home) },
    async checkUpdate() {
      const source = config.get().updateSource
      const info = await findUpdate(source, app.getVersion())
      // Une nouvelle recherche ne fait pas oublier ce qui est déjà téléchargé.
      if (!info || update?.source !== source || update.info.sha256 !== info.sha256) update = info && { source, info, path: null }
      s.changed()
      return info
    },
    async downloadUpdate() {
      const wanted = update ?? fail('Recherchez d’abord une mise à jour.')
      let shown = -1
      const progress = (done: number): void => {
        const percent = Math.floor(done * 100)
        if (percent !== shown && !s.window().isDestroyed()) s.window().webContents.send('rh:update', (shown = percent) / 100)
      }
      // Deux écrans peuvent le demander : un seul téléchargement écrit le fichier.
      downloading ??= downloadUpdate(wanted.source, wanted.info, join(app.getPath('temp'), 'retrohub-mise-a-jour'), fetch, progress)
        .then((path) => { wanted.path = path; return true as const }).finally(() => { downloading = null })
      return downloading
    },
    async installUpdate() {
      const { path, info } = update ?? fail('Recherchez d’abord une mise à jour.')
      if (!path) return fail('Téléchargez d’abord la mise à jour.')
      if (launcher.runningIds().length) fail('Fermez le jeu en cours avant d’installer la mise à jour.')
      if (!(await isIntact(path, info.sha256))) fail('L’installateur a changé depuis sa vérification. Téléchargez-le à nouveau.')
      if (!app.isPackaged) fail('Les mises à jour s’installent seulement depuis la version compilée.')
      // Même dossier, sans questions, puis RETRO HUB se rouvre. « /D= » doit rester le dernier et sans guillemets.
      const child = spawn(path, ['/S', '/currentuser', '--updated', '--force-run', `/D=${dirname(app.getPath('exe'))}`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
      await new Promise<void>((done, failed) => { child.once('spawn', done); child.once('error', failed) })
      child.unref()
      log(`Installation de la version ${info.version}`)
      app.quit()
    },
    async pickSavesDir() { return pickFolder('Dossier où l’émulateur range ses sauvegardes', join(s.home, 'emulators')) },
    async chooseDirectory(kind) {
      const key = kind === 'games' ? 'gamesDir' : 'savesDir'
      const current = config.get()[key]
      const target = await pickFolder(kind === 'games' ? 'Emplacement de la bibliothèque de jeux' : 'Emplacement des sauvegardes', current)
      if (!target) return null
      config.update({ [key]: target })
      const moved = kind === 'games' ? library.relocate(current, target) : 0
      s.changed()
      return moved
    },
    async openDirectory(kind) {
      const { gamesDir, savesDir } = config.get()
      const folders = {
        home: s.home, games: gamesDir, saves: savesDir, emulators: join(s.home, 'emulators'),
        logs: join(s.home, 'logs'), config: join(s.home, 'config')
      }
      const target = Object.hasOwn(folders, kind) ? folders[kind] : fail('Dossier inconnu.')
      const problem = await shell.openPath(target)
      if (problem) fail(`Ouverture impossible : ${problem}`)
    },
    async markNotificationsRead() { library.markNotificationsRead(); s.changed() },
    async clearNotifications() { library.clearNotifications(); s.changed() }
  }
}
