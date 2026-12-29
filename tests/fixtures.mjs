// Fichiers factices : seulement des en-têtes, aucun contenu de jeu.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function put(path, data = 'x') {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
  return path
}
export const nes = () => Buffer.concat([Buffer.from('NES\x1a', 'latin1'), Buffer.alloc(100)])
export const megadrive = () => { const b = Buffer.alloc(0x300); b.write('SEGA MEGA DRIVE', 0x100, 'latin1'); return b }
export const gameboy = (cgb) => { const b = Buffer.alloc(0x200); b.writeUInt32BE(0xceed6666, 0x104); b[0x143] = cgb; return b }
export const gamecube = () => { const b = Buffer.alloc(0x300); b.writeUInt32BE(0xc2339f3d, 0x1c); return b }
export const wii = () => { const b = Buffer.alloc(0x300); b.writeUInt32BE(0x5d1c9ea3, 0x18); return b }

/** Image ISO 9660 minimale ; `raw` produit des secteurs de 2352 octets comme un .bin de CD. */
export function iso({ system = 'PLAYSTATION', cnf = '', raw = false } = {}) {
  const size = raw ? 2352 : 2048
  const offset = raw ? 24 : 0
  const image = Buffer.alloc(size * 24)
  const at = (sector) => sector * size + offset
  image.write('\x01CD001', at(16), 'latin1')
  image.write(system.padEnd(32), at(16) + 8, 'latin1')
  image.writeUInt32LE(20, at(16) + 158)
  image.writeUInt32LE(2048, at(16) + 166)
  if (cnf) {
    const name = 'SYSTEM.CNF;1'
    const length = 33 + name.length + 1
    image[at(20)] = length
    image.writeUInt32LE(21, at(20) + 2)
    image[at(20) + 32] = name.length
    image.write(name, at(20) + 33, 'latin1')
    image.write(cnf, at(21), 'latin1')
  }
  return image
}

export function zip(name) {
  const file = Buffer.from(name)
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(file.length, 26)
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(file.length, 28)
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10)
  end.writeUInt32LE(46 + file.length, 12); end.writeUInt32LE(30 + file.length, 16)
  return Buffer.concat([local, file, central, file, end])
}
/** Cartouche 3DS factice : en-tête NCSD puis partition NCCH. */
export const n3ds = ({ titleId = 0x0004000000055e00n, encrypted = false } = {}) => {
  const b = Buffer.alloc(0x4200)
  b.write('NCSD', 0x100, 'latin1'); b.writeUInt32LE(0x20, 0x120)
  b.write('NCCH', 0x4100, 'latin1'); b.writeBigUInt64LE(titleId, 0x4118); b[0x418f] = encrypted ? 0 : 4
  return b
}
