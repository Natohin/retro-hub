// Profil personnalisé, carte envoyée puis ajoutée comme ami.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nes, put } from '../fixtures.mjs'
import { png, run } from './harness.mjs'

await run('profil', (home) => {
  for (const name of ['Pixel Quest', 'Robo Garden']) put(join(home, 'games', `${name}.nes`), Buffer.concat([nes(), Buffer.from(name)]))
  put(join(home, 'games', 'Pixel Quest.png'), png(200, 80, 40))
  return { image: put(join(home, 'ailleurs', 'photo.png'), png(40, 160, 200)), script: put(join(home, 'ailleurs', 'factice.cjs'), 'setTimeout(() => {}, 1200)'), card: join(home, 'ailleurs', 'lea.rhcarte') }
}, async (t) => {
  const { home, step, files: { image, script, card } } = t
  const dialog = () => t.page.getByRole('dialog')
  const pictures = () => readdirSync(join(home, 'config', 'profils')).length
  await step('profil vide puis partie jouée', async () => {
    await t.button('Scanner mes dossiers').click(); await t.page.locator('.card').first().waitFor()
    await t.nav('Profil'); await t.page.getByText('Aucune partie pour l’instant').waitFor()
    await t.nav('Émulateurs'); await t.answer(process.execPath); await t.button('Ajouter un émulateur').click()
    await dialog().getByLabel('Arguments de lancement').fill(`"${script}" {rom}`); await dialog().getByRole('button', { name: 'Nintendo (NES)' }).click(); await dialog().getByRole('button', { name: 'Enregistrer' }).click(); await dialog().waitFor({ state: 'detached' })
    await t.nav('Accueil'); await t.page.locator('.card-main').first().click(); await t.button('Jouer').click(); await t.nav('Profil')
    await t.page.getByText('En jeu : Pixel Quest').or(t.page.getByText('En jeu : Robo Garden')).waitFor(); await t.page.getByText('Dernière partie :').waitFor()
  })
  await step('nom, présentation, photo, bannière et vitrine', async () => {
    await t.button('Modifier mon profil').click(); await dialog().getByLabel('Nom').fill('Léa'); await dialog().getByLabel('Présentation').fill('Fan de RPG')
    await t.answer(image); await t.button('Choisir une photo').click(); await t.button('Enlever la photo').waitFor()
    await t.button('Choisir une bannière').click(); await t.button('Enlever la bannière').waitFor()
    await dialog().getByRole('button', { name: 'Pixel Quest' }).click(); await t.shot('editeur')
    await dialog().getByRole('button', { name: 'Enregistrer' }).click(); await dialog().waitFor({ state: 'detached' })
    await t.page.getByRole('heading', { name: 'Léa' }).waitFor(); await t.page.getByText('Fan de RPG').waitFor(); await t.page.getByRole('heading', { name: 'Vitrine' }).waitFor()
    assert.equal(await t.page.locator('.profile-head img.avatar').evaluate((i) => i.decode().then(() => i.naturalWidth)), 256)
    assert.equal(pictures(), 2)
  })
  await step('carte enregistrée, sans chemin de fichier', async () => {
    await t.app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }) }, card)
    await t.button('Enregistrer ma carte').click(); await t.page.getByText('Carte enregistrée').waitFor()
    const text = readFileSync(card, 'utf8'); assert.ok(existsSync(card) && !text.includes('games\\\\') && !text.includes('rh-cover'))
    assert.ok(JSON.parse(text).games.find((g) => g.title === 'Pixel Quest').cover.startsWith('data:image/jpeg'))
    await t.answer(card); await t.button('Ajouter un ami').click(); await t.page.getByText('C’est votre propre carte').waitFor()
  })
  await step('un autre profil l’ajoute comme ami', async () => {
    await t.page.evaluate(async () => { const r = await window.retrohub.invoke('createProfile', ['Max', '#17699b']); await window.retrohub.invoke('switchProfile', [r.value]) })
    await t.page.getByRole('heading', { name: 'Max' }).waitFor(); await t.answer(card); await t.button('Ajouter un ami').click()
    await t.page.getByRole('heading', { name: 'Jeux de Léa' }).waitFor(); await t.page.getByText('Vous : 0 min').first().waitFor(); await t.shot('ami')
    assert.equal(await t.page.locator('.profile-head img.avatar').evaluate((i) => i.decode().then(() => i.naturalWidth)), 256)
  })
  await step('mauvais fichier refusé, ancienne carte refusée', async () => {
    const old = join(home, 'vieille.rhcarte'); writeFileSync(old, JSON.stringify({ ...JSON.parse(readFileSync(card, 'utf8')), issuedAt: 5 }))
    await t.answer(old); await t.button('Ajouter un ami').click(); await t.page.getByText('plus récente de Léa').waitFor()
    await t.answer(image); await t.button('Ajouter un ami').click(); await t.page.getByText('n’est pas une carte').waitFor()
  })
  await step('conservé après redémarrage, puis retiré', async () => {
    await t.restart(); await t.nav('Profil'); await t.page.locator('.friends').getByRole('button', { name: /Léa/ }).click()
    await t.button('Retirer cet ami').click(); await dialog().getByRole('button', { name: 'Retirer' }).click(); await t.page.getByText('Demandez à un ami').waitFor()
    await t.page.evaluate(() => window.retrohub.invoke('deleteProfile', [1])); assert.equal(pictures(), 0)
  })
})
