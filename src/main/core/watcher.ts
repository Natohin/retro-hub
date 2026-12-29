import { existsSync, statSync, watch, type FSWatcher } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Un fichier encore en cours de copie est verrouillé ou grossit. */
async function settled(path: string, delay: number): Promise<boolean> {
  try {
    const before = await stat(path)
    if (!before.isFile()) return true
    await (await open(path, 'r')).close()
    await new Promise((done) => setTimeout(done, delay))
    const after = await stat(path)
    return after.size === before.size && after.mtimeMs === before.mtimeMs
  } catch (error) {
    // Supprimé entre-temps : rien à attendre.
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
}

/** Surveille des dossiers et prévient, une fois le calme revenu, de ceux où quelque chose a changé. */
export class FolderWatcher {
  private readonly watchers = new Map<string, FSWatcher>()
  private readonly changed = new Map<string, Set<string>>()
  private timer: NodeJS.Timeout | null = null
  private closed = false

  constructor(
    private readonly onSettled: (folders: string[]) => Promise<void>,
    private readonly concerns: (path: string) => boolean = () => true,
    private readonly quietMs = 1500
  ) {}

  /** Remplace la liste des dossiers suivis. Les dossiers absents sont repris au prochain appel. */
  follow(folders: string[]): void {
    const wanted = new Map(folders.filter((f) => existsSync(f)).map((f) => [f.toLowerCase(), f]))
    for (const [key, watcher] of this.watchers) if (!wanted.has(key)) { watcher.close(); this.watchers.delete(key) }
    for (const [key, folder] of wanted) {
      if (this.watchers.has(key)) continue
      try {
        const watcher = watch(folder, { recursive: true }, (event, name) => { if (name) this.touch(folder, join(folder, name), event === 'rename') })
        // Disque débranché : on arrête de le suivre sans déranger le reste.
        watcher.on('error', () => { watcher.close(); this.watchers.delete(key) })
        this.watchers.set(key, watcher)
      } catch { /* dossier inaccessible */ }
    }
  }

  private touch(folder: string, path: string, renamed: boolean): void {
    // Un dossier déplacé d'un bloc ne signale que lui-même, pas les fichiers qu'il contient.
    const isFolder = (): boolean => { try { return statSync(path).isDirectory() } catch { return false } }
    if (this.closed || !(this.concerns(path) || (renamed && isFolder()))) return
    const paths = this.changed.get(folder) ?? new Set<string>()
    this.changed.set(folder, paths)
    if (paths.size < 50) paths.add(path)
    this.schedule()
  }
  private schedule(): void {
    if (this.timer) clearTimeout(this.timer)
    if (!this.closed) this.timer = setTimeout(() => { void this.settle() }, this.quietMs)
  }
  private async settle(): Promise<void> {
    this.timer = null
    const batch = [...this.changed]
    const ready = await Promise.all(batch.flatMap(([, paths]) => [...paths]).map((path) => settled(path, Math.min(500, this.quietMs))))
    if (this.closed || this.timer) return
    if (ready.includes(false)) return this.schedule()
    this.changed.clear()
    await this.onSettled(batch.map(([folder]) => folder))
  }

  close(): void {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    for (const watcher of this.watchers.values()) watcher.close()
    this.watchers.clear()
  }
}
