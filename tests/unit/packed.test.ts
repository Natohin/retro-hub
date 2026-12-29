import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import type { Library } from '../../src/main/core/database'
import { Detector } from '../../src/main/core/detect'
import { Unpacker } from '../../src/main/core/packed'
import { Scanner } from '../../src/main/core/scanner'
import { walkDisks } from '../../src/main/core/walk'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import { iso, n3ds, nes, put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

let dir: string
let library: Library
let scanner: Scanner
let unpacker: Unpacker
const detector = new Detector(BUILTIN_PLATFORMS)
beforeEach(() => {
  dir = tempDir()
  library = tempLibrary(dir)
  scanner = new Scanner(library, detector)
  unpacker = new Unpacker(library, BUILTIN_PLATFORMS, () => join(dir, 'games'), detector.pickPacked)
})
/** Vraie archive, faite par l'outil de Windows ; le format suit l'extension. */
const pack = (archive: string, files: Record<string, string | Buffer>): string => {
  const source = tempDir()
  for (const [name, data] of Object.entries(files)) put(join(source, name), data)
  mkdirSync(dirname(archive), { recursive: true })
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-a', '-cf', archive, '-C', source, ...readdirSync(source)])
  return archive
}
const paths = (): string[] => library.games().map((g) => basename(g.path)).sort()

it.each(['zip', '7z'])('un jeu 3DS en .%s est ajouté, puis décompressé au lancement sans toucher à l’archive', async (ext) => {
  const archive = pack(join(dir, 'dl', `Téléchargé.${ext}`), { 'Jeu [v1] Été (Europe).3ds': n3ds(), 'lisez.txt': 'x' })
  const before = readFileSync(archive)
  expect(await scanner.scan([join(dir, 'dl')])).toMatchObject({ added: 1, errors: [] })
  const game = library.games()[0]!
  expect(game).toMatchObject({ platformId: '3ds', path: archive, region: 'EU' })
  const ready = await unpacker.ready(game)
  expect([dirname(ready), extname(ready)]).toEqual([join(dir, 'games', '3DS'), '.3ds'])
  expect(readFileSync(ready).equals(n3ds())).toBe(true)
  expect(library.game(game.id).path).toBe(ready)
  expect(readFileSync(archive).equals(before)).toBe(true)
  // L'archive, toujours là, ne redevient pas un second jeu.
  expect(await scanner.scan([join(dir, 'dl'), join(dir, 'games')])).toMatchObject({ added: 0 })
  expect(await unpacker.ready(library.game(game.id))).toBe(ready)
})

it('une archive abîmée est signalée et ne laisse aucun fichier', async () => {
  const archive = pack(join(dir, 'dl', 'Jeu.zip'), { 'Jeu.3ds': Buffer.concat([n3ds(), Buffer.alloc(300_000, 'abcdefgh')]) })
  await scanner.scan([join(dir, 'dl')])
  const data = readFileSync(archive); data.fill(0xff, Math.floor(data.length / 2), Math.floor(data.length / 2) + 40); put(archive, data)
  await expect(unpacker.ready(library.games()[0]!)).rejects.toThrow('n’a pas pu être décompressé')
  expect(readdirSync(join(dir, 'games', '3DS'))).toEqual([])
  expect(library.games()[0]!.path).toBe(archive)
})

it('un disque et ses pistes sortent ensemble de l’archive', async () => {
  pack(join(dir, 'dl', 'Disque.7z'), { 'Disque.cue': 'FILE "Disque.bin" BINARY', 'Disque.bin': iso({ cnf: 'BOOT = A', raw: true }) })
  await scanner.scan([join(dir, 'dl')])
  expect(library.games()[0]).toMatchObject({ platformId: 'ps1' })
  const ready = await unpacker.ready(library.games()[0]!)
  expect(ready).toBe(join(dir, 'games', 'PS1', 'Disque', 'Disque.cue'))
  expect(existsSync(join(dirname(ready), 'Disque.bin'))).toBe(true)
})

it('sur tout l’ordinateur, seuls les vrais jeux sont ajoutés, une seule fois', async () => {
  const pc = join(dir, 'pc')
  put(join(pc, 'Bureau', 'Vrai (USA).nes'), nes())
  put(join(pc, 'Copie', 'Vrai (USA).nes'), nes())
  pack(join(pc, 'Bureau', 'archive quelconque.zip'), { 'Vrai (USA).nes': nes() })
  pack(join(pc, 'Bureau', 'autre.zip'), { 'Autre.3ds': n3ds() })
  pack(join(pc, 'Bureau', 'modele.zip'), { 'chaise.3ds': 'MM modele 3D'.repeat(50) })
  put(join(pc, 'Dessin', 'chaise.3ds'), 'MM modele 3D'.repeat(50))
  put(join(pc, 'Projet', 'README.md'), 'texte'); put(join(pc, 'Projet', 'windows.iso'), Buffer.alloc(40_000)); put(join(pc, 'Projet', 'data.bin'), iso({ cnf: 'BOOT = A', raw: true }))
  put(join(pc, 'Windows', 'x.nes'), nes()); put(join(pc, 'Program Files', 'Collection', 'inclus.nes'), nes())
  put(join(pc, 'Program Files', 'mGBA', 'mGBA.exe')); put(join(pc, 'Users', 'moi', 'AppData', 'Local', 'Programs', 'x', 'mgba.exe')); put(join(pc, 'Users', 'moi', 'AppData', 'Roaming', 'y.nes'), nes())
  put(join(pc, 'RETRO HUB', 'z.nes'), nes())
  const found = walkDisks({ roots: [pc], excluded: [join(pc, 'RETRO HUB')], programs: ['^mgba\\.exe$'], extensions: ['zip', 'nes', '3ds', 'md', 'iso', 'bin'] })
  expect(found.programs).toHaveLength(2)
  expect(await scanner.scanFound(found.games, [pc])).toMatchObject({ added: 2, errors: [] })
  expect(library.games().map((g) => `${g.title} ${g.platformId}`).sort()).toEqual(['Autre 3ds', 'Vrai nes'])
  expect(await scanner.scanFound(found.games, [pc])).toMatchObject({ added: 0 })
  expect(paths()).toHaveLength(2)
})

it('un jeu déjà décompressé remplace son archive dans la bibliothèque, sans perdre ses informations', async () => {
  const archive = pack(join(dir, 'dl', 'Jeu.7z'), { 'Jeu (Europe).3ds': n3ds() })
  await scanner.scan([join(dir, 'dl')])
  const { id } = library.games()[0]!
  library.setFavorite(id, true)
  // Même titre mais autre contenu : c'est un autre jeu.
  put(join(dir, 'bureau', 'Jeu (USA).3ds'), n3ds())
  put(join(dir, 'bureau', 'autre', 'Jeu (Europe).3ds'), Buffer.concat([n3ds(), Buffer.alloc(8)]))
  expect(await scanner.scan([join(dir, 'bureau')])).toMatchObject({ added: 2, relinked: 0 })
  expect(library.game(id).path).toBe(archive)

  const plain = put(join(dir, 'pc', 'Jeu (Europe).3ds'), n3ds())
  expect(await scanner.scanFound([plain, archive], [dir])).toMatchObject({ added: 0, relinked: 1 })
  expect(library.game(id)).toMatchObject({ path: plain, favorite: true, missing: false })
  expect(existsSync(archive)).toBe(true)
  expect(await scanner.scan([join(dir, 'dl'), join(dir, 'pc')])).toMatchObject({ added: 0, relinked: 0 })
})
