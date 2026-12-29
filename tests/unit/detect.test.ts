import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Detector } from '../../src/main/core/detect'
import { parseTitle } from '../../src/main/core/title'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import { gameboy, gamecube, iso, megadrive, nes, put, wii, zip } from '../fixtures.mjs'
import { tempDir } from './temp'

const detector = new Detector(BUILTIN_PLATFORMS)

describe('détection de la console', () => {
  it.each<[string, string | Buffer, string | null]>([
    ['a.nes', nes(), 'nes'], ['a.sfc', 'x', 'snes'], ['a.gba', 'x', 'gba'],
    ['compatible.gb', gameboy(0x80), 'gb'], ['couleur.gb', gameboy(0xc0), 'gbc'],
    ['a.bin', megadrive(), 'megadrive'], ['a.md', megadrive(), 'megadrive'],
    ['cube.iso', gamecube(), 'gamecube'], ['w.iso', wii(), 'wii'],
    ['un.iso', iso({ cnf: 'BOOT = cdrom:\\A.EXE' }), 'ps1'], ['deux.iso', iso({ cnf: 'BOOT2 = cdrom0:\\A.ELF' }), 'ps2'],
    ['brut.bin', iso({ cnf: 'BOOT = cdrom:\\A.EXE', raw: true }), 'ps1'], ['p.iso', iso({ system: 'PSP GAME' }), 'psp'],
    ['a.zip', zip('jeu.sfc'), 'snes'], ['PS2/a.chd', 'x', 'ps2'], ['Sega Dreamcast/a.chd', 'x', 'dreamcast'],
    ['MAME/jeu.zip', zip('rom.u1'), 'arcade'], ['Atari 2600/a.bin', 'x', 'atari2600'],
    ['PS2/sous-dossier/a.iso', 'x', 'ps2'], ['PSP/a.cso', 'x', 'psp'], ['PS2/a.cso', 'x', 'ps2'],
    // Le contenu prime sur un dossier trompeur.
    ['GameCube/w.iso', wii(), 'wii']
  ])('%s', async (name, data, expected) => {
    expect(await detector.detect(put(join(tempDir(), name), data))).toEqual({ platformId: expected, recognized: true })
  })

  it('ignore ce qui n’est pas un jeu', async () => {
    const dir = tempDir()
    for (const name of ['README.md', 'Mega Drive/README.md', 'firmware.bin', 'photos.zip', 'ps1/scph1001.bin']) {
      expect(await detector.detect(put(join(dir, name), 'du texte assez long pour être lu entièrement')), name).toEqual({ platformId: null, recognized: false })
    }
  })

  it('garde « à classer » une image disque inconnue', async () => {
    expect(await detector.detect(put(join(tempDir(), 'x.iso'), Buffer.alloc(50_000)))).toEqual({ platformId: null, recognized: true })
  })

  it('identifie une feuille .cue par sa piste', async () => {
    const dir = tempDir()
    put(join(dir, 'piste.bin'), iso({ cnf: 'BOOT = cdrom:\\A.EXE', raw: true }))
    expect((await detector.detect(put(join(dir, 'jeu.cue'), 'FILE "piste.bin" BINARY\r\n  TRACK 01 MODE2/2352'))).platformId).toBe('ps1')
  })
})

it.each([
  ['Legend of Test, The (USA) (En,Fr) [!]', 'The Legend of Test', 'US'], ['Jeu_de_Test (Europe)', 'Jeu de Test', 'EU'],
  ['Aventure (France) (Disc 2)', 'Aventure (disque 2)', 'FR'], ['(USA)', '(USA)', 'US'], ['Simple', 'Simple', '']
])('titre de « %s »', (name, title, region) => { expect(parseTitle(name)).toEqual({ title, region }) })

it('retire le + placé entre deux étiquettes, garde celui du titre', () => {
  expect(parseTitle('Jeu [0100] + (v2 UPD) (switch)').title).toBe('Jeu')
  expect(parseTitle('Jeu + (USA)').title).toBe('Jeu +')
})
