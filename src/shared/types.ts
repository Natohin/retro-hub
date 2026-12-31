import type { PadPrefs } from './pads'
import type { LaunchPrefs } from './tuning'
export interface Platform {
  id: string
  name: string
  short: string
  maker: string
  color: string
  /** Extensions propres à cette console : elles suffisent à l'identifier. */
  extensions: string[]
  /** Extensions communes à plusieurs consoles : il faut l'en-tête ou le nom du dossier. */
  sharedExtensions: string[]
  /** Noms de dossiers reconnus (comparés sans espaces ni ponctuation). */
  folders: string[]
  /** Les émulateurs de cette console savent lire un jeu compressé. */
  archives: boolean
}

export interface EmulatorPreset {
  id: string
  name: string
  /** Expressions régulières appliquées au nom de l'exécutable. */
  executables: string[]
  args: string
  platforms: string[]
}

export interface Game {
  id: number
  path: string
  title: string
  platformId: string | null
  region: string
  year: number | null
  publisher: string
  genre: string
  description: string
  categoryIds: number[]
  hasCover: boolean
  coverVersion: number
  favorite: boolean
  missing: boolean
  size: number
  emulatorId: number | null
  launchArgs: string
  addedAt: number
  lastPlayedAt: number | null
  playSeconds: number
  playCount: number
}

export interface GameEdit {
  title: string
  platformId: string | null
  region: string
  year: number | null
  publisher: string
  genre: string
  description: string
  emulatorId: number | null
  launchArgs: string
}

export interface EmulatorPlatform {
  platformId: string
  core: string
  isDefault: boolean
}

export interface Emulator {
  id: number
  name: string
  exePath: string
  args: string
  platforms: EmulatorPlatform[]
  /** Dossiers où l'émulateur écrit ses sauvegardes. */
  savesDirs: string[]
  exeExists: boolean
}

export interface EmulatorInput {
  name: string
  exePath: string
  args: string
  platforms: EmulatorPlatform[]
  savesDirs: string[]
}

export interface EmulatorCandidate {
  exePath: string
  presetId: string | null
  name: string
  args: string
  platforms: string[]
  savesDirs: string[]
}

export interface Check {
  label: string
  ok: boolean
  detail: string
}

export interface ScanFolder {
  id: number
  path: string
  lastScanAt: number | null
}

export interface ScanProgress {
  running: boolean
  folder: string
  seen: number
  added: number
}

export interface ScanResult {
  added: number
  relinked: number
  known: number
  unrecognized: number
  missing: number
  errors: string[]
  cancelled: boolean
}

export interface Notification {
  id: number
  kind: 'info' | 'success' | 'error'
  title: string
  body: string
  createdAt: number
  read: boolean
}

/** Réglages communs à tous les profils. */
export interface Settings {
  gamesDir: string
  /** Dossier où RETRO HUB range les copies de sécurité. */
  savesDir: string
  activeProfile: number
  autoBackup: boolean
  /** Nombre de copies automatiques gardées par jeu et par profil. */
  keepBackups: number
  scanOnStart: boolean
  minimizeOnLaunch: boolean
  /** Adresse https ou dossier local ; vide = aucune recherche. */
  updateSource: string
  checkUpdates: boolean
  /** Ajoute seuls les jeux et émulateurs qui apparaissent dans les dossiers surveillés. */
  autoAdd: boolean
  /** Cherche les jaquettes manquantes sur internet. */
  autoCovers: boolean
  /** Cherche jeux et émulateurs sur tous les disques au démarrage. */
  searchPc: boolean
  emulatorDirs: string[]
  /** Émulateurs supprimés par l'utilisateur : ils ne reviennent pas seuls. */
  ignoredEmulators: string[]
  /** Profils partagés en ligne, par identifiant de profil. */
  shares: Record<string, ProfileShare>
  /** Lancement des jeux et réglages communs à tous. */
  launch: LaunchPrefs
  /** Manettes et pointeur de la Wii. */
  pads: PadPrefs
}
/** « hideStats » : la page ne montre ni temps, ni parties, ni jeux joués. */
export interface ProfileShare { slug: string; url: string; hash: string; hideStats?: boolean }
export type SettingsPatch = Partial<Pick<Settings, 'autoBackup' | 'keepBackups' | 'scanOnStart' | 'minimizeOnLaunch' | 'checkUpdates' | 'autoAdd' | 'autoCovers' | 'searchPc'>> & { launch?: Partial<LaunchPrefs>; pads?: Partial<PadPrefs> }

/** Préférences propres à un profil. */
export interface Prefs {
  theme: string
  background: string | null
  /** Voile posé sur l'arrière-plan, de 40 à 95 %. */
  backgroundDim: number
  layout: 'grid' | 'list'
  coverSize: number
  animations: 'full' | 'reduced' | 'none'
  hiddenShelves: string[]
  shortcuts: Record<string, string>
}

export interface Profile {
  id: number
  name: string
  color: string
  prefs: Prefs
  /** Identifie le profil sur les cartes envoyées aux amis. */
  uid: string
  bio: string
  /** Noms de fichiers dans config/profils. */
  avatar: string | null
  banner: string | null
  /** Jeux mis en vitrine. */
  showcase: number[]
}

export interface Category {
  id: number
  name: string
}

export interface Session {
  id: number
  profileId: number
  gameId: number
  title: string
  platformId: string | null
  emulatorName: string
  startedAt: number
  seconds: number
}

export interface SaveItem {
  path: string
  isFolder: boolean
  /** Fichier ou dossier associé à la main par l'utilisateur. */
  linked: boolean
  exists: boolean
  files: number
  size: number
  modifiedAt: number
}

export type BackupKind = 'manual' | 'auto' | 'before-restore'

export interface Backup {
  id: number
  gameId: number | null
  gameTitle: string
  profileName: string
  createdAt: number
  label: string
  kind: BackupKind
  files: number
  size: number
  available: boolean
}

export interface GameSaves {
  items: SaveItem[]
  backups: Backup[]
  errors: string[]
}

export interface SaveOverview {
  games: { gameId: number; files: number; size: number; modifiedAt: number; backups: number }[]
  /** Copies dont le jeu n'est plus dans la bibliothèque. */
  orphans: Backup[]
  errors: string[]
}

export interface RestoreStep {
  path: string
  state: 'new' | 'same' | 'overwrite'
}

export interface ThemeColors {
  bg: string
  bar: string
  card: string
  raised: string
  line: string
  text: string
  muted: string
  accent: string
  solid: string
}

export interface Theme {
  id: string
  name: string
  builtin: boolean
  colors: ThemeColors
}

export interface Snapshot {
  version: string
  home: string
  platforms: Platform[]
  games: Game[]
  emulators: Emulator[]
  folders: ScanFolder[]
  ignoredCount: number
  notifications: Notification[]
  /** Version plus récente trouvée, à proposer. */
  update: UpdateInfo | null
  /** Jeux dont un profil de mods est appliqué. */
  moddedGameIds: number[]
  modCounts: Record<number, number>
  /** Mods et codes trouvés dans les émulateurs, par jeu. */
  installedCounts: Record<number, number>
  settings: Settings
  profiles: Profile[]
  categories: Category[]
  themes: Theme[]
  scan: ScanProgress
  /** Recherche en cours sur tout l'ordinateur. */
  searchingPc: boolean
  /** Lien public du profil actif, s'il est partagé. */
  shareUrl: string | null
  shareHidesStats: boolean
  /** Jeu en cours de décompression ; pourcentage inconnu au début. */
  preparing: { gameId: number; percent: number | null } | null
  runningGameIds: number[]
}

export type Result<T> = { ok: true; value: T } | { ok: false; code: string; message: string }

export interface ModRequirement {
  key: string
  minVersion: string
}

/** 'patch' : appliqué à une copie du jeu. 'files' : fichiers posés dans un dossier, par exemple des textures. */
export type ModKind = 'patch' | 'files'

export interface ModDraft {
  source: string
  kind: ModKind
  key: string
  name: string
  version: string
  author: string
  description: string
  requires: ModRequirement[]
  conflicts: string[]
  files: number
  size: number
  /** Format du patch, ou premiers fichiers du mod. */
  detail: string
}

export interface Mod extends Omit<ModDraft, 'source'> {
  id: number
  targetDir: string
  addedAt: number
}
export type ModEdit = Pick<Mod, 'name' | 'version' | 'author' | 'description' | 'requires'>

export interface ModProfile {
  id: number
  name: string
  /** Mods activés, dans l'ordre d'application. */
  modIds: number[]
}

export interface ModCheck {
  level: 'ok' | 'warning' | 'error'
  label: string
  detail: string
}

export interface ModHistoryEntry {
  id: number
  gameTitle: string
  at: number
  action: string
  detail: string
}

/** Mod ou code de triche déjà présent dans les dossiers d'un émulateur. */
export interface InstalledMod {
  id: string
  kind: 'code' | 'mod'
  name: string
  detail: string
  enabled: boolean
  /** Raison pour laquelle l'émulateur l'ignore. */
  problem: string | null
  /** RETRO HUB sait le ranger au bon endroit. */
  fixable: boolean
}
export interface InstalledMods { emulatorName: string; items: InstalledMod[] }

export interface ModdingState {
  mods: Mod[]
  profiles: ModProfile[]
  /** Profil appliqué au jeu ; null = jeu original. */
  activeProfile: number | null
  /** Le profil a été modifié depuis qu'il a été appliqué. */
  dirty: boolean
  history: ModHistoryEntry[]
}

export interface RomInfo {
  file: string
  size: number
  crc32: string
  sha1: string
  /** Le fichier utilisé au lancement est une copie modifiée. */
  modified: string | null
}

export interface UpdateInfo {
  version: string
  file: string
  sha256: string
  size: number
  notes: string
}

export interface DatabaseStatus {
  size: number
  /** Place récupérable par l'optimisation. */
  free: number
  problems: string[]
}
