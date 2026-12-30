// Parcours de la version 3 : ajout de mods, profil, lancement de la copie modifiée, retour à l'original.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { nes, put } from '../fixtures.mjs'
import { run } from './harness.mjs'

await run('modding', (home) => ({
  rom: put(join(home, 'games', 'nes', 'Pixel Quest.nes'), nes()),
  other: put(join(home, 'games', 'nes', 'Robo Garden.nes'), Buffer.concat([nes(), Buffer.from('robo')])),
  // Écrit 2A à la position 20.
  patch: put(join(home, 'ailleurs', 'Couleurs v1.1.ips'), Buffer.from([...Buffer.from('PATCH'), 0, 0, 20, 0, 1, 0x2a, ...Buffer.from('EOF')])),
  pack: [put(join(home, 'ailleurs', 'Textures', 'mur.png'), 'mur HD'), join(home, 'ailleurs', 'Textures')][1],
  target: [put(join(home, 'emulateur', 'textures', 'mur.png'), 'mur original'), join(home, 'emulateur', 'textures')][1],
  received: join(home, 'ailleurs', 'recu'),
  script: put(join(home, 'ailleurs', 'factice.cjs'), 'require("fs").writeFileSync(__dirname + "/recu", process.argv[2])')
}), async (t) => {
  const { home, step, shot, nav, button, answer, files } = t
  const { page } = t
  const dialog = page.getByRole('dialog')
  const original = readFileSync(files.rom)
  const wall = () => readFileSync(join(files.target, 'mur.png'), 'utf8')
  const play = async () => {
    await nav('Accueil'); await page.getByRole('button', { name: 'Pixel Quest, Nintendo (NES)' }).first().click()
    const count = Number(/(\d+) partie/.exec(await page.locator('.panel').innerText())?.[1] ?? 0)
    await button('Jouer').click(); await page.locator('.panel').getByText(`${count + 1} partie(s)`).waitFor(); await button('Jouer').waitFor()
    return readFileSync(files.received, 'utf8')
  }

  await step('préparation', async () => {
    await nav('Modding'); await page.getByText('Ajoutez d’abord des jeux').waitFor()
    await nav('Accueil'); await button('Scanner mes dossiers').click(); await page.getByRole('button', { name: 'Pixel Quest, Nintendo (NES)' }).first().waitFor()
    await nav('Émulateurs'); await answer(process.execPath); await button('Ajouter un émulateur').click()
    await dialog.getByLabel('Arguments de lancement').fill(`"${files.script}" {rom}`)
    await dialog.getByRole('button', { name: 'Nintendo (NES)' }).click(); await dialog.getByRole('button', { name: 'Enregistrer' }).click(); await dialog.waitFor({ state: 'detached' })
    assert.equal(await play(), files.rom)
  })
  await step('ajout d’un patch et d’un pack de fichiers', async () => {
    await nav('Modding'); await page.locator('.studio-games').getByRole('button', { name: /Pixel Quest/ }).click()
    await answer(files.patch); await button('Ajouter un mod').click()
    assert.equal(await dialog.getByLabel('Version du mod').inputValue(), '1.1')
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click(); await dialog.waitFor({ state: 'detached' })
    await answer(files.pack); await button('Ajouter un dossier').click()
    assert.equal(await dialog.getByRole('button', { name: 'Ajouter', exact: true }).isDisabled(), true)
    await answer(files.target); await dialog.getByRole('button', { name: 'Parcourir' }).click(); await shot('ajout')
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click(); await dialog.waitFor({ state: 'detached' })
    await page.getByLabel('Activer Textures 1.0').waitFor()
    assert.equal(await page.getByLabel('Activer Textures 1.0').isChecked(), true)
    assert.equal(wall(), 'mur original')
  })
  await step('vérification puis application', async () => {
    await button('Vérifier la compatibilité').click(); await page.getByText('Le format IPS ne permet pas').waitFor()
    await button('Appliquer ce profil').click(); await page.getByText('Profil Mes mods appliqué.').waitFor(); await shot('studio')
    assert.equal(wall(), 'mur HD')
    const received = await play()
    assert.equal(received.startsWith(join(home, 'mods', 'builds')), true)
    assert.equal(readFileSync(received)[20], 0x2a)
    assert.deepEqual(readFileSync(files.rom), original)
  })
  await step('un nouveau scan ignore la copie modifiée', async () => {
    await answer(home)
    const added = await page.evaluate(() => window.retrohub.invoke('addFolder', []))
    assert.equal(added.ok, true)
    const { value } = await page.evaluate(() => window.retrohub.invoke('snapshot', []))
    assert.deepEqual(value.games.map((g) => g.title).sort(), ['Pixel Quest', 'Robo Garden'])
  })
  await step('désactivation d’un mod', async () => {
    await nav('Modding'); await page.getByLabel('Activer Textures 1.0').click()
    await page.getByText('appliquez-le à nouveau').waitFor(); await button('Appliquer ce profil').click()
    await button('Déjà appliqué').waitFor(); assert.equal(wall(), 'mur original')
  })
  await step('identification, historique et retour à l’original', async () => {
    await button('Identifier le jeu').click(); await page.getByText('CRC32').waitFor()
    await button('Revenir à l’original').click(); await page.getByText('Aucun mod ajouté par RETRO HUB n’est appliqué.').waitFor()
    await page.getByText('Retour à l’original').first().waitFor()
    assert.equal(await play(), files.rom)
    await nav('Modding'); await button('Supprimer Textures').click(); await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click()
    await page.getByLabel('Activer Textures 1.0').waitFor({ state: 'detached' })
    assert.equal(existsSync(join(files.pack, 'mur.png')), true)
    assert.deepEqual(readdirSync(files.target), ['mur.png'])
  })
  await step('fenêtre étroite', async () => {
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 700)); await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await shot('etroit')
  })
  await step('mods et codes déjà présents dans l’émulateur', async () => {
    const id = '0100C0000CEEA000', eden = join(home, 'emulators', 'eden'), ini = put(join(eden, 'user', 'config', 'qt-config.ini'), '[DisabledAddOns]\nsize=0\n')
    put(join(eden, 'eden.exe'), 'x'); put(join(eden, 'user', 'load', id, 'Image HD', 'romfs', 'a.bin'), 'x'); put(join(eden, 'user', 'load', id, 'cheats', '0123456789ABCDEF.txt'), '[Vies]\n04000000 00000000 00000000')
    const call = (method, ...args) => page.evaluate(([m, a]) => window.retrohub.invoke(m, a), [method, args])
    await call('importPaths', [put(join(home, 'ailleurs', `Montre [${id}].nsp`), Buffer.concat([Buffer.from('PFS0'), Buffer.alloc(4096)]))])
    assert.ok((await call('saveEmulator', null, { name: 'Eden', exePath: join(eden, 'eden.exe'), args: '{rom}', savesDirs: [], platforms: [{ platformId: 'switch', core: '', isDefault: true }] })).ok)
    await nav('Modding'); await page.locator('.studio-games').getByRole('button', { name: /Montre/ }).click()
    const hd = page.getByRole('switch', { name: 'Activer Image HD' }); assert.equal(await hd.isChecked(), true)
    await hd.click(); await page.getByText('Image HD : désactivé').waitFor(); assert.match(readFileSync(ini, 'utf8'), /1\\disabled\\1\\d=Image HD/); assert.equal(await hd.isChecked(), false)
    await button('Ranger et activer').click(); await page.getByRole('switch', { name: 'Activer Codes de triche' }).waitFor(); await shot('emulateur')
    // Les mêmes interrupteurs dans le menu avant la partie.
    await call('updateSettings', { launch: { ask: true } }); await nav('Bibliothèque'); await page.getByRole('button', { name: /^Montre/ }).first().click(); await button('Jouer').click()
    const menu = page.getByRole('dialog', { name: /^Lancer Montre/ }); await menu.getByText('1 actif(s) sur 2').waitFor()
    await menu.getByRole('switch', { name: 'Activer Image HD' }).click(); await menu.getByText('2 actif(s) sur 2').waitFor(); assert.doesNotMatch(readFileSync(ini, 'utf8'), /Image HD/); await shot('menu')
    await menu.getByRole('button', { name: 'Fermer' }).click(); await call('updateSettings', { launch: { ask: false } })
  })
})
