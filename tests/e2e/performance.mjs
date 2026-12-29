// 10 000 jeux : temps mesurés dans la vraie application. Les limites sont larges, elles repèrent une régression grossière.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nes } from '../fixtures.mjs'
import { run } from './harness.mjs'

const COUNT = 10_000
await run('performance', (home) => {
  const folder = join(home, 'games', 'nes'); mkdirSync(folder, { recursive: true })
  for (let i = 0; i < COUNT; i++) writeFileSync(join(folder, `Aventure ${String(i).padStart(5, '0')}.nes`), nes())
  return {}
}, async (t) => {
  let { page } = t
  const { nav } = t
  const timed = async (name, limit, work) => { const start = performance.now(); await work(); const ms = Math.round(performance.now() - start); console.log(`ok  ${name} : ${ms} ms`); assert.ok(ms < limit, `${name} trop lent`) }
  const invoke = (method, ...args) => page.evaluate(([m, a]) => window.retrohub.invoke(m, a), [method, args])
  await timed('premier scan', 30_000, async () => assert.equal((await invoke('scanAll')).value.added, COUNT))
  await timed('scan sans changement', 15_000, async () => assert.equal((await invoke('scanAll')).value.known, COUNT))
  await timed('lecture complète de la bibliothèque', 1500, async () => assert.equal(await page.evaluate(async () => (await window.retrohub.invoke('snapshot', [])).value.games.length), COUNT))
  await timed('ouverture de la bibliothèque', 2500, async () => { await nav('Bibliothèque'); await page.getByText(`${COUNT} jeux`).waitFor() })
  await timed('recherche', 2000, async () => { await page.locator('#search').fill('09876'); await page.getByText('1 jeu', { exact: true }).waitFor() })
  await timed('favori visible', 2500, async () => { await page.getByRole('button', { name: 'Aventure 09876, Nintendo (NES)' }).click(); await page.locator('.panel').getByRole('button', { name: 'Favori' }).click(); await page.waitForFunction(() => document.querySelector('.panel [aria-pressed="true"]')) })
  await timed('page Modding', 2500, async () => { await nav('Modding'); await page.locator('.studio').waitFor() })
  await timed('redémarrage', 10_000, async () => { await t.restart(); page = t.page })
})
