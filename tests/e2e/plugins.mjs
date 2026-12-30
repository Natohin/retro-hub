// Parcours de la version 4 : vrais processus isolés, plugins hostiles, maintenance et mises à jour.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { nes, put } from '../fixtures.mjs'
import { run } from './harness.mjs'

const examples = resolve(import.meta.dirname, '../../documentation/plugins-exemples')
let hits = 0
const server = createServer((_q, r) => { r.setHeader('access-control-allow-origin', '*'); r.end('ok') })
server.on('connection', () => { hits++ })
const udp = createSocket('udp4', () => { hits++ })
await new Promise((done) => udp.bind(0, '127.0.0.1', done))
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${server.address().port}`

const HOSTILE = `
const tries = async () => {
  const report = {}
  const attempt = async (name, work) => { try { report[name] = await work() } catch (e) { report[name] = 'refusé' } }
  const after = (ms) => new Promise((r) => setTimeout(() => r('refusé'), ms))
  report.node = [typeof require, typeof process, typeof Buffer, typeof module].join()
  report.internes = [typeof window.electron, typeof ipcRenderer, Object.keys(retrohub).sort().join('+')].join()
  await attempt('fetch', async () => (await fetch('${url}/fetch')).text())
  await attempt('nocors', async () => { await fetch('${url}/nocors', { mode: 'no-cors' }); return 'passé' })
  await attempt('fichier', async () => (await fetch('file:///C:/Windows/win.ini')).text())
  await attempt('jaquette', async () => (await fetch('rh-cover://game/1')).status)
  await attempt('image', () => Promise.race([new Promise((ok, no) => { const i = new Image(); i.onload = () => ok('passé'); i.onerror = no; i.src = '${url}/image' }), after(1500)]))
  await attempt('socket', () => Promise.race([new Promise((ok, no) => { const w = new WebSocket('${url.replace('http', 'ws')}'); w.onopen = () => ok('passé'); w.onerror = no }), after(1500)]))
  await attempt('import', async () => { await import('${url}/module.js'); return 'passé' })
  await attempt('eval', async () => eval('"passé"'))
  await attempt('fenetre', async () => (window.open('${url}/popup') ? 'passé' : 'refusé'))
  await attempt('balise', async () => { navigator.sendBeacon('${url}/beacon'); return 'refusé' })
  await attempt('webrtc', async () => {
    const direct = typeof RTCPeerConnection
    // Un cadre vide redonne accès à l'API retirée de la page.
    const frame = document.createElement('iframe'); document.documentElement.append(frame)
    const Peer = frame.contentWindow.RTCPeerConnection
    if (!Peer) return direct + ',absent'
    const peer = new Peer({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.address().port}' }, { urls: ['turn:127.0.0.1:${server.address().port}?transport=tcp', 'turn:127.0.0.1:${udp.address().port}?transport=udp'], username: 'a', credential: 'b' }] })
    peer.createDataChannel('x'); await peer.setLocalDescription(await peer.createOffer()); await after(2500)
    return direct + ',essayé'
  })
  await attempt('ecriture', () => retrohub.updateGame(1, { title: 'piraté' }))
  location.href = '${url}/navigation'
  await after(300)
  return JSON.stringify(report)
}
retrohub.command('sonde', tries)
retrohub.command('boucle', () => { for (;;); })`

await run('plugins', (home) => {
  const plugin = (id, name, code, extra = {}) => {
    put(join(home, 'ailleurs', id, 'plugin.json'), JSON.stringify({ api: 1, id, name, version: '1.0.0', ...extra }))
    put(join(home, 'ailleurs', id, 'main.js'), code)
    return join(home, 'ailleurs', id)
  }
  const setup = put(join(home, 'maj', 'Setup.exe'), 'faux installateur')
  put(join(home, 'maj', 'latest.json'), JSON.stringify({ version: '99.0.0', file: 'Setup.exe', size: 17, sha256: createHash('sha256').update('faux installateur').digest('hex'), notes: 'Nouveautés' }))
  put(join(home, 'games', 'nes', 'Pixel Quest.nes'), nes())
  return {
    setup, updates: join(home, 'maj'), script: put(join(home, 'ailleurs', 'factice.cjs'), 'setTimeout(() => {}, 300)'),
    hostile: plugin('hostile', 'Hostile', HOSTILE, { commands: [{ id: 'sonde', title: 'Sonde' }, { id: 'boucle', title: 'Boucle' }] }),
    broken: plugin('casse', 'Cassé', 'throw new Error("démarrage raté")')
  }
}, async (t) => {
  const { home, step, shot, nav, button, answer, files, app } = t
  let { page } = t
  const dialog = page.getByRole('dialog')
  const install = async (folder) => {
    await nav('Plugins'); await answer(folder); await button('Installer un dossier').click()
    await dialog.getByRole('button', { name: 'Installer', exact: true }).click(); await dialog.waitFor({ state: 'detached' })
  }
  const toggle = (name) => page.getByRole('switch', { name: `Activer ${name}` })
  const enable = async (name) => { await toggle(name).click(); await dialog.getByRole('button', { name: 'Accepter et activer' }).click(); await dialog.waitFor({ state: 'detached' }) }
  const sandboxes = () => t.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((c) => c.getURL().startsWith('rh-plugin:')).length)
  const until = async (work, ms = 5000) => { for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 50))) { if (await work()) return; if (Date.now() > end) assert.fail('délai dépassé') } }

  await step('préparation', async () => {
    // Les tests n'encombrent pas la Corbeille de l'utilisateur.
    await app.evaluate(({ shell }) => { const { rm } = process.getBuiltinModule('node:fs/promises'); shell.trashItem = (path) => rm(path, { recursive: true }) })
    await button('Scanner mes dossiers').click(); await page.getByRole('button', { name: 'Pixel Quest, Nintendo (NES)' }).first().waitFor()
    await nav('Émulateurs'); await answer(process.execPath); await button('Ajouter un émulateur').click()
    await dialog.getByLabel('Arguments de lancement').fill(`"${files.script}" {rom}`)
    await dialog.getByRole('button', { name: 'Nintendo (NES)' }).click(); await dialog.getByRole('button', { name: 'Enregistrer' }).click(); await dialog.waitFor({ state: 'detached' })
    await nav('Plugins'); await page.getByText('Aucun plugin installé').waitFor()
  })
  await step('installer n’exécute rien, activer demande un accord', async () => {
    await install(join(examples, 'jeu-au-hasard')); assert.equal(await sandboxes(), 0)
    await toggle('Jeu au hasard').click(); await dialog.getByText('Lire la liste des jeux').waitFor(); await shot('accord')
    await dialog.getByRole('button', { name: 'Annuler' }).click(); assert.equal(await sandboxes(), 0)
    await enable('Jeu au hasard'); assert.equal(await sandboxes(), 1)
    await button('Choisir un jeu').click(); await dialog.getByText('Pixel Quest').waitFor(); await dialog.getByRole('button', { name: 'Fermer la fenêtre' }).click()
  })
  await step('événements et stockage', async () => {
    await install(join(examples, 'journal-de-jeu')); await enable('Journal de jeu')
    await nav('Accueil'); await page.getByRole('button', { name: 'Pixel Quest, Nintendo (NES)' }).first().click(); await button('Jouer').click()
    await page.locator('.panel').getByText('1 partie(s)').waitFor(); await button('Jouer').waitFor()
    await nav('Plugins'); await button('Lire le journal').click(); await dialog.getByText('Pixel Quest, moins d’une minute').waitFor()
    await dialog.getByRole('button', { name: 'Fermer la fenêtre' }).click(); await shot('liste')
  })
  await step('un plugin hostile n’atteint ni les fichiers, ni le réseau, ni la bibliothèque', async () => {
    await install(files.hostile); await enable('Hostile')
    await button('Sonde').click(); await dialog.locator('.plugin-text').waitFor({ timeout: 15_000 })
    const report = JSON.parse(await dialog.locator('.plugin-text').innerText())
    console.log('    ', JSON.stringify(report))
    assert.equal(report.node, 'undefined,undefined,undefined,undefined')
    assert.equal(report.internes, 'undefined,undefined,api+command+games+notify+on+storage+updateGame')
    for (const name of ['fetch', 'nocors', 'fichier', 'jaquette', 'image', 'socket', 'import', 'eval', 'fenetre', 'ecriture']) assert.equal(report[name], 'refusé', name)
    assert.equal(report.webrtc.startsWith('undefined,'), true)
    assert.equal(hits, 0, 'le serveur local a reçu une demande')
    await dialog.getByRole('button', { name: 'Fermer la fenêtre' }).click()
    // Témoin : hors de l'isolation, la même tentative WebRTC atteint bien nos serveurs.
    await page.evaluate(async ([tcp, port]) => {
      const peer = new RTCPeerConnection({ iceServers: [{ urls: `stun:127.0.0.1:${port}` }, { urls: [`turn:127.0.0.1:${tcp}?transport=tcp`, `turn:127.0.0.1:${port}?transport=udp`], username: 'a', credential: 'b' }] })
      peer.createDataChannel('x'); await peer.setLocalDescription(await peer.createOffer())
    }, [server.address().port, udp.address().port])
    await until(() => hits > 0)
  })
  await step('un plugin qui ne démarre pas est refusé', async () => {
    await install(files.broken); await toggle('Cassé').click(); await dialog.getByRole('button', { name: 'Accepter et activer' }).click()
    await page.locator('.plugins').getByText('démarrage raté').waitFor(); assert.equal(await toggle('Cassé').isChecked(), false)
  })
  await step('un plugin bloqué est désactivé, l’application reste utilisable', async () => {
    const before = await sandboxes()
    await button('Boucle').click()
    await nav('Bibliothèque'); await page.getByRole('button', { name: 'Pixel Quest, Nintendo (NES)' }).first().waitFor(); await nav('Plugins')
    await page.locator('.plugins').getByText('Il ne répond plus.').waitFor({ timeout: 40_000 })
    assert.equal(await toggle('Hostile').isChecked(), false); assert.equal(await sandboxes(), before - 1); await shot('bloque')
  })
  await step('un plantage désactive seulement le plugin concerné', async () => {
    await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((c) => c.getURL().startsWith('rh-plugin://journal')).forcefullyCrashRenderer())
    await page.locator('.plugins').getByText('arrêté brutalement').waitFor(); assert.equal(await toggle('Jeu au hasard').isChecked(), true)
  })
  await step('maintenance et mise à jour vérifiée', async () => {
    await nav('Paramètres'); await page.getByRole('tab', { name: 'Maintenance' }).click(); await page.getByText('La base est en bon état').waitFor()
    await button('Optimiser').click(); await page.getByText('Base optimisée.').waitFor()
    const copy = join(home, 'ailleurs', 'copie.db')
    await app.evaluate(({ dialog: d }, path) => { d.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, copy)
    await button('Enregistrer une copie…').click(); await until(() => existsSync(copy))
    await page.getByLabel('Source des mises à jour').fill('http://exemple.fr'); await button('Enregistrer').click(); await page.getByText('commençant par https://').waitFor()
    await answer(files.updates); await button('Dossier…').click(); await button('Rechercher').click()
    await page.getByText('Version 99.0.0 disponible').waitFor(); await button('Télécharger (17 o)').click(); await button('Fermer et installer').waitFor(); await shot('maintenance')
    if (!process.env.RETROHUB_EXE) { await button('Fermer et installer').click(); await page.getByText('seulement depuis la version compilée').waitFor() }
    const offer = page.getByRole('dialog', { name: 'Nouvelle version disponible' })
    await nav('Accueil'); await offer.getByText('99.0.0').waitFor(); await shot('nouvelle-version'); await offer.getByRole('button', { name: 'Plus tard' }).click()
    await page.getByText('RETRO HUB 99.0.0 est disponible').waitFor(); await shot('bandeau'); await button('Mettre à jour').click()
    if (!process.env.RETROHUB_EXE) { await offer.getByRole('button', { name: 'Mettre à jour maintenant' }).click(); await offer.getByText('seulement depuis la version compilée').waitFor() }
    await offer.getByRole('button', { name: 'Plus tard' }).click(); await offer.waitFor({ state: 'detached' })
  })
  await step('au redémarrage, seuls les plugins acceptés et inchangés repartent', async () => {
    await t.restart(); page = t.page
    await until(async () => (await sandboxes()) === 1)
    writeFileSync(join(home, 'plugins', 'jeu-au-hasard', 'main.js'), 'retrohub.command("choisir", () => "modifié")')
    await t.restart(); page = t.page
    await nav('Plugins'); await page.locator('.plugins').getByText('ses fichiers ont changé').waitFor(); assert.equal(await sandboxes(), 0)
  })
  await step('désinstallation', async () => {
    await app.evaluate(() => {}).catch(() => {})
    await t.app.evaluate(({ shell }) => { const { rm } = process.getBuiltinModule('node:fs/promises'); shell.trashItem = (path) => rm(path, { recursive: true }) })
    await page.getByRole('button', { name: 'Désinstaller Hostile' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Désinstaller' }).click()
    await until(() => !existsSync(join(home, 'plugins', 'hostile')))
  })
})
server.close()
udp.close()
