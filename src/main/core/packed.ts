import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { stat, statfs } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import type { Game, Platform } from '@shared/types'
import { safeRelative } from './archive'
import type { Library } from './database'
import { UserError } from './errors'

/** Fichier contenu dans une archive .zip, .7z ou .rar. */
export interface PackedFile { name: string; size: number }

/** Outil d'archives fourni avec Windows 10 et 11 ; il ne sort jamais du dossier de destination. */
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
/** Nom des fichiers et dossiers en cours d'écriture : jamais pris pour des jeux. */
export const PARTIAL = '.retrohub-part'
const SHEETS = new Set(['.cue', '.gdi', '.m3u'])
const MARGIN = 512 * 1024 ** 2

export function listPacked(path: string): Promise<PackedFile[]> {
  return new Promise((resolve, reject) => {
    execFile(TAR, ['-tvf', path], { encoding: 'buffer', maxBuffer: 32 << 20, timeout: 60_000, windowsHide: true }, (error, out) => {
      if (error) return reject(error)
      const lines = new TextDecoder('windows-1252').decode(out).split(/\r?\n/)
      resolve(lines.flatMap((line) => {
        const m = /^-\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s(.+)$/.exec(line)
        return m ? [{ name: m[2]!, size: Number(m[1]) }] : []
      }))
    })
  })
}

/** Le nom devient un motif : crochets et accents n'y ont pas leur sens littéral. */
const pattern = (name: string): string => name.replace(/[[\]\\*?]/g, '?').replace(/[^\x20-\x7e]+/g, '*')
const extractor = (path: string, file: PackedFile): ChildProcess =>
  spawn(TAR, ['-xOf', path, '--include', pattern(file.name)], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })

/** Premiers octets d'un fichier compressé, sans rien écrire sur le disque. */
export async function packedHead(path: string, file: PackedFile, length: number): Promise<Buffer> {
  const child = extractor(path, file)
  const timer = setTimeout(() => child.kill(), 20_000)
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of child.stdout!) {
      chunks.push(chunk as Buffer)
      if ((size += (chunk as Buffer).length) >= length) break
    }
  } catch { /* archive abîmée : on rend ce qui a pu être lu */ } finally { clearTimeout(timer); child.kill() }
  return Buffer.concat(chunks).subarray(0, length)
}

export interface Preparing { gameId: number; percent: number | null }

/** Décompresse un jeu au premier lancement, quand son émulateur n'ouvre pas les archives. L'archive d'origine n'est jamais touchée. */
export class Unpacker {
  current: Preparing | null = null
  private child: ChildProcess | null = null

  constructor(
    private readonly library: Library,
    private readonly platforms: Platform[],
    private readonly gamesDir: () => string,
    private readonly pick: (files: PackedFile[]) => PackedFile | null,
    private readonly onProgress: () => void = () => {}
  ) {}

  /** Chemin utilisable par l'émulateur. */
  async ready(game: Pick<Game, 'id' | 'path' | 'title' | 'platformId'>): Promise<string> {
    const platform = this.platforms.find((p) => p.id === game.platformId)
    if (!platform || !needsUnpacking(game.path, platform)) return game.path
    if (this.current) throw new UserError('BUSY', 'Un autre jeu est en cours de préparation. Patientez un instant.')
    this.current = { gameId: game.id, percent: null }
    this.onProgress()
    try {
      return await this.unpack(game, platform)
    } finally {
      this.current = null
      this.child = null
      this.onProgress()
    }
  }

  private async unpack(game: Pick<Game, 'id' | 'path' | 'title'>, platform: Platform): Promise<string> {
    const failed = (detail: string): UserError => new UserError('UNPACK_FAILED', `« ${game.title} » n’a pas pu être décompressé : ${detail}`)
    let files: PackedFile[]
    try { files = await listPacked(game.path) } catch { throw failed('archive illisible ou protégée par un mot de passe.') }
    const main = this.pick(files)
    if (!main) throw failed('aucun jeu trouvé dans l’archive.')
    const inside = safeRelative(main.name)
    // Une feuille .cue a besoin de ses pistes : tout le contenu est alors extrait dans un dossier.
    const whole = SHEETS.has(extname(inside).toLowerCase())
    const size = whole ? files.reduce((sum, f) => sum + f.size, 0) : main.size
    const folder = join(this.gamesDir(), platform.short.replace(/[<>:"/\\|?*]/g, '_'))
    mkdirSync(folder, { recursive: true })
    const disk = await statfs(folder)
    const free = disk.bavail * disk.bsize
    if (free < size + MARGIN) throw failed(`il faut ${Math.ceil((size + MARGIN) / 1e9)} Go libres dans ${folder}, il en reste ${Math.floor(free / 1e9)}.`)

    const ext = whole ? '' : extname(inside)
    const base = basename(inside, extname(inside))
    let target = ''
    for (let n = 1; ; n++) {
      target = join(folder, `${base}${n > 1 ? ` (${n})` : ''}${ext}`)
      if (!existsSync(target)) break
      // Déjà décompressé auparavant ; un fichier différent n'est jamais remplacé.
      const result = whole ? join(target, inside) : target
      if (existsSync(result) && (await stat(result)).size === main.size) return this.adopt(game.id, result, main.size)
    }
    const part = `${target}${PARTIAL}`
    rmSync(part, { recursive: true, force: true })
    try {
      if (whole) { files.forEach((f) => safeRelative(f.name)); mkdirSync(part); await this.extractAll(game.path, part) } else await this.extractOne(game.path, main, part)
      renameSync(part, target)
    } catch (error) {
      rmSync(part, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      throw error instanceof UserError ? error : failed((error as Error).message)
    }
    return this.adopt(game.id, whole ? join(target, inside) : target, main.size)
  }

  private adopt(id: number, path: string, size: number): string {
    this.library.replaceFile(id, path, size)
    return path
  }

  private async extractOne(archive: string, file: PackedFile, part: string): Promise<void> {
    const child = this.child = extractor(archive, file)
    const closed = new Promise<number | null>((resolve) => { child.once('close', resolve); child.once('error', () => resolve(-1)) })
    let done = 0
    let shown = Date.now()
    await pipeline(child.stdout!, new Transform({
      transform: (chunk: Buffer, _encoding, next) => {
        done += chunk.length
        if (this.current && Date.now() - shown > 700) {
          shown = Date.now()
          this.current = { ...this.current, percent: Math.min(99, Math.floor(done / file.size * 100)) }
          this.onProgress()
        }
        next(done > file.size ? new Error('contenu inattendu.') : null, chunk)
      }
    }), createWriteStream(part))
    if (await closed !== 0 || done !== file.size) throw new Error('archive abîmée ou incomplète.')
  }
  private async extractAll(archive: string, part: string): Promise<void> {
    const child = this.child = spawn(TAR, ['-xf', archive, '-C', part], { stdio: 'ignore', windowsHide: true })
    const code = await new Promise<number | null>((resolve) => { child.once('close', resolve); child.once('error', () => resolve(-1)) })
    if (code !== 0) throw new Error('archive abîmée ou incomplète.')
  }

  dispose(): void { this.child?.kill() }
}

/** Les archives .zip conviennent à certaines consoles ; les .7z et .rar sont toujours décompressés. */
export function needsUnpacking(path: string, platform: Platform): boolean {
  const ext = extname(path).toLowerCase()
  return ext === '.7z' || ext === '.rar' || (ext === '.zip' && !platform.archives)
}
