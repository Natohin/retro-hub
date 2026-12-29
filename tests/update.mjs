// Mise à jour réelle depuis l'application : trouver, télécharger, remplacer le programme, se rouvrir. Dossier temporaire, identité et raccourci séparés :
// l'installateur rouvre le programme par son raccourci, qui serait sinon celui de la vraie installation.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { put } from './fixtures.mjs'

const root = resolve(import.meta.dirname, '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const work = mkdtempSync(join(tmpdir(), 'retrohub-maj-'))
const target = join(work, 'RETRO HUB')
const exe = join(target, 'RETRO HUB.exe')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.RETROHUB_HOME
/** Processus de cette copie seulement. */
const running = () => execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process | Where-Object { $_.Path -eq '${exe}' } | ForEach-Object { $_.Id }`], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map(Number)
const until = async (check, seconds, what) => { for (let i = 0; i < seconds * 2; i++) { if (check()) return; await wait(500) } throw new Error(`Trop long : ${what}`) }
/** Démarrages inscrits au journal. */
const starts = () => readdirSync(join(target, 'logs')).reduce((n, f) => n + readFileSync(join(target, 'logs', f), 'utf8').split(' démarré dans ').length - 1, 0)
let app
try {
  execFileSync(process.execPath, [join(root, 'node_modules/electron-builder/cli.js'), '--win', 'nsis', '--publish', 'never', '--prepackaged', join(root, 'release/win-unpacked'),
    `-c.directories.output=${join(work, 'sortie')}`, '-c.nsis.guid=5f0c7a52-0d0e-4c55-9d0a-7e57e57e57e6', '-c.nsis.shortcutName=RETRO HUB essai', '-c.nsis.createDesktopShortcut=false', '-c.nsis.createStartMenuShortcut=false', '-c.compression=store'], { cwd: root, stdio: 'pipe' })
  const setup = join(work, 'sortie', `RETRO-HUB-Setup-${version}.exe`)
  const source = join(work, 'source')
  put(join(source, 'latest.json'), JSON.stringify({ version: '99.0.0', file: 'Setup.exe', size: statSync(setup).size, sha256: createHash('sha256').update(readFileSync(setup)).digest('hex'), notes: 'Essai' }))
  copyFileSync(setup, join(source, 'Setup.exe'))
  put(join(target, 'config', 'retrohub.json'), JSON.stringify({ autoAdd: false, autoCovers: false, searchPc: false, updateSource: source, checkUpdates: true }))
  put(join(target, 'games', 'a-moi.txt'), 'a-moi')
  assert.equal(spawnSync(setup, ['/S', '/currentuser', `/D=${target}`], { windowsVerbatimArguments: true }).status, 0)
  const before = statSync(exe).ctimeMs

  app = await _electron.launch({ executablePath: exe, args: [], env, timeout: 30_000 })
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Voir et mettre à jour' }).click({ timeout: 15_000 }); console.log('ok  mise à jour proposée au démarrage')
  await page.getByRole('button', { name: /^Télécharger/ }).click(); await page.getByRole('button', { name: 'Fermer et installer' }).waitFor({ timeout: 30_000 })
  const closed = app.waitForEvent('close', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Fermer et installer' }).click()
  await closed; app = null; console.log('ok  application fermée')
  await until(() => existsSync(exe) && statSync(exe).ctimeMs > before && starts() === 2, 40, 'réouverture'); console.log('ok  programme remplacé puis rouvert')
  assert.equal(readFileSync(join(target, 'games', 'a-moi.txt'), 'utf8'), 'a-moi'); console.log('ok  données intactes')
} finally {
  await app?.close().catch(() => {})
  for (let i = 0; i < 5 && running().length; i++) { for (const id of running()) { try { process.kill(id) } catch { /* déjà fermé */ } } await wait(500) }
  const uninstall = join(target, 'Uninstall RETRO HUB.exe')
  if (existsSync(uninstall)) { spawnSync(uninstall, ['/S', '/currentuser']); await until(() => !existsSync(uninstall), 25, 'désinstallation').catch(console.error) }
  await wait(1000)
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
