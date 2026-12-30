import { createHash } from 'node:crypto'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { cp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Library } from '../../src/main/core/database'
import { parseManifest, PluginManager, type PluginHost } from '../../src/main/core/plugins'
import { checkSource, downloadUpdate, findUpdate, isIntact } from '../../src/main/core/updates'
import { BUILTIN_PLATFORMS } from '../../src/shared/platforms'
import { put } from '../fixtures.mjs'
import { tempDir, tempLibrary } from './temp'

type Start = Parameters<PluginHost['start']>
interface Fake { call: Start[3]; fault: Start[4]; error: Start[5]; events: unknown[]; stopped: boolean; run: () => Promise<unknown> }
const base = { api: 1, id: 'un', name: 'Un', version: '1.0.0' }

describe('manifeste', () => {
  it('accepte un plugin correct et refuse le reste', () => {
    expect(parseManifest(base)).toMatchObject({ main: 'main.js', permissions: [], requires: [], commands: [] })
    for (const patch of [{ api: 2 }, { id: '../x' }, { id: 'A' }, { version: 'x' }, { main: '../a.js' }, { main: 'a.exe' }, { permissions: ['fs'] }, { permissions: ['toString'] }, { name: '' }, { commands: [{}] }, { requires: 'x' }, { commands: [null] }]) {
      expect(() => parseManifest({ ...base, ...patch }), JSON.stringify(patch)).toThrow()
    }
    expect(() => parseManifest(null)).toThrow()
  })
})

describe('gestionnaire de plugins', () => {
  let dir: string
  let root: string
  let library: Library
  let running: Map<string, Fake>
  let failing: string
  const make = (): PluginManager => new PluginManager(library, root, {
    async start(id, _main, _files, call, fault, error) {
      if (id === failing) throw new Error('boum')
      const fake: Fake = { call, fault, error, events: [], stopped: false, run: async () => 'résultat' }
      running.set(id, fake)
      return { emit: (name, payload) => { fake.events.push([name, payload]) }, run: () => fake.run(), stop: () => { fake.stopped = true; running.delete(id) } }
    }
  }, BUILTIN_PLATFORMS, () => {}, (path) => rm(path, { recursive: true }))
  let plugins: PluginManager
  const source = (manifest: object, code = '// rien'): string => {
    const folder = join(dir, 'source', String((manifest as { id: string }).id) + Math.random())
    put(join(folder, 'plugin.json'), JSON.stringify({ ...base, ...manifest })); put(join(folder, 'main.js'), code)
    return folder
  }
  const info = async (id: string) => (await plugins.list()).plugins.find((p) => p.id === id)!
  const add = async (manifest: object): Promise<string> => { const id = await plugins.install(source(manifest), false); await plugins.enable(id, (await info(id)).fingerprint); return id }

  beforeEach(() => {
    dir = tempDir(); root = join(dir, 'plugins'); library = tempLibrary(dir); running = new Map(); failing = ''
    plugins = make()
    library.addGame({ path: 'C:\\secret\\a.nes', title: 'A', region: '', platformId: 'nes', cover: null, size: 1 })
  })

  it('n’exécute rien à l’installation ni pour un dossier déposé à la main', async () => {
    await plugins.install(source({}), false)
    await cp(source({ id: 'depose' }), join(root, 'depose'), { recursive: true })
    await plugins.startAccepted()
    expect(running.size).toBe(0)
    expect((await plugins.list()).plugins.map((p) => [p.id, p.enabled]).sort()).toEqual([['depose', false], ['un', false]])
    await expect(plugins.install(source({}), false)).rejects.toThrow('déjà installé')
  })

  it('l’accord porte sur des fichiers précis', async () => {
    const id = await plugins.install(source({}), false)
    const { fingerprint } = await info(id)
    writeFileSync(join(root, id, 'main.js'), 'autre chose')
    await expect(plugins.enable(id, fingerprint)).rejects.toThrow('viennent de changer')
    await plugins.enable(id, (await info(id)).fingerprint)
    plugins.stopAll()
    // Inchangé : redémarre. Modifié : reste arrêté.
    plugins = make(); await plugins.startAccepted(); expect(running.has(id)).toBe(true)
    plugins.stopAll(); writeFileSync(join(root, id, 'main.js'), 'modifié en douce')
    plugins = make(); await plugins.startAccepted(); expect(running.has(id)).toBe(false)
    expect(await info(id)).toMatchObject({ enabled: false, error: expect.stringContaining('ont changé') })
  })

  it('vérifie chaque autorisation et ne donne jamais les chemins', async () => {
    await add({})
    await add({ id: 'tout', permissions: ['library:read', 'library:write', 'storage', 'notifications', 'events'] })
    const none = running.get('un')!
    for (const [method, args] of [['games', []], ['updateGame', [1, {}]], ['notify', ['a']], ['storageGet', ['a']], ['storageSet', ['a', 1]], ['constructor', []]] as const) await expect(none.call(method, [...args])).rejects.toThrow(/manquante|inconnue/)
    const all = running.get('tout')!
    expect(JSON.stringify(await all.call('games', []))).not.toContain('secret')
    await all.call('updateGame', [1, { title: 'Nouveau', year: 1990, path: 'X', emulatorId: 9 }])
    expect(library.game(1)).toMatchObject({ title: 'Nouveau', year: 1990, path: 'C:\\secret\\a.nes', emulatorId: null })
    await expect(all.call('updateGame', [1, { year: 'x' }])).rejects.toThrow('Année')
    await all.call('storageSet', ['k', { a: [1] }]); expect(await all.call('storageGet', ['k'])).toEqual({ a: [1] })
    await expect(all.call('storageSet', ['gros', 'é'.repeat(600_000)])).rejects.toThrow('1 Mo')
    for (let i = 0; i < 5; i++) await all.call('notify', ['x', 'y'])
    await expect(all.call('notify', ['x', 'y'])).rejects.toThrow('par minute')
    plugins.emitGame('game-started', 1)
    expect(all.events).toHaveLength(1); expect(none.events).toHaveLength(0)
  })

  it('gère les dépendances, y compris au démarrage et à la désactivation', async () => {
    const child = await plugins.install(source({ id: 'aaa', name: 'Enfant', requires: [{ id: 'un', version: '1.2' }] }), false)
    await expect(plugins.enable(child, (await info(child)).fingerprint)).rejects.toThrow('un 1.2')
    await add({ version: '1.10.0' })
    await plugins.enable(child, (await info(child)).fingerprint)
    plugins.stopAll(); plugins = make(); await plugins.startAccepted()
    expect([...running.keys()]).toEqual(['un', 'aaa'])
    expect(await plugins.disable('un')).toEqual(['Enfant'])
    expect(running.size).toBe(0)
    library.run('UPDATE plugins SET enabled = 1 WHERE id = ?', 'aaa')
    await plugins.startAccepted()
    expect((await info('aaa')).error).toContain('dépendance manquante')
  })

  it('désactive un plugin défectueux', async () => {
    await add({ commands: [{ id: 'go', title: 'Go' }] })
    expect(await plugins.runCommand('un', 'go')).toBe('résultat')
    await expect(plugins.runCommand('un', 'autre')).rejects.toThrow('plus disponible')
    running.get('un')!.run = async () => { throw new Error('raté') }
    for (let i = 0; i < 3; i++) await expect(plugins.runCommand('un', 'go')).rejects.toThrow('raté')
    expect(await info('un')).toMatchObject({ enabled: false, running: false, error: expect.stringContaining('3 erreurs') })
    expect(library.notifications()[0]!.title).toContain('désactivé')
    await plugins.enable('un', (await info('un')).fingerprint)
    running.get('un')!.fault('Il ne répond plus.')
    expect((await info('un')).enabled).toBe(false)
    failing = 'un'
    await expect(plugins.enable('un', (await info('un')).fingerprint)).rejects.toThrow('boum')
    expect((await info('un')).enabled).toBe(false)
  })

  it('remplace, désinstalle et refuse les contenus interdits', async () => {
    const id = await add({ permissions: ['storage'] })
    await running.get(id)!.call('storageSet', ['k', 1])
    expect((await plugins.inspect(source({ version: '2.0.0' }))).installed).toBe('1.0.0')
    await plugins.install(source({ version: '2.0.0' }), true)
    expect(await info(id)).toMatchObject({ version: '2.0.0', enabled: false })
    expect(library.all('SELECT * FROM plugin_data')).toHaveLength(1)
    await plugins.uninstall(id)
    expect(readdirSync(root)).toEqual([]); expect(library.all('SELECT * FROM plugin_data')).toHaveLength(0)
    const bad = source({}); put(join(bad, 'outil.exe'), 'MZ')
    await expect(plugins.inspect(bad)).rejects.toThrow('non autorisé')
    await expect(plugins.uninstall('../source')).rejects.toThrow()
    put(join(root, 'casse', 'plugin.json'), '{')
    expect((await plugins.list()).broken).toHaveLength(1)
  })

  it('les exemples fournis sont valides', async () => {
    const folder = resolve('documentation/plugins-exemples')
    for (const name of readdirSync(folder)) expect((await plugins.inspect(join(folder, name))).id).toBe(name)
  })
})

describe('mises à jour', () => {
  const data = Buffer.from('installateur')
  const sha256 = createHash('sha256').update(data).digest('hex')
  const latest = { version: '9.0.0', file: 'Setup.exe', size: data.length, sha256, notes: 'n' }
  const publish = (patch = {}): string => { const dir = tempDir(); put(join(dir, 'latest.json'), JSON.stringify({ ...latest, ...patch })); put(join(dir, 'Setup.exe'), data); return dir }
  it('accepte https ou un dossier, rien d’autre', () => {
    expect([checkSource(''), checkSource(' https://x.fr/a '), checkSource('D:\\maj')]).toEqual(['', 'https://x.fr/a/', 'D:\\maj'])
    for (const source of ['http://x.fr', 'file:///c:/x', 'maj', 'ftp://x']) expect(() => checkSource(source), source).toThrow('https://')
  })
  it('compare les versions et vérifie l’empreinte', async () => {
    const source = publish()
    expect(await findUpdate(source, '9.0.0')).toBeNull(); expect(await findUpdate(source, '10.0.0')).toBeNull()
    const info = (await findUpdate(source, '8.9.0'))!
    const steps: number[] = []
    const path = await downloadUpdate(source, info, join(source, 'sortie'), fetch, (done) => steps.push(done)); expect(steps.at(-1)).toBe(1)
    expect(await isIntact(path, sha256)).toBe(true)
    writeFileSync(path, 'x'); expect(await isIntact(path, sha256)).toBe(false)
  })
  it('refuse un fichier altéré, un nom piégé ou une description incomplète', async () => {
    const altered = publish({ sha256: 'a'.repeat(64) })
    await expect(downloadUpdate(altered, (await findUpdate(altered, '1.0.0'))!, join(altered, 's'))).rejects.toThrow('ne correspond pas')
    expect(readdirSync(join(altered, 's'))).toEqual([])
    for (const patch of [{ file: '..\\x.exe' }, { file: 'x.bat' }, { version: 'x' }, { sha256: '' }, { size: -1 }]) await expect(findUpdate(publish(patch), '1.0.0')).rejects.toThrow('incorrect')
    await expect(findUpdate('', '1.0.0')).rejects.toThrow('où chercher'); await expect(findUpdate(tempDir(), '1.0.0')).rejects.toThrow('Impossible')
  })
  it('passe par https et signale les erreurs du serveur', async () => {
    const fetcher = vi.fn(async (url: URL | string | Request) => new Response(String(url).endsWith('.json') ? JSON.stringify(latest) : new Uint8Array(data)))
    const info = (await findUpdate('https://x.fr/a/', '1.0.0', fetcher as typeof fetch))!
    expect(existsSync(await downloadUpdate('https://x.fr/a/', info, tempDir(), fetcher as typeof fetch))).toBe(true)
    expect(fetcher.mock.calls.map((c) => String(c[0]))).toEqual(['https://x.fr/a/latest.json', 'https://x.fr/a/Setup.exe'])
    await expect(findUpdate('https://x.fr/', '1.0.0', (async () => new Response('', { status: 404 })) as typeof fetch)).rejects.toThrow('404')
  })
})

it('entretien de la base', () => {
  const library = tempLibrary(tempDir())
  for (let i = 0; i < 500; i++) library.notify('info', 'x'.repeat(500), String(i))
  library.clearNotifications()
  expect(library.status().problems).toEqual([])
  library.optimize()
  expect(library.status().free).toBe(0)
  const copy = join(tempDir(), 'copie.db'); library.exportTo(copy); expect(existsSync(copy)).toBe(true)
  library.run('PRAGMA foreign_keys = OFF'); library.run('INSERT INTO favorites (profile_id, game_id) VALUES (1, 999)')
  expect(library.status().problems).toHaveLength(1)
})
