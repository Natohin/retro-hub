// Réglages d'émulateur, profils de jeu, menu avant la partie et menu pendant la partie.
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { put } from '../fixtures.mjs'
import { run } from './harness.mjs'

const CONFIG = '[ports.qt]\nvolume=128\nfullscreen=0\nresampleVideo=0\nhwaccelVideo=0\n\n[gba.input.QT_K]\nkeyA=88\n'
const until = async (work, what) => { for (let i = 0; i < 60; i++) { const value = await work(); if (value) return value; await new Promise((r) => setTimeout(r, 100)) } throw new Error(what) }

await run('reglages', (home) => {
  const folder = join(home, 'emulators', 'mgba')
  mkdirSync(folder, { recursive: true })
  // Un faux mGBA : même nom, mêmes fichiers, mais un simple script qui note ce qu'il a reçu.
  const exe = join(folder, 'mGBA.exe')
  try { linkSync(process.execPath, exe) } catch { copyFileSync(process.execPath, exe) }
  put(join(folder, 'portable.ini'), ''); put(join(folder, 'config.ini'), CONFIG)
  const script = put(join(folder, 'factice.cjs'), 'const fs = require("fs"), d = __dirname; fs.copyFileSync(d + "/config.ini", d + "/recu.ini"); let n = 0; setInterval(() => { fs.writeFileSync(d + "/battement.txt", String(++n)); if (fs.existsSync(d + "/stop")) { fs.unlinkSync(d + "/stop"); process.exit(0) } }, 50); setTimeout(() => process.exit(0), 60000)')
  const game = Buffer.alloc(1024); game.write('AGBTEST', 0xa0); game[0xb2] = 0x96
  put(join(home, 'games', 'Jeu Test.gba'), game); put(join(home, 'games', 'Autre Jeu.gba'), Buffer.concat([game, Buffer.from('x')]))
  put(join(home, 'config', 'retrohub.json'), JSON.stringify({ launch: { ask: true } }))
  return { folder, exe, script }
}, async (t) => {
  const { folder, exe, script } = t.files
  const { page } = t
  const config = () => readFileSync(join(folder, 'config.ini'), 'utf8')
  const received = () => readFileSync(join(folder, 'recu.ini'), 'utf8')
  const call = (method, ...args) => t.page.evaluate(([m, a]) => window.retrohub.invoke(m, a), [method, args])
  const option = (name) => page.locator('.option').filter({ has: page.getByText(name, { exact: true }) })
  const slide = async (where, value) => { const s = where.getByRole('slider'); await s.fill(String(value)); await s.press('Shift'); await page.waitForTimeout(150) }

  await call('scanAll')
  assert.ok((await call('saveEmulator', null, { name: 'mGBA', exePath: exe, args: `"${script}" {rom}`, savesDirs: [], platforms: [{ platformId: 'gba', core: '', isDefault: true }] })).ok)

  await t.step('réglage d’un émulateur, écrit dans son fichier puis annulé', async () => {
    await t.nav('Émulateurs'); await page.getByRole('button', { name: 'Réglages', exact: true }).click()
    await option('Moteur de rendu').getByRole('combobox').selectOption('1')
    await until(() => config().includes('hwaccelVideo=1'), 'réglage non écrit'); await t.shot('emulateur')
    await page.getByRole('tab', { name: 'Contrôles' }).click()
    await option('A').getByRole('button', { name: /^A :/ }).click(); await page.keyboard.press('k')
    await until(() => config().includes('keyA=75'), 'touche non écrite'); await t.shot('touches')
    await page.getByRole('tab', { name: 'Tout le fichier' }).click(); await page.getByLabel('volume', { exact: true }).fill('200'); await page.keyboard.press('Enter')
    await until(() => config().includes('volume=200'), 'ligne brute non écrite'); await t.shot('fichier')
    await t.button('Annuler mes changements').click(); await t.button('Annuler les changements').click()
    await until(() => config() === CONFIG, 'fichier non rendu')
  })
  await t.step('réglages communs, conservés après un redémarrage', async () => {
    await page.getByRole('tab', { name: 'Tous les jeux' }).click()
    await slide(option('Volume de tous les jeux'), 60)
    await until(async () => (await call('snapshot')).value.settings.launch.volume === 60, 'volume commun'); await t.shot('communs')
  })
  await t.step('menu avant la partie : profil, volume, plein écran', async () => {
    await t.nav('Bibliothèque'); await page.locator('.card').getByText('Jeu Test').first().click(); await t.button('Jouer').click()
    const menu = page.getByRole('dialog', { name: 'Lancer Jeu Test' })
    await menu.getByRole('radio', { name: 'Qualité' }).click(); await menu.getByRole('radio', { name: 'Qualité', checked: true }).waitFor()
    await slide(menu.locator('.option').filter({ hasText: 'Volume du jeu' }), 30)
    await menu.getByRole('radio', { name: 'Plein écran' }).click(); await menu.getByRole('radio', { name: 'Plein écran', checked: true }).waitFor(); await t.shot('lancement')
    await menu.getByRole('button', { name: 'Lancer', exact: true }).click(); await t.button('En cours').waitFor()
    await until(() => existsSync(join(folder, 'battement.txt')), 'non démarré')
    for (const line of ['fullscreen=1', 'resampleVideo=1', 'videoScale=4', 'volume=256']) assert.ok(received().includes(`${line}\n`), `${line} absent :\n${received()}`)
    const session = await until(async () => { const { value } = await call('liveSession'); return value?.ready && value }, 'compagnon')
    assert.equal(session.volume, 30); assert.equal(session.profileName, 'Qualité')
  })
  const beats = () => Number(readFileSync(join(folder, 'battement.txt'), 'utf8') || 0)
  await t.step('menu pendant la partie : pause, volume temporaire, réglage en attente', async () => {
    await call('openMenu')
    const menu = await until(() => t.app.windows().find((w) => w.url().includes('overlay')), 'menu absent')
    await menu.getByRole('button', { name: 'Reprendre' }).waitFor()
    await menu.getByRole('button', { name: 'Mettre en pause' }).click(); await menu.getByRole('button', { name: 'Relancer' }).waitFor()
    await page.waitForTimeout(200); const frozen = beats(); await page.waitForTimeout(500); assert.equal(beats(), frozen, 'le jeu continue')
    const volume = menu.locator('.option').filter({ hasText: 'Volume' }).getByRole('slider'); await volume.fill('80'); await volume.press('Shift')
    await menu.getByRole('button', { name: 'Garder 80 % pour ce jeu' }).waitFor()
    assert.equal((await call('gameTuning', (await call('liveSession')).value.gameId)).value.volume.value, 30, 'le volume enregistré a changé')
    await menu.locator('.option').filter({ hasText: 'Finesse de l’image' }).getByRole('combobox').selectOption('2'); await menu.getByText('1 en attente').waitFor()
    if (process.env.RETROHUB_SHOTS) await menu.screenshot({ path: join(process.env.RETROHUB_SHOTS, 'reglages-partie.png') })
    await menu.getByRole('button', { name: 'Reprendre' }).click()
    await until(() => beats() > frozen, 'le jeu reste figé')
    const refused = await menu.evaluate(() => window.retrohub.invoke('removeGame', [1])); assert.equal(refused.code, 'FORBIDDEN')
    await call('openMenu'); await menu.getByRole('button', { name: 'Garder 80 % pour ce jeu' }).click(); await menu.getByRole('button', { name: 'Garder 80 % pour ce jeu' }).waitFor({ state: 'detached' })
    await menu.getByRole('button', { name: 'Tous les réglages' }).click(); await page.getByText('1 réglage(s) en attente').waitFor(); await t.shot('jeu')
  })
  await t.step('fin de partie : réglages habituels rendus, profils gardés', async () => {
    assert.notEqual(config(), CONFIG); writeFileSync(join(folder, 'stop'), '')
    await until(() => config() === CONFIG, `fichier non rendu :\n${config()}`)
    const games = (await call('snapshot')).value.games
    const view = (await call('gameTuning', games.find((g) => g.title === 'Jeu Test').id)).value, other = (await call('gameTuning', games.find((g) => g.title === 'Autre Jeu').id)).value
    assert.deepEqual([view.volume.value, other.volume.value], [80, 60]); assert.equal(view.profiles.find((p) => p.id === view.activeId).name, 'Qualité'); assert.equal(other.profiles.find((p) => p.id === other.activeId).name, 'Mes réglages')
  })
  await t.step('créer, dupliquer, renommer et supprimer un profil', async () => {
    const card = (name) => page.locator('.profiles').getByRole('button', { name: new RegExp(`^${name}`) })
    await t.button('Dupliquer').click(); await page.getByLabel('Nom du profil').fill('Salon'); await t.button('Enregistrer').click(); await card('Salon').waitFor()
    await t.button('Renommer').click(); await page.getByLabel('Nom du profil').fill('Télé'); await t.button('Enregistrer').click(); await card('Télé').waitFor()
    await t.button('Supprimer Télé').click(); await t.button('Supprimer').last().click(); await card('Télé').waitFor({ state: 'detached' })
  })
  await t.step('lancement direct sans menu, puis redémarrage', async () => {
    await call('updateSettings', { launch: { ask: false } }); await t.restart()
    const { launch } = (await call('snapshot')).value.settings; assert.deepEqual([launch.ask, launch.volume], [false, 60])
  })
})
