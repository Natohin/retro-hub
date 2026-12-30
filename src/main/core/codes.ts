import { open, type FileHandle } from 'node:fs/promises'
import { extname } from 'node:path'
import type { Game } from '@shared/types'
import { read3dsHeader } from './n3ds'
import { switchTitleId } from './switch'

const CODE = /^[A-Z0-9]{4,6}$/

/** Lit un petit fichier à la racine d'une image de disque (ISO 9660), avec des secteurs de 2048 ou 2352 octets. */
async function rootFile(file: FileHandle, name: string): Promise<string | null> {
  for (const [size, skip] of [[2048, 0], [2352, 24], [2352, 16]] as const) {
    const sector = async (n: number): Promise<Buffer> => { const b = Buffer.alloc(2048); await file.read(b, 0, 2048, n * size + skip); return b }
    const head = await sector(16)
    if (head.toString('latin1', 1, 6) !== 'CD001') continue
    const start = head.readUInt32LE(158), length = Math.min(16, Math.ceil(head.readUInt32LE(166) / 2048))
    for (let i = 0; i < length; i++) {
      const list = await sector(start + i)
      for (let at = 0; at < 2048 && list[at]!; at += list[at]!) {
        const found = list.toString('latin1', at + 33, at + 33 + list[at + 32]!).split(';')[0]
        if (found === name) return (await sector(list.readUInt32LE(at + 2))).toString('latin1', 0, Math.min(2048, list.readUInt32LE(at + 10)))
      }
    }
    return null
  }
  return null
}

/** Numéro inscrit dans le jeu par son éditeur ; null si le format ne le montre pas (archive, CHD, console sans numéro). */
async function printed(game: Game): Promise<string | null> {
  if (game.platformId === '3ds') return (await read3dsHeader(game.path))?.titleId.toUpperCase() ?? null
  if (game.platformId === 'switch') return switchTitleId(game.path)
  const kind = extname(game.path).toLowerCase()
  const file = await open(game.path, 'r')
  try {
    const at = async (offset: number, length: number): Promise<string | null> => { const b = Buffer.alloc(length); await file.read(b, 0, length, offset); const code = b.toString('latin1'); return CODE.test(code) ? code : null }
    if (game.platformId === 'nds') return await at(0x0c, 4)
    if (game.platformId === 'gba') return await at(0xac, 4)
    if (game.platformId === 'wii' || game.platformId === 'gamecube') return kind === '.wbfs' ? await at(0x200, 6) : kind === '.rvz' || kind === '.wia' ? await at(0x58, 6) : kind === '.iso' || kind === '.gcm' ? await at(0, 6) : null
    if (game.platformId === 'ps1' || game.platformId === 'ps2') return /BOOT2?\s*=\s*cdrom0?:\\?(?:[^\\;\r\n]*\\)*([A-Z]{4})[_-]?(\d{3})\.?(\d{2})/i.exec(await rootFile(file, 'SYSTEM.CNF') ?? '')?.slice(1).join('').toUpperCase() ?? null
    if (game.platformId === 'psp') return /^([A-Z]{4})-?(\d{5})/.exec(await rootFile(file, 'UMD_DATA.BIN') ?? '')?.slice(1).join('') ?? null
    return null
  } finally { await file.close() }
}

/** Ce qui reconnaît un jeu d'un ordinateur à l'autre : son numéro, sinon son titre. */
export async function gameCode(game: Game): Promise<string> {
  const code = await printed(game).catch(() => null)
  return `${game.platformId ?? ''}:${code ?? `~${game.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`}`
}
