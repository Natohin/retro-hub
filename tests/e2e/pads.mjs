// Onglet Manettes, profil appliqué au lancement, manette débranchée et calage du curseur de la Wii.
// Le lecteur de manettes est remplacé par un faux : ce parcours ne prouve rien sur une vraie manette.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { put } from '../fixtures.mjs'
import { run } from './harness.mjs'

const until = async (work, what) => { for (let i = 0; i < 80; i++) { const value = await work(); if (value) return value; await new Promise((r) => setTimeout(r, 100)) } throw new Error(what) }
const tools = mkdtempSync(join(tmpdir(), 'retrohub-manettes-')), file = join(tools, 'scene.txt')
execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['-nologo', `-out:${join(tools, 'faux.exe')}`, resolve(import.meta.dirname, '../fakes/manettes.cs')])
process.env.RETROHUB_PADS = join(tools, 'faux.exe'); process.env.RETROHUB_PADS_FILE = file

const pad = (over) => ({ id: 1, name: 'PS4 Controller', guid: '03008fe54c050000cc09000000016800', vid: 0x54c, pid: 0x9cc, type: 5, known: true, mapping: '', player: 0, wireless: false, battery: 80, motion: true, axes: 6, buttons: 16, hats: 0, ...over })
const PS4 = pad(), XBOX = pad({ id: 2, name: 'Xbox Series X Controller', guid: '0300938d5e0400008e02000000007801', vid: 0x45e, pid: 0x28e, type: 3, motion: false, wireless: true, battery: 55 })
const RAW = pad({ id: 3, name: 'USB Joystick', guid: '03000000790000000600000000000000', vid: 0x79, pid: 6, type: 0, known: false, motion: false, battery: -1, axes: 4, buttons: 8, hats: 1 })
const state = (id, over = {}) => ({ id, b: 0, a: id === 3 ? [] : [0, 0, 0, 0, 0, 0], rb: [], ra: id === 3 ? [0, 0, 0, 0] : [0, 0, 0, 0, 0, 0], rh: id === 3 ? [0] : [], ...over })
const hex = (n) => n.toString(16).padStart(4, '0')
// Le faux lecteur peut être en train de lire le fichier au même instant.
const write = (text) => { for (let left = 200; ; left--) try { return writeFileSync(file, text) } catch (error) { if (!left || error.code !== 'EBUSY') throw error; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5) } }
const scene = (pads, states = []) => write([`pads ${JSON.stringify(pads)}`, ...(states.length ? states : pads.map((p) => state(p.id))).map((s) => `etat ${JSON.stringify(s)}`), `presentes ${pads.map((p) => `${hex(p.vid)}:${hex(p.pid)}`).join(',')}`].join('\n'))
const WIIMOTE = '[Wiimote1]\nDevice = DInput/0/Keyboard Mouse\nButtons/A = `Click 0`\nIR/Up = `Cursor Y-`\nIR/Down = `Cursor Y+`\nIR/Left = `Cursor X-`\nIR/Right = `Cursor X+`\n'
scene([])

await run('manettes', (home) => {
  const folder = join(home, 'emulators', 'Dolphin'); mkdirSync(folder, { recursive: true })
  const exe = join(folder, 'Dolphin.exe')
  try { linkSync(process.execPath, exe) } catch { copyFileSync(process.execPath, exe) }
  put(join(folder, 'portable.txt'), ''); put(join(folder, 'User', 'Config', 'Dolphin.ini'), '[Interface]\nConfirmStop = False\n'); put(join(folder, 'User', 'Config', 'WiimoteNew.ini'), WIIMOTE)
  const script = put(join(folder, 'factice.cjs'), 'const fs = require("fs"), d = __dirname; fs.copyFileSync(d + "/User/Config/WiimoteNew.ini", d + "/recu.ini"); let n = 0; setInterval(() => { fs.writeFileSync(d + "/battement.txt", String(++n)); if (fs.existsSync(d + "/stop")) process.exit(0) }, 50)')
  put(join(home, 'games', 'Course.wbfs'), Buffer.from('WBFS factice'))
  return { folder, exe, script }
}, async (t) => {
  const { folder, exe, script } = t.files
  let { page } = t
  const ini = join(folder, 'User', 'Config', 'WiimoteNew.ini')
  const call = (method, ...args) => t.page.evaluate(([m, a]) => window.retrohub.invoke(m, a), [method, args])
  const line = (key, path = join(folder, 'recu.ini')) => readFileSync(path, 'utf8').split('\n').find((l) => l.startsWith(`${key} = `))?.slice(key.length + 3)
  const command = (name) => page.locator('.pad-groups li').filter({ has: page.getByText(name, { exact: true }) })
  const list = page.getByRole('list', { name: 'Manettes' })
  await call('scanAll')
  assert.ok((await call('saveEmulator', null, { name: 'Dolphin', exePath: exe, args: `"${script}" {rom}`, savesDirs: [], platforms: [{ platformId: 'wii', core: '', isDefault: true }] })).ok)
  const game = (await call('snapshot')).value.games[0]; assert.equal(game.platformId, 'wii')
  const play = async () => { for (const f of ['stop', 'recu.ini', 'battement.txt']) rmSync(join(folder, f), { force: true }); const r = await call('play', game.id); assert.ok(r.ok, r.message); await until(() => existsSync(join(folder, 'battement.txt')), 'non démarré') }
  const stop = async () => { writeFileSync(join(folder, 'stop'), ''); await until(() => readFileSync(ini, 'utf8') === WIIMOTE, 'fichier de Dolphin non rendu') }

  await t.step('branchement et débranchement suivis en direct', async () => {
    await t.nav('Manettes'); await page.getByText('Aucune manette. Branchez-la').waitFor(); await t.shot('vide')
    scene([PS4, XBOX]); await list.getByRole('button', { name: /PS4 Controller.*Connectée/ }).waitFor(); await list.getByRole('button', { name: /Xbox Series X.*Connectée/ }).waitFor()
    scene([PS4]); await list.getByRole('button', { name: /Xbox Series X.*Débranchée/ }).waitFor()
  })
  await t.step('boutons, joysticks et vibration', async () => {
    await list.getByRole('button', { name: /PS4/ }).click()
    scene([PS4], [state(1, { b: 1, a: [-32768, 20000, 0, 0, 32767, 0] })])
    await page.locator('.pad-picture [data-input=south].is-on').waitFor(); await command('A').locator('.tag.is-on').waitFor(); await t.shot('essai')
    scene([PS4]); await page.locator('.pad-picture .is-on').waitFor({ state: 'detached' })
    await t.button('Faire vibrer').click(); await until(() => existsSync(`${file}.ordres`) && readFileSync(`${file}.ordres`, 'utf8').includes('vibre 1'), 'vibration')
  })
  await t.step('profil : créer, régler un bouton, la zone morte et un axe', async () => {
    await t.button('Nouveau profil').click(); await page.getByLabel('Nom du profil').fill('Canapé'); await t.button('Enregistrer').click(); await t.button('Renommer').waitFor()
    await page.getByRole('button', { name: 'A : enlever Croix' }).click(); await command('A').getByText('Aucun').waitFor()
    await page.getByRole('button', { name: 'Régler A', exact: true }).click(); await page.getByText('Appuyez…').waitFor()
    scene([PS4], [state(1, { b: 8 })]); await command('A').getByText('Triangle').waitFor(); scene([PS4])
    const dead = page.getByRole('slider', { name: 'Zone morte Joystick du Nunchuk' }); await dead.fill('20'); await dead.press('Shift')
    await page.getByRole('checkbox', { name: 'Inverser Joystick du Nunchuk vertical' }).check()
    const saved = await until(async () => { const p = (await call('pads')).value.profiles[0]; return p?.data.invert.stick === 'y' && p }, 'profil non enregistré')
    assert.deepEqual([saved.data.binds.a, saved.data.dead.stick], [['north'], 20]); await t.shot('profil')
  })
  await t.step('export puis import', async () => {
    const path = join(t.home, 'p.rhpads')
    await t.app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }) }, path)
    await t.button('Exporter').click(); await until(() => existsSync(path), 'export')
    writeFileSync(path, readFileSync(path, 'utf8').replace('Canapé', 'Bureau')); await t.answer(path); await t.button('Importer').click(); await page.getByText('1 profil(s) importé(s).').waitFor()
    await page.getByRole('combobox', { name: 'Configuration' }).getByRole('option', { name: 'Bureau' }).waitFor({ state: 'attached' })
  })
  await t.step('manette inconnue réglée bouton par bouton', async () => {
    scene([RAW]); await list.getByRole('button', { name: /USB Joystick/ }).click(); await page.getByText('Windows ne sait pas où sont les boutons').waitFor()
    await t.button('Nouveau profil').click(); await t.button('Enregistrer').click()
    await page.getByRole('button', { name: 'Régler A', exact: true }).click(); await page.getByText('Appuyez…').waitFor(); scene([RAW], [state(3, { rb: [2] })]); await command('A').getByText('Bouton 3').waitFor(); scene([RAW])
    await page.getByRole('button', { name: 'Régler Joystick du Nunchuk' }).click(); await page.getByText('Poussez à droite…').waitFor()
    scene([RAW], [state(3, { ra: [32767, 0, 0, 0] })]); await page.getByText('Poussez en bas…').waitFor(); scene([RAW], [state(3, { ra: [0, -32768, 0, 0] })]); await command('Joystick du Nunchuk').getByText('Axes 1 et 2').waitFor()
    await until(async () => (await call('pads')).value.profiles.some((p) => p.family === 'generic' && p.data.invert.stick === 'y' && p.data.binds.stick[0] === 'p0.1'), 'axes'); await t.shot('inconnue'); scene([PS4])
  })
  await t.step('place des boutons apprise une fois', async () => {
    await page.waitForTimeout(2100); scene([RAW]); await list.getByRole('button', { name: /USB Joystick/ }).click()
    const chain = page.getByRole('list', { name: 'Étapes de la manette' }); await chain.locator('li[data-light=no]').getByText('Reconnue par RETRO HUB').waitFor()
    await t.button('Indiquer la place des boutons').click(); const box = page.getByRole('dialog', { name: 'Place des boutons' }), skip = box.getByRole('button', { name: 'Ma manette ne l’a pas' })
    const step = (n) => box.getByText(`Étape ${n} sur 20`).waitFor(), act = async (n, s) => { await step(n); scene([RAW], [state(3, s)]); await step(n + 1); scene([RAW]) }
    await act(1, { rb: [2] }); await act(2, { rb: [1] }); await t.shot('place'); await box.getByRole('button', { name: 'Revenir' }).click(); await act(2, { rb: [3] })
    for (let n = 3; n < 17; n++) { await step(n); await skip.click() }
    await act(17, { ra: [32767, 0, 0, 0] }); await act(18, { ra: [0, -32768, 0, 0] }); await step(19); await skip.click(); await step(20); await skip.click(); await box.waitFor({ state: 'detached' })
    assert.deepEqual((await call('pads')).value.layouts['0079:0006'], { binds: { south: 'b2', east: 'b3' }, sticks: { ls: 'p0.1' }, invert: { ls: 'y' } })
    await chain.locator('li[data-light=yes]').getByText('Reconnue par RETRO HUB').waitFor(); await t.button('Place d’origine').click(); await t.button('Indiquer la place des boutons').waitFor()
    await page.getByRole('combobox', { name: 'Manette du joueur 2' }).selectOption('-'); await until(async () => (await call('pads')).value.prefs.others[0] === '-', 'joueur 2'); scene([PS4])
  })
  await t.step('profil conservé après un redémarrage et montré au lancement', async () => {
    await t.restart(); page = t.page
    await call('updateSettings', { launch: { ask: true } }); await t.nav('Bibliothèque'); await page.locator('.card').first().click(); await t.button('Jouer').click()
    const menu = page.getByRole('dialog', { name: /^Lancer/ }); await menu.getByText('Profil « Canapé ».').waitFor(); await t.shot('lancement'); await menu.getByRole('button', { name: 'Fermer' }).click()
  })
  await t.step('profil écrit pour Dolphin, puis réglages rendus', async () => {
    await play(); assert.equal(line('Device'), 'SDL/0/PS4 Controller'); assert.match(line('Buttons/A'), /Click 0.*Button N/); assert.equal(line('Nunchuk/Stick/Dead Zone'), '20'); assert.match(line('Rumble/Motor'), /Motor L/); await stop()
  })
  await t.step('de la manette au jeu : cinq étapes, puis la réponse du joueur', async () => {
    await t.nav('Manettes'); await page.getByRole('list', { name: 'Manettes' }).getByRole('button', { name: /PS4/ }).click(); const chain = page.getByRole('list', { name: 'Étapes de la manette' })
    await chain.getByText(/réglages écrits puis relus au lancement/).waitFor(); assert.equal(await chain.locator('li[data-light=yes]').count(), 4)
    await chain.getByRole('button', { name: 'Oui, il réagit' }).click(); await page.getByText('Tout fonctionne.').waitFor(); await t.shot('etapes')
    await play(); await stop(); assert.equal((await call('padStatus', '054c:09cc', 'wii-nunchuk')).value[0].check.answer, 'yes')
    await chain.getByRole('button', { name: 'Non', exact: true }).click(); await page.getByText('Bloqué à l’étape 5').waitFor(); await t.nav('Bibliothèque')
  })
  await t.step('vibration coupée, puis remise', async () => {
    await t.nav('Manettes'); const rumble = page.getByRole('switch', { name: /Vibration des manettes/ }); assert.ok(await rumble.isChecked()); await rumble.click(); assert.ok(await until(() => t.button('Faire vibrer').isDisabled(), 'bouton actif')); await t.shot('vibration')
    await play(); assert.equal(line('Rumble/Motor') || '', ''); assert.match(line('Buttons/A'), /Button N/); await stop()
    await rumble.click(); await until(() => t.button('Faire vibrer').isEnabled(), 'bouton inactif')
  })
  const overlay = () => t.app.windows().find((w) => w.url().includes('overlay'))
  const beats = () => Number(readFileSync(join(folder, 'battement.txt'), 'utf8') || 0)
  await t.step('manette débranchée : jeu figé, puis reprise', async () => {
    await play(); await until(async () => (await call('liveSession')).value?.ready, 'compagnon'); await page.waitForTimeout(600)
    scene([]); const menu = await until(overlay, 'menu absent'); await menu.getByText('PS4 Controller est débranchée').waitFor()
    const frozen = await until(async () => { const a = beats(); await page.waitForTimeout(300); return a === beats() && a }, 'jeu non figé')
    scene([XBOX]); await menu.getByText('Une autre manette est branchée').waitFor()
    scene([PS4]); await until(() => beats() > frozen, 'le jeu reste figé'); await stop()
  })
  await t.step('curseur de la Wii aligné sur la souris, puis calé pour un jeu', async () => {
    scene([]); await page.waitForTimeout(2100); await play()
    const near = (key, value) => assert.ok(Math.abs(Number(line(key)) - value) < 0.05, `${key} ${line(key)}`)
    assert.equal(line('Device'), 'DInput/0/Keyboard Mouse'); near('IR/Total Yaw', 19.18); near('IR/Vertical Offset', 15.36)
    await until(async () => (await call('liveSession')).value?.ready, 'compagnon')
    const mouse = (x, y) => t.app.evaluate(({ screen, BrowserWindow }, [fx, fy]) => { const b = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('overlay')).getBounds(); screen.getCursorScreenPoint = () => ({ x: Math.round(b.x + b.width * fx), y: Math.round(b.y + b.height * fy) }) }, [x, y])
    await call('openMenu'); const menu = await until(overlay, 'menu absent'); await menu.getByRole('button', { name: 'Caler le curseur' }).click()
    for (const [n, m, c] of [[1, 0.25, 0.2], [2, 0.75, 0.8]]) {
      await until(async () => !(await call('liveSession')).value.paused, 'jeu non repris'); await page.waitForTimeout(200); await mouse(m, m); await call('openMenu'); await menu.getByText(`Repère ${n} sur 2`).waitFor()
      const { w, h } = await menu.evaluate(() => ({ w: innerWidth, h: innerHeight })); await menu.mouse.click(w * c, h * c)
    }
    await menu.getByText('Calage enregistré').waitFor(); if (process.env.RETROHUB_SHOTS) await menu.screenshot({ path: join(process.env.RETROHUB_SHOTS, 'manettes-calage.png') })
    await menu.getByRole('button', { name: 'Reprendre' }).click()
    await stop(); await play(); assert.ok(Number(line('IR/Total Yaw')) < 18, `angle inchangé : ${line('IR/Total Yaw')}`); await stop()
    assert.equal((await call('gamePad', game.id)).value.calibrated, true)
  })
})
rmSync(tools, { recursive: true, force: true })
