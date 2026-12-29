// Parcours de la bibliothèque, des émulateurs et du lancement.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gameboy, iso, megadrive, nes, put, wii } from '../fixtures.mjs'
import { png, run } from './harness.mjs'

await run('biblio', (home) => {
  const games = join(home, 'games')
  put(join(games, 'nes', 'Pixel Quest (USA).nes'), nes()); put(join(games, 'nes', 'covers', 'Pixel Quest (USA).png'), png(120, 80, 220))
  put(join(games, 'nes', 'Robo Garden (Europe).nes'), nes()); put(join(games, 'snes', 'Star Courier (Europe).sfc'), 'x')
  put(join(games, 'snes', 'Castle of Echoes, The (France).sfc'), 'x'); put(join(games, 'gb', 'Tiny Tower (Japan).gb'), gameboy(0))
  put(join(games, 'gbc', 'Color Drift.gbc'), gameboy(0xc0)); put(join(games, 'gba', 'Sky Runner (USA).gba'), 'x')
  put(join(games, 'megadrive', 'Turbo Lynx.bin'), megadrive()); put(join(games, 'wii', 'Party Island.iso'), wii())
  put(join(games, 'ps1', 'Neon Racer.iso'), iso({ cnf: 'BOOT = A' })); put(join(games, 'n64', 'Bubble Canyon 64.z64'), 'x')
  put(join(games, 'dreamcast', 'Wave Theory.gdi'), '1\n'); put(join(games, 'arcade', 'blaster.zip'), 'x'); put(join(games, 'divers', 'Mystère.iso'), Buffer.alloc(50_000))
  const extra = put(join(home, 'ailleurs', 'Homebrew.nds'), 'x')
  const cover = put(join(home, 'ailleurs', 'jaquette.png'), png(220, 120, 60))
  const script = put(join(home, 'ailleurs', 'factice.cjs'), 'require("fs").writeFileSync(__dirname + "/recu.txt", process.argv[2]); setTimeout(() => {}, 2500)')
  return { games, extra, cover, script }
}, async (t) => {
  const { home, step, shot, nav, button, answer, files: { games, extra, cover, script } } = t
  let page = t.page
  await step('bibliothèque vide', async () => { await page.getByText('attend ses premiers jeux').waitFor(); await shot('01-vide') })
  await step('scan du dossier des jeux', async () => {
    await button('Scanner mes dossiers').click()
    await page.getByText('14 jeu(x) ajouté(s).', { exact: true }).waitFor()
    assert.equal(await page.locator('.shelf').first().locator('.card').count(), 14)
  })
  await step('jaquette détectée à côté du jeu', async () => {
    await page.waitForFunction(() => { const i = document.querySelector('.cover-image'); return i?.complete && i.naturalWidth === 200 })
  })
  await step('annuler un sélecteur ne change rien', async () => {
    await answer(null)
    await button('Ajouter des jeux').click(); await button('Ajouter des fichiers…').click()
    await page.waitForTimeout(200)
    assert.equal(await page.locator('.shelf').first().locator('.card').count(), 14)
  })
  await step('ajout manuel d’un fichier', async () => {
    await answer(extra)
    await button('Ajouter des jeux').click(); await button('Ajouter des fichiers…').click()
    await page.locator('.card').getByText('Homebrew').first().waitFor()
  })
  await step('sans émulateur, le jeu ne prétend pas être jouable', async () => {
    await page.getByRole('button', { name: 'Pixel Quest, Nintendo (NES)' }).first().click()
    await button('Configurer un émulateur').click()
    await page.getByText('ne contient aucun émulateur').waitFor()
  })
  await step('ajout et test d’un émulateur', async () => {
    await answer(process.execPath)
    await button('Ajouter un émulateur').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nom', { exact: true }).fill('Émulateur factice')
    await dialog.getByLabel('Arguments de lancement').fill(`"${script}" {rom}`)
    await dialog.getByRole('button', { name: 'Nintendo (NES)' }).click()
    await dialog.getByRole('button', { name: 'Tester la configuration' }).click()
    await dialog.getByText('Signature reconnue').waitFor()
    assert.equal(await dialog.locator('.checks .bad').count(), 0)
    await shot('02-emulateur')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await dialog.waitFor({ state: 'detached' })
    await page.getByLabel('Émulateur par défaut pour Nintendo (NES)').waitFor()
    await shot('03-emulateurs')
  })
  await step('lancement réel, avec le bon fichier, et temps de jeu', async () => {
    await nav('Accueil'); await button('Jouer').click()
    await page.locator('.panel').getByText('En cours').waitFor()
    await page.locator('.panel').getByText('1 partie(s)').waitFor()
    await button('Jouer').waitFor()
    assert.equal(readFileSync(join(home, 'ailleurs', 'recu.txt'), 'utf8'), join(games, 'nes', 'Pixel Quest (USA).nes'))
  })
  await step('édition, jaquette et favori', async () => {
    await button('Favori').click()
    await button('Paramètres du jeu').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Titre').fill('Pixel Quest Deluxe'); await dialog.getByLabel('Année').fill('1989'); await dialog.getByLabel('Genre').fill('Aventure'); await dialog.getByLabel('Éditeur').fill('Studio Lune')
    await dialog.getByLabel('Description').fill('Un aventurier de huit bits part réveiller la montagne endormie.')
    await answer(cover)
    await dialog.getByRole('button', { name: 'Choisir une jaquette' }).click()
    await page.waitForFunction(() => document.querySelector('dialog .cover-image')?.src.endsWith('v=1'))
    await shot('04-edition')
    await dialog.getByLabel('Arguments propres').fill('--sans-jeu')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await page.locator('.toast.error').getByText('doivent contenir {rom}').waitFor()
    await dialog.getByLabel('Arguments propres').fill('')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await page.getByRole('heading', { name: 'Pixel Quest Deluxe' }).waitFor()
    assert.ok(existsSync(join(games, 'nes', 'covers', 'Pixel Quest (USA).png')), 'la jaquette d’origine doit rester')
  })
  await step('accueil avec jeu sélectionné', async () => { await nav('Accueil'); await page.getByRole('heading', { name: 'Continuer à jouer' }).waitFor(); await shot('05-accueil-panneau'); await page.keyboard.press('Escape'); await page.locator('.panel').waitFor({ state: 'detached' }); await shot('06-accueil') })
  await step('recherche et filtres', async () => {
    await page.keyboard.press('Control+k'); await page.keyboard.type('deluxe lune')
    await page.getByText('1 jeu', { exact: true }).waitFor()
    await page.getByLabel('Recherche globale').fill('introuvable-xyz'); await page.getByText('Aucun jeu ne correspond').waitFor()
    await button('Tout afficher').click(); await page.getByText('15 jeux').waitFor()
    await button('Filtres').click(); await page.locator('.popover').getByLabel('Console').selectOption('snes'); await page.getByText('2 jeux').waitFor(); await shot('07-filtres')
    await page.keyboard.press('Escape')
  })
  await step('consoles, favoris, récents', async () => {
    await nav('Consoles'); await page.getByText('1 jeu(x) sans console reconnue').waitFor(); await shot('08-consoles')
    await nav('Favoris'); await page.getByText('1 jeu', { exact: true }).waitFor()
    await nav('Récents'); await page.getByText('1 jeu', { exact: true }).waitFor()
    await nav('Modding'); await page.getByText('Choisissez un jeu à modifier').waitFor(); await nav('Paramètres'); await shot('09-parametres')
  })
  await step('retirer un jeu ne supprime pas son fichier', async () => {
    await nav('Bibliothèque')
    await page.getByRole('button', { name: 'Homebrew, Nintendo DS' }).click(); await button('Paramètres du jeu').click()
    await button('Retirer de la bibliothèque').click(); await button('Retirer').click()
    await page.getByText('14 jeux').waitFor()
    assert.ok(existsSync(extra))
  })
  await step('isolation de l’interface', async () => {
    assert.equal(await page.evaluate(() => typeof window.require + typeof window.process), 'undefinedundefined')
  })
  for (const [w, h] of [[820, 560], [1920, 1080]]) await step(`fenêtre ${w}×${h} sans débordement`, async () => {
    await t.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(...s), [w, h])
    await nav('Accueil'); await page.waitForTimeout(250); await shot(`10-${w}`)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.page').scrollWidth <= document.querySelector('.page').clientWidth))
  })
  await step('tout est conservé après redémarrage', async () => {
    await t.restart(); page = t.page
    await page.getByRole('button', { name: 'Pixel Quest Deluxe, Nintendo (NES)' }).first().waitFor()
  })
})
