import { existsSync } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'

export interface N3dsHeader { titleId: string; encrypted: boolean }

/** Lit l'en-tête d'un jeu 3DS (.3ds, .cci, .cxi). Rien n'est déchiffré : seul l'en-tête, toujours en clair, est lu. */
export async function read3dsHeader(path: string): Promise<N3dsHeader | null> {
  let file
  try { file = await open(path, 'r') } catch { return null }
  try {
    const at = async (position: number): Promise<Buffer> => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(0x200), 0, 0x200, position)
      return buffer.subarray(0, bytesRead)
    }
    let header = await at(0)
    // Une cartouche (NCSD) contient plusieurs partitions ; la première est le jeu.
    if (header.length === 0x200 && header.toString('latin1', 0x100, 0x104) === 'NCSD') header = await at(header.readUInt32LE(0x120) * 0x200)
    if (header.length < 0x200 || header.toString('latin1', 0x100, 0x104) !== 'NCCH') return null
    return {
      titleId: header.readBigUInt64LE(0x118).toString(16).padStart(16, '0'),
      encrypted: (header[0x18f]! & 0x04) === 0
    }
  } catch { return null } finally { await file.close() }
}

/** Sauvegarde d'un jeu dans la carte SD virtuelle : Nintendo 3DS/<id0>/<id1>/title/<haut>/<bas>/data. */
export async function n3dsSaveFolders(sdmc: string, titleId: string): Promise<string[]> {
  const root = join(sdmc, 'Nintendo 3DS')
  if (!existsSync(root)) return []
  const folders = async (path: string): Promise<string[]> =>
    (await readdir(path, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => join(path, e.name))
  const found: string[] = []
  for (const id0 of await folders(root)) for (const id1 of await folders(id0)) {
    const data = join(id1, 'title', titleId.slice(0, 8), titleId.slice(8), 'data')
    if (existsSync(data)) found.push(data)
  }
  return found
}
