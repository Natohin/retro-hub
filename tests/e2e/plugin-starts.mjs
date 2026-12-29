// Démarre et arrête un plugin de nombreuses fois : repère les échecs intermittents et les processus oubliés.
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { run } from './harness.mjs'

await run('demarrages', () => ({}), async (t) => {
  const invoke = (method, ...args) => t.page.evaluate(([m, a]) => window.retrohub.invoke(m, a), [method, args])
  const examples = resolve(import.meta.dirname, '../../documentation/plugins-exemples')
  const ids = ['jeu-au-hasard', 'journal-de-jeu']
  for (const id of ids) assert.equal((await invoke('installPlugin', join(examples, id), false)).ok, true)
  const failures = []
  for (let round = 0; round < 15; round++) {
    const { plugins } = (await invoke('plugins')).value
    for (const id of ids) {
      const started = await invoke('enablePlugin', id, plugins.find((p) => p.id === id).fingerprint)
      if (!started.ok) failures.push(`${round} ${id} ${started.message}`)
    }
    await t.app.evaluate(() => globalThis.gc?.())
    const answer = await invoke('runPluginCommand', 'journal-de-jeu', 'afficher')
    if (!answer.ok) failures.push(`${round} commande ${answer.message}`)
    for (const id of ids) await invoke('disablePlugin', id)
  }
  assert.deepEqual(failures, [])
  assert.equal(await t.app.evaluate(({ webContents }) => webContents.getAllWebContents().length), 1)
  console.log('ok  30 démarrages')
})
