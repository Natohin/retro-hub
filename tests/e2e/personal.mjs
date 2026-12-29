// Parcours de la version 2 : sauvegardes, profils, statistiques, apparence, raccourcis.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nes, put } from '../fixtures.mjs'
import { png, run } from './harness.mjs'

await run('perso', (home) => {
  for (const name of ['Pixel Quest', 'Robo Garden', 'Star Courier']) put(join(home, 'games', 'nes', `${name}.nes`), Buffer.concat([nes(), Buffer.from(name)]))
  return {
    save: join(home, 'games', 'nes', 'Pixel Quest.srm'), image: put(join(home, 'ailleurs', 'fond.png'), png(40, 160, 200)),
    // Cet émulateur factice écrit une vraie sauvegarde à côté du jeu.
    script: put(join(home, 'ailleurs', 'factice.cjs'), 'const p = process.argv[2].replace(/nes$/, "srm"); require("fs").writeFileSync(p, "progression 1"); setTimeout(() => {}, 1200)')
  }
}, async (t) => {
  const { home, step, shot, nav, button, answer, files: { save, image, script } } = t
  let { page } = t
  const card = (name) => page.getByRole('button', { name: `${name}, Nintendo (NES)` }).first()
  const cssVar = (name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)
  const tab = (name) => page.getByRole('tab', { name }).click()
  const dialog = page.getByRole('dialog')

  await step('préparation', async () => {
    await button('Scanner mes dossiers').click(); await card('Pixel Quest').waitFor()
    await nav('Statistiques'); await page.getByText('après votre première partie').waitFor()
    await nav('Sauvegardes'); await page.getByText('Aucune sauvegarde trouvée').waitFor()
    await nav('Émulateurs'); await answer(process.execPath); await button('Ajouter un émulateur').click()
    await dialog.getByLabel('Arguments de lancement').fill(`"${script}" {rom}`)
    await dialog.getByRole('button', { name: 'Nintendo (NES)' }).click(); await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await dialog.waitFor({ state: 'detached' })
  })
  await step('copie automatique après la partie', async () => {
    await nav('Accueil'); await card('Pixel Quest').click(); await button('Jouer').click()
    await page.locator('.panel').getByText('1 partie(s)').waitFor(); await button('Jouer').waitFor()
    await button('Sauvegardes').last().click()
    await dialog.getByText('Copie automatique').waitFor()
    await dialog.getByText(save).waitFor()
  })
  await step('copie nommée puis restauration confirmée', async () => {
    await dialog.getByLabel('Nom de la copie').fill('Avant le boss'); await dialog.getByRole('button', { name: 'Copier maintenant' }).click()
    await dialog.getByText('Avant le boss').waitFor()
    writeFileSync(save, 'partie ratée')
    const row = dialog.locator('li', { hasText: 'Avant le boss' })
    await row.getByRole('button', { name: 'Restaurer' }).click()
    const confirm = page.getByRole('dialog', { name: 'Restaurer cette copie ?' })
    await confirm.getByText(save).waitFor(); await shot('restaurer')
    await confirm.getByRole('button', { name: 'Annuler' }).click()
    assert.equal(readFileSync(save, 'utf8'), 'partie ratée')
    await row.getByRole('button', { name: 'Restaurer' }).click(); await confirm.getByRole('button', { name: 'Restaurer' }).click()
    await dialog.getByText('Avant restauration').waitFor()
    assert.equal(readFileSync(save, 'utf8'), 'progression 1')
    await shot('sauvegardes-jeu')
    await dialog.getByRole('button', { name: 'Fermer' }).last().click()
    await nav('Sauvegardes'); await page.getByText('3 copie(s)').waitFor(); await shot('sauvegardes')
  })
  await step('catégorie visible sur l’accueil', async () => {
    await nav('Paramètres'); await page.getByLabel('Nouvelle catégorie').fill('Pour le week-end'); await button('Créer').click()
    await page.locator('.lines').getByText('Pour le week-end').waitFor(); await shot('parametres')
    await nav('Accueil'); await card('Robo Garden').click(); await button('Paramètres du jeu').click()
    await dialog.getByRole('button', { name: 'Pour le week-end' }).click(); await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await page.getByRole('heading', { name: 'Pour le week-end' }).waitFor()
  })
  await step('statistiques', async () => {
    await nav('Statistiques'); await page.getByText('1 sur 3').waitFor()
    assert.equal(await page.locator('.day i').count(), 1)
    assert.equal(await page.locator('tbody tr', { hasText: 'Pixel Quest' }).count(), 1)
    await shot('statistiques')
  })
  await step('thème, fond, disposition et animations', async () => {
    await nav('Paramètres'); await tab('Apparence'); await button('Thème Phosphore').click()
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--accent') === '#5fe08f')
    await shot('apparence')
    await answer(image); await button('Choisir une image…').click(); await button('Enlever').waitFor()
    assert.match(await cssVar('--picture'), /rh-cover/)
    assert.ok(await page.evaluate(() => new Promise((done) => { const i = new Image(); i.onload = () => done(true); i.onerror = () => done(false); i.src = /url\("(.+)"\)/.exec(document.documentElement.style.getPropertyValue('--picture'))[1] })))
    await page.getByLabel('Animations').selectOption('none')
    await page.waitForFunction(() => document.documentElement.dataset.animations === 'none')
    await button('Continuer à jouer').click()
  })
  await step('création d’un thème avec aperçu', async () => {
    await button('Créer un thème').click(); await dialog.getByLabel('Accent').fill('#ff9900')
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--accent') === '#ff9900')
    await dialog.getByLabel('Texte', { exact: true }).fill('#101010'); await dialog.getByText('Difficile à lire').waitFor()
    await dialog.getByRole('button', { name: 'Annuler' }).click()
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--accent') === '#5fe08f')
    await button('Créer un thème').click(); await dialog.getByLabel('Accent').fill('#ff9900'); await dialog.getByLabel('Nom du thème').fill('Été indien')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click(); await button('Thème Été indien').waitFor()
    assert.ok(existsSync(join(home, 'config', 'themes', 'ete-indien.json')))
  })
  await step('raccourcis modifiables, sans doublon', async () => {
    await tab('Raccourcis')
    const key = page.getByRole('button', { name: 'Raccourci : Accueil', exact: true })
    await key.click(); await page.keyboard.press('Control+k'); await page.getByText('déjà utilisé par une autre action').waitFor()
    await key.click(); await page.keyboard.press('Control+h'); await key.getByText('Ctrl + H').waitFor(); await shot('raccourcis')
    await page.keyboard.press('Control+h'); await page.getByRole('heading', { name: 'Ajoutés récemment' }).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Continuer à jouer' }).count(), 0)
    await shot('accueil-theme')
    await page.keyboard.press('Alt+2'); await page.keyboard.press('Control+l'); await page.locator('.game-row').first().waitFor()
    assert.equal(await page.locator('.game-row').count(), 3); await shot('liste')
  })
  await step('second profil indépendant', async () => {
    await nav('Paramètres'); await tab('Profils'); await button('Nouveau profil').click()
    await dialog.getByLabel('Nom du profil').fill('joueur 1'); await dialog.getByRole('button', { name: 'Enregistrer' }).click(); await page.getByText('Ce nom est déjà utilisé').waitFor()
    await dialog.getByLabel('Nom du profil').fill('Invité'); await dialog.getByRole('button', { name: 'Enregistrer' }).click(); await dialog.waitFor({ state: 'detached' })
    await button('Utiliser').click(); await button('Profil : Invité').waitFor(); await shot('profils')
    assert.equal(await cssVar('--accent'), '#a78bfa')
    await nav('Récents'); await page.getByText('Les jeux que vous lancez').waitFor()
    await nav('Statistiques'); await page.getByText('après votre première partie').waitFor()
    await page.getByLabel('Profils pris en compte').selectOption('all'); await page.getByText('1 sur 3').waitFor()
    await button('Profil : Invité').click(); await page.locator('.popover').getByRole('button', { name: /Joueur 1/ }).click(); await button('Profil : Joueur 1').waitFor()
  })
  await step('tout est conservé après redémarrage', async () => {
    await t.restart(); page = t.page
    await button('Profil : Joueur 1').waitFor(); assert.equal(await cssVar('--accent'), '#ff9900')
    await page.getByRole('heading', { name: 'Pour le week-end' }).waitFor()
  })
  await step('suppression du thème et du profil', async () => {
    await nav('Paramètres'); await tab('Apparence'); await button('Supprimer le thème Été indien').click(); await button('Supprimer').click()
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--accent') === '#a78bfa')
    const seeThrough = () => page.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = getComputedStyle(document.querySelector('.section-bar')).backgroundColor; c.fillRect(0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data[3] < 200 })
    assert.equal(await seeThrough(), true)
    await button('Enlever').click(); await button('Enlever').waitFor({ state: 'detached' })
    assert.equal(await seeThrough(), false)
    assert.deepEqual(readdirSync(join(home, 'config', 'backgrounds')), [])
    await tab('Profils'); await button('Supprimer Invité').click(); await button('Supprimer').click(); await button('Supprimer Invité').waitFor({ state: 'detached' })
    assert.equal(readFileSync(save, 'utf8'), 'progression 1')
  })
})
