import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { formatSize } from '@shared/library'
import type { Backup, BackupKind, Game, GameSaves, RestoreStep, SaveItem, SaveOverview, Settings } from '@shared/types'
import type { BackupRow, Library } from './database'
import { extOf } from './detect'
import { UserError } from './errors'
import { n3dsSaveFolders, read3dsHeader } from './n3ds'
import { switchSaveFolders } from './switch'

/** À côté d'un jeu, seules ces extensions désignent une sauvegarde. */
const NEXT_TO_GAME = /^(srm|sav|sa[1-9]|eep|fla|sra|mpk|dsv|dst|rtc|mcr|mcd|mcs|ps2|gci|nv|hi|state\d*|ss\d+|st\d+|sgm|\d{3})$/
const NOT_A_SAVE = new Set(['png', 'jpg', 'jpeg', 'bmp', 'webp', 'txt', 'cfg', 'ini', 'opt', 'json', 'xml', 'log', 'cht', 'pnach', 'exe', 'dll', 'rh-tmp'])
const MAX_FILES = 20_000
const MAX_AUTO_BYTES = 256 * 1024 * 1024
const COPIES = 'copies'

interface FileInfo { path: string; size: number; modifiedAt: number }
interface ManifestFile { original: string; stored: string; size: number; sha256: string }

/** Noms de jeu auxquels un fichier peut appartenir : « Jeu_1.mcd » → « jeu_1 » et « jeu ». */
export function possibleOwners(fileName: string): string[] {
  const owners = new Set<string>()
  const name = fileName.toLowerCase()
  for (let dot = name.indexOf('.'); dot > 0; dot = name.indexOf('.', dot + 1)) {
    const stem = name.slice(0, dot)
    owners.add(stem)
    owners.add(stem.replace(/[_-]\d{1,2}$/, ''))
  }
  return [...owners]
}

async function info(path: string): Promise<FileInfo> {
  const { size, mtimeMs } = await stat(path)
  return { path, size, modifiedAt: mtimeMs }
}

async function walk(folder: string, depth: number, files: string[]): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (files.length >= MAX_FILES) return
    const path = join(folder, entry.name)
    if (entry.isFile()) files.push(path)
    else if (entry.isDirectory() && depth > 1) await walk(path, depth - 1, files)
  }
}

function sha256(path: string): Promise<string> {
  return new Promise((done, reject) => {
    const hash = createHash('sha256')
    createReadStream(path).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => done(hash.digest('hex')))
  })
}

const fingerprint = (files: ManifestFile[]): string =>
  createHash('sha256').update(files.map((f) => `${f.original.toLowerCase()}\0${f.sha256}`).sort().join('\n')).digest('hex')

const failure = (action: string, path: string, error: unknown): UserError => {
  const code = (error as NodeJS.ErrnoException).code
  const reason = code === 'EBUSY' || code === 'EPERM' ? 'le fichier est utilisé par un autre programme ou protégé'
    : code === 'ENOSPC' ? 'le disque est plein' : code === 'ENOENT' ? 'le fichier ou le disque est absent' : (error as Error).message
  return new UserError('SAVE_FAILED', `${action} impossible (${path}) : ${reason}.`)
}

/** Index des fichiers des dossiers de sauvegardes, par nom de jeu possible. */
class SaveIndex {
  readonly errors: string[] = []
  private readonly byFolder = new Map<string, Map<string, string[]>>()

  constructor(private readonly gameExtensions: Set<string>) {}

  async find(folder: string, owner: string, depth = 4): Promise<string[]> {
    const key = `${depth}|${folder}`
    let index = this.byFolder.get(key)
    if (!index) {
      index = new Map()
      this.byFolder.set(key, index)
      const files: string[] = []
      try { await walk(folder, depth, files) } catch { this.errors.push(`Dossier de sauvegardes illisible : ${folder}`) }
      if (files.length >= MAX_FILES) this.errors.push(`Trop de fichiers dans ${folder} : choisissez un dossier plus précis.`)
      for (const path of files) {
        const ext = extOf(path)
        if (NOT_A_SAVE.has(ext) || this.gameExtensions.has(ext)) continue
        for (const name of possibleOwners(basename(path))) index.set(name, [...(index.get(name) ?? []), path])
      }
    }
    return index.get(owner) ?? []
  }
}

export class SaveManager {
  /** Une seule opération d'écriture à la fois. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly library: Library,
    private readonly settings: () => Settings,
    private readonly gameExtensions: Set<string>,
    private readonly isRunning: (gameId: number) => boolean,
    /** Dossiers des copies modifiées du jeu, où certains émulateurs écrivent leurs sauvegardes. */
    private readonly extraDirs: (gameId: number) => string[] = () => []
  ) {}

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }
  private root(): string { return this.settings().savesDir }

  // ─── Recherche ───────────────────────────────────────────
  private async items(game: Game, index: SaveIndex): Promise<SaveItem[]> {
    const owner = basename(game.path, extname(game.path)).toLowerCase()
    const found = new Set<string>()
    for (const beside of [dirname(game.path), ...this.extraDirs(game.id)]) {
      if (!existsSync(beside)) continue
      for (const path of await index.find(beside, owner, 1)) {
        if (NEXT_TO_GAME.test(extOf(path))) found.add(path)
      }
    }
    const emulators = this.library.emulators().filter((e) => e.id === game.emulatorId || e.platforms.some((p) => p.platformId === game.platformId))
    for (const folder of new Set(emulators.flatMap((e) => e.savesDirs))) {
      for (const path of await index.find(folder, owner)) found.add(path)
    }
    if (game.platformId === '3ds' || game.platformId === 'switch') {
      // Rangées par numéro de jeu et non par nom.
      const titleId = game.platformId === '3ds' ? (await read3dsHeader(game.path))?.titleId : undefined
      for (const folder of new Set(emulators.flatMap((e) => e.savesDirs))) {
        try {
          const folders = game.platformId === 'switch' ? await switchSaveFolders(folder, game.path) : titleId ? await n3dsSaveFolders(folder, titleId) : []
          for (const data of folders) for (const file of await this.expand({ path: data, isFolder: true })) found.add(file.path)
        } catch { index.errors.push(`Dossier de sauvegardes illisible : ${folder}`) }
      }
    }
    found.delete(game.path)
    const items: SaveItem[] = []
    for (const path of this.library.saveLinks(game.id)) {
      items.push(await this.linkedItem(path, index))
      found.delete(path)
    }
    for (const path of found) {
      try {
        const file = await info(path)
        items.push({ ...file, isFolder: false, linked: false, exists: true, files: 1 })
      } catch { index.errors.push(`Lecture impossible : ${path}`) }
    }
    return items
  }

  private async linkedItem(path: string, index: SaveIndex): Promise<SaveItem> {
    const missing: SaveItem = { path, isFolder: false, linked: true, exists: false, files: 0, size: 0, modifiedAt: 0 }
    if (!existsSync(path)) return missing
    try {
      const isFolder = (await stat(path)).isDirectory()
      const files = await this.expand({ path, isFolder })
      return {
        path, isFolder, linked: true, exists: true, files: files.length,
        size: files.reduce((sum, f) => sum + f.size, 0), modifiedAt: files.reduce((max, f) => Math.max(max, f.modifiedAt), 0)
      }
    } catch { index.errors.push(`Lecture impossible : ${path}`); return missing }
  }

  private async expand(item: { path: string; isFolder: boolean }): Promise<FileInfo[]> {
    if (!item.isFolder) return [await info(item.path)]
    const files: string[] = []
    await walk(item.path, 12, files)
    if (files.length >= MAX_FILES) throw new UserError('SAVE_FAILED', `Trop de fichiers dans ${item.path}.`)
    return Promise.all(files.map(info))
  }

  private toBackup(row: BackupRow): Backup {
    const { id, gameId, gameTitle, profileName, createdAt, label, kind, files, size } = row
    return { id, gameId, gameTitle, profileName, createdAt, label, kind, files, size, available: existsSync(join(this.folder(row), 'manifest.json')) }
  }

  async forGame(gameId: number): Promise<GameSaves> {
    const index = new SaveIndex(this.gameExtensions)
    const items = await this.items(this.library.game(gameId), index)
    return { items, errors: index.errors, backups: this.library.backups().filter((b) => b.gameId === gameId).map((b) => this.toBackup(b)) }
  }

  async overview(): Promise<SaveOverview> {
    const index = new SaveIndex(this.gameExtensions)
    const backups = this.library.backups()
    const counts = Map.groupBy(backups, (b) => b.gameId)
    const games: SaveOverview['games'] = []
    for (const game of this.library.games()) {
      const items = await this.items(game, index)
      const copies = counts.get(game.id)?.length ?? 0
      if (items.length === 0 && copies === 0) continue
      games.push({
        gameId: game.id, backups: copies, files: items.reduce((n, i) => n + i.files, 0), size: items.reduce((n, i) => n + i.size, 0),
        modifiedAt: items.reduce((max, i) => Math.max(max, i.modifiedAt), 0)
      })
    }
    return { games, orphans: (counts.get(null) ?? []).map((b) => this.toBackup(b)), errors: index.errors }
  }

  link(gameId: number, path: string): void {
    const contains = (outer: string, inner: string): boolean => { const r = relative(outer, inner); return !r.startsWith('..') && !isAbsolute(r) }
    const copies = resolve(this.root(), COPIES)
    if (contains(path, copies) || contains(copies, path)) throw new UserError('INVALID', 'Ce dossier contient les copies de RETRO HUB. Choisissez un dossier plus précis.')
    if (path.toLowerCase() === this.library.game(gameId).path.toLowerCase()) throw new UserError('INVALID', 'Choisissez la sauvegarde, pas le jeu lui-même.')
    this.library.linkSave(gameId, path)
  }

  // ─── Copie ───────────────────────────────────────────────
  private async currentFiles(game: Game): Promise<FileInfo[]> {
    const items = (await this.items(game, new SaveIndex(this.gameExtensions))).filter((i) => i.exists)
    const files = (await Promise.all(items.map((item) => this.expand(item)))).flat()
    return [...new Map(files.map((f) => [f.path.toLowerCase(), f])).values()]
  }

  backup(gameId: number, label: string): Promise<number> {
    return this.exclusive(async () => {
      const game = this.library.game(gameId)
      const files = await this.currentFiles(game)
      if (files.length === 0) throw new UserError('NO_SAVES', `Aucune sauvegarde trouvée pour « ${game.title} ».`)
      return this.copy(game, files, 'manual', label)
    })
  }

  private async copy(game: { id: number | null; title: string; path: string }, sources: FileInfo[], kind: BackupKind, label: string): Promise<number> {
    const createdAt = Date.now()
    const safeName = basename(game.path, extname(game.path)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 80).replace(/[. ]+$/, '') || 'jeu'
    const stamp = new Date(createdAt - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')
    const folder = join(COPIES, safeName, `${stamp}_${randomBytes(3).toString('hex')}`)
    const target = join(this.root(), folder)
    const partial = `${target}.partiel`
    const files: ManifestFile[] = []
    let current = target
    try {
      await mkdir(partial, { recursive: true })
      for (const [i, source] of sources.entries()) {
        current = source.path
        const stored = `${String(i + 1).padStart(4, '0')}_${basename(source.path)}`
        const copy = join(partial, stored)
        await copyFile(source.path, copy)
        const hash = await sha256(copy)
        // Relu à la source : garantit une copie identique, et non prise pendant une écriture.
        if (hash !== await sha256(source.path)) throw new Error('le fichier a changé pendant la copie, réessayez')
        files.push({ original: source.path, stored, size: (await stat(copy)).size, sha256: hash })
      }
      current = target
      await writeFile(join(partial, 'manifest.json'), JSON.stringify({ jeu: game.title, date: new Date(createdAt).toISOString(), files }, null, 2))
      await rename(partial, target)
    } catch (error) {
      await rm(partial, { recursive: true, force: true }).catch(() => {})
      throw error instanceof UserError ? error : failure('Copie', current, error)
    }
    return this.library.addBackup({
      gameId: game.id, gameTitle: game.title, gamePath: game.path, createdAt, label, kind, folder,
      files: files.length, size: files.reduce((sum, f) => sum + f.size, 0), fingerprint: fingerprint(files)
    })
  }

  /** Après une partie : ne copie que si quelque chose a changé, puis élague les anciennes copies automatiques. */
  autoBackup(gameId: number): Promise<'done' | 'unchanged' | 'none'> {
    return this.exclusive(async () => {
      const game = this.library.game(gameId)
      const files = await this.currentFiles(game)
      if (files.length === 0) return 'none'
      const size = files.reduce((sum, f) => sum + f.size, 0)
      if (size > MAX_AUTO_BYTES) throw new UserError('SAVE_FAILED', `Copie automatique non faite : ${formatSize(size)} dépasse la limite de ${formatSize(MAX_AUTO_BYTES)}. Utilisez « Copier maintenant ».`)
      const current: ManifestFile[] = []
      for (const f of files) {
        try { current.push({ original: f.path, stored: '', size: f.size, sha256: await sha256(f.path) }) } catch (error) { throw failure('Lecture', f.path, error) }
      }
      const mine = this.library.backups().filter((b) => b.gameId === gameId && b.profileId === this.library.profileId)
      if (mine[0]?.fingerprint === fingerprint(current) && this.toBackup(mine[0]).available) return 'unchanged'
      await this.copy(game, files, 'auto', '')
      for (const old of mine.filter((b) => b.kind === 'auto').slice(this.settings().keepBackups - 1)) await this.erase(old)
      return 'done'
    })
  }

  // ─── Restauration ────────────────────────────────────────
  private row(id: number): BackupRow {
    const row = this.library.backups().find((b) => b.id === id)
    if (!row) throw new UserError('NOT_FOUND', 'Cette copie n’existe plus.')
    return row
  }
  /** Le chemin vient de la base : on vérifie malgré tout qu'il reste dans le dossier des copies. */
  private folder(row: BackupRow): string {
    const copies = resolve(this.root(), COPIES)
    const target = resolve(this.root(), row.folder)
    const inside = relative(copies, target)
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new UserError('SAVE_FAILED', 'Emplacement de copie invalide.')
    return target
  }
  path(id: number): string { return this.folder(this.row(id)) }

  private async manifest(row: BackupRow): Promise<ManifestFile[]> {
    const folder = this.folder(row)
    let files: ManifestFile[]
    try {
      files = (JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')) as { files: ManifestFile[] }).files
    } catch { throw new UserError('SAVE_FAILED', `Cette copie est introuvable ou illisible : ${folder}`) }
    // L'empreinte enregistrée en base détecte un manifeste abîmé ou modifié.
    if (!Array.isArray(files) || fingerprint(files) !== row.fingerprint || files.some((f) => basename(f.stored) !== f.stored)) {
      throw new UserError('SAVE_FAILED', 'Cette copie a été modifiée depuis sa création. Rien n’a été restauré.')
    }
    return files
  }

  async preview(id: number): Promise<RestoreStep[]> {
    const steps: RestoreStep[] = []
    for (const file of await this.manifest(this.row(id))) {
      const state = !existsSync(file.original) ? 'new' : (await sha256(file.original).catch(() => '')) === file.sha256 ? 'same' : 'overwrite'
      steps.push({ path: file.original, state })
    }
    return steps
  }

  restore(id: number): Promise<number> {
    return this.exclusive(async () => {
      const row = this.row(id)
      if (row.gameId !== null && this.isRunning(row.gameId)) throw new UserError('BUSY', 'Fermez le jeu avant de restaurer une sauvegarde.')
      const files = await this.manifest(row)
      const folder = this.folder(row)
      for (const file of files) {
        if ((await sha256(join(folder, file.stored)).catch(() => '')) !== file.sha256) {
          throw new UserError('SAVE_FAILED', `La copie de ${basename(file.original)} est abîmée. Rien n’a été restauré.`)
        }
      }
      const changed: ManifestFile[] = []
      const present: FileInfo[] = []
      for (const file of files) {
        if (!existsSync(file.original)) { changed.push(file); continue }
        try {
          if ((await sha256(file.original)) === file.sha256) continue
          changed.push(file)
          present.push(await info(file.original))
        } catch (error) { throw failure('Lecture', file.original, error) }
      }
      // Si cette copie de précaution échoue, l'exception interrompt tout avant la moindre écriture.
      if (present.length) await this.copy({ id: row.gameId, title: row.gameTitle, path: row.gamePath }, present, 'before-restore', '')
      let written = 0
      for (const file of changed) {
        const temporary = `${file.original}.rh-tmp`
        try {
          await mkdir(dirname(file.original), { recursive: true })
          await copyFile(join(folder, file.stored), temporary)
          const now = new Date()
          await utimes(temporary, now, now)
          await rename(temporary, file.original)
          written++
        } catch (error) {
          await rm(temporary, { force: true }).catch(() => {})
          const problem = failure('Restauration', file.original, error)
          throw new UserError('SAVE_FAILED', `${problem.message} ${written} fichier(s) sur ${changed.length} restauré(s)${present.length ? ' ; l’état précédent est dans la copie « avant restauration »' : ''}.`)
        }
      }
      return written
    })
  }

  delete(id: number): Promise<void> { return this.exclusive(() => this.erase(this.row(id))) }

  private async erase(row: BackupRow): Promise<void> {
    const folder = this.folder(row)
    try { await rm(folder, { recursive: true, force: true }) } catch (error) { throw failure('Suppression', folder, error) }
    this.library.removeBackup(row.id)
  }
}
