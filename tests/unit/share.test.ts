import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProfileCard } from '../../src/shared/card'
import { publicCard, renderPage } from '../../src/shared/page'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import { ProfileSharer } from '../../src/main/core/share'
import { tempDir } from './temp'

// De vrais dépôts git : lents quand l'ordinateur est occupé.
vi.setConfig({ testTimeout: 20_000 })

const game = (title: string, plays: number) => ({ title, platformId: 'nes', seconds: plays * 600, plays, lastPlayedAt: plays ? 1e12 : null, cover: null })
const card = (patch: Partial<ProfileCard> = {}): ProfileCard => ({
  uid: 'a'.repeat(32), issuedAt: 1e12, name: 'Léa', color: '#6a47d6', bio: 'Salut', avatar: null, banner: null, seconds: 1200, plays: 2, recentSeconds: 0, owned: 3,
  games: [game('Joué', 2), game('Jamais lancé', 0), game('En vitrine', 0)], showcase: [2], ...patch
})
let state = ''
const files = () => { const s = JSON.parse(readFileSync(state, 'utf8')); return s.trees[s.commits[s.head].tree] as Record<string, string> }
beforeEach(() => { state = join(tempDir(), 'gh.json'); vi.stubEnv('GH_ETAT', state); vi.stubEnv('RETROHUB_HOME', 'essai'); vi.stubEnv('RETROHUB_GH', `${process.execPath}|${resolve('tests/fake-gh.mjs')}`) })
afterEach(() => vi.unstubAllEnvs())

it('la page ne montre que les jeux joués et la vitrine, sans identifiant interne', () => {
  const shown = publicCard(card())
  expect(shown.games.map((g) => g.title)).toEqual(['Joué', 'En vitrine'])
  expect(shown.showcase).toEqual([1])
  const html = renderPage(shown, BUILTIN_PLATFORMS, 'https://x/')
  expect(html).toContain('Joué'); expect(html).not.toContain('Jamais lancé'); expect(html).not.toContain('a'.repeat(32))
})

it('sans statistiques, rien ne part : ni temps, ni parties, ni jeux joués', () => {
  const shown = publicCard(card(), true)
  expect(shown.games).toEqual([{ title: 'En vitrine', platformId: 'nes', seconds: 0, plays: 0, lastPlayedAt: null, cover: null }]); expect(JSON.stringify(shown)).not.toContain('1200')
  expect(publicCard(card({ seconds: 9999, plays: 50, owned: 80 }), true)).toEqual(shown)
  const html = renderPage(shown, BUILTIN_PLATFORMS, 'https://x/', true)
  expect(html).toContain('Léa'); expect(html).toContain('Salut'); expect(html).toContain('En vitrine')
  expect(html).not.toMatch(/Joué|Jeux joués|Niveau|de jeu|partie|Consoles|bibliothèque|0 min|undefined/)
})

it('aucun texte du profil ne peut devenir du code dans la page', () => {
  const bad = '"><script>alert(1)</script><img src=x onerror=1>'
  const html = renderPage(card({ name: bad, bio: bad, games: [game(bad, 1)], showcase: [0] }), BUILTIN_PLATFORMS, 'https://x/')
  expect(html).not.toMatch(/<script|<img src=x/)
})

it('publie, met à jour sans garder de passé, puis retire un profil sans toucher aux autres', async () => {
  const sharer = new ProfileSharer(undefined, 1)
  const page = (data: string) => () => [{ name: 'index.html', data }, { name: 'photo.jpg', data: Buffer.from('image') }]
  expect(await sharer.publish('lea', page('v1'))).toBe('https://essai.github.io/retro-hub-profil/lea/')
  await sharer.publish('max', page('max'))
  await sharer.publish('lea', page('v2'))
  expect(files()).toMatchObject({ 'lea/index.html': 'v2', 'max/index.html': 'max', 'lea/photo.jpg': `blob:${Buffer.from('image').toString('base64')}` })
  const s = JSON.parse(readFileSync(state, 'utf8'))
  expect(s.commits[s.head]).toMatchObject({ parents: [], author: { email: '42+Essai@users.noreply.github.com' } })
  await sharer.withdraw('lea')
  expect(Object.keys(files()).sort()).toEqual(['.nojekyll', 'README.md', 'max/index.html', 'max/photo.jpg'])
})

it('ne touche pas à un dépôt du même nom créé par quelqu’un d’autre', async () => {
  const api = async (_m: string, path: string) => (path === 'user' ? { login: 'E', id: 1 } : { description: 'Mon projet', default_branch: 'main' })
  await expect(new ProfileSharer(api).publish('lea', () => [])).rejects.toThrow('n’a pas été créé par RETRO HUB')
})
