import { open, readFile, stat, type FileHandle } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type { Platform } from '@shared/types'
import { listPacked, packedHead, type PackedFile } from './packed'
import { isSwitchAddOn } from './switch'

export const extOf = (path: string): string => extname(path).slice(1).toLowerCase()
export const ARCHIVES = new Set(['zip', '7z', 'rar'])
/** Images disque : importées « à classer » plutôt qu'ignorées quand la console reste inconnue. */
const DISC_IMAGES = new Set(['iso', 'chd', 'cue', 'rvz', 'ciso', 'gcz', 'wia', 'pbp', 'm3u', 'cso'])
/** Extensions trop banales pour se fier au dossier : README.md ne doit pas devenir un jeu Mega Drive. */
const HEADER_ONLY = new Set(['md'])

const normalize = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '')

async function read(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length)
  const { bytesRead } = await file.read(buffer, 0, length, position)
  return buffer.subarray(0, bytesRead)
}

/** Donne quelques octets d'un fichier, qu'il soit sur le disque ou dans une archive. */
type Reader = (position: number, length: number) => Promise<Buffer>
const HEAD = 1 << 20

/** Lit un disque ISO 9660 pour distinguer PS1, PS2 et PSP. */
async function sniffIso(readAt: Reader, size: number): Promise<string | null> {
  for (const [sector, offset] of [[2048, 0], [2352, 24], [2352, 16]] as const) {
    const at = (lba: number): Promise<Buffer> => readAt(lba * sector + offset, 2048)
    const descriptor = await at(16)
    if (descriptor.length < 200 || descriptor.toString('latin1', 1, 6) !== 'CD001') continue
    const system = descriptor.toString('latin1', 8, 40).trim()
    if (system === 'PSP GAME') return 'psp'
    if (system !== 'PLAYSTATION') return null
    const rootLba = descriptor.readUInt32LE(158)
    const sectors = Math.min(8, Math.ceil(descriptor.readUInt32LE(166) / 2048))
    for (let i = 0; i < sectors; i++) {
      const directory = await at(rootLba + i)
      for (let pos = 0; pos + 33 < directory.length && directory[pos]! > 0; pos += directory[pos]!) {
        const name = directory.toString('latin1', pos + 33, pos + 33 + directory[pos + 32]!)
        if (!/^SYSTEM\.CNF/i.test(name)) continue
        const config = (await at(directory.readUInt32LE(pos + 2))).toString('latin1')
        if (!config) break
        return /BOOT2\s*=/i.test(config) ? 'ps2' : 'ps1'
      }
    }
    // Fichier de démarrage hors de portée, dans une archive : seul un CD est aussi petit.
    return size > 760e6 ? 'ps2' : 'ps1'
  }
  return null
}

/** Identifie une console par le contenu du fichier. Renvoie null si rien n'est certain. */
export async function sniffFile(path: string): Promise<string | null> {
  return withReader(path, sniff)
}
async function withReader<T>(path: string, work: (readAt: Reader, size: number) => Promise<T>): Promise<T> {
  const file = await open(path, 'r')
  try { return await work((position, length) => read(file, position, length), (await file.stat()).size) } finally { await file.close() }
}

async function sniff(readAt: Reader, size: number): Promise<string | null> {
  const head = await readAt(0, 0x260)
  if (head.length < 0x20) return null
  const text = (start: number, end: number): string => head.toString('latin1', start, end)
  const u32 = (pos: number): number => (head.length >= pos + 4 ? head.readUInt32BE(pos) : 0)
  if (text(0, 4) === 'NES\x1a') return 'nes'
  if ([0x80371240, 0x37804012, 0x40123780].includes(u32(0))) return 'n64'
  if (text(0x100, 0x104) === 'SEGA') return 'megadrive'
  if (u32(0x104) === 0xceed6666) return head[0x143] === 0xc0 ? 'gbc' : 'gb'
  if (u32(4) === 0x49730000 && u32(0) === 0x20) return 'wii'
  // Disque brut, puis conteneurs RVZ/WIA (en-tête recopié à 0x58) et WBFS (0x200).
  for (const base of [0, 0x58, 0x200]) {
    if (u32(base + 0x18) === 0x5d1c9ea3) return 'wii'
    if (u32(base + 0x1c) === 0xc2339f3d) return 'gamecube'
  }
  if (text(0, 15) === 'SEGA SEGAKATANA' || text(16, 31) === 'SEGA SEGAKATANA') return 'dreamcast'
  return sniffIso(readAt, size)
}

const NINTENDO_LOGO = 0x24ffae51
const has = (offset: number, ...texts: string[]) => async (readAt: Reader): Promise<boolean> => texts.includes((await readAt(offset, texts[0]!.length)).toString('latin1'))
const logo = (offset: number) => async (readAt: Reader): Promise<boolean> => { const b = await readAt(offset, 4); return b.length === 4 && b.readUInt32BE(0) === NINTENDO_LOGO }
/** Signatures propres à une console, pour vérifier qu'un fichier trouvé n'importe où est bien un jeu. */
const PROOFS: Record<string, (readAt: Reader, size: number) => Promise<boolean>> = {
  gba: logo(4), nds: logo(0xc0), atari7800: has(1, 'ATARI7800'), lynx: has(0, 'LYNX'), mastersystem: has(0x7ff0, 'TMR SEGA'),
  '3ds': async (r) => await has(0x100, 'NCSD', 'NCCH')(r) || has(0, '3DSX')(r),
  switch: async (r) => await has(0, 'PFS0')(r) || await has(0x100, 'HEAD')(r) || has(0x10, 'NRO0')(r),
  // Somme de contrôle et son complément, à l'un des deux emplacements possibles.
  snes: async (r, size) => {
    for (const base of [0x7fdc, 0xffdc]) {
      const sum = await r(base + size % 1024, 4)
      if (sum.length === 4 && (sum.readUInt16LE(0) ^ sum.readUInt16LE(2)) === 0xffff) return true
    }
    return false
  }
}

/** Fichiers cités par une feuille .cue, .gdi ou .m3u. */
export async function sheetReferences(path: string): Promise<string[]> {
  const ext = extOf(path)
  if (!['cue', 'gdi', 'm3u'].includes(ext)) return []
  const lines = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').split(/\r?\n/)
  const names = lines.flatMap((line) => {
    if (ext === 'm3u') return line.trim() && !line.startsWith('#') ? [line.trim()] : []
    const match = ext === 'cue' ? /^\s*FILE\s+(?:"([^"]+)"|(\S+))/i.exec(line) : /^\s*\d+\s+\d+\s+\d+\s+\d+\s+(?:"([^"]+)"|(\S+))/.exec(line)
    const name = match?.[1] ?? match?.[2]
    return name ? [name] : []
  })
  return names.map((name) => resolve(dirname(path), name))
}

/** Noms des fichiers d'une archive ZIP, lus dans son répertoire central (rien n'est décompressé). */
export async function zipEntries(path: string): Promise<string[]> {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const tailStart = Math.max(0, size - 65_557)
    const tail = await read(file, tailStart, size - tailStart)
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
    if (end < 0 || end + 22 > tail.length) return []
    const directory = await read(file, tail.readUInt32LE(end + 16), Math.min(tail.readUInt32LE(end + 12), 4 << 20))
    const names: string[] = []
    let pos = 0
    while (pos + 46 <= directory.length && directory.readUInt32LE(pos) === 0x02014b50) {
      const nameLength = directory.readUInt16LE(pos + 28)
      names.push(directory.toString('utf8', pos + 46, pos + 46 + nameLength))
      pos += 46 + nameLength + directory.readUInt16LE(pos + 30) + directory.readUInt16LE(pos + 32)
    }
    return names
  } finally {
    await file.close()
  }
}

export interface Detection {
  platformId: string | null
  /** Faux : le fichier n'est vraisemblablement pas un jeu. */
  recognized: boolean
  /** Le jeu dans son archive, quand il faudra l'en sortir pour le lancer. */
  packed?: PackedFile
}

export class Detector {
  private readonly archives = new Map<string, Detection>()
  private readonly byExtension = new Map<string, string>()
  private readonly byFolder = new Map<string, Platform>()
  private readonly known = new Set<string>(ARCHIVES)
  /** Consoles dont les émulateurs n'ouvrent pas les archives. */
  private readonly withoutArchives = new Set<string>()

  constructor(platforms: Platform[]) {
    for (const platform of platforms) {
      if (!platform.archives) this.withoutArchives.add(platform.id)
      for (const ext of platform.extensions) { this.byExtension.set(ext, platform.id); this.known.add(ext) }
      for (const ext of platform.sharedExtensions) this.known.add(ext)
      for (const folder of platform.folders) this.byFolder.set(normalize(folder), platform)
    }
  }

  isCandidate(path: string): boolean {
    return this.known.has(extOf(path))
  }

  /** Console annoncée par le dossier le plus proche, si elle accepte ce type de fichier. */
  private folderHint(path: string): string | null {
    const ext = extOf(path)
    for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
      const platform = this.byFolder.get(normalize(basename(dir)))
      if (!platform) continue
      const accepts = ARCHIVES.has(ext) ? platform.archives : platform.extensions.includes(ext) || platform.sharedExtensions.includes(ext)
      if (accepts) return platform.id
    }
    return null
  }

  /** Le jeu d'une archive : la feuille de pistes s'il y en a une, sinon le plus gros fichier de jeu. */
  pickPacked = (files: PackedFile[]): PackedFile | null => {
    const games = files.filter(({ name, size }) => size > 0 && (this.byExtension.has(extOf(name)) || DISC_IMAGES.has(extOf(name))) && !isSwitchAddOn(name))
    const sheet = (file: PackedFile): number => Number(['cue', 'gdi', 'm3u'].includes(extOf(file.name)))
    return games.sort((a, b) => sheet(b) - sheet(a) || b.size - a.size)[0] ?? null
  }

  /** Console prouvée par le contenu. */
  private async identify(ext: string, readAt: Reader, size: number): Promise<string | null> {
    const own = this.byExtension.get(ext) ?? ''
    const proof = PROOFS[own]
    if (proof) return await proof(readAt, size) ? own : null
    return sniff(readAt, size)
  }

  private async detectPacked(path: string, strict: boolean): Promise<Detection> {
    const { size, mtimeMs } = await stat(path)
    const key = `${path}|${size}|${mtimeMs}|${strict}`
    const seen = this.archives.get(key)
    if (seen) return seen
    const result = await this.openPacked(path, strict)
    this.archives.set(key, result)
    return result
  }
  private async openPacked(path: string, strict: boolean): Promise<Detection> {
    const nothing: Detection = { platformId: null, recognized: false }
    let files: PackedFile[]
    try { files = await listPacked(path) } catch { return nothing }
    const main = this.pickPacked(files)
    if (!main) return nothing
    const ext = extOf(main.name)
    const own = this.byExtension.get(ext) ?? null
    const track = files.filter((f) => ['bin', 'img', 'iso'].includes(extOf(f.name))).sort((a, b) => b.size - a.size)[0]
    const source = ext === 'cue' && track ? track : main
    const head = await packedHead(path, source, HEAD)
    const proven = await this.identify(ext, async (position, length) => head.subarray(position, position + length), source.size)
    if (proven) return { platformId: proven, recognized: true, packed: main }
    if (own && PROOFS[own]) return nothing
    const guess = own ?? this.discHint(path)
    return guess && !strict ? { platformId: guess, recognized: true, packed: main } : nothing
  }
  /** Console annoncée par un dossier, pour un disque dont l'archive ne dit rien. */
  private discHint(path: string): string | null {
    for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
      const platform = this.byFolder.get(normalize(basename(dir)))
      if (platform && !platform.archives) return platform.id
    }
    return null
  }

  /** Fichier trouvé n'importe où sur l'ordinateur : seul son contenu, ou à défaut un dossier au nom d'une console, fait foi. */
  async detectAnywhere(path: string): Promise<Detection> {
    const ext = extOf(path)
    const nothing: Detection = { platformId: null, recognized: false }
    if (ARCHIVES.has(ext)) {
      if (ext === 'zip' && !(await zipEntries(path)).some((name) => this.byExtension.has(extOf(name)) || DISC_IMAGES.has(extOf(name)))) return nothing
      return this.detectPacked(path, true)
    }
    if (isSwitchAddOn(path)) return nothing
    const proven = ['cue', 'gdi', 'm3u'].includes(ext) ? await this.sniffWithReferences(path)
      : await withReader(path, (readAt, size) => this.identify(ext, readAt, size))
    // Un .bin isolé est souvent la piste d'un disque déjà représenté par sa feuille.
    if (proven && (ext !== 'bin' || proven === 'megadrive')) return { platformId: proven, recognized: true }
    const hint = DISC_IMAGES.has(ext) || this.byExtension.has(ext) ? this.folderHint(path) : null
    return hint && !PROOFS[hint] ? { platformId: hint, recognized: true } : nothing
  }

  async detect(path: string): Promise<Detection> {
    const ext = extOf(path)
    const own = this.byExtension.get(ext) ?? null
    const found = (platformId: string): Detection => ({ platformId, recognized: true })

    if (own === 'switch' && isSwitchAddOn(path)) return { platformId: null, recognized: false }
    if (ext === 'zip') {
      const names = await zipEntries(path)
      const inside = names.map((name) => this.byExtension.get(extOf(name))).find(Boolean)
      if (inside && !this.withoutArchives.has(inside)) return found(inside)
      if (inside || names.some((name) => DISC_IMAGES.has(extOf(name)))) return this.detectPacked(path, false)
    } else if (ARCHIVES.has(ext)) {
      const packed = await this.detectPacked(path, false)
      if (packed.recognized) return packed
    } else if (ext === 'gb') {
      return found((await sniffFile(path)) === 'gbc' ? 'gbc' : 'gb')
    } else if (!own || ext === 'cso') {
      const sniffed = await this.sniffWithReferences(path)
      if (sniffed) return found(sniffed)
    }
    const hint = HEADER_ONLY.has(ext) ? null : this.folderHint(path)
    if (hint && (!own || ext === 'cso')) return found(hint)
    if (own) return found(own)
    return { platformId: null, recognized: DISC_IMAGES.has(ext) }
  }

  private async sniffWithReferences(path: string, depth = 0): Promise<string | null> {
    if (!['cue', 'gdi', 'm3u'].includes(extOf(path))) return sniffFile(path)
    if (depth > 2) return null
    for (const reference of (await sheetReferences(path)).slice(0, 3)) {
      try {
        const result = await this.sniffWithReferences(reference, depth + 1)
        if (result) return result
      } catch { /* piste absente : on essaie la suivante */ }
    }
    return null
  }
}

export const coverCandidates = (path: string): string[] => {
  const base = basename(path, extname(path))
  const dir = dirname(path)
  return ['', 'covers', 'images', 'boxart', 'jaquettes'].flatMap((sub) =>
    ['png', 'jpg', 'jpeg', 'webp'].map((ext) => join(dir, sub, `${base}.${ext}`)))
}
