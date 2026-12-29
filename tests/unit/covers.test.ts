import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { buildIndex, CoverFinder, matchCovers, parseIndex } from '../../src/main/core/covers'
import { coverKey } from '../../src/shared/library'
import { parseTitle } from '../../src/main/core/title'
import { tempDir } from './temp'

const names = [
  'Pokemon - FireRed Version (USA, Europe)', 'Pokemon - FireRed Version (USA, Europe) (Rev 10) (Switch)', 'Pokemon - LeafGreen Version (USA)',
  'Pokemon - Black Version (USA, Europe) (NDSi Enhanced)', 'Pokemon - Black Version 2 (USA, Europe) (NDSi Enhanced)', 'Pokemon - Version Diamant (France) (Rev 5)',
  'Pokemon - Platinum Version (Europe)', 'Pokemon - Platinum Version (USA)', 'Yo-Kai Watch 2 - Psychic Specters (USA) (En,Fr,Es)', 'Yo-Kai Watch 2 - Psychic Specters (Europe)',
  'Pokemon Quetzal English Alpha8v4', '1942 (USA)', 'Legend of Test, The (Japan)', 'Legend of Test, The (France)'
]
const index = buildIndex(names)
it.each([
  ['Pokemon FireRed', '', 'Pokemon - FireRed Version (USA, Europe)'], ['Pokemon - Black Version', '', 'Pokemon - Black Version (USA, Europe) (NDSi Enhanced)'],
  ['Pokemon - Version Diamant (France) (Rev 5)', 'FR', 'Pokemon - Version Diamant (France) (Rev 5)'], ['4998 - Pokemon - Platinum Version (v01) (U)', 'US', 'Pokemon - Platinum Version (USA)'],
  ['Yokai Watch 2 Psychic Specters (USA) (Retail)', 'US', 'Yo-Kai Watch 2 - Psychic Specters (USA) (En,Fr,Es)'], ['PokemonQuetzalAlpha7v0', '', 'Pokemon Quetzal English Alpha8v4'],
  ['1942', '', '1942 (USA)'], ['The Legend of Test', '', 'Legend of Test, The (France)']
])('jaquette de « %s »', (file, region, expected) => { expect(matchCovers(index, file, parseTitle(file).title, region)[0]).toBe(expected) })

it('ne donne pas la jaquette d’un autre jeu', () => {
  for (const file of ['Pokémon Fire Black V1.3', 'Pokemon Unbound (v2.1.1.1)', 'Pokemon', 'x', '()']) expect(matchCovers(index, file, file, ''), file).toEqual([])
  expect(coverKey('Pokémon – Édition Rouge')).toBe('pokemoneditionrouge')
})

it('lit la région abrégée', () => { expect(parseTitle('Jeu (U)(Groupe)').region).toBe('US'); expect(parseTitle('Jeu (Unl)').region).toBe('') })

const game = { path: 'E:\\jeux\\Pokemon FireRed.gba', title: 'Pokemon FireRed', region: '', platformId: 'gba' }
const listing = '<a href="../">x</a><a href="Pokemon%20-%20FireRed%20Version%20%28USA%29.png">y</a>'
it('télécharge, suit les raccourcis et garde la liste', async () => {
  const image = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(500)])
  const asked: string[] = []
  const answers: [RegExp, Response][] = [
    [/libretro\.com.*Boxarts\/$/, new Response(listing)], [/libretro\.com.*\.png$/, new Response(null, { status: 404 })],
    [/githubusercontent.*FireRed%20Version/, new Response('Autre nom.png')], [/githubusercontent.*Autre%20nom/, new Response(new Uint8Array(image))]
  ]
  const fetcher = (async (url: string) => { asked.push(url); return answers.find(([re]) => re.test(url))![1] }) as unknown as typeof fetch
  const cache = tempDir()
  expect(await new CoverFinder(cache, fetcher).find(game)).toEqual(image)
  expect(asked.every((url) => url.startsWith('https://') && !url.includes('jeux'))).toBe(true)
  expect(existsSync(`${cache}\\Nintendo - Game Boy Advance.txt`)).toBe(true)
  const offline = (async () => { throw new Error('hors ligne') }) as unknown as typeof fetch
  await expect(new CoverFinder(cache, offline).find({ ...game, path: 'x\\Inconnu.gba', title: 'Inconnu' })).resolves.toBeNull()
  await expect(new CoverFinder(tempDir(), offline).find(game)).rejects.toThrow('hors ligne')
})
it('refuse ce qui n’est pas une image', async () => {
  const fetcher = (async (url: string) => new Response(url.endsWith('/') ? listing : '<html>'.repeat(100))) as unknown as typeof fetch
  expect(await new CoverFinder(tempDir(), fetcher).find(game)).toBeNull()
  expect(parseIndex('<a href="a%2.png"><a href="b%20c.png">')).toEqual(['b c'])
})
