// Installe, met à jour puis désinstalle dans un dossier temporaire contenant des données. Rien d'autre que le programme ne doit disparaître.
// Identité séparée et sans raccourci : une vraie installation de RETRO HUB n'est pas touchée.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { put } from './fixtures.mjs'

const root = resolve(import.meta.dirname, '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const work = mkdtempSync(join(tmpdir(), 'retrohub-setup-'))
const target = join(work, 'RETRO HUB')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
try {
  execFileSync(process.execPath, [join(root, 'node_modules/electron-builder/cli.js'), '--win', 'nsis', '--publish', 'never', '--prepackaged', join(root, 'release/win-unpacked'),
    `-c.directories.output=${join(work, 'sortie')}`, '-c.nsis.guid=5f0c7a52-0d0e-4c55-9d0a-7e57e57e57e5', '-c.nsis.createDesktopShortcut=false', '-c.nsis.createStartMenuShortcut=false', '-c.compression=store'], { cwd: root, stdio: 'pipe' })
  const setup = join(work, 'sortie', `RETRO-HUB-Setup-${version}.exe`)
  const data = ['games\\nes\\jeu.nes', 'saves\\copies\\a.srm', 'database\\retrohub.db', 'config\\retrohub.json', 'mods\\originals\\x', 'src\\index.ts', 'resources\\a-moi.txt', 'locales\\a-moi.txt', 'mon fichier.txt']
  for (const file of data) put(join(target, file), file)
  const intact = (when) => { for (const file of data) assert.equal(existsSync(join(target, file)) && readFileSync(join(target, file), 'utf8'), file, `${file} perdu : ${when}`) }
  const install = () => { const r = spawnSync(setup, ['/S', '/currentuser', `/D=${target}`], { windowsVerbatimArguments: true }); assert.equal(r.status, 0) }

  install(); assert.ok(existsSync(join(target, 'RETRO HUB.exe'))); intact('installation'); console.log('ok  installation dans un dossier contenant des données')
  install(); assert.ok(existsSync(join(target, 'RETRO HUB.exe'))); intact('mise à jour'); console.log('ok  mise à jour par-dessus')
  spawnSync(join(target, 'Uninstall RETRO HUB.exe'), ['/S', '/currentuser'])
  // Le désinstallateur se relance depuis un dossier temporaire et rend la main aussitôt.
  for (let i = 0; i < 100 && existsSync(join(target, 'Uninstall RETRO HUB.exe')); i++) await wait(200)
  await wait(500)
  intact('désinstallation')
  assert.deepEqual(readdirSync(target).sort(), [...new Set(data.map((f) => f.split('\\')[0]))].sort())
  assert.deepEqual([readdirSync(join(target, 'resources')), readdirSync(join(target, 'locales'))], [['a-moi.txt'], ['a-moi.txt']])
  console.log('ok  désinstallation : programme retiré, données intactes')
} finally { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) }
