import { existsSync, readdirSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, isAbsolute } from 'node:path'
import type { ScanProgress, ScanResult } from '@shared/types'
import type { GameFile, Library, NewGame } from './database'
import { coverCandidates, sheetReferences, type Detector } from './detect'
import { parseTitle } from './title'

/** Dossiers qui contiennent des fichiers système, jamais des jeux. */
const SKIPPED_DIRECTORIES = new Set(['bios', 'system volume information', '$recycle.bin', 'node_modules'])
const BATCH = 100

const emptyResult = (): ScanResult => ({ added: 0, relinked: 0, known: 0, unrecognized: 0, missing: 0, errors: [], cancelled: false })
const isInside = (folder: string, path: string): boolean => {
  const inside = relative(folder, path)
  return !inside.startsWith('..') && !isAbsolute(inside)
}

/** Cherche des fichiers en lisant chaque dossier une seule fois : bien plus rapide que de tester chaque nom. */
function folderIndex(): (path: string) => boolean {
  const folders = new Map<string, Set<string>>()
  return (path) => {
    const folder = dirname(path)
    let names = folders.get(folder)
    if (!names) {
      try { names = new Set(readdirSync(folder).map((name) => name.toLowerCase())) } catch { names = new Set() }
      folders.set(folder, names)
    }
    return names.has(basename(path).toLowerCase())
  }
}

export class Scanner {
  progress: ScanProgress = { running: false, folder: '', seen: 0, added: 0 }
  private cancelled = false

  constructor(
    private readonly library: Library,
    private readonly detector: Detector,
    private readonly onProgress: (progress: ScanProgress) => void = () => {},
    /** Dossiers internes : les copies modifiées des jeux n'y sont pas des jeux distincts. */
    private readonly excluded: string[] = []
  ) {}

  cancel(): void { this.cancelled = true }

  /** Parcourt des dossiers. Les jeux absents du disque sont signalés, jamais supprimés. */
  async scan(folders: string[]): Promise<ScanResult> {
    return this.exclusive(async (result) => {
      const files: string[] = []
      const readable: string[] = []
      for (const folder of folders) {
        if (!existsSync(folder)) { result.errors.push(`Dossier introuvable : ${folder}`); continue }
        this.report({ folder })
        const errorsBefore = result.errors.length
        await this.walk(folder, files, result)
        // Une lecture incomplète ne prouve pas l'absence d'un jeu.
        if (result.errors.length === errorsBefore) readable.push(folder)
      }
      if (!this.cancelled) this.updateMissing(readable, result)
      await this.register([...new Set(files)], false, result)
      if (!this.cancelled) readable.forEach((folder) => this.library.markScanned(folder))
    })
  }

  /** Ajout volontaire : accepte aussi les fichiers non reconnus et ceux retirés auparavant. */
  async importPaths(paths: string[]): Promise<ScanResult> {
    return this.exclusive(async (result) => {
      const chosen: string[] = []
      const walked: string[] = []
      for (const path of paths) {
        try {
          if ((await stat(path)).isDirectory()) await this.walk(path, walked, result)
          else if (this.detector.isCandidate(path)) chosen.push(path)
          else result.unrecognized++
        } catch { result.errors.push(`Lecture impossible : ${path}`) }
      }
      const references = new Set((await Promise.all(chosen.map(sheetReferences))).flat().map((p) => p.toLowerCase()))
      const direct = chosen.filter((path) => !references.has(path.toLowerCase()))
      direct.forEach((path) => this.library.unignore(path))
      await this.register(direct, true, result)
      await this.register(walked, false, result)
    })
  }

  private async exclusive(work: (result: ScanResult) => Promise<void>): Promise<ScanResult> {
    const result = emptyResult()
    this.cancelled = false
    this.progress = { running: true, folder: '', seen: 0, added: 0 }
    this.onProgress(this.progress)
    try {
      await work(result)
    } finally {
      result.cancelled = this.cancelled
      this.report({ running: false })
    }
    return result
  }

  private report(patch: Partial<ScanProgress>): void {
    this.progress = { ...this.progress, ...patch }
    this.onProgress(this.progress)
  }

  private async walk(folder: string, files: string[], result: ScanResult): Promise<void> {
    if (this.cancelled) return
    let entries
    try {
      entries = await readdir(folder, { withFileTypes: true })
    } catch {
      result.errors.push(`Lecture impossible : ${folder}`)
      return
    }
    const candidates: string[] = []
    const referenced = new Set<string>()
    for (const entry of entries) {
      const path = join(folder, entry.name)
      // Les liens symboliques sont ignorés : ils peuvent former des boucles.
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name.toLowerCase()) && !this.excluded.some((e) => e.toLowerCase() === path.toLowerCase())) await this.walk(path, files, result)
      } else if (entry.isFile() && this.detector.isCandidate(path)) {
        candidates.push(path)
        try {
          for (const reference of await sheetReferences(path)) referenced.add(reference.toLowerCase())
        } catch { result.errors.push(`Lecture impossible : ${path}`) }
      }
    }
    // Les pistes d'un .cue ou les disques d'un .m3u ne sont pas des jeux distincts.
    files.push(...candidates.filter((path) => !referenced.has(path.toLowerCase())))
    this.report({ folder, seen: files.length })
  }

  private updateMissing(folders: string[], result: ScanResult): void {
    const changes = this.library.gameFiles()
      .filter((game) => folders.some((folder) => isInside(folder, game.path)))
      .map((game) => ({ game, missing: !existsSync(game.path) }))
    result.missing = changes.filter((c) => c.missing).length
    this.library.transaction(() => {
      for (const { game, missing } of changes) if (missing !== game.missing) this.library.setMissing(game.id, missing)
    })
  }

  private async register(paths: string[], keepUnrecognized: boolean, result: ScanResult): Promise<void> {
    const known = new Map(this.library.gameFiles().map((game) => [game.path.toLowerCase(), game]))
    const ignored = new Set(this.library.ignored().map((path) => path.toLowerCase()))
    const lost = [...known.values()].filter((game) => game.missing)
    const exists = folderIndex()
    let batch: NewGame[] = []
    const flush = (): void => {
      this.library.transaction(() => batch.forEach((game) => this.library.addGame(game)))
      result.added += batch.length
      batch = []
      this.report({ added: result.added })
    }
    for (const path of paths) {
      if (this.cancelled) break
      const key = path.toLowerCase()
      const existing = known.get(key)
      if (existing) {
        if (existing.missing && existsSync(path)) this.library.setMissing(existing.id, false)
        result.known++
        continue
      }
      if (ignored.has(key)) continue
      try {
        const { size } = await stat(path)
        const moved = this.takeMoved(lost, path, size)
        if (moved) {
          this.library.movePath(moved.id, path)
          known.delete(moved.path.toLowerCase())
          known.set(key, { ...moved, path, missing: false })
          result.relinked++
          result.missing = Math.max(0, result.missing - 1)
          continue
        }
        const { platformId, recognized } = await this.detector.detect(path)
        if (!recognized && !keepUnrecognized) { result.unrecognized++; continue }
        batch.push({
          path, size, platformId, ...parseTitle(basename(path, extname(path))),
          cover: coverCandidates(path).find(exists) ?? null
        })
        known.set(key, { id: 0, path, size, missing: false })
        if (batch.length >= BATCH) flush()
      } catch (error) {
        result.errors.push(`Lecture impossible : ${path} (${(error as Error).message})`)
      }
    }
    if (batch.length) flush()
  }

  /** Même nom et même taille qu'un jeu disparu : c'est le même fichier, déplacé. */
  private takeMoved(lost: GameFile[], path: string, size: number): GameFile | null {
    const name = basename(path).toLowerCase()
    const index = lost.findIndex((game) => game.size === size && basename(game.path).toLowerCase() === name)
    return index < 0 ? null : lost.splice(index, 1)[0]!
  }
}
