import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openZip, safeRelative } from '../../src/main/core/archive'
import type { Library } from '../../src/main/core/database'
import { Launcher } from '../../src/main/core/launcher'
import { compareVersions, ModManager } from '../../src/main/core/mods'
import { applyPatch, createBps, inspectPatch } from '../../src/main/core/patches'
import { SaveManager } from '../../src/main/core/saves'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import { put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

const be = (value: number, size: number): number[] => Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** (size - 1 - i)) & 255)
const ips = (...records: [number, number[] | { fill: number; length: number }][]): Buffer => Buffer.from([...Buffer.from('PATCH'),
  ...records.flatMap(([at, data]) => (Array.isArray(data) ? [...be(at, 3), ...be(data.length, 2), ...data] : [...be(at, 3), 0, 0, ...be(data.length, 2), data.fill])), ...Buffer.from('EOF')])
const le = (value: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32LE(value); return b }

function zipOf(files: Record<string, string | Buffer>, tamper = false): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content as string)
    const packed = deflateRawSync(data)
    const file = Buffer.from(name)
    const crc = crc32(data) ^ (tamper ? 1 : 0)
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(file.length, 26)
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(crc >>> 0, 16); entry.writeUInt32LE(packed.length, 20)
    entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(file.length, 28); entry.writeUInt32LE(offset, 42)
    parts.push(local, file, packed); central.push(entry, file)
    offset += 30 + file.length + packed.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directory, end])
}

describe('formats de patch', () => {
  const source = Buffer.from('abcdefghijklmnop')
  it('IPS : données, répétition, agrandissement et troncature', () => {
    expect(applyPatch(source, ips([1, [88, 89]], [14, { fill: 90, length: 5 }])).toString()).toBe('aXYdefghijklmnZZZZZ')
    expect(applyPatch(source, Buffer.concat([ips([0, [65]]), Buffer.from([0, 0, 4])])).toString()).toBe('Abcd')
  })
  it('BPS : les quatre commandes, d’après la spécification', () => {
    // source 0-3, texte « ZZ », copie source 10-12, répétition depuis le résultat.
    const target = Buffer.from('abcdZZklmZZkZZkZ')
    const body = Buffer.concat([Buffer.from('BPS1'), Buffer.from([0x80 | 16, 0x80 | 16, 0x80, 0x80 | (3 << 2), 0x80 | ((1 << 2) | 1), 90, 90, 0x80 | ((2 << 2) | 2), 0x80 | 20,
      0x80 | ((2 << 2) | 3), 0x80 | 8, 0x80 | ((3 << 2) | 3), 0x80 | 4]), le(crc32(source)), le(crc32(target))])
    expect(applyPatch(source, Buffer.concat([body, le(crc32(body))])).toString()).toBe(target.toString())
  })
  it('UPS', () => {
    const target = Buffer.from('abXdefghijklmnopQ')
    const body = Buffer.concat([Buffer.from('UPS1'), Buffer.from([0x80 | 16, 0x80 | 17, 0x80 | 2, 'c'.charCodeAt(0) ^ 88, 0, 0x80 | 12, 81, 0]), le(crc32(source)), le(crc32(target))])
    expect(applyPatch(source, Buffer.concat([body, le(crc32(body))])).toString()).toBe(target.toString())
  })
  it('un patch créé redonne exactement le fichier modifié', () => {
    let seed = 7
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 60; round++) {
      const a = Buffer.from(Array.from({ length: random(600) }, () => random(4)))
      const b = Buffer.from([...a.subarray(0, random(600))].map((v) => (random(9) ? v : random(256))).concat(Array.from({ length: random(50) }, () => random(256))))
      expect(applyPatch(a, createBps(a, b)).equals(b)).toBe(true)
    }
    const big = Buffer.alloc(300_000, 1); const changed = Buffer.from(big); changed[200_000] = 9
    expect(createBps(big, changed).length).toBeLessThan(60)
    expect(applyPatch(big, createBps(big, changed)).equals(changed)).toBe(true)
  })
  it('refuse le mauvais jeu et les patches abîmés, accepte un en-tête de copieur', () => {
    const rom = Buffer.alloc(2048, 3)
    const target = Buffer.alloc(2048, 4)
    const patch = createBps(rom, target)
    expect(applyPatch(Buffer.concat([Buffer.alloc(512), rom]), patch).equals(target)).toBe(true)
    expect(() => applyPatch(Buffer.alloc(2048, 5), patch)).toThrow('autre version du jeu')
    const broken = Buffer.from(patch); broken[8]! ^= 1
    expect(() => applyPatch(rom, broken)).toThrow('abîmé')
    expect(() => inspectPatch(Buffer.from('bonjour'))).toThrow('format inconnu')
    for (let cut = 0; cut < patch.length; cut++) expect(() => applyPatch(rom, patch.subarray(0, cut))).toThrow('invalide')
    expect(() => applyPatch(source, ips([1, [88]]).subarray(0, 9))).toThrow('tronqué')
  })
})

describe('archives', () => {
  it('lit le contenu et refuse ce qui est dangereux ou abîmé', async () => {
    const dir = tempDir()
    const entries = await openZip(put(join(dir, 'a.zip'), zipOf({ 'x/un.txt': 'bonjour', vide: '' })))
    expect(entries.map((e) => [e.name, e.read().toString()])).toEqual([['x/un.txt', 'bonjour'], ['vide', '']])
    for (const name of ['../dehors.txt', 'a/../../b', '/racine', 'C:\\x', 'nul.txt', 'a\\..\\b']) expect(() => safeRelative(name), name).toThrow('dangereux')
    await expect(openZip(put(join(dir, 'b.zip'), zipOf({ '../x': '1' })))).rejects.toThrow('dangereux')
    const bad = await openZip(put(join(dir, 'c.zip'), zipOf({ a: '123' }, true)))
    expect(() => bad[0]!.read()).toThrow('abîmé')
    await expect(openZip(put(join(dir, 'd.zip'), 'rien'))).rejects.toThrow('valide')
  })
  it('compare les versions', () => {
    expect([compareVersions('1.10', '1.9'), compareVersions('1.0', '1'), compareVersions('v2', '2.1'), compareVersions('1.0', '')]).toEqual([1, 0, -1, 1])
  })
})

describe('Modding Studio', () => {
  let dir: string
  let library: Library
  let mods: ModManager
  let rom: string
  let textures: string
  let running: number[]
  const original = Buffer.alloc(4096, 1)
  const read = (path: string): string => readFileSync(path, 'utf8')
  const launch = (): Promise<string> => mods.launchPath(library.game(1))
  const variant = (at: number, value: number): Buffer => { const b = Buffer.from(original); b[at] = value; return b }
  const addMod = async (name: string, data: string | Buffer, target = ''): Promise<number> => mods.add(1, await mods.inspect(put(join(dir, 'source', name), data)), target)

  beforeEach(() => {
    dir = tempDir()
    library = tempLibrary(dir)
    running = []
    rom = put(join(dir, 'jeux', 'Jeu.sfc'), original)
    textures = join(dir, 'emulateur', 'textures')
    mkdirSync(textures, { recursive: true })
    library.addGame({ path: rom, title: 'Jeu', region: '', platformId: 'snes', cover: null, size: 4096 })
    mods = new ModManager(library, join(dir, 'mods'), new Set(['sfc', 'zip']), (id) => running.includes(id))
  })

  it('patche une copie et laisse l’original intact', async () => {
    const id = await addMod('Traduction_v1.2.bps', createBps(original, variant(100, 9)))
    expect(mods.state(1).mods[0]).toMatchObject({ name: 'Traduction', version: '1.2', kind: 'patch', detail: 'BPS' })
    const profile = mods.saveProfile(1, null, 'VF', [id])
    expect(await launch()).toBe(rom)
    await mods.apply(1, profile)
    const built = await launch()
    expect(basename(built)).toBe('Jeu.sfc')
    expect(readFileSync(built)[100]).toBe(9)
    expect(readFileSync(rom).equals(original)).toBe(true)
    expect(mods.state(1)).toMatchObject({ activeProfile: profile, dirty: false })
    await expect(mods.remove(1, id)).rejects.toThrow('appliqué')
    expect(() => mods.deleteProfile(1, profile)).toThrow('appliqué')
    mods.saveProfile(1, profile, 'VF', [])
    expect(mods.state(1).dirty).toBe(true)
    put(join(built, '..', 'Jeu.srm'), 'progression')
    await mods.apply(1, null)
    expect(await launch()).toBe(rom)
    expect(existsSync(built)).toBe(false)
    expect(read(join(built, '..', 'Jeu.srm'))).toBe('progression')
    await mods.remove(1, id)
    expect(mods.state(1).history.map((h) => h.action)).toEqual(['Mod supprimé', 'Retour à l’original', 'Profil « VF » appliqué', 'Mod ajouté'])
  })

  it('refuse un jeu ou une copie qui a changé depuis', async () => {
    const id = await addMod('a.ips', ips([1, [5]]))
    await mods.apply(1, mods.saveProfile(1, null, 'P', [id]))
    writeFileSync(rom, Buffer.alloc(5000))
    await expect(launch()).rejects.toMatchObject({ code: 'MOD_STALE' })
  })

  it('patche un jeu contenu dans un ZIP', async () => {
    const zip = put(join(dir, 'jeux', 'Autre.zip'), zipOf({ 'Autre (USA).sfc': original, 'lisez.txt': 'x' }))
    library.movePath(1, zip)
    await mods.apply(1, mods.saveProfile(1, null, 'P', [await addMod('a.bps', createBps(original, variant(7, 7)))]))
    expect(basename(await launch())).toBe('Autre.sfc')
    expect((await mods.info(1)).crc32).toBe(crc32(original).toString(16).toUpperCase().padStart(8, '0'))
  })

  it('installe des fichiers puis rétablit exactement les originaux', async () => {
    put(join(textures, 'mur.png'), 'mur original')
    const id = await addMod('pack.zip', zipOf({ 'retrohub-mod.json': JSON.stringify({ id: 'pack-hd', name: 'Pack HD', version: '2.0', author: 'Moi' }), 'mur.png': 'mur HD', 'nouveau/ciel.dds': 'ciel' }), textures)
    expect(mods.state(1).mods[0]).toMatchObject({ key: 'pack-hd', name: 'Pack HD', version: '2.0', kind: 'files', files: 2 })
    const profile = mods.saveProfile(1, null, 'HD', [id])
    await mods.apply(1, profile)
    expect([read(join(textures, 'mur.png')), read(join(textures, 'nouveau', 'ciel.dds'))]).toEqual(['mur HD', 'ciel'])
    expect(await launch()).toBe(rom)
    await mods.apply(1, profile)
    await mods.apply(1, null)
    expect(read(join(textures, 'mur.png'))).toBe('mur original')
    expect(readdirSync(textures)).toEqual(['mur.png'])
    expect(readdirSync(join(dir, 'mods', 'originals', '1'))).toEqual([])
  })

  it('garde une version modifiée entre-temps par l’utilisateur', async () => {
    put(join(textures, 'mur.png'), 'original')
    await mods.apply(1, mods.saveProfile(1, null, 'HD', [await addMod('pack.zip', zipOf({ 'mur.png': 'HD', 'b.dds': 'b' }), textures)]))
    writeFileSync(join(textures, 'mur.png'), 'ma retouche')
    const notes = await mods.apply(1, null)
    expect(notes[0]).toContain('votre version est conservée')
    expect(read(join(textures, 'mur.png'))).toBe('original')
    const kept = join(dir, 'mods', 'originals', '1', 'modifies')
    expect(read(join(kept, readdirSync(kept)[0]!))).toBe('ma retouche')
  })

  it('en cas d’échec en cours d’installation, tout est remis en place', async () => {
    put(join(textures, 'a.dds'), 'original')
    mkdirSync(join(textures, 'z.dds'))
    const id = await addMod('pack.zip', zipOf({ 'a.dds': 'HD', 'z.dds': 'bloqué par un dossier' }), textures)
    await expect(mods.apply(1, mods.saveProfile(1, null, 'HD', [id]))).rejects.toThrow()
    expect(read(join(textures, 'a.dds'))).toBe('original')
    expect(statSync(join(textures, 'z.dds')).isDirectory()).toBe(true)
    expect(mods.state(1)).toMatchObject({ activeProfile: null })
    expect(mods.state(1).history[0]!.action).toBe('Échec, original rétabli')
  })

  it('vérifie dépendances, ordre, versions, conflits et chevauchements', async () => {
    const base = await addMod('base.ips', ips([10, [1, 2, 3]]))
    const addon = await addMod('addon.ips', ips([12, [4]]))
    const old = await addMod('base v0.5.ips', ips([50, [1]]))
    const { name, version, author, description } = mods.state(1).mods.find((m) => m.id === addon)!
    mods.update(1, addon, { name, version, author, description, requires: [{ key: 'base', minVersion: '1.0' }] })
    const errors = async (ids: number[]): Promise<string[]> => (await mods.check(1, ids)).filter((c) => c.level === 'error').map((c) => c.detail)
    expect(await errors([base, addon])).toEqual([])
    expect((await mods.check(1, [base, addon])).some((c) => c.detail.includes('mêmes zones'))).toBe(true)
    expect((await errors([addon]))[0]).toContain('absent ou désactivé')
    expect((await errors([old, addon]))[0]).toContain('1.0 ou plus')
    expect((await errors([addon, base]))[0]).toContain('après')
    expect((await errors([old, base]))[0]).toContain('Deux versions')
    await expect(mods.apply(1, mods.saveProfile(1, null, 'P', [addon]))).rejects.toThrow('Rien n’a été appliqué')
    const other = await addMod('autre.bps', createBps(Buffer.alloc(4096, 2), original))
    expect((await errors([other]))[0]).toContain('autre version du jeu')
  })

  it('refuse programmes, dossiers sensibles, doublons, mods altérés et jeu en cours', async () => {
    await expect(mods.inspect(put(join(dir, 'x.zip'), zipOf({ 'a.dds': '1', 'setup.exe': 'MZ' })))).rejects.toThrow('programme')
    await expect(mods.inspect(put(join(dir, 'y.zip'), zipOf({ 'a.ips': '1', 'b.ips': '2' })))).rejects.toThrow('2 patches')
    const draft = await mods.inspect(put(join(dir, 'z.zip'), zipOf({ 'a.dds': '1' })))
    for (const target of ['', 'C:\\', process.env.SystemRoot!, join(dir, 'mods')]) { mkdirSync(join(dir, 'mods'), { recursive: true }); await expect(mods.add(1, draft, target)).rejects.toMatchObject({ code: 'INVALID' }) }
    const id = await mods.add(1, draft, textures)
    await expect(mods.add(1, draft, textures)).rejects.toThrow('déjà dans la liste')
    const profile = mods.saveProfile(1, null, 'P', [id])
    running = [1]
    await expect(mods.apply(1, profile)).rejects.toMatchObject({ code: 'BUSY' })
    running = []
    const stored = join(dir, 'mods', 'library', '1')
    writeFileSync(join(stored, readdirSync(stored)[0]!, 'a.dds'), 'altéré')
    await expect(mods.apply(1, profile)).rejects.toThrow('ont été modifiés')
    expect(readdirSync(textures)).toEqual([])
  })

  it('annule au démarrage une installation interrompue', async () => {
    put(join(textures, 'mur.png'), 'original')
    await mods.apply(1, mods.saveProfile(1, null, 'HD', [await addMod('p.zip', zipOf({ 'mur.png': 'HD', 'x.dds': '1' }), textures)]))
    expect(await mods.recover()).toEqual([])
    library.run('DELETE FROM mod_states') // comme si le programme s'était arrêté avant la fin
    expect(await mods.recover()).toEqual(['Jeu'])
    expect(read(join(textures, 'mur.png'))).toBe('original')
    expect(readdirSync(textures)).toEqual(['mur.png'])
  })

  it('refuse qu’un autre jeu remplace le même fichier', async () => {
    put(join(textures, 'mur.png'), 'original')
    await mods.apply(1, mods.saveProfile(1, null, 'HD', [await addMod('p.zip', zipOf({ 'mur.png': 'HD' }), textures)]))
    library.addGame({ path: put(join(dir, 'jeux', 'B.sfc'), original), title: 'B', region: '', platformId: 'snes', cover: null, size: 4096 })
    const id = await mods.add(2, await mods.inspect(join(dir, 'source', 'p.zip')), textures)
    await expect(mods.apply(2, mods.saveProfile(2, null, 'HD', [id]))).rejects.toThrow('autre jeu')
    expect(read(join(textures, 'mur.png'))).toBe('HD')
  })

  it('retirer le jeu remet les fichiers en place', async () => {
    put(join(textures, 'mur.png'), 'original')
    await mods.apply(1, mods.saveProfile(1, null, 'HD', [await addMod('p.zip', zipOf({ 'mur.png': 'HD', 'x.dds': '1' }), textures), await addMod('a.ips', ips([1, [5]]))]))
    await mods.forget(1)
    library.removeGame(1)
    expect(read(join(textures, 'mur.png'))).toBe('original')
    expect(readdirSync(textures)).toEqual(['mur.png'])
  })

  it('l’émulateur reçoit la copie modifiée et ses sauvegardes sont retrouvées', async () => {
    const script = put(join(dir, 'e.cjs'), 'const fs = require("fs"); fs.writeFileSync(__dirname + "/recu", process.argv[2]); fs.writeFileSync(process.argv[2].replace(/sfc$/, "srm"), "x")')
    library.saveEmulator(null, { name: 'E', exePath: process.execPath, args: `"${script}" {rom}`, platforms: [{ platformId: 'snes', core: '', isDefault: true }], savesDirs: [] })
    await mods.apply(1, mods.saveProfile(1, null, 'P', [await addMod('a.ips', ips([1, [5]]))]))
    const launcher = new Launcher(library, BUILTIN_PLATFORMS, () => {}, () => {}, (game) => mods.launchPath(game))
    await launcher.play(1)
    await vi.waitFor(() => expect(launcher.runningIds()).toEqual([]), { timeout: 5000 })
    const built = await launch()
    expect(read(join(dir, 'recu'))).toBe(built)
    const saves = new SaveManager(library, () => ({ savesDir: join(dir, 's') }) as never, new Set(['sfc']), () => false, (id) => mods.buildDirs(id))
    expect((await saves.forGame(1)).items.map((i) => i.path)).toEqual([built.replace(/sfc$/, 'srm')])
  })
})
