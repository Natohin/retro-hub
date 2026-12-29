import { open, readFile, type FileHandle } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type { Platform } from '@shared/types'
import { isSwitchAddOn } from './switch'

export const extOf = (path: string): string => extname(path).slice(1).toLowerCase()
export const ARCHIVES = new Set(['zip', '7z'])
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

/** Lit un disque ISO 9660 pour distinguer PS1, PS2 et PSP. */
async function sniffIso(file: FileHandle): Promise<string | null> {
  for (const [sector, offset] of [[2048, 0], [2352, 24], [2352, 16]] as const) {
    const at = (lba: number): Promise<Buffer> => read(file, lba * sector + offset, 2048)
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
        return /BOOT2\s*=/i.test(config) ? 'ps2' : 'ps1'
      }
    }
    return 'ps1'
  }
  return null
}

/** Identifie une console par le contenu du fichier. Renvoie null si rien n'est certain. */
export async function sniffFile(path: string): Promise<string | null> {
  const file = await open(path, 'r')
  try {
    const head = await read(file, 0, 0x260)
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
    return await sniffIso(file)
  } finally {
    await file.close()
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

export class Detector {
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

  /** `recognized: false` : le fichier n'est vraisemblablement pas un jeu. */
  async detect(path: string): Promise<{ platformId: string | null; recognized: boolean }> {
    const ext = extOf(path)
    const own = this.byExtension.get(ext) ?? null
    const found = (platformId: string): { platformId: string; recognized: boolean } => ({ platformId, recognized: true })

    if (own === 'switch' && isSwitchAddOn(path)) return { platformId: null, recognized: false }
    if (ext === 'zip') {
      const inside = (await zipEntries(path)).map((name) => this.byExtension.get(extOf(name))).find(Boolean)
      if (inside && this.withoutArchives.has(inside)) return { platformId: null, recognized: false }
      if (inside) return found(inside)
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
