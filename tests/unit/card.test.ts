import { expect, it } from 'vitest'
import { buildCard, lastPlayed, levelOf, readCard, timesByGame, trimCard, writeCard } from '../../src/shared/card'
import { tempDir, tempLibrary } from './temp'

const jpeg = `data:image/jpeg;base64,/9j/${'A'.repeat(40)}`
function sample() {
  const library = tempLibrary(tempDir())
  library.addGame({ path: 'C:\\secret\\a.nes', title: 'A', region: '', platformId: 'nes', cover: null, size: 1 })
  library.addGame({ path: 'C:\\secret\\b.nes', title: 'B', region: '', platformId: 'nes', cover: null, size: 1 })
  library.setSessionSeconds(library.startSession(2, 'E'), 900)
  library.customizeProfile({ name: 'Léa', color: '#112233', bio: 'Salut', avatar: null, banner: null, showcase: [1, 99] })
  return { library, card: buildCard(library.profile(), library.games(), library.sessions(false), () => null) }
}

it('résume le profil sans aucun chemin', () => {
  const { card } = sample()
  expect(card).toMatchObject({ name: 'Léa', seconds: 900, recentSeconds: 900, plays: 1, owned: 2, showcase: [1] })
  expect(card.games.map((g) => g.title)).toEqual(['B', 'A'])
  expect(lastPlayed(card)?.title).toBe('B')
  expect(writeCard(card)).not.toContain('secret')
  expect(readCard(writeCard(card), card.issuedAt)).toEqual(card)
})
it('refuse ou assainit une carte trafiquée', () => {
  const { card } = sample()
  for (const bad of ['', 'null', '[]', '{}', JSON.stringify(card), writeCard({ ...card, uid: '../x' }), writeCard({ ...card, name: ' ' })]) expect(readCard(bad), bad.slice(0, 20)).toBeNull()
  const raw = { ...card, avatar: 'https://espion.example/x.jpg', banner: jpeg, color: 'red;}', seconds: -5, issuedAt: 9e15, showcase: [0, 0, 7, 'x'], games: [null, { title: 5, seconds: 'x', cover: 'data:image/svg+xml;base64,AAAA' }] }
  expect(readCard(writeCard(raw as never), 1000)).toMatchObject({ avatar: null, banner: jpeg, color: '#6a47d6', seconds: 0, issuedAt: 1000, showcase: [0], games: [{ title: 'Jeu sans nom' }, { title: 'Jeu sans nom', seconds: 0, cover: null }] })
})
it('garde la vitrine d’une très grande bibliothèque', () => {
  const { card } = sample()
  const games = Array.from({ length: 700 }, (_, i) => ({ ...card.games[0]!, title: `J${i}` }))
  const small = trimCard({ ...card, games, showcase: [650, 2] })
  expect(small.games).toHaveLength(501)
  expect(small.showcase.map((i) => small.games[i]!.title)).toEqual(['J650', 'J2'])
})
it('calcule niveau et jeux en commun', () => {
  expect([0, 899, 900, 3600, 90_000].map((s) => levelOf(s).level)).toEqual([0, 0, 1, 2, 10])
  expect(levelOf(900).next).toBe(2700)
  const { library } = sample()
  library.addGame({ path: 'c.nds', title: '4781 - Pokemon SoulSilver', region: '', platformId: 'nds', cover: null, size: 1 })
  expect(timesByGame(library.games()).has('nds:pokemonsoulsilver')).toBe(true)
})
it('range les amis par profil et remplace leur carte', () => {
  const { library, card } = sample()
  library.saveFriend({ ...card, uid: 'f'.repeat(32) })
  library.saveFriend({ ...card, uid: 'f'.repeat(32), name: 'Max' })
  expect(library.friends().map((f) => f.card.name)).toEqual(['Max'])
  const second = library.createProfile('Deux', '#112233')
  library.profileId = second
  expect(library.friends()).toEqual([])
  expect(library.profile().uid).toMatch(/^[0-9a-f]{32}$/)
  expect(library.profile().uid).not.toBe(library.profile(1).uid)
})
