// Jeux et émulateurs déposés pendant que l'application est ouverte, ou fermée.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gameboy, n3ds, nes, put } from '../fixtures.mjs'
import { run } from './harness.mjs'

await run('auto', (home) => {
  put(join(home, 'config', 'retrohub.json'), JSON.stringify({ autoAdd: true, autoCovers: false }))
  put(join(home, 'games', 'Deja La.nes'), nes())
  // Un « disque » d'essai : un jeu compressé et un émulateur, loin des dossiers surveillés.
  process.env.RETROHUB_DISKS = join(home, 'pc')
  put(join(home, 'pc', 'Vrac', 'source', 'Compresse (Europe).3ds'), n3ds())
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-a', '-cf', join(home, 'pc', 'Vrac', 'telechargement.zip'), '-C', join(home, 'pc', 'Vrac', 'source'), 'Compresse (Europe).3ds'])
  renameSync(join(home, 'pc', 'Vrac', 'source'), join(home, 'source'))
  mkdirSync(join(home, 'pc', 'Outils'), { recursive: true }); copyFileSync(process.execPath, join(home, 'pc', 'Outils', 'lime3ds.exe'))
  return {}
}, async (t) => {
  const { home, step, nav, button, answer } = t
  const card = (name) => t.page.locator('.card').getByText(name).first()
  await step('un jeu présent au démarrage est ajouté sans rien demander', () => card('Deja La').waitFor())
  await step('un jeu compressé et un émulateur trouvés n’importe où sur le disque', async () => {
    await card('Compresse').click(); await t.page.getByText('Jeu compressé : il sera préparé').waitFor(); await t.shot('compresse')
    await nav('Émulateurs'); await button('Supprimer Lime3DS').waitFor(); await nav('Accueil')
  })
  await step('il est décompressé tout seul en appuyant sur Jouer', async () => {
    await button('Jouer').click()
    for (let i = 0; i < 40 && !existsSync(join(home, 'games', '3DS', 'Compresse (Europe).3ds')); i++) await t.page.waitForTimeout(250)
    assert.ok(existsSync(join(home, 'games', '3DS', 'Compresse (Europe).3ds'))); assert.ok(existsSync(join(home, 'pc', 'Vrac', 'telechargement.zip')))
    await t.page.getByText('Jeu compressé : il sera préparé').waitFor({ state: 'detached' })
    await t.page.waitForTimeout(2500); assert.equal(await t.page.locator('.card').filter({ hasText: 'Compresse' }).count() > 0, true)
  })
  await step('un jeu copié application ouverte apparaît', async () => { writeFileSync(join(home, 'games', 'Tout Neuf.gb'), gameboy(0)); await card('Tout Neuf').waitFor({ timeout: 10_000 }) })
  await step('un émulateur connu déposé est ajouté avec sa console', async () => {
    mkdirSync(join(home, 'emulators', 'mGBA 1.0'), { recursive: true }); copyFileSync(process.execPath, join(home, 'emulators', 'mGBA 1.0', 'mGBA.exe'))
    await nav('Émulateurs'); await t.page.getByText('Game Boy Advance, Game Boy').or(t.page.getByText('Game Boy, Game Boy Advance')).first().waitFor({ timeout: 10_000 })
    await t.shot('emulateur')
  })
  await step('supprimé, il ne revient pas au redémarrage', async () => {
    await button('Supprimer mGBA').click(); await t.page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click()
    await button('Supprimer mGBA').waitFor({ state: 'detached' })
    await t.restart(); await t.nav('Émulateurs'); await t.page.waitForTimeout(1500)
    assert.equal(await t.button('Supprimer mGBA').count(), 0)
  })
  await step('un autre dossier peut être surveillé', async () => {
    const other = join(home, 'ailleurs'); mkdirSync(other)
    await answer(other); await t.button('Surveiller un dossier').click(); await t.page.getByText('Dossier surveillé.').waitFor()
    copyFileSync(process.execPath, join(other, 'snes9x-x64.exe')); await t.button('Supprimer Snes9x').waitFor({ timeout: 10_000 })
  })
})
