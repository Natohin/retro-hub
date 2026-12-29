import { createHash, randomBytes } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { crc32 } from 'node:zlib'
import type { Game, Mod, ModCheck, ModDraft, ModEdit, ModHistoryEntry, ModdingState, ModProfile, ModRequirement, RomInfo } from '@shared/types'
import { openZip, safeRelative } from './archive'
import type { Library } from './database'
import { extOf } from './detect'
import { UserError } from './errors'
import { applyPatch, createBps, hex, inspectPatch, MAX_ROM, PATCH_EXTENSIONS } from './patches'

const MANIFEST = 'retrohub-mod.json'
/** Feuilles et archives : le patch vise un fichier interne que l'on ne peut pas désigner sans ambiguïté. */
const UNPATCHABLE = new Set(['cue', 'gdi', 'm3u', '7z', 'rar', 'chd', 'cso', 'rvz', 'gcz', 'wia', 'wbfs', 'ciso'])
const EXECUTABLES = /\.(exe|dll|com|scr|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|msi|msp|lnk|url|reg|jar|cpl|sys|pif)$/i
const DOCUMENTS = /\.(txt|md|nfo|diz|html?|pdf|png|jpe?g|gif|url)$/i

export interface SourceFile { name: string; size: number; read(): Promise<Buffer> }
interface Stored { mod: Mod; folder: string; fingerprint: string }
interface Applied { profileId: number; signature: string; rom: string; sourceSize: number; sourceTime: number }
interface Installed { id: number; path: string; backup: string; sha256: string; createdDir: string }

const sha = (data: Buffer): string => createHash('sha256').update(data).digest('hex')
const shaFile = async (path: string): Promise<string> => sha(await readFile(path))
const inside = (outer: string, inner: string): boolean => { const r = relative(resolve(outer), resolve(inner)); return !r.startsWith('..') && !isAbsolute(r) }
export const slug = (name: string): string => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mod'

export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(/[^0-9]+/).filter(Boolean).map(Number))
  for (let i = 0; i < Math.max(x!.length, y!.length); i++) {
    const difference = (x![i] ?? 0) - (y![i] ?? 0)
    if (difference) return Math.sign(difference)
  }
  return 0
}

/** Écrit à côté puis renomme : jamais de fichier à moitié écrit. */
async function place(path: string, data: Buffer): Promise<void> {
  const temporary = `${path}.rh-tmp`
  try {
    await writeFile(temporary, data)
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw new UserError('MOD_FAILED', `Écriture impossible (${path}) : ${(error as Error).message}`)
  }
}

export async function listFolder(root: string, folder = root): Promise<SourceFile[]> {
  const found: SourceFile[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) found.push(...await listFolder(root, path))
    else if (entry.isFile()) found.push({ name: safeRelative(relative(root, path)), size: (await stat(path)).size, read: () => readFile(path) })
    if (found.length > 20_000) throw new UserError('BAD_MOD', 'Ce dossier contient trop de fichiers.')
  }
  return found
}

export async function openSource(path: string): Promise<SourceFile[]> {
  if ((await stat(path)).isDirectory()) return listFolder(path)
  if (extOf(path) === 'zip') return (await openZip(path)).map((e) => ({ name: e.name, size: e.size, read: async () => e.read() }))
  return [{ name: basename(path), size: (await stat(path)).size, read: () => readFile(path) }]
}

export class ModManager {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly library: Library, private readonly root: string, private readonly gameExtensions: Set<string>,
    private readonly isRunning: (gameId: number) => boolean
  ) {}

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }
  private requireStopped(gameId: number): void {
    if (this.isRunning(gameId)) throw new UserError('BUSY', 'Fermez le jeu avant de changer ses mods.')
  }
  private log(game: Game, action: string, detail: string): void {
    this.library.run('INSERT INTO mod_history (game_id, game_title, at, action, detail) VALUES (?, ?, ?, ?, ?)', game.id, game.title, Date.now(), action, detail)
  }

  // ─── Lecture ─────────────────────────────────────────────
  private stored(gameId: number): Stored[] {
    return this.library.all('SELECT * FROM mods WHERE game_id = ? ORDER BY name COLLATE NOCASE, id', gameId).map((r) => ({
      folder: join(this.root, String(r.folder)), fingerprint: String(r.fingerprint),
      mod: {
        id: Number(r.id), kind: r.kind as Mod['kind'], key: String(r.key), name: String(r.name), version: String(r.version), author: String(r.author),
        description: String(r.description), requires: JSON.parse(String(r.requires)) as ModRequirement[], conflicts: JSON.parse(String(r.conflicts)) as string[],
        files: Number(r.files), size: Number(r.size), detail: String(r.detail), targetDir: String(r.target_dir), addedAt: Number(r.added_at)
      }
    }))
  }
  private profiles(gameId: number): ModProfile[] {
    const items = this.library.all('SELECT i.* FROM mod_profile_items i JOIN mod_profiles p ON p.id = i.profile_id WHERE p.game_id = ? ORDER BY i.position', gameId)
    return this.library.all('SELECT id, name FROM mod_profiles WHERE game_id = ? ORDER BY name COLLATE NOCASE', gameId).map((r) => ({
      id: Number(r.id), name: String(r.name), modIds: items.filter((i) => i.profile_id === r.id).map((i) => Number(i.mod_id))
    }))
  }
  private applied(gameId: number): Applied | null {
    const r = this.library.all('SELECT * FROM mod_states WHERE game_id = ?', gameId)[0]
    return r ? { profileId: Number(r.profile_id), signature: String(r.signature), rom: String(r.rom), sourceSize: Number(r.source_size), sourceTime: Number(r.source_time) } : null
  }
  private select(gameId: number, ids: number[]): Stored[] {
    const all = this.stored(gameId)
    return ids.map((id) => all.find((s) => s.mod.id === id) ?? (() => { throw new UserError('NOT_FOUND', 'Un mod de ce profil n’existe plus.') })())
  }
  private signature(mods: Stored[]): string {
    return sha(Buffer.from(mods.map((s) => `${s.mod.id}:${s.fingerprint}:${s.mod.targetDir}`).join('|')))
  }
  moddedGames(): number[] { return this.library.all('SELECT game_id FROM mod_states').map((r) => Number(r.game_id)) }
  modCounts(): Record<number, number> {
    return Object.fromEntries(this.library.all('SELECT game_id, COUNT(*) AS n FROM mods GROUP BY game_id').map((r) => [Number(r.game_id), Number(r.n)]))
  }

  state(gameId: number): ModdingState {
    const profiles = this.profiles(gameId)
    const applied = this.applied(gameId)
    const active = profiles.find((p) => p.id === applied?.profileId)
    const history: ModHistoryEntry[] = this.library.all('SELECT * FROM mod_history WHERE game_id = ? ORDER BY id DESC LIMIT 100', gameId).map((r) => ({
      id: Number(r.id), gameTitle: String(r.game_title), at: Number(r.at), action: String(r.action), detail: String(r.detail)
    }))
    return {
      profiles, history, mods: this.stored(gameId).map((s) => s.mod), activeProfile: active?.id ?? null,
      dirty: active !== undefined && this.signature(this.select(gameId, active.modIds)) !== applied!.signature
    }
  }

  // ─── Ajout ───────────────────────────────────────────────
  private async contents(source: string): Promise<{ manifest: Record<string, unknown>; patch: SourceFile | null; files: SourceFile[] }> {
    let all: SourceFile[]
    try { all = await openSource(source) } catch (error) {
      throw error instanceof UserError ? error : new UserError('BAD_MOD', `Lecture impossible : ${(error as Error).message}`)
    }
    if (all.reduce((sum, f) => sum + f.size, 0) > 4 * 1024 ** 3) throw new UserError('BAD_MOD', 'Ce mod dépasse 4 Go.')
    // Beaucoup d'archives enferment tout dans un seul dossier : on l'ignore pour trouver le manifeste.
    const manifestFile = all.filter((f) => basename(f.name) === MANIFEST).sort((a, b) => a.name.length - b.name.length)[0]
    const prefix = manifestFile ? manifestFile.name.slice(0, -MANIFEST.length) : ''
    const files = all.filter((f) => f !== manifestFile && f.name.startsWith(prefix)).map((f) => ({ ...f, name: f.name.slice(prefix.length) }))
    let manifest: Record<string, unknown> = {}
    if (manifestFile) {
      try { manifest = JSON.parse((await manifestFile.read()).toString('utf8').replace(/^\uFEFF/, '')) as Record<string, unknown> }
      catch { throw new UserError('BAD_MOD', `Le fichier ${MANIFEST} de ce mod est illisible.`) }
    }
    const patches = files.filter((f) => PATCH_EXTENSIONS.includes(extOf(f.name)))
    const others = files.filter((f) => !patches.includes(f) && !DOCUMENTS.test(f.name))
    if (patches.length > 1 && others.length === 0) throw new UserError('BAD_MOD', `Cette archive contient ${patches.length} patches. Extrayez-la et choisissez celui qu’il vous faut : ${patches.slice(0, 5).map((p) => p.name).join(', ')}.`)
    const program = files.find((f) => EXECUTABLES.test(f.name))
    const patch = patches.length === 1 && others.length === 0 ? patches[0]! : null
    if (!patch && program) throw new UserError('BAD_MOD', `Ce mod contient un programme (${program.name}). RETRO HUB n’installe que des données.`)
    if (!patch && files.length === 0) throw new UserError('BAD_MOD', 'Aucun fichier à installer dans ce mod.')
    return { manifest, patch, files }
  }

  async inspect(source: string): Promise<ModDraft> {
    const { manifest, patch, files } = await this.contents(source)
    const text = (value: unknown, max = 200): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')
    const base = basename(source, (await stat(source)).isDirectory() ? '' : extname(source))
    const version = /(?:^|[\s_(-])v?(\d+(?:\.\d+)+)/i.exec(base)?.[1] ?? /(?:^|[\s_(-])v(\d+)/i.exec(base)?.[1]
    const name = text(manifest.name, 120) || base.replace(/[\s_(-]*v?\d+(?:\.\d+)+\)?/i, '').replace(/_/g, ' ').trim() || base
    const requires = (Array.isArray(manifest.requires) ? manifest.requires : []) as { id?: unknown; version?: unknown }[]
    const chosen = patch ? [patch] : files
    return {
      source, kind: patch ? 'patch' : 'files', name, key: slug(text(manifest.id, 80) || name), version: text(manifest.version, 30) || version || '1.0', author: text(manifest.author),
      description: text(manifest.description, 2000), conflicts: (Array.isArray(manifest.conflicts) ? manifest.conflicts : []).map((c) => slug(text(c))).slice(0, 50),
      requires: requires.map((r) => ({ key: text(r?.id, 80), minVersion: text(r?.version, 30) })).filter((r) => r.key).map((r) => ({ ...r, key: slug(r.key) })).slice(0, 50),
      files: chosen.length, size: chosen.reduce((sum, f) => sum + f.size, 0),
      detail: patch ? inspectPatch(await patch.read()).format : files.slice(0, 4).map((f) => f.name).join(', ') + (files.length > 4 ? '…' : '')
    }
  }

  private checkTarget(targetDir: string): string {
    const target = resolve(targetDir)
    if (!targetDir || !isAbsolute(targetDir) || !existsSync(target)) throw new UserError('INVALID', 'Choisissez le dossier où installer ce mod.')
    const real = realpathSync(target)
    const system = [process.env.SystemRoot, process.env.ProgramData].filter((p): p is string => Boolean(p))
    if (real === parse(real).root || system.some((p) => inside(p, real))) throw new UserError('INVALID', 'Choisissez un dossier précis, en dehors de Windows et de la racine du disque.')
    if (inside(this.root, real) || inside(real, this.root)) throw new UserError('INVALID', 'Choisissez un dossier en dehors des données de RETRO HUB.')
    return target
  }

  /** Le mod est copié dans RETRO HUB ; rien n'est encore appliqué au jeu. */
  add(gameId: number, draft: ModDraft, targetDir: string): Promise<number> {
    return this.exclusive(async () => {
      const game = this.library.game(gameId)
      const { patch, files } = await this.contents(draft.source)
      const kind = patch ? 'patch' : 'files'
      const target = kind === 'files' ? this.checkTarget(targetDir) : ''
      const key = slug(draft.key || draft.name)
      if (this.stored(gameId).some((s) => s.mod.key === key && s.mod.version === draft.version)) throw new UserError('INVALID', `${draft.name} ${draft.version} est déjà dans la liste. Changez la version pour garder les deux.`)
      const folder = join('library', String(gameId), `${key.slice(0, 40)}-${randomBytes(4).toString('hex')}`)
      const chosen = patch ? [{ ...patch, name: `patch.${extOf(patch.name)}` }] : files
      const hashes: string[] = []
      let detail = draft.detail
      try {
        for (const file of chosen) {
          const data = await file.read()
          if (patch) detail = inspectPatch(data).format
          const path = join(this.root, folder, file.name)
          await mkdir(dirname(path), { recursive: true })
          await writeFile(path, data)
          hashes.push(`${file.name}\0${sha(data)}`)
        }
      } catch (error) {
        await rm(join(this.root, folder), { recursive: true, force: true })
        throw error instanceof UserError ? error : new UserError('MOD_FAILED', `Copie du mod impossible : ${(error as Error).message}`)
      }
      const id = this.library.insert(`INSERT INTO mods (game_id, key, name, version, author, description, kind, detail, requires, conflicts, folder, fingerprint, files, size, target_dir, added_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, gameId, key, draft.name, draft.version, draft.author, draft.description, kind, detail,
        JSON.stringify(draft.requires), JSON.stringify(draft.conflicts), folder, sha(Buffer.from(hashes.sort().join('\n'))), chosen.length, chosen.reduce((n, f) => n + f.size, 0), target, Date.now())
      this.log(game, 'Mod ajouté', `${draft.name} ${draft.version}`)
      return id
    })
  }

  update(gameId: number, modId: number, edit: ModEdit): void {
    const { mod } = this.select(gameId, [modId])[0]!
    if (this.stored(gameId).some((s) => s.mod.id !== modId && s.mod.key === mod.key && s.mod.version === edit.version)) throw new UserError('INVALID', 'Cette version existe déjà.')
    this.library.run('UPDATE mods SET name = ?, version = ?, author = ?, description = ?, requires = ? WHERE id = ?', edit.name, edit.version, edit.author, edit.description, JSON.stringify(edit.requires), modId)
  }

  remove(gameId: number, modId: number): Promise<void> {
    return this.exclusive(async () => {
      const game = this.library.game(gameId)
      const { mod, folder } = this.select(gameId, [modId])[0]!
      const applied = this.applied(gameId)
      if (applied && this.library.all('SELECT 1 FROM mod_applied WHERE game_id = ? AND mod_id = ?', gameId, modId).length) throw new UserError('INVALID', 'Ce mod est appliqué. Revenez à l’original ou désactivez-le puis appliquez avant de le supprimer.')
      await rm(folder, { recursive: true, force: true })
      this.library.run('DELETE FROM mods WHERE id = ?', modId)
      this.log(game, 'Mod supprimé', `${mod.name} ${mod.version}`)
    })
  }

  // ─── Profils ─────────────────────────────────────────────
  saveProfile(gameId: number, id: number | null, name: string, modIds: number[]): number {
    this.library.game(gameId)
    this.select(gameId, modIds)
    if (this.profiles(gameId).some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw new UserError('INVALID', 'Ce nom est déjà utilisé.')
    return this.library.transaction(() => {
      let target = id
      if (target === null) target = this.library.insert('INSERT INTO mod_profiles (game_id, name) VALUES (?, ?)', gameId, name)
      else if (!this.library.run('UPDATE mod_profiles SET name = ? WHERE id = ? AND game_id = ?', name, target, gameId)) throw new UserError('NOT_FOUND', 'Ce profil n’existe plus.')
      this.library.run('DELETE FROM mod_profile_items WHERE profile_id = ?', target)
      ;[...new Set(modIds)].forEach((mod, position) => this.library.run('INSERT INTO mod_profile_items VALUES (?, ?, ?)', target, mod, position))
      return target
    })
  }
  deleteProfile(gameId: number, id: number): void {
    if (this.applied(gameId)?.profileId === id) throw new UserError('INVALID', 'Ce profil est appliqué. Revenez d’abord à l’original.')
    this.library.run('DELETE FROM mod_profiles WHERE id = ? AND game_id = ?', id, gameId)
  }

  // ─── Vérification ────────────────────────────────────────
  private async files(stored: Stored): Promise<{ name: string; path: string }[]> {
    const names = await listFolder(stored.folder).catch(() => [] as SourceFile[])
    const lines = await Promise.all(names.map(async (f) => `${f.name}\0${sha(await f.read())}`))
    if (sha(Buffer.from(lines.sort().join('\n'))) !== stored.fingerprint) throw new UserError('MOD_FAILED', `Les fichiers de « ${stored.mod.name} » ont été modifiés ou effacés. Supprimez ce mod puis ajoutez-le à nouveau.`)
    return names.map((f) => ({ name: f.name, path: join(stored.folder, f.name) }))
  }

  private async rom(game: Game): Promise<{ data: Buffer; name: string }> {
    const ext = extOf(game.path)
    if (!existsSync(game.path)) throw new UserError('GAME_MISSING', `Le fichier du jeu est introuvable : ${game.path}`)
    if (UNPATCHABLE.has(ext)) throw new UserError('MOD_FAILED', `Un patch ne peut pas s’appliquer à un fichier .${ext}. Utilisez la version non compressée du jeu, en un seul fichier.`)
    const base = basename(game.path, extname(game.path))
    if (ext === 'zip') {
      const games = (await openZip(game.path)).filter((e) => this.gameExtensions.has(extOf(e.name)) && extOf(e.name) !== 'zip')
      if (games.length !== 1) throw new UserError('MOD_FAILED', 'Cette archive ne contient pas un jeu unique. Extrayez le jeu à patcher.')
      return { data: games[0]!.read(), name: `${base}.${extOf(games[0]!.name)}` }
    }
    if ((await stat(game.path)).size > MAX_ROM) throw new UserError('MOD_FAILED', 'Les patches sont limités aux jeux de 512 Mo.')
    return { data: await readFile(game.path), name: basename(game.path) }
  }

  /** Vérifie tout sans rien écrire sur le disque, y compris l'application des patches en mémoire. */
  private async prepare(game: Game, mods: Stored[]): Promise<{ checks: ModCheck[]; output: { data: Buffer; name: string } | null }> {
    const checks: ModCheck[] = []
    const add = (level: ModCheck['level'], label: string, detail: string): void => { checks.push({ level, label, detail }) }
    mods.forEach(({ mod }, position) => {
      const twin = mods.findIndex((o) => o.mod.key === mod.key)
      if (twin < position) add('error', mod.name, `Deux versions sont activées : ${mods[twin]!.mod.version} et ${mod.version}.`)
      for (const need of mod.requires) {
        const at = mods.findIndex((o) => o.mod.key === need.key && compareVersions(o.mod.version, need.minVersion) >= 0)
        const wanted = `${need.key}${need.minVersion ? ` ${need.minVersion} ou plus` : ''}`
        if (at < 0) add('error', mod.name, `Demande le mod « ${wanted} », absent ou désactivé.`)
        else if (at > position) add('error', mod.name, `Doit être placé après « ${mods[at]!.mod.name} ».`)
      }
      for (const { mod: other } of mods) if (other.id !== mod.id && mod.conflicts.includes(other.key)) add('error', mod.name, `Incompatible avec « ${other.name} ».`)
    })
    const owners = new Map<string, string>()
    let output: { data: Buffer; name: string } | null = null
    const ranges: { name: string; ranges: [number, number][] }[] = []
    for (const stored of mods) {
      const { mod } = stored
      try {
        const files = await this.files(stored)
        if (mod.kind === 'files') {
          const target = this.checkTarget(mod.targetDir)
          const shared = new Set<string>()
          for (const { name } of files) {
            const path = join(target, name).toLowerCase()
            if (owners.has(path)) shared.add(owners.get(path)!)
            owners.set(path, mod.name)
          }
          for (const other of shared) add('warning', mod.name, `Remplace des fichiers de « ${other} » : le dernier de la liste l’emporte.`)
          add('ok', mod.name, `${files.length} fichier(s) vers ${target}`)
        } else {
          const patch = await readFile(files[0]!.path)
          const info = inspectPatch(patch)
          output ??= await this.rom(game)
          output = { ...output, data: applyPatch(output.data, patch) }
          for (const other of ranges) {
            if (info.ranges.some(([a, b]) => other.ranges.some(([c, d]) => a < d && c < b))) add('warning', mod.name, `Modifie les mêmes zones que « ${other.name} » : le résultat peut être défectueux.`)
          }
          ranges.push({ name: mod.name, ranges: info.ranges })
          if (info.sourceCrc === null) add('warning', mod.name, 'Le format IPS ne permet pas de vérifier que le patch correspond à votre version du jeu.')
          else add('ok', mod.name, `Patch ${info.format} vérifié pour ce jeu`)
        }
      } catch (error) {
        add('error', mod.name, (error as Error).message)
      }
    }
    if (mods.length === 0) add('ok', 'Aucun mod activé', 'Le jeu restera identique à l’original.')
    return { checks, output }
  }

  async check(gameId: number, modIds: number[]): Promise<ModCheck[]> {
    return (await this.prepare(this.library.game(gameId), this.select(gameId, modIds))).checks
  }

  // ─── Application ─────────────────────────────────────────
  buildDirs(gameId: number): string[] {
    return this.library.all('SELECT id FROM mod_profiles WHERE game_id = ?', gameId).map((r) => this.buildDir(gameId, Number(r.id)))
  }
  private buildDir(gameId: number, profileId: number): string { return join(this.root, 'builds', String(gameId), String(profileId)) }

  /** Applique un profil, ou rend le jeu original avec `null`. */
  apply(gameId: number, profileId: number | null): Promise<string[]> {
    return this.exclusive(async () => {
      this.requireStopped(gameId)
      const game = this.library.game(gameId)
      if (profileId === null) {
        const notes = await this.withdraw(game)
        this.log(game, 'Retour à l’original', notes.join(' '))
        return notes
      }
      const profile = this.profiles(gameId).find((p) => p.id === profileId)
      if (!profile) throw new UserError('NOT_FOUND', 'Ce profil n’existe plus.')
      const mods = this.select(gameId, profile.modIds)
      const { checks, output } = await this.prepare(game, mods)
      const errors = checks.filter((c) => c.level === 'error')
      if (errors.length) throw new UserError('MOD_FAILED', `Rien n’a été appliqué. ${errors.map((e) => `${e.label} : ${e.detail}`).join(' ')}`)

      const notes = await this.withdraw(game)
      try {
        let rom = ''
        if (output) {
          rom = join(this.buildDir(gameId, profileId), output.name)
          await mkdir(dirname(rom), { recursive: true })
          await place(rom, output.data)
        }
        for (const stored of mods.filter((s) => s.mod.kind === 'files')) await this.install(gameId, stored)
        const source = existsSync(game.path) ? await stat(game.path) : { size: 0, mtimeMs: 0 }
        this.library.transaction(() => {
          this.library.run('INSERT INTO mod_states VALUES (?, ?, ?, ?, ?, ?)', gameId, profileId, this.signature(mods), rom, source.size, Math.round(source.mtimeMs))
          for (const { mod } of mods) this.library.run('INSERT INTO mod_applied VALUES (?, ?)', gameId, mod.id)
        })
      } catch (error) {
        await this.withdraw(game)
        this.log(game, 'Échec, original rétabli', (error as Error).message)
        throw error
      }
      this.log(game, `Profil « ${profile.name} » appliqué`, mods.map((s) => `${s.mod.name} ${s.mod.version}`).join(', ') || 'aucun mod')
      return notes
    })
  }

  private async install(gameId: number, stored: Stored): Promise<void> {
    const target = this.checkTarget(stored.mod.targetDir)
    for (const file of await this.files(stored)) {
      const path = join(target, file.name)
      if (this.library.all('SELECT 1 FROM mod_files WHERE path = ? COLLATE NOCASE AND game_id <> ?', path, gameId).length) {
        throw new UserError('MOD_FAILED', `${path} est déjà remplacé par un mod d’un autre jeu. Revenez d’abord à l’original pour cet autre jeu.`)
      }
      const data = await readFile(file.path)
      let backup = ''
      if (existsSync(path)) {
        // Un lien pourrait mener hors du dossier choisi.
        if (!inside(realpathSync(target), realpathSync(path))) throw new UserError('MOD_FAILED', `${path} mène hors du dossier choisi.`)
        backup = join('originals', String(gameId), `${randomBytes(8).toString('hex')}_${basename(path)}`)
        await mkdir(dirname(join(this.root, backup)), { recursive: true })
        await copyFile(path, join(this.root, backup))
        if (await shaFile(join(this.root, backup)) !== await shaFile(path)) throw new UserError('MOD_FAILED', `La copie de l’original a échoué : ${path}`)
      }
      // Windows renvoie ce chemin avec un préfixe « \\?\ » qui fausserait les comparaisons.
      const createdDir = ((await mkdir(dirname(path), { recursive: true })) ?? '').replace(/^\\\\\?\\/, '')
      if (!inside(realpathSync(target), realpathSync(dirname(path)))) throw new UserError('MOD_FAILED', `${dirname(path)} mène hors du dossier choisi.`)
      // Noté avant l'écriture : une coupure de courant ne peut pas laisser un fichier inconnu.
      this.library.run('INSERT INTO mod_files (game_id, path, backup, sha256, created_dir) VALUES (?, ?, ?, ?, ?)', gameId, path, backup, sha(data), createdDir)
      await place(path, data)
    }
  }

  /** Retire tout ce qui a été installé et remet les fichiers d'origine, du dernier au premier. */
  private async withdraw(game: Game): Promise<string[]> {
    const notes: string[] = []
    const rows: Installed[] = this.library.all('SELECT * FROM mod_files WHERE game_id = ? ORDER BY id DESC', game.id).map((r) => ({
      id: Number(r.id), path: String(r.path), backup: String(r.backup), sha256: String(r.sha256), createdDir: String(r.created_dir)
    }))
    for (const row of rows) {
      const backup = row.backup && join(this.root, row.backup)
      if (backup && !existsSync(backup)) throw new UserError('MOD_FAILED', `La copie de l’original est introuvable : ${backup}. ${row.path} n’a pas été touché.`)
      const original = backup ? await readFile(backup) : null
      if (existsSync(row.path)) {
        const current = await shaFile(row.path)
        if (original ? current === sha(original) : false) { /* déjà en place */ }
        else {
          if (current !== row.sha256) {
            const kept = join(this.root, 'originals', String(game.id), 'modifies', `${Date.now()}_${basename(row.path)}`)
            await mkdir(dirname(kept), { recursive: true })
            await copyFile(row.path, kept)
            notes.push(`${basename(row.path)} avait changé depuis : votre version est conservée dans ${kept}.`)
          }
          if (original) await place(row.path, original)
          else try { await rm(row.path) } catch (error) { throw new UserError('MOD_FAILED', `Suppression impossible (${row.path}) : ${(error as Error).message}`) }
        }
      } else if (original) {
        await mkdir(dirname(row.path), { recursive: true })
        await place(row.path, original)
      }
      this.library.run('DELETE FROM mod_files WHERE id = ?', row.id)
      if (backup) await rm(backup, { force: true })
      // Ne retire que les dossiers créés par RETRO HUB, et seulement s'ils sont vides.
      if (row.createdDir) for (let dir = dirname(row.path); inside(row.createdDir, dir); dir = dirname(dir)) { try { await rmdir(dir) } catch { break } }
    }
    const applied = this.applied(game.id)
    // Seule la copie du jeu est effacée : les sauvegardes créées à côté restent.
    if (applied?.rom && inside(join(this.root, 'builds'), applied.rom)) await rm(applied.rom, { force: true })
    this.library.transaction(() => {
      this.library.run('DELETE FROM mod_states WHERE game_id = ?', game.id)
      this.library.run('DELETE FROM mod_applied WHERE game_id = ?', game.id)
    })
    return notes
  }

  /** Au démarrage : annule une installation interrompue par une coupure. Renvoie les jeux remis en état. */
  recover(): Promise<string[]> {
    return this.exclusive(async () => {
      const titles: string[] = []
      for (const row of this.library.all('SELECT DISTINCT game_id FROM mod_files WHERE game_id NOT IN (SELECT game_id FROM mod_states)')) {
        const game = this.library.game(Number(row.game_id))
        await this.withdraw(game)
        this.log(game, 'Installation interrompue, original rétabli', '')
        titles.push(game.title)
      }
      return titles
    })
  }

  /** Avant de retirer un jeu : fichiers d'origine rétablis, mods importés effacés, sauvegardes gardées. */
  forget(gameId: number): Promise<void> {
    return this.exclusive(async () => {
      this.requireStopped(gameId)
      await this.withdraw(this.library.game(gameId))
      await rm(join(this.root, 'library', String(gameId)), { recursive: true, force: true })
    })
  }

  /** Fichier à donner à l'émulateur : l'original, ou sa copie modifiée. */
  async launchPath(game: Game): Promise<string> {
    const applied = this.applied(game.id)
    if (!applied?.rom) return game.path
    const source = existsSync(game.path) ? await stat(game.path) : null
    if (!existsSync(applied.rom) || (source && (source.size !== applied.sourceSize || Math.round(source.mtimeMs) !== applied.sourceTime))) {
      throw new UserError('MOD_STALE', 'Le jeu original ou sa copie modifiée a changé. Appliquez à nouveau le profil dans le Modding Studio.')
    }
    return applied.rom
  }

  // ─── Outils ──────────────────────────────────────────────
  async info(gameId: number): Promise<RomInfo> {
    const game = this.library.game(gameId)
    const { data, name } = await this.rom(game)
    return { file: name, size: data.length, crc32: hex(crc32(data)), sha1: createHash('sha1').update(data).digest('hex').toUpperCase(), modified: this.applied(gameId)?.rom || null }
  }

  /** Crée un patch BPS depuis une version modifiée du jeu, et l'ajoute aux mods. */
  async createPatch(gameId: number, modifiedPath: string, output: string): Promise<{ size: number }> {
    if ((await stat(modifiedPath)).size > MAX_ROM) throw new UserError('MOD_FAILED', 'Les patches sont limités aux jeux de 512 Mo.')
    const { data } = await this.rom(this.library.game(gameId))
    const modified = await readFile(modifiedPath)
    if (modified.equals(data)) throw new UserError('INVALID', 'Ce fichier est identique au jeu original.')
    const patch = createBps(data, modified)
    if (!applyPatch(data, patch).equals(modified)) throw new UserError('MOD_FAILED', 'Le patch créé ne redonne pas le bon résultat.')
    await place(output, patch)
    return { size: patch.length }
  }
}
