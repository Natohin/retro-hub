// Outils communs : lance la vraie application dans un dossier RETRO HUB temporaire.
// RETROHUB_EXE=<chemin> teste la version compilée ; RETROHUB_SHOTS=<dossier> enregistre des captures.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { deflateSync, crc32 } from 'node:zlib'
import { _electron } from 'playwright-core'

const root = resolve(import.meta.dirname, '../..')
export function png(r, g, b) {
  const [w, h] = [200, 300]
  const rows = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (x + y) % 60 < 30 ? 1 : 0.6
    rows.set([r * k, g * k, b * k], y * (w * 3 + 1) + 1 + x * 3)
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

export async function run(prefix, prepare, scenario) {
  const home = mkdtempSync(join(tmpdir(), 'retrohub-e2e-'))
  const shots = process.env.RETROHUB_SHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  const files = prepare(home)
  // Sans réglage propre au parcours : ni internet, ni ajout automatique, pour des résultats identiques à chaque fois.
  const config = join(home, 'config', 'retrohub.json')
  mkdirSync(join(home, 'config'), { recursive: true })
  writeFileSync(config, JSON.stringify({ launch: { ask: false }, autoAdd: false, autoCovers: false, updateSource: join(home, 'aucune-source'), checkUpdates: false, ...(existsSync(config) && JSON.parse(readFileSync(config, 'utf8'))) }))
  const env = { ...process.env, RETROHUB_HOME: home }
  delete env.ELECTRON_RUN_AS_NODE
  const exe = process.env.RETROHUB_EXE
  const errors = []
  const t = {
    home, files, app: null, page: null,
    async start() {
      t.app = await _electron.launch({ ...(exe ? { executablePath: exe, args: [] } : { args: [root], cwd: root }), env, timeout: 30_000 })
      t.page = await t.app.firstWindow()
      t.page.setDefaultTimeout(5000)
      t.page.on('pageerror', (e) => errors.push(e.message))
      t.page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
      await t.page.waitForSelector('.rail')
    },
    async restart() { await t.app.close(); await t.start() },
    /** Réponse donnée au prochain sélecteur de fichiers ; null = annuler. */
    answer: (path) => t.app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => (p ? { canceled: false, filePaths: [p] } : { canceled: true, filePaths: [] }) }, path),
    async shot(name) { if (shots) { await t.page.waitForTimeout(300); await t.page.screenshot({ path: join(shots, `${prefix}-${name}.png`) }) } },
    nav: (name) => t.page.locator('.rail').getByRole('button', { name, exact: true }).click(),
    button: (name) => t.page.getByRole('button', { name, exact: true }),
    async step(name, work) { await work(); console.log(`ok  ${name}`) }
  }
  try {
    await t.start()
    await scenario(t)
    assert.deepEqual(errors, [], 'erreurs dans l’interface')
    console.log(`\nParcours ${prefix} réussi.`)
  } catch (error) {
    if (t.page && shots) await t.page.screenshot({ path: join(shots, `${prefix}-echec.png`) }).catch(() => {})
    console.error(error, errors)
    process.exitCode = 1
  } finally {
    await t.app?.close().catch(() => {})
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
