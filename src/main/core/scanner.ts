import { existsSync, readdirSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, isAbsolute } from 'node:path'
import type { ScanProgress, ScanResult } from '@shared/types'
import type { GameFile, Library, NewGame } from './database'
import { ARCHIVES, coverCandidates, extOf, sheetReferences, type Detector } from './detect'
import { PARTIAL } from './packed'
import { parseTitle } from './title'

/** Dossiers qui contiennent des fichiers système, jamais des jeux. */
const SKIPPED_DIRECTORIES = new Set(['bios', 'system volume information', '$recycle.bin', 'node_modules'])
const BATCH = 100

const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '')
const isArchive = (path: string): boolean => ARCHIVES.has(extOf(path))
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

  /** Fichiers trouvés par la recherche sur tout l'ordinateur. Un jeu déjà connu ailleurs n'est pas ajouté en double. */
  async scanFound(paths: string[], roots: string[]): Promise<ScanResult> {
    return this.exclusive(async (result) => {
      this.report({ seen: paths.length })
      const references = new Set<string>()
      for (const path of paths) try { for (const r of await sheetReferences(path)) references.add(r.toLowerCase()) } catch { /* feuille illisible */ }
      this.updateMissing(roots, result)
      await this.register(paths.filter((path) => !references.has(path.toLowerCase())), false, result, true)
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
        if (!SKIPPED_DIRECTORIES.has(entry.name.toLowerCase()) && !entry.name.endsWith(PARTIAL) && !this.excluded.some((e) => e.toLowerCase() === path.toLowerCase())) await this.walk(path, files, result)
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

  private async register(paths: string[], keepUnrecognized: boolean, result: ScanResult, anywhere = false): Promise<void> {
    const known = new Map(this.library.gameFiles().map((game) => [game.path.toLowerCase(), game]))
    const ignored = new Set(this.library.ignored().map((path) => path.toLowerCase()))
    const lost = [...known.values()].filter((game) => game.missing)
    const exists = folderIndex()
    /** Le même jeu, reconnu à son nom complet ; pour une archive dont le contenu n'est pas noté, à son titre. */
    const twins = new Set<string>()
    const remember = (platformId: string | null, name: string, title: string, archive: boolean): void => {
      twins.add(`${platformId}|${plain(name)}`)
      if (archive) twins.add(`${platformId}|titre|${plain(title)}`)
    }
    const nameOf = (path: string): string => basename(path, extname(path))
    for (const game of known.values()) if (!game.missing) remember(game.platformId, nameOf(game.path), game.title, isArchive(game.path))
    /** Jeux de la bibliothèque encore enfermés dans une archive, reconnus au nom et à la taille exacte de leur contenu. */
    let packedGames: Map<string, GameFile> | null = null
    const contentKey = (platformId: string | null, name: string, size: number): string => `${platformId}|${plain(name)}|${size}`
    const findPacked = async (): Promise<Map<string, GameFile>> => {
      const found = new Map<string, GameFile>()
      for (const game of this.library.gameFiles()) {
        if (game.missing || !isArchive(game.path)) continue
        try {
          const { packed } = await this.detector.detect(game.path)
          if (packed) found.set(contentKey(game.platformId, nameOf(basename(packed.name)), packed.size), game)
        } catch { /* archive illisible : elle reste telle quelle */ }
      }
      return found
    }
    let batch: NewGame[] = []
    const flush = (): void => {
      this.library.transaction(() => batch.forEach((game) => this.library.addGame(game)))
      result.added += batch.length
      batch = []
      this.report({ added: result.added })
    }
    // Les archives en dernier : si le jeu est aussi présent décompressé, c'est lui qui compte.
    for (const path of [...paths].sort((a, b) => Number(isArchive(a)) - Number(isArchive(b)))) {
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
        const { size, blocks } = await stat(path)
        // Fichier resté dans le nuage : le lire le téléchargerait.
        if (anywhere && size > 1e6 && blocks === 0) continue
        const moved = this.takeMoved(lost, path, size)
        if (moved) {
          this.library.movePath(moved.id, path)
          known.delete(moved.path.toLowerCase())
          known.set(key, { ...moved, path, missing: false })
          result.relinked++
          result.missing = Math.max(0, result.missing - 1)
          continue
        }
        const { platformId, recognized, packed } = await (anywhere ? this.detector.detectAnywhere(path) : this.detector.detect(path))
        if (!recognized && !keepUnrecognized) { result.unrecognized++; continue }
        const name = nameOf(packed ? basename(packed.name) : path)
        const parsed = parseTitle(name)
        if (!isArchive(path)) {
          packedGames ??= await findPacked()
          const content = contentKey(platformId, name, size)
          const twin = packedGames.get(content)
          if (twin) {
            // Même jeu, déjà décompressé : inutile de sortir une seconde copie de l'archive.
            this.library.replaceFile(twin.id, path, size)
            packedGames.delete(content)
            known.delete(twin.path.toLowerCase())
            known.set(key, { ...twin, path, size })
            remember(platformId, name, twin.title, false)
            result.relinked++
            continue
          }
        }
        if ((anywhere || packed) && !keepUnrecognized && (twins.has(`${platformId}|${plain(name)}`) || twins.has(`${platformId}|titre|${plain(parsed.title)}`))) { result.known++; continue }
        remember(platformId, name, parsed.title, isArchive(path))
        batch.push({
          path, size, platformId, ...parsed,
          cover: coverCandidates(path).find(exists) ?? null
        })
        known.set(key, { id: 0, path, size, missing: false, title: parsed.title, platformId })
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
