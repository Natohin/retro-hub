import { crc32 } from 'node:zlib'
import { UserError } from './errors'

export interface PatchInfo {
  format: 'IPS' | 'BPS' | 'UPS'
  /** Empreinte du jeu attendu ; absente du format IPS. */
  sourceCrc: number | null
  sourceSize: number | null
  /** Zones modifiées, connues seulement pour l'IPS : sert à repérer les chevauchements. */
  ranges: [number, number][]
}
interface PatchFormat {
  id: PatchInfo['format']
  magic: string
  inspect(patch: Buffer): Omit<PatchInfo, 'format'>
  apply(source: Buffer, patch: Buffer): Buffer
}

export const MAX_ROM = 512 * 1024 * 1024
export const hex = (crc: number): string => crc.toString(16).toUpperCase().padStart(8, '0')
const invalid = (detail: string): never => { throw new UserError('BAD_PATCH', `Patch invalide : ${detail}.`) }

/** Lecteur borné : un patch tronqué produit une erreur claire, jamais une lecture hors limites. */
class Reader {
  constructor(private readonly data: Buffer, public pos: number, private readonly end: number) {}
  get done(): boolean { return this.pos >= this.end }
  byte(): number { return this.pos < this.end ? this.data[this.pos++]! : invalid('fichier tronqué') }
  bytes(length: number): Buffer {
    if (this.pos + length > this.end) invalid('fichier tronqué')
    return this.data.subarray(this.pos, (this.pos += length))
  }
  uint(size: number): number { return this.bytes(size).readUIntBE(0, size) }
  /** Entier à longueur variable des formats BPS et UPS. */
  number(): number {
    let value = 0
    for (let shift = 1; ; shift *= 128) {
      const byte = this.byte()
      value += (byte & 0x7f) * shift
      if (byte & 0x80) break
      value += shift * 128
      if (value > Number.MAX_SAFE_INTEGER / 256) invalid('nombre trop grand')
    }
    return value
  }
}

function ipsRecords(patch: Buffer): { records: { offset: number; length: number; data: Buffer | number }[]; truncate: number | null } {
  const reader = new Reader(patch, 5, patch.length)
  const records: { offset: number; length: number; data: Buffer | number }[] = []
  for (;;) {
    const offset = reader.uint(3)
    if (offset === 0x454f46) break // « EOF »
    const size = reader.uint(2)
    if (size > 0) records.push({ offset, length: size, data: reader.bytes(size) })
    else { const length = reader.uint(2); records.push({ offset, length, data: reader.byte() }) }
  }
  return { records, truncate: patch.length - reader.pos === 3 ? reader.uint(3) : null }
}

const IPS: PatchFormat = {
  id: 'IPS', magic: 'PATCH',
  inspect: (patch) => ({ sourceCrc: null, sourceSize: null, ranges: ipsRecords(patch).records.map((r) => [r.offset, r.offset + r.length]) }),
  apply(source, patch) {
    const { records, truncate } = ipsRecords(patch)
    const out = Buffer.alloc(records.reduce((max, r) => Math.max(max, r.offset + r.length), source.length))
    source.copy(out)
    for (const { offset, length, data } of records) typeof data === 'number' ? out.fill(data, offset, offset + length) : data.copy(out, offset)
    return truncate !== null && truncate < out.length ? out.subarray(0, truncate) : out
  }
}

/** BPS et UPS se terminent par trois empreintes : source, résultat, patch. */
function footer(patch: Buffer): { source: number; target: number } {
  if (patch.length < 19) invalid('fichier tronqué')
  if (crc32(patch.subarray(0, -4)) !== patch.readUInt32LE(patch.length - 4)) invalid('le fichier est abîmé')
  return { source: patch.readUInt32LE(patch.length - 12), target: patch.readUInt32LE(patch.length - 8) }
}
function sizes(patch: Buffer): { reader: Reader; sourceSize: number; targetSize: number } {
  const reader = new Reader(patch, 4, patch.length - 12)
  const sourceSize = reader.number()
  const targetSize = reader.number()
  if (targetSize > MAX_ROM) invalid('résultat trop volumineux')
  return { reader, sourceSize, targetSize }
}
const inspectChecked = (patch: Buffer): Omit<PatchInfo, 'format'> => ({ sourceCrc: footer(patch).source, sourceSize: sizes(patch).sourceSize, ranges: [] })
function verified(out: Buffer, expected: number): Buffer {
  return crc32(out) === expected ? out : invalid('le résultat ne correspond pas à celui prévu par son auteur')
}

const BPS: PatchFormat = {
  id: 'BPS', magic: 'BPS1', inspect: inspectChecked,
  apply(source, patch) {
    const { reader, targetSize } = sizes(patch)
    reader.bytes(reader.number()) // métadonnées
    const out = Buffer.alloc(targetSize)
    let at = 0
    let sourceAt = 0
    let targetAt = 0
    const signed = (): number => { const n = reader.number(); return (n % 2 ? -1 : 1) * Math.floor(n / 2) }
    while (!reader.done) {
      const command = reader.number()
      const length = Math.floor(command / 4) + 1
      if (at + length > targetSize) invalid('écriture hors limites')
      const action = command % 4
      if (action === 0) {
        if (at + length > source.length) invalid('lecture hors limites')
        source.copy(out, at, at, at + length)
      } else if (action === 1) reader.bytes(length).copy(out, at)
      else if (action === 2) {
        sourceAt += signed()
        if (sourceAt < 0 || sourceAt + length > source.length) invalid('lecture hors limites')
        source.copy(out, at, sourceAt, sourceAt + length)
        sourceAt += length
      } else {
        targetAt += signed()
        if (targetAt < 0 || targetAt >= at) invalid('lecture hors limites')
        // Octet par octet : la zone lue peut chevaucher la zone écrite (répétitions).
        for (let i = 0; i < length; i++) out[at + i] = out[targetAt++]!
      }
      at += length
    }
    return verified(out, footer(patch).target)
  }
}

const UPS: PatchFormat = {
  id: 'UPS', magic: 'UPS1', inspect: inspectChecked,
  apply(source, patch) {
    const { reader, targetSize } = sizes(patch)
    const out = Buffer.alloc(targetSize)
    source.copy(out)
    let at = 0
    while (!reader.done) {
      at += reader.number()
      for (;;) {
        const byte = reader.byte()
        if (at < targetSize) out[at] = (at < source.length ? source[at]! : 0) ^ byte
        at++
        if (byte === 0) break
      }
    }
    return verified(out, footer(patch).target)
  }
}

/** Ajouter un format : une entrée ici suffit. */
const FORMATS: PatchFormat[] = [IPS, BPS, UPS]
export const PATCH_EXTENSIONS = FORMATS.map((f) => f.id.toLowerCase())

const formatOf = (patch: Buffer): PatchFormat | undefined => FORMATS.find((f) => patch.toString('latin1', 0, f.magic.length) === f.magic)

export function inspectPatch(patch: Buffer): PatchInfo {
  const format = formatOf(patch) ?? invalid('format inconnu (IPS, BPS ou UPS attendu)')
  return { format: format.id, ...format.inspect(patch) }
}

export function applyPatch(source: Buffer, patch: Buffer): Buffer {
  const format = formatOf(patch) ?? invalid('format inconnu (IPS, BPS ou UPS attendu)')
  const { sourceCrc } = format.inspect(patch)
  if (sourceCrc === null) return format.apply(source, patch)
  if (crc32(source) === sourceCrc) return format.apply(source, patch)
  // Certaines cartouches Super Nintendo ont un en-tête de copieur de 512 octets, absent du jeu attendu.
  const bare = source.subarray(512)
  if (source.length % 1024 === 512 && crc32(bare) === sourceCrc) return format.apply(bare, patch)
  throw new UserError('WRONG_GAME', `Ce patch vise une autre version du jeu (empreinte attendue ${hex(sourceCrc)}, trouvée ${hex(crc32(source))}).`)
}

/** Crée un patch BPS à partir du jeu d'origine et de sa version modifiée. */
export function createBps(source: Buffer, target: Buffer): Buffer {
  const chunks: Buffer[] = []
  const number = (value: number): void => {
    const bytes: number[] = []
    for (;;) {
      const low = value % 128
      value = Math.floor(value / 128)
      if (value === 0) { bytes.push(low | 0x80); break }
      bytes.push(low)
      value--
    }
    chunks.push(Buffer.from(bytes))
  }
  chunks.push(Buffer.from('BPS1'))
  number(source.length); number(target.length); number(0)
  const same = (i: number): boolean => i < source.length && source[i] === target[i]
  for (let at = 0; at < target.length;) {
    const start = at
    if (same(at)) {
      while (at < target.length && same(at)) at++
      number((at - start - 1) * 4)
    } else {
      // Une courte zone identique ne vaut pas une commande à elle seule.
      while (at < target.length && !(same(at) && same(at + 1) && same(at + 2) && same(at + 3))) at++
      number((at - start - 1) * 4 + 1)
      chunks.push(target.subarray(start, at))
    }
  }
  const crc = (value: number): void => { const b = Buffer.alloc(4); b.writeUInt32LE(value); chunks.push(b) }
  crc(crc32(source)); crc(crc32(target)); crc(crc32(Buffer.concat(chunks)))
  return Buffer.concat(chunks)
}
