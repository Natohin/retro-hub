// Le jeu survit à la fermeture de RETRO HUB, puis est reconnu à la réouverture.
// L'application est démarrée sans Playwright, qui couperait lui-même tous les programmes qu'elle a lancés.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright-core'
import { nes, put } from '../fixtures.mjs'

const root = resolve(import.meta.dirname, '../..')
const exe = process.env.RETROHUB_EXE
const home = mkdtempSync(join(tmpdir(), 'retrohub-e2e-'))
const folder = join(home, 'ailleurs')
const database = join(home, 'database', 'retrohub.db')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const until = async (work, what) => { for (let i = 0; i < 75; i++) { const value = await work(); if (value) return value; await wait(200) } throw new Error(what) }
const freePort = () => new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)) }) })
const env = { ...process.env, RETROHUB_HOME: home }; delete env.ELECTRON_RUN_AS_NODE

put(join(home, 'games', 'Longue Partie.nes'), nes())
put(join(home, 'config', 'retrohub.json'), JSON.stringify({ launch: { ask: false }, autoAdd: true, autoCovers: false, searchPc: false, updateSource: home, checkUpdates: false }))
// S'arrête à la demande, ou seul au bout de 40 s pour ne rien laisser derrière lui.
const script = put(join(folder, 'factice.cjs'), 'const fs = require("fs"); fs.writeFileSync(__dirname + "/pid.txt", String(process.pid)); setInterval(() => { if (fs.existsSync(__dirname + "/stop")) process.exit(0) }, 100); setTimeout(() => process.exit(0), 40000)')

let child
async function open() {
  const port = await freePort()
  child = spawn(exe ?? createRequire(import.meta.url)('electron'), [...(exe ? [] : [root]), `--remote-debugging-port=${port}`], { env, stdio: 'ignore' })
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null), 'RETRO HUB ne s’ouvre pas')
  const page = browser.contexts()[0].pages()[0]
  page.setDefaultTimeout(8000)
  await page.locator('.card').getByText('Longue Partie').first().click()
  return page
}
const close = async (page) => { await page.evaluate(() => window.close()).catch(() => {}); await until(() => !alive(child.pid), 'RETRO HUB ne se ferme pas') }
const button = (page, name) => page.getByRole('button', { name, exact: true })

try {
  let page = await open()
  await close(page)
  let d = new DatabaseSync(database)
  const id = d.prepare('insert into emulators (name, exe_path, args) values (?, ?, ?)').run('Factice', process.execPath, `"${script}" {rom}`).lastInsertRowid
  d.prepare('insert into emulator_platforms (emulator_id, platform_id, core, is_default) values (?, ?, ?, 1)').run(id, 'nes', ''); d.close()

  page = await open()
  await button(page, 'Jouer').click(); await button(page, 'En cours').waitFor()
  const pid = Number(await until(() => existsSync(join(folder, 'pid.txt')) && readFileSync(join(folder, 'pid.txt'), 'utf8'), 'émulateur non démarré'))
  await close(page); await wait(2500)
  assert.ok(alive(pid), 'le jeu s’est coupé avec RETRO HUB'); console.log('ok  RETRO HUB fermé, le jeu continue')

  page = await open()
  await button(page, 'En cours').waitFor(); assert.ok(alive(pid)); console.log('ok  réouvert : la partie est reconnue')
  writeFileSync(join(folder, 'stop'), ''); await button(page, 'Jouer').waitFor(); await close(page)
  d = new DatabaseSync(database, { readOnly: true }); const seconds = d.prepare('select seconds from sessions').all().map((r) => r.seconds); d.close()
  assert.equal(seconds.length, 1); assert.ok(seconds[0] >= 3); console.log('ok  temps de jeu compté du début à la fin')
  console.log('\nParcours continue réussi.')
} catch (error) {
  console.error(error); process.exitCode = 1
} finally {
  writeFileSync(join(folder, 'stop'), '')
  child?.kill()
  await wait(500)
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
process.exit()
