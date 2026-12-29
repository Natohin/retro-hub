import { readFile, stat } from 'node:fs/promises'
import { crc32, inflateRawSync } from 'node:zlib'
import { UserError } from './errors'

export interface ArchiveEntry { name: string; size: number; read(): Buffer }

const MAX_TOTAL = 1024 ** 3
const MAX_ENTRIES = 20_000
const refuse = (detail: string): never => { throw new UserError('BAD_ARCHIVE', `Archive refusée : ${detail}.`) }

/** Chemin relatif sûr : ni racine, ni « .. », ni nom réservé par Windows. */
export function safeRelative(name: string): string {
  const parts = name.replaceAll('\\', '/').split('/').filter((p) => p && p !== '.')
  const bad = parts.length === 0 || /^[/\\]/.test(name) || parts.some((p) => p === '..' || /[<>:"|?*\x00-\x1f]/.test(p) || /[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))
  return bad ? refuse(`nom de fichier dangereux « ${name.slice(0, 80)} »`) : parts.join('/')
}

export async function openZip(path: string): Promise<ArchiveEntry[]> {
  if ((await stat(path)).size > MAX_TOTAL) refuse('plus de 1 Go')
  const data = await readFile(path)
  const end = data.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0 || end + 22 > data.length) refuse('ce n’est pas un fichier ZIP valide')
  const count = data.readUInt16LE(end + 10)
  if (count === 0xffff || count > MAX_ENTRIES) refuse('trop de fichiers')
  const entries: ArchiveEntry[] = []
  let total = 0
  let pos = data.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    if (pos + 46 > data.length || data.readUInt32LE(pos) !== 0x02014b50) refuse('répertoire abîmé')
    const [flags, method, crc, packed, size] = [data.readUInt16LE(pos + 8), data.readUInt16LE(pos + 10), data.readUInt32LE(pos + 16), data.readUInt32LE(pos + 20), data.readUInt32LE(pos + 24)]
    const nameEnd = pos + 46 + data.readUInt16LE(pos + 28)
    const name = data.toString('utf8', pos + 46, nameEnd)
    const local = data.readUInt32LE(pos + 42)
    pos = nameEnd + data.readUInt16LE(pos + 30) + data.readUInt16LE(pos + 32)
    if (name.endsWith('/') || name.endsWith('\\')) continue
    if (flags & 1) refuse('elle est protégée par un mot de passe')
    if (method !== 0 && method !== 8) refuse('méthode de compression non prise en charge')
    if ((total += size) > MAX_TOTAL) refuse('contenu de plus de 1 Go')
    entries.push({
      name: safeRelative(name), size,
      read() {
        if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) refuse('contenu abîmé')
        const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
        const raw = data.subarray(start, start + packed)
        let content = raw
        // La taille annoncée borne la décompression : une archive piégée ne peut pas remplir la mémoire.
        if (method === 8) try { content = size === 0 ? Buffer.alloc(0) : inflateRawSync(raw, { maxOutputLength: size }) } catch { refuse('contenu abîmé') }
        return content.length === size && crc32(content) === crc ? content : refuse('contenu abîmé')
      }
    })
  }
  return entries
}
