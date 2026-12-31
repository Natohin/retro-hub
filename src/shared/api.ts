import type { Friend, ProfileCard, ProfileEdit } from './card'
import type { EmulatorTuning, GameTuning, LiveSession, RawLine } from './tuning'
import type { GamePad, PadCheck, PadChoice, PadLayout, PadNews, PadProfile, PadStatus, PadsView } from './pads'
import type { PluginDraft, PluginList } from './plugins'
import type {
  DatabaseStatus, UpdateInfo, Check, ModCheck, ModDraft, ModdingState, InstalledMods, ModEdit, RomInfo, EmulatorCandidate, EmulatorInput, GameEdit, GameSaves, Prefs, RestoreStep, SaveOverview, ScanProgress, ScanResult, Session, SettingsPatch, Snapshot, ThemeColors
} from './types'

/** Contrat unique entre l'interface et le processus principal. */
export interface RetroHubApi {
  snapshot(): Promise<Snapshot>
  /** Ouvre un sélecteur de fichiers ; renvoie null si l'utilisateur annule. */
  importFiles(): Promise<ScanResult | null>
  importPaths(paths: string[]): Promise<ScanResult>
  addFolder(): Promise<ScanResult | null>
  removeFolder(id: number): Promise<void>
  /** Remplace un dossier surveillé déplacé et met à jour le chemin des jeux retrouvés. */
  relocateFolder(id: number): Promise<number | null>
  scanAll(): Promise<ScanResult>
  /** Cherche jeux et émulateurs sur tous les disques. */
  searchPc(): Promise<void>
  cancelScan(): Promise<void>
  updateGame(id: number, edit: GameEdit): Promise<true>
  setFavorite(id: number, favorite: boolean): Promise<void>
  /** Retire le jeu de la bibliothèque. Le fichier du jeu n'est jamais supprimé. */
  removeGame(id: number): Promise<void>
  clearIgnored(): Promise<number>
  chooseCover(id: number): Promise<boolean>
  clearCover(id: number): Promise<void>
  /** Cherche la jaquette d'un jeu, ou toutes celles qui manquent si id est null. Renvoie le nombre d'images trouvées. */
  findCovers(id: number | null): Promise<number>
  revealGame(id: number): Promise<void>
  play(id: number): Promise<void>
  pickEmulator(): Promise<EmulatorCandidate | null>
  detectEmulators(chooseFolder: boolean): Promise<EmulatorCandidate[] | null>
  pickCore(exePath: string): Promise<string | null>
  /** Surveille un dossier et ajoute les émulateurs connus qu'il contient. Renvoie leur nombre, ou null si annulé. */
  addEmulatorFolder(): Promise<number | null>
  removeEmulatorFolder(path: string): Promise<void>
  saveEmulator(id: number | null, input: EmulatorInput): Promise<number>
  deleteEmulator(id: number): Promise<void>
  testEmulator(input: EmulatorInput): Promise<Check[]>
  openEmulator(id: number): Promise<void>

  emulatorTuning(id: number): Promise<EmulatorTuning>
  /** null rend la valeur d'avant le premier changement fait ici. */
  setEmulatorTuning(id: number, option: string, value: string | null): Promise<EmulatorTuning>
  resetEmulatorTuning(id: number): Promise<EmulatorTuning>
  /** Toutes les lignes du fichier de réglages, sauf les identifiants personnels. */
  emulatorRaw(id: number): Promise<RawLine[]>
  setEmulatorRaw(id: number, file: string, section: string, key: string, value: string | null): Promise<RawLine[]>
  gameTuning(gameId: number): Promise<GameTuning>
  /** « layer » : 'game' pour tous les profils du jeu, ou le numéro d'un profil. */
  setGameTuning(gameId: number, layer: 'game' | number, option: string, value: string | null): Promise<GameTuning>
  resetGameTuning(gameId: number): Promise<GameTuning>
  selectGameProfile(gameId: number, id: number): Promise<GameTuning>
  createGameProfile(gameId: number, name: string, from: number | null): Promise<GameTuning>
  renameGameProfile(gameId: number, id: number, name: string): Promise<GameTuning>
  resetGameProfile(gameId: number, id: number): Promise<GameTuning>
  deleteGameProfile(gameId: number, id: number): Promise<GameTuning>

  /** Partie en cours, pour le menu affiché par-dessus le jeu. */
  liveSession(): Promise<LiveSession | null>
  /** Temporaire : le volume enregistré du jeu ne change pas. */
  setLiveVolume(volume: number): Promise<void>
  keepLiveVolume(): Promise<void>
  pauseGame(on: boolean): Promise<void>
  liveAction(id: string): Promise<void>
  quitGame(force: boolean): Promise<void>
  openMenu(): Promise<void>
  closeMenu(): Promise<void>
  /** Montre les réglages d'un jeu dans la fenêtre principale. */
  showTuning(gameId: number): Promise<void>
  updateSettings(patch: SettingsPatch): Promise<void>

  pads(): Promise<PadsView>
  /** Commence ou arrête l'envoi de l'état des manettes (onPads). */
  followPads(on: boolean): Promise<void>
  rumblePad(id: number): Promise<void>
  /** null crée un profil et l'active pour cette manette. */
  savePadProfile(id: number | null, profile: Omit<PadProfile, 'id'>, padKey: string | null): Promise<number>
  deletePadProfile(id: number): Promise<true>
  /** « wide » : pour tous les émulateurs de cette console. */
  setPadChoice(target: string, padKey: string, choice: PadChoice, wide?: boolean): Promise<true>
  /** Place réelle des boutons d'un modèle ; null rend celle que connaît Windows. */
  setPadLayout(padKey: string, layout: PadLayout | null): Promise<true>
  /** Où en est une manette avec chaque émulateur, étape par étape. */
  padStatus(padKey: string, target: string): Promise<PadStatus[]>
  answerPadCheck(emulatorId: number, padKey: string, answer: PadCheck['answer']): Promise<true>
  forgetPad(padKey: string): Promise<true>
  exportPadProfiles(ids: number[]): Promise<string | null>
  /** Renvoie le nombre de profils ajoutés ; null si annulé. */
  importPadProfiles(): Promise<number | null>
  /** Manette et profil qui serviront pour ce jeu. */
  gamePad(gameId: number): Promise<GamePad>
  setGamePad(gameId: number, patch: { target?: string; choice?: PadChoice | null }): Promise<GamePad>
  /** Rend au pointeur ses valeurs calculées. */
  resetPointer(gameId: number): Promise<GamePad>
  /** Pendant une partie : cale le curseur du jeu sur la souris. */
  startPointer(): Promise<void>
  /** Place du curseur du jeu, en points de l'écran. */
  markPointer(x: number, y: number): Promise<string>

  createProfile(name: string, color: string): Promise<number>
  updateProfile(id: number, name: string, color: string): Promise<true>
  /** Supprime aussi l'historique, les favoris et les catégories du profil, jamais ses copies de sécurité. */
  deleteProfile(id: number): Promise<void>
  switchProfile(id: number): Promise<void>
  profileCard(): Promise<ProfileCard>
  /** Lit une image choisie par l'utilisateur, à recadrer avant enregistrement. */
  pickPicture(): Promise<string | null>
  customizeProfile(edit: ProfileEdit): Promise<true>
  /** Enregistre la carte du profil actif dans un fichier à envoyer. */
  exportCard(): Promise<string | null>
  /** Publie le profil actif, ou met sa page à jour ; rend son lien. */
  /** « hideStats » garde les temps et les jeux joués hors de la page ; sans lui, le choix précédent est gardé. */
  shareProfile(hideStats?: boolean): Promise<string>
  stopSharing(): Promise<void>
  copyShareLink(): Promise<void>
  openShareLink(): Promise<void>
  /** Ajoute ou met à jour des amis à partir de leurs cartes. null ouvre un sélecteur. */
  importCards(paths: string[] | null): Promise<{ id: number; name: string; updated: boolean } | null>
  friends(): Promise<Friend[]>
  friendCard(id: number): Promise<ProfileCard>
  removeFriend(id: number): Promise<void>
  updatePrefs(patch: Partial<Omit<Prefs, 'background'>>): Promise<void>
  chooseBackground(): Promise<boolean>
  clearBackground(): Promise<void>
  saveTheme(name: string, colors: ThemeColors): Promise<string>
  deleteTheme(id: string): Promise<void>

  createCategory(name: string): Promise<number>
  renameCategory(id: number, name: string): Promise<void>
  deleteCategory(id: number): Promise<void>
  setGameCategories(gameId: number, categoryIds: number[]): Promise<void>
  sessions(allProfiles: boolean): Promise<Session[]>

  saveOverview(): Promise<SaveOverview>
  gameSaves(gameId: number): Promise<GameSaves>
  linkSave(gameId: number, folder: boolean): Promise<boolean>
  unlinkSave(gameId: number, path: string): Promise<void>
  createBackup(gameId: number, label: string): Promise<number>
  previewRestore(backupId: number): Promise<RestoreStep[]>
  /** Copie d'abord les sauvegardes actuelles, puis restaure. Renvoie le nombre de fichiers écrits. */
  restoreBackup(backupId: number): Promise<number>
  deleteBackup(backupId: number): Promise<void>
  revealBackup(backupId: number): Promise<void>
  pickSavesDir(): Promise<string | null>

  modding(gameId: number): Promise<ModdingState>
  /** Mods et codes déjà présents dans l'émulateur du jeu ; null si cet émulateur n'est pas pris en charge. */
  installedMods(gameId: number): Promise<InstalledMods | null>
  setInstalledMod(gameId: number, id: string, on: boolean): Promise<true>
  fixInstalledMod(gameId: number, id: string): Promise<true>
  openInstalledMods(gameId: number): Promise<void>
  /** Fait choisir un mod et décrit son contenu, sans rien installer. */
  inspectMod(folder: boolean): Promise<ModDraft | null>
  pickModTarget(gameId: number): Promise<string | null>
  addMod(gameId: number, draft: ModDraft, targetDir: string): Promise<number>
  updateMod(gameId: number, modId: number, edit: ModEdit): Promise<true>
  deleteMod(gameId: number, modId: number): Promise<void>
  saveModProfile(gameId: number, id: number | null, name: string, modIds: number[]): Promise<number>
  deleteModProfile(gameId: number, id: number): Promise<void>
  checkMods(gameId: number, modIds: number[]): Promise<ModCheck[]>
  /** null = revenir au jeu original. Renvoie d'éventuelles remarques. */
  applyMods(gameId: number, profileId: number | null): Promise<string[]>
  romInfo(gameId: number): Promise<RomInfo>
  /** Fait choisir une version modifiée du jeu puis l'emplacement du patch. Renvoie le chemin créé. */
  createPatch(gameId: number): Promise<string | null>

  plugins(): Promise<PluginList>
  /** Fait choisir un plugin et décrit ce qu'il demande, sans l'installer. */
  inspectPlugin(folder: boolean): Promise<PluginDraft | null>
  installPlugin(source: string, replace: boolean): Promise<string>
  /** `fingerprint` : les fichiers que l'utilisateur a acceptés. */
  enablePlugin(id: string, fingerprint: string): Promise<true>
  /** Renvoie les plugins dépendants désactivés avec lui. */
  disablePlugin(id: string): Promise<string[]>
  uninstallPlugin(id: string): Promise<true>
  runPluginCommand(id: string, command: string): Promise<string>

  databaseStatus(): Promise<DatabaseStatus>
  optimizeDatabase(): Promise<DatabaseStatus>
  exportDatabase(): Promise<string | null>
  setUpdateSource(source: string): Promise<true>
  pickUpdateFolder(): Promise<string | null>
  /** null = version à jour. */
  checkUpdate(): Promise<UpdateInfo | null>
  downloadUpdate(): Promise<true>
  /** Ferme RETRO HUB et ouvre l'installateur vérifié. */
  installUpdate(): Promise<void>
  /** Change l'emplacement des jeux ou des sauvegardes sans déplacer ni supprimer de fichier. */
  chooseDirectory(kind: 'games' | 'saves'): Promise<number | null>
  openDirectory(kind: 'home' | 'games' | 'saves' | 'emulators' | 'logs' | 'config'): Promise<void>
  markNotificationsRead(): Promise<void>
  clearNotifications(): Promise<void>
}

export type ApiMethod = keyof RetroHubApi

const methods: Record<ApiMethod, true> = {
  snapshot: true, importFiles: true, importPaths: true, addFolder: true, removeFolder: true, relocateFolder: true,
  scanAll: true, searchPc: true, cancelScan: true, updateGame: true, setFavorite: true, removeGame: true, clearIgnored: true,
  chooseCover: true, clearCover: true, findCovers: true, addEmulatorFolder: true, removeEmulatorFolder: true, revealGame: true, play: true, pickEmulator: true, detectEmulators: true,
  pickCore: true, saveEmulator: true, deleteEmulator: true, testEmulator: true, openEmulator: true,
  emulatorTuning: true, setEmulatorTuning: true, resetEmulatorTuning: true, emulatorRaw: true, setEmulatorRaw: true, gameTuning: true, setGameTuning: true, resetGameTuning: true,
  selectGameProfile: true, createGameProfile: true, renameGameProfile: true, resetGameProfile: true, deleteGameProfile: true,
  liveSession: true, setLiveVolume: true, keepLiveVolume: true, pauseGame: true, liveAction: true, quitGame: true, openMenu: true, closeMenu: true, showTuning: true,
  pads: true, followPads: true, rumblePad: true, savePadProfile: true, deletePadProfile: true, setPadChoice: true, setPadLayout: true, padStatus: true, answerPadCheck: true, forgetPad: true, exportPadProfiles: true, importPadProfiles: true, gamePad: true, setGamePad: true, resetPointer: true, startPointer: true, markPointer: true,
  updateSettings: true, createProfile: true, updateProfile: true, deleteProfile: true, switchProfile: true, profileCard: true, pickPicture: true, customizeProfile: true, exportCard: true, shareProfile: true, stopSharing: true, copyShareLink: true, openShareLink: true, importCards: true, friends: true, friendCard: true, removeFriend: true, updatePrefs: true,
  chooseBackground: true, clearBackground: true, saveTheme: true, deleteTheme: true, createCategory: true, renameCategory: true,
  deleteCategory: true, setGameCategories: true, sessions: true, saveOverview: true, gameSaves: true, linkSave: true, unlinkSave: true,
  createBackup: true, previewRestore: true, restoreBackup: true, deleteBackup: true, revealBackup: true, pickSavesDir: true,
  modding: true, installedMods: true, setInstalledMod: true, fixInstalledMod: true, openInstalledMods: true, inspectMod: true, pickModTarget: true, addMod: true, updateMod: true, deleteMod: true, saveModProfile: true, deleteModProfile: true,
  checkMods: true, applyMods: true, romInfo: true, createPatch: true,
  plugins: true, inspectPlugin: true, installPlugin: true, enablePlugin: true, disablePlugin: true, uninstallPlugin: true, runPluginCommand: true,
  databaseStatus: true, optimizeDatabase: true, exportDatabase: true, setUpdateSource: true, pickUpdateFolder: true, checkUpdate: true, downloadUpdate: true, installUpdate: true, chooseDirectory: true, openDirectory: true, markNotificationsRead: true, clearNotifications: true
}
export const API_METHODS = Object.keys(methods) as ApiMethod[]
/** Seules demandes acceptées du menu affiché pendant une partie. */
export const MENU_METHODS: ReadonlySet<ApiMethod> = new Set<ApiMethod>([
  'snapshot', 'liveSession', 'setLiveVolume', 'keepLiveVolume', 'pauseGame', 'liveAction', 'quitGame', 'closeMenu', 'showTuning', 'gameTuning', 'setGameTuning', 'selectGameProfile', 'startPointer', 'markPointer'
])

export interface Bridge {
  invoke(method: ApiMethod, args: unknown[]): Promise<unknown>
  onChanged(listener: () => void): () => void
  onScan(listener: (progress: ScanProgress) => void): () => void
  /** Le menu de partie demande les réglages d'un jeu. */
  onTuning(listener: (gameId: number) => void): () => void
  /** Avancement du téléchargement d'une mise à jour, de 0 à 1. */
  onUpdateProgress(listener: (progress: number) => void): () => void
  /** Manettes branchées, ou état de l'une d'elles. */
  onPads(listener: (news: PadNews) => void): () => void
  pathForFile(file: File): string
}
