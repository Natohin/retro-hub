import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { PERMISSIONS, PLUGIN_API, type BrokenPlugin, type Permission, type PluginDraft, type PluginInfo, type PluginList, type PluginManifest } from '@shared/plugins'
import type { Platform } from '@shared/types'
import { safeRelative } from './archive'
import type { Library } from './database'
import { UserError } from './errors'
import { compareVersions, listFolder, openSource, type SourceFile } from './mods'

const MANIFEST = 'plugin.json'
const ALLOWED = new Set(['.js', '.mjs', '.json', '.md', '.txt', ''])
const MAX_FILES = 200
const MAX_SIZE = 10 * 1024 * 1024
const MAX_STORAGE = 1024 * 1024
/** Erreurs de suite avant désactivation. */
const MAX_ERRORS = 3

export interface PluginRuntime {
  emit(event: string, payload: unknown): void
  run(command: string): Promise<unknown>
  stop(): void
}
/** Exécute un plugin isolé. `onFault` : blocage ou arrêt brutal. `onError` : erreur non interceptée. */
export interface PluginHost {
  start(id: string, main: string, files: Map<string, Buffer>, call: (method: string, args: unknown[]) => Promise<unknown>,
    onFault: (message: string) => void, onError: (message: string) => void): Promise<PluginRuntime>
}
interface Loaded { manifest: PluginManifest; files: Map<string, Buffer>; fingerprint: string }
interface Row { enabled: boolean; fingerprint: string; permissions: string[]; error: string }

const bad = (message: string): never => { throw new UserError('BAD_PLUGIN', message) }
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 500)

export function parseManifest(raw: unknown): PluginManifest {
  const m = (raw && typeof raw === 'object' ? raw : bad('plugin.json doit contenir un objet.')) as Record<string, unknown>
  const text = (value: unknown, label: string, max: number, required = true): string => {
    if (value === undefined && !required) return ''
    return typeof value === 'string' && value.length <= max && (!required || value.trim()) ? value.trim() : bad(`plugin.json : « ${label} » est absent ou incorrect.`)
  }
  const id = (value: unknown, label: string): string => (typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,48}$/.test(value) ? value : bad(`plugin.json : « ${label} » n’accepte que des minuscules, chiffres et tirets.`))
  const version = (value: unknown, label: string): string => (typeof value === 'string' && /^\d+(\.\d+){0,3}$/.test(value) ? value : bad(`plugin.json : « ${label} » doit ressembler à 1.0.0.`))
  const list = (value: unknown, label: string): Record<string, unknown>[] => {
    if (value === undefined) return []
    return Array.isArray(value) && value.length <= 30 && value.every((v) => v !== null && v !== undefined) ? value : bad(`plugin.json : « ${label} » doit être une liste.`)
  }
  if (m.api !== PLUGIN_API) bad(`Ce plugin vise l’interface ${String(m.api)} ; cette version de RETRO HUB propose l’interface ${PLUGIN_API}.`)
  const permissions = (list(m.permissions, 'permissions') as unknown[]).map((p) => (typeof p === 'string' && Object.hasOwn(PERMISSIONS, p) ? (p as Permission) : bad(`Autorisation inconnue : ${String(p)}.`)))
  const main = safeRelative(text(m.main ?? 'main.js', 'main', 200))
  if (!/\.m?js$/.test(main)) bad('plugin.json : « main » doit être un fichier .js.')
  return {
    id: id(m.id, 'id'), name: text(m.name, 'name', 60), version: version(m.version, 'version'), author: text(m.author, 'author', 80, false),
    description: text(m.description, 'description', 500, false), main, permissions: [...new Set(permissions)],
    requires: list(m.requires, 'requires').map((r) => ({ id: id(r.id, 'requires.id'), version: version(r.version ?? '0', 'requires.version') })),
    commands: list(m.commands, 'commands').map((c) => ({ id: id(c.id, 'commands.id'), title: text(c.title, 'commands.title', 60) }))
  }
}

export class PluginManager {
  private readonly running = new Map<string, { runtime: PluginRuntime; manifest: PluginManifest; permissions: Set<string> }>()
  private readonly errors = new Map<string, number>()
  private readonly notified = new Map<string, number[]>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly library: Library, private readonly root: string, private readonly host: PluginHost, private readonly platforms: Platform[],
    private readonly changed: () => void, private readonly trash: (path: string) => Promise<void>
  ) {}

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }

  // ─── Fichiers ────────────────────────────────────────────
  private async read(source: SourceFile[]): Promise<Loaded> {
    const manifestFile = source.filter((f) => f.name === MANIFEST || f.name.endsWith(`/${MANIFEST}`)).sort((a, b) => a.name.length - b.name.length)[0]
      ?? bad('Aucun fichier plugin.json : ce n’est pas un plugin RETRO HUB.')
    const prefix = manifestFile.name.slice(0, -MANIFEST.length)
    const files = source.filter((f) => f.name.startsWith(prefix)).map((f) => ({ ...f, name: f.name.slice(prefix.length) }))
    if (files.length > MAX_FILES || files.reduce((n, f) => n + f.size, 0) > MAX_SIZE) bad('Ce plugin dépasse 200 fichiers ou 10 Mo.')
    const refused = files.find((f) => !ALLOWED.has(extname(f.name).toLowerCase()))
    if (refused) bad(`Type de fichier non autorisé dans un plugin : ${refused.name}.`)
    const contents = new Map<string, Buffer>()
    for (const file of files) contents.set(file.name, await file.read())
    let raw: unknown
    try { raw = JSON.parse(contents.get(MANIFEST)!.toString('utf8').replace(/^\uFEFF/, '')) } catch { bad('plugin.json n’est pas un JSON valide.') }
    const manifest = parseManifest(raw)
    if (!contents.has(manifest.main)) bad(`Le fichier ${manifest.main} est absent.`)
    const hash = createHash('sha256')
    for (const name of [...contents.keys()].sort()) hash.update(`${name}\0${createHash('sha256').update(contents.get(name)!).digest('hex')}\n`)
    return { manifest, files: contents, fingerprint: hash.digest('hex') }
  }
  private async load(id: string): Promise<Loaded> {
    if (!/^[a-z0-9-]+$/.test(id) || !existsSync(join(this.root, id))) throw new UserError('NOT_FOUND', 'Ce plugin n’est plus installé.')
    const loaded = await this.read(await listFolder(join(this.root, id)))
    return loaded.manifest.id === id ? loaded : bad(`Le dossier devrait s’appeler « ${loaded.manifest.id} ».`)
  }

  // ─── Base ────────────────────────────────────────────────
  private row(id: string): Row | null {
    const r = this.library.all('SELECT * FROM plugins WHERE id = ?', id)[0]
    return r ? { enabled: r.enabled === 1, fingerprint: String(r.fingerprint), permissions: JSON.parse(String(r.permissions)) as string[], error: String(r.error) } : null
  }
  private setRow(id: string, row: Row): void {
    this.library.run('INSERT INTO plugins VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (id) DO UPDATE SET enabled = ?2, fingerprint = ?3, permissions = ?4, error = ?5',
      id, row.enabled ? 1 : 0, row.fingerprint, JSON.stringify(row.permissions), row.error)
  }

  async list(): Promise<PluginList> {
    const found: Loaded[] = []
    const broken: BrokenPlugin[] = []
    for (const entry of existsSync(this.root) ? await readdir(this.root, { withFileTypes: true }) : []) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      try { found.push(await this.load(entry.name)) } catch (error) { broken.push({ folder: entry.name, problem: messageOf(error) }) }
    }
    const enabled = new Map(found.filter((f) => this.row(f.manifest.id)?.enabled).map((f) => [f.manifest.id, f.manifest.version]))
    const plugins = found.map(({ manifest, fingerprint }): PluginInfo => {
      const row = this.row(manifest.id)
      return { ...manifest, fingerprint, enabled: row?.enabled ?? false, running: this.running.has(manifest.id), error: row?.error ?? '', missing: this.missing(manifest, enabled) }
    })
    return { plugins: plugins.sort((a, b) => a.name.localeCompare(b.name, 'fr')), broken }
  }
  private missing(manifest: PluginManifest, enabled: Map<string, string>): string[] {
    return manifest.requires.filter((r) => !enabled.has(r.id) || compareVersions(enabled.get(r.id)!, r.version) < 0).map((r) => `${r.id} ${r.version}`)
  }

  // ─── Installation ────────────────────────────────────────
  async inspect(source: string): Promise<PluginDraft> {
    const { manifest } = await this.read(await openSource(source))
    const installed = await this.load(manifest.id).then((l) => l.manifest.version, () => (existsSync(join(this.root, manifest.id)) ? 'inconnue' : null))
    return { ...manifest, source, installed }
  }
  /** Installe sans rien exécuter : un plugin est toujours désactivé à l'arrivée. */
  install(source: string, replace: boolean): Promise<string> {
    return this.exclusive(async () => {
      const { manifest, files } = await this.read(await openSource(source))
      const target = join(this.root, manifest.id)
      const staging = join(this.root, `.installation-${manifest.id}`)
      if (existsSync(target) && !replace) throw new UserError('INVALID', 'Ce plugin est déjà installé.')
      await rm(staging, { recursive: true, force: true })
      try {
        for (const [name, data] of files) {
          await mkdir(dirname(join(staging, name)), { recursive: true })
          await writeFile(join(staging, name), data)
        }
        if (existsSync(target)) { this.turnOff(manifest.id, ''); await this.trash(target) }
        await rename(staging, target)
      } catch (error) {
        await rm(staging, { recursive: true, force: true })
        throw new UserError('BAD_PLUGIN', `Installation impossible : ${messageOf(error)}`)
      }
      this.setRow(manifest.id, { enabled: false, fingerprint: '', permissions: [], error: '' })
      this.changed()
      return manifest.id
    })
  }
  uninstall(id: string): Promise<void> {
    return this.exclusive(async () => {
      if (!/^[a-z0-9-]+$/.test(id)) throw new UserError('NOT_FOUND', 'Ce plugin n’est plus installé.')
      this.turnOff(id, '')
      if (existsSync(join(this.root, id))) await this.trash(join(this.root, id))
      this.library.run('DELETE FROM plugins WHERE id = ?', id)
      this.library.run('DELETE FROM plugin_data WHERE plugin_id = ?', id)
      this.changed()
    })
  }

  // ─── Activation ──────────────────────────────────────────
  /** `fingerprint` : ce que l'utilisateur a vu et accepté. Tout changement depuis annule l'accord. */
  enable(id: string, fingerprint: string): Promise<void> {
    return this.exclusive(async () => {
      if (this.running.has(id)) return
      const loaded = await this.load(id)
      if (loaded.fingerprint !== fingerprint) bad('Les fichiers de ce plugin viennent de changer. Relisez ses autorisations avant de l’activer.')
      this.checkRequirements(loaded.manifest)
      this.errors.delete(id)
      try { await this.launch(loaded) } catch (error) {
        this.setRow(id, { enabled: false, fingerprint, permissions: [], error: messageOf(error) })
        this.changed()
        throw new UserError('BAD_PLUGIN', `${loaded.manifest.name} n’a pas démarré : ${messageOf(error)}`)
      }
      this.setRow(id, { enabled: true, fingerprint, permissions: loaded.manifest.permissions, error: '' })
      this.changed()
    })
  }
  private checkRequirements(manifest: PluginManifest): void {
    const missing = this.missing(manifest, new Map([...this.running].map(([id, r]) => [id, r.manifest.version])))
    if (missing.length) bad(`${manifest.name} a besoin de : ${missing.join(', ')}. Installez et activez d’abord ces plugins.`)
  }
  private async launch({ manifest, files }: Loaded): Promise<void> {
    const { id } = manifest
    let failure = ''
    const runtime = await this.host.start(id, manifest.main, files, (method, args) => this.dispatch(id, manifest, method, args),
      (message) => { failure = message; this.fault(id, message) }, (message) => this.countError(id, message))
    if (failure) { runtime.stop(); throw new Error(failure) }
    this.running.set(id, { runtime, manifest, permissions: new Set(manifest.permissions) })
  }
  /** Au démarrage de RETRO HUB : seulement les plugins déjà acceptés, et inchangés depuis. */
  startAccepted(): Promise<void> {
    return this.exclusive(async () => {
      let waiting: Loaded[] = []
      for (const r of this.library.all('SELECT id FROM plugins WHERE enabled = 1 ORDER BY id')) {
        const id = String(r.id)
        try {
          const loaded = await this.load(id)
          if (loaded.fingerprint !== this.row(id)!.fingerprint) bad('ses fichiers ont changé depuis que vous l’avez accepté')
          waiting.push(loaded)
        } catch (error) { this.fault(id, messageOf(error)) }
      }
      // Les dépendances démarrent d'abord ; ce qui reste à la fin ne peut pas démarrer.
      while (waiting.length) {
        const versions = new Map([...this.running].map(([id, r]) => [id, r.manifest.version]))
        const ready = waiting.filter((w) => this.missing(w.manifest, versions).length === 0)
        if (ready.length === 0) { for (const w of waiting) this.fault(w.manifest.id, `dépendance manquante : ${this.missing(w.manifest, versions).join(', ')}`); break }
        for (const loaded of ready) try { await this.launch(loaded) } catch (error) { this.fault(loaded.manifest.id, messageOf(error)) }
        waiting = waiting.filter((w) => !ready.includes(w))
      }
      this.changed()
    })
  }
  /** Désactive aussi les plugins qui en dépendent. Renvoie leurs noms. */
  disable(id: string): Promise<string[]> {
    return this.exclusive(async () => { const others = this.turnOff(id, ''); this.changed(); return others })
  }
  private turnOff(id: string, error: string): string[] {
    const entry = this.running.get(id)
    this.running.delete(id)
    entry?.runtime.stop()
    const row = this.row(id)
    if (row) this.setRow(id, { ...row, enabled: false, error })
    return [...this.running.values()].filter((r) => r.manifest.requires.some((q) => q.id === id))
      .flatMap((r) => [r.manifest.name, ...this.turnOff(r.manifest.id, `« ${entry?.manifest.name ?? id} », dont il dépend, est désactivé.`)])
  }
  private fault(id: string, message: string): void {
    const name = this.running.get(id)?.manifest.name ?? id
    if (!this.running.has(id) && !this.row(id)?.enabled) return
    const others = this.turnOff(id, message)
    this.library.notify('error', `Plugin désactivé : ${name}`, message + (others.length ? ` Désactivés avec lui : ${others.join(', ')}.` : ''))
    this.changed()
  }
  private countError(id: string, message: string): void {
    const count = (this.errors.get(id) ?? 0) + 1
    this.errors.set(id, count)
    if (count >= MAX_ERRORS) this.fault(id, `${MAX_ERRORS} erreurs de suite. Dernière : ${message}`)
  }
  stopAll(): void {
    for (const { runtime } of this.running.values()) runtime.stop()
    this.running.clear()
  }

  // ─── Échanges avec les plugins ───────────────────────────
  async runCommand(id: string, command: string): Promise<string> {
    const entry = this.running.get(id)
    if (!entry?.manifest.commands.some((c) => c.id === command)) throw new UserError('NOT_FOUND', 'Cette commande n’est plus disponible.')
    try {
      const result = await entry.runtime.run(command)
      this.errors.delete(id)
      return typeof result === 'string' ? result.slice(0, 20_000) : ''
    } catch (error) {
      if (this.running.has(id)) this.countError(id, messageOf(error))
      throw new UserError('PLUGIN_ERROR', `${entry.manifest.name} : ${messageOf(error)}`)
    }
  }
  emitGame(event: 'game-started' | 'game-finished', gameId: number): void {
    const listeners = [...this.running.values()].filter((r) => r.permissions.has('events'))
    if (listeners.length === 0) return
    const { id, title, platformId, playSeconds, playCount } = this.library.game(gameId)
    for (const { runtime } of listeners) runtime.emit(event, { id, title, platform: this.platformName(platformId), playSeconds, playCount })
  }
  private platformName(id: string | null): string { return this.platforms.find((p) => p.id === id)?.name ?? '' }

  /** Seule porte d'entrée d'un plugin. L'autorisation est vérifiée ici, jamais dans le plugin. */
  private async dispatch(id: string, manifest: PluginManifest, method: string, args: unknown[]): Promise<unknown> {
    const need = (permission: Permission): void => { if (!manifest.permissions.includes(permission)) throw new Error(`Autorisation manquante : ${permission}`) }
    const text = (value: unknown, max: number): string => { if (typeof value !== 'string' || value.length > max) throw new Error(`Texte attendu, ${max} caractères au maximum`); return value }
    switch (method) {
      case 'games':
        need('library:read')
        return this.library.games().map((g) => ({
          id: g.id, title: g.title, platform: this.platformName(g.platformId), region: g.region, year: g.year, publisher: g.publisher, genre: g.genre, description: g.description,
          favorite: g.favorite, missing: g.missing, playSeconds: g.playSeconds, playCount: g.playCount, lastPlayedAt: g.lastPlayedAt, addedAt: g.addedAt
        }))
      case 'updateGame': {
        need('library:write')
        if (!Number.isSafeInteger(args[0])) throw new Error('Identifiant de jeu invalide')
        const game = this.library.game(args[0] as number)
        const patch = (args[1] ?? {}) as Record<string, unknown>
        const next = { ...game }
        if (patch.title !== undefined) next.title = text(patch.title, 200).trim() || game.title
        if (patch.publisher !== undefined) next.publisher = text(patch.publisher, 200)
        if (patch.genre !== undefined) next.genre = text(patch.genre, 200)
        if (patch.description !== undefined) next.description = text(patch.description, 5000)
        if (patch.year !== undefined) {
          if (patch.year !== null && !(Number.isSafeInteger(patch.year) && (patch.year as number) >= 1950 && (patch.year as number) <= 2100)) throw new Error('Année invalide')
          next.year = patch.year as number | null
        }
        this.library.updateGame(game.id, next)
        this.changed()
        return true
      }
      case 'notify': {
        need('notifications')
        const recent = (this.notified.get(id) ?? []).filter((t) => t > Date.now() - 60_000)
        if (recent.length >= 5) throw new Error('Cinq notifications par minute au maximum')
        this.notified.set(id, [...recent, Date.now()])
        this.library.notify('info', `${manifest.name} : ${text(args[0], 100)}`, text(args[1] ?? '', 500))
        this.changed()
        return true
      }
      case 'storageGet': {
        need('storage')
        const row = this.library.all('SELECT value FROM plugin_data WHERE plugin_id = ? AND key = ?', id, text(args[0], 100))[0]
        return row ? JSON.parse(String(row.value)) : null
      }
      case 'storageSet': {
        need('storage')
        const key = text(args[0], 100)
        const value = JSON.stringify(args[1] ?? null)
        const { used } = this.library.all('SELECT COALESCE(SUM(LENGTH(CAST(value AS BLOB))), 0) AS used FROM plugin_data WHERE plugin_id = ? AND key <> ?', id, key)[0]!
        if (Number(used) + Buffer.byteLength(value) > MAX_STORAGE) throw new Error('Limite de 1 Mo atteinte')
        this.library.run('INSERT OR REPLACE INTO plugin_data VALUES (?, ?, ?)', id, key, value)
        return true
      }
      default: throw new Error('Fonction inconnue')
    }
  }
}
