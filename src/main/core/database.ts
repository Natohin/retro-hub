import { existsSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import { DEFAULT_PREFS, readPrefs } from '@shared/prefs'
import type { GameProfile, PresetId, Values } from '@shared/tuning'
import type { ProfileCard } from '@shared/card'
import { choiceKey, cleanData, cleanLayout, targetById, type PadCheck, type PadChoice, type PadData, type PadFamily, type PadLayout, type PadProfile, type SeenPad } from '@shared/pads'
import type { PointerAim } from '@shared/pointer'
import type { BackupKind, Category, Emulator, EmulatorInput, Game, GameEdit, Notification, Prefs, Profile, ScanFolder, Session, DatabaseStatus } from '@shared/types'
import { UserError } from './errors'

/** Chaque entrée fait passer la base à la version suivante. Ne jamais modifier une entrée publiée. */
const MIGRATIONS = [`
  CREATE TABLE emulators (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, exe_path TEXT NOT NULL, args TEXT NOT NULL
  );
  CREATE TABLE emulator_platforms (
    emulator_id INTEGER NOT NULL REFERENCES emulators(id) ON DELETE CASCADE,
    platform_id TEXT NOT NULL, core TEXT NOT NULL DEFAULT '', is_default INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (emulator_id, platform_id)
  );
  CREATE UNIQUE INDEX one_default_per_platform ON emulator_platforms(platform_id) WHERE is_default = 1;
  CREATE TABLE games (
    id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE COLLATE NOCASE, title TEXT NOT NULL,
    platform_id TEXT, region TEXT NOT NULL DEFAULT '', year INTEGER, publisher TEXT NOT NULL DEFAULT '',
    genre TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    cover TEXT, cover_version INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0, missing INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL DEFAULT 0,
    emulator_id INTEGER REFERENCES emulators(id) ON DELETE SET NULL, launch_args TEXT NOT NULL DEFAULT '',
    added_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    emulator_name TEXT NOT NULL, started_at INTEGER NOT NULL, seconds INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX sessions_by_game ON sessions(game_id, started_at);
  CREATE TABLE scan_folders (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE COLLATE NOCASE, last_scan_at INTEGER);
  CREATE TABLE ignored (path TEXT PRIMARY KEY COLLATE NOCASE);
  CREATE TABLE notifications (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    created_at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
  );
`, `
  CREATE TABLE profiles (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, color TEXT NOT NULL, prefs TEXT NOT NULL DEFAULT '{}'
  );
  INSERT INTO profiles (id, name, color) VALUES (1, 'Joueur 1', '#6a47d6');
  CREATE TABLE favorites (
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, PRIMARY KEY (profile_id, game_id)
  ) WITHOUT ROWID;
  INSERT INTO favorites SELECT 1, id FROM games WHERE favorite = 1;
  ALTER TABLE games DROP COLUMN favorite;
  CREATE TABLE new_sessions (
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    emulator_name TEXT NOT NULL, started_at INTEGER NOT NULL, seconds INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO new_sessions SELECT id, 1, game_id, emulator_name, started_at, seconds FROM sessions;
  DROP TABLE sessions;
  ALTER TABLE new_sessions RENAME TO sessions;
  CREATE INDEX sessions_by_game ON sessions(game_id, profile_id, started_at);
  CREATE TABLE categories (
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE, UNIQUE (profile_id, name)
  );
  CREATE TABLE game_categories (
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, PRIMARY KEY (category_id, game_id)
  ) WITHOUT ROWID;
  ALTER TABLE emulators ADD COLUMN saves_dirs TEXT NOT NULL DEFAULT '';
  CREATE TABLE save_links (
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, path TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY (game_id, path)
  ) WITHOUT ROWID;
  CREATE TABLE backups (
    id INTEGER PRIMARY KEY, game_id INTEGER REFERENCES games(id) ON DELETE SET NULL,
    profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL, game_title TEXT NOT NULL, game_path TEXT NOT NULL COLLATE NOCASE,
    created_at INTEGER NOT NULL, label TEXT NOT NULL, kind TEXT NOT NULL, folder TEXT NOT NULL,
    files INTEGER NOT NULL, size INTEGER NOT NULL, fingerprint TEXT NOT NULL
  );
  CREATE INDEX backups_by_game ON backups(game_id, created_at);
`, `
  CREATE TABLE mods (
    id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, key TEXT NOT NULL, name TEXT NOT NULL,
    version TEXT NOT NULL, author TEXT NOT NULL, description TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL,
    requires TEXT NOT NULL, conflicts TEXT NOT NULL, folder TEXT NOT NULL, fingerprint TEXT NOT NULL,
    files INTEGER NOT NULL, size INTEGER NOT NULL, target_dir TEXT NOT NULL, added_at INTEGER NOT NULL, UNIQUE (game_id, key, version)
  );
  CREATE TABLE mod_profiles (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, name TEXT NOT NULL);
  CREATE INDEX mod_profiles_by_game ON mod_profiles(game_id);
  CREATE TABLE mod_profile_items (
    profile_id INTEGER NOT NULL REFERENCES mod_profiles(id) ON DELETE CASCADE,
    mod_id INTEGER NOT NULL REFERENCES mods(id) ON DELETE CASCADE, position INTEGER NOT NULL, PRIMARY KEY (profile_id, mod_id)
  ) WITHOUT ROWID;
  CREATE TABLE mod_states (
    game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE, profile_id INTEGER NOT NULL REFERENCES mod_profiles(id),
    signature TEXT NOT NULL, rom TEXT NOT NULL, source_size INTEGER NOT NULL, source_time INTEGER NOT NULL
  );
  CREATE TABLE mod_applied (
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, mod_id INTEGER NOT NULL REFERENCES mods(id), PRIMARY KEY (game_id, mod_id)
  ) WITHOUT ROWID;
  CREATE TABLE mod_files (
    id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id), path TEXT NOT NULL, backup TEXT NOT NULL,
    sha256 TEXT NOT NULL, created_dir TEXT NOT NULL
  );
  CREATE TABLE mod_history (
    id INTEGER PRIMARY KEY, game_id INTEGER REFERENCES games(id) ON DELETE CASCADE, game_title TEXT NOT NULL,
    at INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL
  );
  CREATE INDEX mod_history_by_game ON mod_history(game_id, id);
`, `
  CREATE TABLE plugins (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, fingerprint TEXT NOT NULL, permissions TEXT NOT NULL, error TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE plugin_data (plugin_id TEXT NOT NULL REFERENCES plugins(id) ON DELETE CASCADE, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (plugin_id, key)) WITHOUT ROWID;
`, `
  ALTER TABLE games ADD COLUMN cover_auto INTEGER NOT NULL DEFAULT 1;
`, `
  ALTER TABLE profiles ADD COLUMN uid TEXT NOT NULL DEFAULT '';
  ALTER TABLE profiles ADD COLUMN bio TEXT NOT NULL DEFAULT '';
  ALTER TABLE profiles ADD COLUMN avatar TEXT;
  ALTER TABLE profiles ADD COLUMN banner TEXT;
  ALTER TABLE profiles ADD COLUMN showcase TEXT NOT NULL DEFAULT '[]';
  UPDATE profiles SET uid = lower(hex(randomblob(16)));
  CREATE TABLE friends (
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    uid TEXT NOT NULL, card TEXT NOT NULL, UNIQUE (profile_id, uid)
  );
`, `
  CREATE TABLE emulator_tuning (emulator_id INTEGER PRIMARY KEY REFERENCES emulators(id) ON DELETE CASCADE, vals TEXT NOT NULL);
  CREATE TABLE tuning_originals (
    path TEXT NOT NULL COLLATE NOCASE, section TEXT NOT NULL, key TEXT NOT NULL, value TEXT, PRIMARY KEY (path, section, key)
  ) WITHOUT ROWID;
  CREATE TABLE tuning_profiles (
    id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    emulator_id INTEGER NOT NULL REFERENCES emulators(id) ON DELETE CASCADE, name TEXT NOT NULL COLLATE NOCASE, preset TEXT NOT NULL, vals TEXT NOT NULL,
    UNIQUE (game_id, emulator_id, name)
  );
  CREATE TABLE game_tuning (
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, emulator_id INTEGER NOT NULL REFERENCES emulators(id) ON DELETE CASCADE,
    vals TEXT NOT NULL, profile_id INTEGER REFERENCES tuning_profiles(id) ON DELETE SET NULL, PRIMARY KEY (game_id, emulator_id)
  ) WITHOUT ROWID;
`, `
  CREATE TABLE pad_profiles (id INTEGER PRIMARY KEY, target TEXT NOT NULL, family TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, data TEXT NOT NULL, UNIQUE (target, family, name));
  CREATE TABLE pad_choices (target TEXT NOT NULL, pad TEXT NOT NULL, choice TEXT NOT NULL, PRIMARY KEY (target, pad)) WITHOUT ROWID;
  CREATE TABLE seen_pads (pad TEXT PRIMARY KEY, name TEXT NOT NULL, family TEXT NOT NULL, known INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE game_pads (game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE, target TEXT, choice TEXT, aim TEXT);
`, `
  CREATE TABLE pad_layouts (pad TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE pad_checks (emulator_id INTEGER NOT NULL REFERENCES emulators(id) ON DELETE CASCADE, pad TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (emulator_id, pad)) WITHOUT ROWID;
  CREATE TABLE code_pads (code TEXT PRIMARY KEY, title TEXT NOT NULL, target TEXT, choice TEXT, aim TEXT) WITHOUT ROWID;
`]

export interface BackupRow {
  id: number; gameId: number | null; profileId: number | null; profileName: string; gameTitle: string; gamePath: string
  createdAt: number; label: string; kind: BackupKind; folder: string; files: number; size: number; fingerprint: string
}

export interface NewGame { path: string; title: string; region: string; platformId: string | null; cover: string | null; size: number }
export interface GameFile { id: number; path: string; size: number; missing: boolean; title: string; platformId: string | null }

type Row = Record<string, SQLInputValue>

export class Library {
  private readonly db: DatabaseSync
  /** Requêtes déjà préparées : évite de les analyser à chaque appel. */
  private readonly statements = new Map<string, StatementSync>()
  /** Profil dont on lit et modifie les favoris, catégories et parties. */
  profileId = 1
  /** Copie de la base faite avant une mise à niveau, s'il y en a eu une. */
  safetyCopy: string | null = null

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    if (version > MIGRATIONS.length) throw new Error('La base de données vient d’une version plus récente de RETRO HUB.')
    if (version > 0 && version < MIGRATIONS.length) {
      this.safetyCopy = file.replace(/\.db$/, `-avant-v${MIGRATIONS.length}-${Date.now()}.db`)
      this.db.prepare('VACUUM INTO ?').run(this.safetyCopy)
    }
    MIGRATIONS.slice(version).forEach((sql, i) =>
      this.transaction(() => this.db.exec(`${sql}; PRAGMA user_version = ${version + i + 1}`)))
  }

  close(): void {
    this.statements.clear()
    this.db.exec('PRAGMA optimize')
    this.db.close()
  }

  status(): DatabaseStatus {
    const value = (name: string): number => Number(Object.values(this.db.prepare(`PRAGMA ${name}`).get()!)[0])
    const problems = [...this.db.prepare('PRAGMA quick_check(20)').all(), ...this.db.prepare('PRAGMA foreign_key_check').all().slice(0, 20)]
      .map((r) => Object.values(r).join(' ')).filter((line) => line !== 'ok')
    return { size: value('page_count') * value('page_size'), free: value('freelist_count') * value('page_size'), problems }
  }
  optimize(): void { this.db.exec('ANALYZE; VACUUM; PRAGMA wal_checkpoint(TRUNCATE);') }
  /** Copie cohérente, même pendant l'utilisation. Le fichier ne doit pas exister. */
  exportTo(path: string): void { this.db.prepare('VACUUM INTO ?').run(path) }

  private statement(sql: string): StatementSync {
    let found = this.statements.get(sql)
    if (!found) this.statements.set(sql, found = this.db.prepare(sql))
    return found
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.statement(sql).run(...values).changes)
  }
  insert(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.statement(sql).run(...values).lastInsertRowid)
  }
  all(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.statement(sql).all(...values) as Row[]
  }

  // ─── Jeux ────────────────────────────────────────────────
  private static toGame(row: Row): Game {
    return {
      id: Number(row.id), path: String(row.path), title: String(row.title), platformId: row.platform_id as string | null,
      region: String(row.region), year: row.year as number | null, publisher: String(row.publisher), genre: String(row.genre),
      description: String(row.description), hasCover: row.cover !== null, coverVersion: Number(row.cover_version),
      categoryIds: row.categories ? String(row.categories).split(',').map(Number) : [],
      favorite: row.is_favorite === 1, missing: row.missing === 1, size: Number(row.size), emulatorId: row.emulator_id as number | null,
      launchArgs: String(row.launch_args), addedAt: Number(row.added_at), lastPlayedAt: row.last_played as number | null,
      playSeconds: Number(row.seconds), playCount: Number(row.plays)
    }
  }
  private static readonly GAMES = `
    SELECT g.*, MAX(s.started_at) AS last_played, COALESCE(SUM(s.seconds), 0) AS seconds, COUNT(s.id) AS plays,
      EXISTS (SELECT 1 FROM favorites f WHERE f.game_id = g.id AND f.profile_id = ?1) AS is_favorite,
      (SELECT GROUP_CONCAT(c.id) FROM game_categories gc JOIN categories c ON c.id = gc.category_id
        WHERE gc.game_id = g.id AND c.profile_id = ?1) AS categories
    FROM games g LEFT JOIN sessions s ON s.game_id = g.id AND s.profile_id = ?1`

  games(): Game[] {
    return this.all(`${Library.GAMES} GROUP BY g.id`, this.profileId).map(Library.toGame)
  }
  game(id: number): Game {
    const row = this.all(`${Library.GAMES} WHERE g.id = ?2 GROUP BY g.id`, this.profileId, id)[0]
    if (!row) throw new UserError('NOT_FOUND', 'Ce jeu n’est plus dans la bibliothèque.')
    return Library.toGame(row)
  }
  gameFiles(): GameFile[] {
    return this.all('SELECT id, path, size, missing, title, platform_id FROM games').map((r) => ({
      id: Number(r.id), path: String(r.path), size: Number(r.size), missing: r.missing === 1, title: String(r.title), platformId: r.platform_id as string | null
    }))
  }
  addGame(game: NewGame): void {
    const id = this.insert('INSERT INTO games (path, title, region, platform_id, cover, size, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      game.path, game.title, game.region, game.platformId, game.cover, game.size, Date.now())
    // Un jeu retiré puis rajouté retrouve ses copies de sécurité.
    this.run('UPDATE backups SET game_id = ? WHERE game_id IS NULL AND game_path = ?', id, game.path)
  }
  updateGame(id: number, e: GameEdit): void {
    this.run(`UPDATE games SET title = ?, platform_id = ?, region = ?, year = ?, publisher = ?, genre = ?, description = ?,
      emulator_id = ?, launch_args = ? WHERE id = ?`,
      e.title, e.platformId, e.region, e.year, e.publisher, e.genre, e.description, e.emulatorId, e.launchArgs, id)
  }
  setFavorite(id: number, favorite: boolean): void {
    this.run(favorite ? 'INSERT OR IGNORE INTO favorites (profile_id, game_id) VALUES (?, ?)' : 'DELETE FROM favorites WHERE profile_id = ? AND game_id = ?', this.profileId, id)
  }
  setMissing(id: number, missing: boolean): void { this.run('UPDATE games SET missing = ? WHERE id = ?', missing ? 1 : 0, id) }
  movePath(id: number, path: string): void { this.run('UPDATE games SET path = ?, missing = 0 WHERE id = ?', path, id) }
  /** Le jeu a été sorti de son archive. */
  replaceFile(id: number, path: string, size: number): void { this.run('UPDATE games SET path = ?, size = ?, missing = 0 WHERE id = ?', path, size, id) }
  cover(id: number): string | null {
    return (this.all('SELECT cover FROM games WHERE id = ?', id)[0]?.cover as string | null | undefined) ?? null
  }
  setCover(id: number, cover: string | null): void {
    this.run('UPDATE games SET cover = ?, cover_version = cover_version + 1 WHERE id = ?', cover, id)
  }
  /** Jeux dont la jaquette peut être cherchée : une jaquette enlevée volontairement ne revient pas seule. */
  withoutCover(): number[] { return this.all('SELECT id FROM games WHERE cover IS NULL AND cover_auto = 1 ORDER BY id DESC').map((r) => Number(r.id)) }
  allowAutoCover(id: number, allowed: boolean): void { this.run('UPDATE games SET cover_auto = ? WHERE id = ?', allowed ? 1 : 0, id) }
  /** Le chemin est mémorisé pour que le prochain scan ne rajoute pas le jeu. */
  removeGame(id: number): void {
    this.transaction(() => {
      this.run('INSERT OR IGNORE INTO ignored (path) SELECT path FROM games WHERE id = ?', id)
      this.run('DELETE FROM games WHERE id = ?', id)
    })
  }
  ignored(): string[] { return this.all('SELECT path FROM ignored').map((r) => String(r.path)) }
  unignore(path: string): void { this.run('DELETE FROM ignored WHERE path = ?', path) }
  clearIgnored(): number { return this.run('DELETE FROM ignored') }

  // ─── Dossiers ────────────────────────────────────────────
  folders(): ScanFolder[] {
    return this.all('SELECT * FROM scan_folders ORDER BY path').map((r) => ({
      id: Number(r.id), path: String(r.path), lastScanAt: r.last_scan_at as number | null
    }))
  }
  addFolder(path: string): void { this.run('INSERT OR IGNORE INTO scan_folders (path) VALUES (?)', path) }
  removeFolder(id: number): void { this.run('DELETE FROM scan_folders WHERE id = ?', id) }
  markScanned(path: string): void { this.run('UPDATE scan_folders SET last_scan_at = ? WHERE path = ?', Date.now(), path) }
  replaceFolder(id: number, path: string): void {
    this.transaction(() => {
      this.run('DELETE FROM scan_folders WHERE path = ? AND id <> ?', path, id)
      this.run('UPDATE scan_folders SET path = ? WHERE id = ?', path, id)
    })
  }
  /** Après un déplacement de dossier : ne modifie que les jeux réellement présents au nouvel endroit. */
  relocate(from: string, to: string): number {
    const files = this.gameFiles()
    const taken = new Set(files.map((f) => f.path.toLowerCase()))
    const moves = files.flatMap((file) => {
      const inside = relative(from, file.path)
      if (inside.startsWith('..') || isAbsolute(inside)) return []
      const path = join(to, inside)
      return !taken.has(path.toLowerCase()) && existsSync(path) ? [{ id: file.id, path }] : []
    })
    this.transaction(() => moves.forEach((move) => this.movePath(move.id, move.path)))
    return moves.length
  }

  // ─── Émulateurs ──────────────────────────────────────────
  emulators(): Emulator[] {
    const links = this.all('SELECT * FROM emulator_platforms ORDER BY platform_id')
    return this.all('SELECT * FROM emulators ORDER BY name COLLATE NOCASE').map((r) => ({
      id: Number(r.id), name: String(r.name), exePath: String(r.exe_path), args: String(r.args),
      savesDirs: String(r.saves_dirs).split('\n').filter(Boolean), exeExists: existsSync(String(r.exe_path)),
      platforms: links.filter((l) => l.emulator_id === r.id).map((l) => ({
        platformId: String(l.platform_id), core: String(l.core), isDefault: l.is_default === 1
      }))
    }))
  }
  emulator(id: number): Emulator {
    const found = this.emulators().find((e) => e.id === id)
    if (!found) throw new UserError('NOT_FOUND', 'Cet émulateur n’existe plus.')
    return found
  }
  /** Une console garde toujours un émulateur par défaut tant qu'au moins un la prend en charge. */
  saveEmulator(id: number | null, input: EmulatorInput): number {
    return this.transaction(() => {
      let target = id
      if (target === null) {
        target = this.insert('INSERT INTO emulators (name, exe_path, args, saves_dirs) VALUES (?, ?, ?, ?)', input.name, input.exePath, input.args, input.savesDirs.join('\n'))
      } else if (!this.run('UPDATE emulators SET name = ?, exe_path = ?, args = ?, saves_dirs = ? WHERE id = ?', input.name, input.exePath, input.args, input.savesDirs.join('\n'), target)) {
        throw new UserError('NOT_FOUND', 'Cet émulateur n’existe plus.')
      }
      this.run('DELETE FROM emulator_platforms WHERE emulator_id = ?', target)
      for (const p of input.platforms) {
        if (p.isDefault) this.run('UPDATE emulator_platforms SET is_default = 0 WHERE platform_id = ?', p.platformId)
        this.run('INSERT INTO emulator_platforms VALUES (?, ?, ?, ?)', target, p.platformId, p.core, p.isDefault ? 1 : 0)
      }
      this.fillDefaults()
      return target
    })
  }
  deleteEmulator(id: number): void {
    this.transaction(() => {
      this.run('DELETE FROM emulators WHERE id = ?', id)
      this.fillDefaults()
    })
  }
  private fillDefaults(): void {
    this.run(`UPDATE emulator_platforms SET is_default = 1 WHERE rowid IN (
      SELECT MIN(rowid) FROM emulator_platforms GROUP BY platform_id HAVING MAX(is_default) = 0)`)
  }

  // ─── Sessions de jeu ─────────────────────────────────────
  // ─── Réglages des émulateurs et profils de jeu ─────────────
  private static values(json: unknown): Values {
    try { return Object.fromEntries(Object.entries(JSON.parse(String(json)) as object).filter(([, v]) => typeof v === 'string')) } catch { return {} }
  }
  emulatorValues(id: number): Values { return Library.values(this.all('SELECT vals FROM emulator_tuning WHERE emulator_id = ?', id)[0]?.vals ?? '{}') }
  setEmulatorValues(id: number, values: Values): void { this.run('INSERT OR REPLACE INTO emulator_tuning VALUES (?, ?)', id, JSON.stringify(values)) }

  // ─── Manettes ────────────────────────────────────────────
  padProfiles(): PadProfile[] {
    return this.all('SELECT * FROM pad_profiles ORDER BY name').flatMap((r) => {
      const target = targetById(String(r.target))
      return target ? [{ id: Number(r.id), target: target.id, family: String(r.family) as PadFamily, name: String(r.name), data: cleanData(target, JSON.parse(String(r.data))) }] : []
    })
  }
  addPadProfile({ target, family, name, data }: Omit<PadProfile, 'id'>): number { return this.insert('INSERT INTO pad_profiles (target, family, name, data) VALUES (?, ?, ?, ?)', target, family, name, JSON.stringify(data)) }
  updatePadProfile(id: number, name: string, data: PadData): void { this.run('UPDATE pad_profiles SET name = ?, data = ? WHERE id = ?', name, JSON.stringify(data), id) }
  deletePadProfile(id: number): void {
    this.transaction(() => {
      this.run('DELETE FROM pad_profiles WHERE id = ?', id)
      this.run('DELETE FROM pad_choices WHERE choice = ?', String(id))
      this.run('UPDATE game_pads SET choice = NULL WHERE choice = ?', String(id))
      this.run('UPDATE code_pads SET choice = NULL WHERE choice = ?', String(id))
    })
  }
  padChoices(): Record<string, PadChoice> { return Object.fromEntries(this.all('SELECT * FROM pad_choices').map((r) => [choiceKey(String(r.target), String(r.pad)), Library.padChoice(r.choice)!])) }
  setPadChoice(target: string, pad: string, choice: PadChoice): void {
    if (choice === 'auto') this.run('DELETE FROM pad_choices WHERE target = ? AND pad = ?', target, pad)
    else this.run('INSERT OR REPLACE INTO pad_choices VALUES (?, ?, ?)', target, pad, String(choice))
  }
  private static padChoice(raw: unknown): PadChoice | null { return raw === null || raw === undefined ? null : raw === 'auto' || raw === 'emulator' ? raw : Number(raw) }
  seenPads(): SeenPad[] { return this.all('SELECT * FROM seen_pads ORDER BY name').map((r) => ({ key: String(r.pad), name: String(r.name), family: String(r.family) as PadFamily, known: r.known === 1 })) }
  notePad({ key, name, family, known }: SeenPad): void { this.run('INSERT OR REPLACE INTO seen_pads VALUES (?, ?, ?, ?)', key, name, family, known ? 1 : 0) }
  forgetPad(key: string): void { this.transaction(() => { this.run('DELETE FROM seen_pads WHERE pad = ?', key); this.run('DELETE FROM pad_choices WHERE pad = ?', key); this.run('DELETE FROM pad_layouts WHERE pad = ?', key); this.run('DELETE FROM pad_checks WHERE pad = ?', key) }) }
  padLayouts(): Record<string, PadLayout> { return Object.fromEntries(this.all('SELECT * FROM pad_layouts').map((r) => [String(r.pad), cleanLayout(JSON.parse(String(r.data)))])) }
  setPadLayout(key: string, layout: PadLayout | null): void { if (layout) this.run('INSERT OR REPLACE INTO pad_layouts VALUES (?, ?)', key, JSON.stringify(layout)); else this.run('DELETE FROM pad_layouts WHERE pad = ?', key) }
  padChecks(): PadCheck[] { return this.all('SELECT data FROM pad_checks').map((r) => JSON.parse(String(r.data)) as PadCheck) }
  setPadCheck(check: PadCheck): void { this.run('INSERT OR REPLACE INTO pad_checks VALUES (?, ?, ?)', check.emulatorId, check.pad, JSON.stringify(check)) }
  /** Choix retenus par numéro de jeu : ils valent pour un jeu pas encore installé, ou ajouté de nouveau. */
  codePads(): { code: string; title: string; target: string | null; choice: PadChoice | null; aim: PointerAim | null }[] { return this.all('SELECT * FROM code_pads').map((r) => ({ code: String(r.code), title: String(r.title), ...Library.padRow(r) })) }
  setCodePad(code: string, title: string, { target, choice, aim }: ReturnType<typeof Library.padRow>): void {
    if (target === null && choice === null && aim === null) this.run('DELETE FROM code_pads WHERE code = ?', code)
    else this.run('INSERT OR REPLACE INTO code_pads VALUES (?, ?, ?, ?, ?)', code, title, target, choice === null ? null : String(choice), aim && JSON.stringify(aim))
  }
  static padRow(row: Record<string, unknown> | undefined): { target: string | null; choice: PadChoice | null; aim: PointerAim | null } { return { target: (row?.target as string | null | undefined) ?? null, choice: Library.padChoice(row?.choice), aim: row?.aim ? JSON.parse(String(row.aim)) as PointerAim : null } }
  gamePad(gameId: number): { target: string | null; choice: PadChoice | null; aim: PointerAim | null } {
    return Library.padRow(this.all('SELECT * FROM game_pads WHERE game_id = ?', gameId)[0])
  }
  setGamePad(gameId: number, patch: Partial<{ target: string | null; choice: PadChoice | null; aim: PointerAim | null }>): void {
    const { target, choice, aim } = { ...this.gamePad(gameId), ...patch }
    this.run('INSERT OR REPLACE INTO game_pads VALUES (?, ?, ?, ?)', gameId, target, choice === null ? null : String(choice), aim && JSON.stringify(aim))
  }

  /** Valeurs d'avant les changements faits depuis RETRO HUB ; null : la ligne n'existait pas. */
  originals(path: string): { section: string; key: string; value: string | null }[] {
    return this.all('SELECT section, key, value FROM tuning_originals WHERE path = ?', path).map((r) => ({ section: String(r.section), key: String(r.key), value: r.value as string | null }))
  }
  keepOriginalValue(path: string, section: string, key: string, value: string | null): void { this.run('INSERT OR IGNORE INTO tuning_originals VALUES (?, ?, ?, ?)', path, section, key, value) }
  forgetOriginal(path: string, section: string, key: string): void { this.run('DELETE FROM tuning_originals WHERE path = ? AND section = ? AND key = ?', path, section, key) }

  gameProfiles(gameId: number, emulatorId: number): GameProfile[] {
    return this.all('SELECT * FROM tuning_profiles WHERE game_id = ? AND emulator_id = ? ORDER BY id', gameId, emulatorId)
      .map((r) => ({ id: Number(r.id), name: String(r.name), preset: String(r.preset) as PresetId, values: Library.values(r.vals) }))
  }
  addGameProfile(gameId: number, emulatorId: number, name: string, preset: PresetId, values: Values): number {
    return this.named(() => this.insert('INSERT INTO tuning_profiles (game_id, emulator_id, name, preset, vals) VALUES (?, ?, ?, ?, ?)', gameId, emulatorId, name, preset, JSON.stringify(values)))
  }
  updateGameProfile(id: number, name: string, values: Values): void { this.named(() => this.run('UPDATE tuning_profiles SET name = ?, vals = ? WHERE id = ?', name, JSON.stringify(values), id)) }
  deleteGameProfile(id: number): void { this.run('DELETE FROM tuning_profiles WHERE id = ?', id) }
  gameValues(gameId: number, emulatorId: number): { values: Values; profileId: number | null } {
    const row = this.all('SELECT vals, profile_id FROM game_tuning WHERE game_id = ? AND emulator_id = ?', gameId, emulatorId)[0]
    return { values: Library.values(row?.vals ?? '{}'), profileId: (row?.profile_id ?? null) as number | null }
  }
  setGameValues(gameId: number, emulatorId: number, values: Values, profileId: number | null): void {
    this.run('INSERT OR REPLACE INTO game_tuning VALUES (?, ?, ?, ?)', gameId, emulatorId, JSON.stringify(values), profileId)
  }

  startSession(gameId: number, emulatorName: string): number {
    return this.insert('INSERT INTO sessions (profile_id, game_id, emulator_name, started_at) VALUES (?, ?, ?, ?)', this.profileId, gameId, emulatorName, Date.now())
  }
  setSessionSeconds(id: number, seconds: number): void { this.run('UPDATE sessions SET seconds = ? WHERE id = ?', seconds, id) }

  sessions(allProfiles: boolean): Session[] {
    return this.all(`SELECT s.*, g.title, g.platform_id FROM sessions s JOIN games g ON g.id = s.game_id
      WHERE ?1 OR s.profile_id = ?2 ORDER BY s.started_at DESC, s.id DESC`, allProfiles ? 1 : 0, this.profileId).map((r) => ({
      id: Number(r.id), profileId: Number(r.profile_id), gameId: Number(r.game_id), title: String(r.title), platformId: r.platform_id as string | null,
      emulatorName: String(r.emulator_name), startedAt: Number(r.started_at), seconds: Number(r.seconds)
    }))
  }

  // ─── Profils et catégories ───────────────────────────────
  profiles(): Profile[] {
    return this.all('SELECT * FROM profiles ORDER BY id').map((r) => ({
      id: Number(r.id), name: String(r.name), color: String(r.color), prefs: readPrefs(String(r.prefs)), uid: String(r.uid), bio: String(r.bio),
      avatar: r.avatar as string | null, banner: r.banner as string | null, showcase: JSON.parse(String(r.showcase)) as number[]
    }))
  }
  profile(id = this.profileId): Profile {
    const found = this.profiles().find((p) => p.id === id)
    if (!found) throw new UserError('NOT_FOUND', 'Ce profil n’existe plus.')
    return found
  }
  /** Transforme le conflit d'unicité en message compréhensible. */
  private named<T>(work: () => T): T {
    try { return work() } catch (error) {
      if ((error as Error).message.includes('UNIQUE')) throw new UserError('INVALID', 'Ce nom est déjà utilisé.')
      throw error
    }
  }
  createProfile(name: string, color: string): number {
    return this.named(() => this.insert('INSERT INTO profiles (name, color, prefs, uid) VALUES (?, ?, ?, lower(hex(randomblob(16))))', name, color, JSON.stringify(DEFAULT_PREFS)))
  }
  updateProfile(id: number, name: string, color: string): void {
    this.named(() => this.run('UPDATE profiles SET name = ?, color = ? WHERE id = ?', name, color, id))
  }
  /** Tout ou rien : un nom déjà pris ne change pas le reste. */
  customizeProfile(p: Pick<Profile, 'name' | 'color' | 'bio' | 'avatar' | 'banner' | 'showcase'>): void {
    this.named(() => this.run('UPDATE profiles SET name = ?, color = ?, bio = ?, avatar = ?, banner = ?, showcase = ? WHERE id = ?', p.name, p.color, p.bio, p.avatar, p.banner, JSON.stringify(p.showcase), this.profileId))
  }
  /** Cartes reçues par le profil actif, telles que vérifiées à l'import. */
  friends(): { id: number; card: ProfileCard }[] {
    return this.all('SELECT id, card FROM friends WHERE profile_id = ?', this.profileId).map((r) => ({ id: Number(r.id), card: JSON.parse(String(r.card)) as ProfileCard }))
  }
  saveFriend(card: ProfileCard): void {
    this.run('INSERT INTO friends (profile_id, uid, card) VALUES (?, ?, ?) ON CONFLICT (profile_id, uid) DO UPDATE SET card = excluded.card', this.profileId, card.uid, JSON.stringify(card))
  }
  removeFriend(id: number): void { this.run('DELETE FROM friends WHERE id = ? AND profile_id = ?', id, this.profileId) }
  deleteProfile(id: number): void { this.run('DELETE FROM profiles WHERE id = ?', id) }
  updatePrefs(patch: Partial<Prefs>, id = this.profileId): void {
    this.run('UPDATE profiles SET prefs = ? WHERE id = ?', JSON.stringify({ ...this.profile(id).prefs, ...patch }), id)
  }
  categories(): Category[] {
    return this.all('SELECT id, name FROM categories WHERE profile_id = ? ORDER BY name', this.profileId).map((r) => ({ id: Number(r.id), name: String(r.name) }))
  }
  createCategory(name: string): number {
    return this.named(() => this.insert('INSERT INTO categories (profile_id, name) VALUES (?, ?)', this.profileId, name))
  }
  renameCategory(id: number, name: string): void {
    this.named(() => this.run('UPDATE categories SET name = ? WHERE id = ? AND profile_id = ?', name, id, this.profileId))
  }
  deleteCategory(id: number): void { this.run('DELETE FROM categories WHERE id = ? AND profile_id = ?', id, this.profileId) }
  setGameCategories(gameId: number, ids: number[]): void {
    this.transaction(() => {
      this.run('DELETE FROM game_categories WHERE game_id = ? AND category_id IN (SELECT id FROM categories WHERE profile_id = ?)', gameId, this.profileId)
      for (const id of new Set(ids)) {
        this.run('INSERT INTO game_categories SELECT id, ? FROM categories WHERE id = ? AND profile_id = ?', gameId, id, this.profileId)
      }
    })
  }

  // ─── Sauvegardes ─────────────────────────────────────────
  saveLinks(gameId: number): string[] {
    return this.all('SELECT path FROM save_links WHERE game_id = ? ORDER BY path', gameId).map((r) => String(r.path))
  }
  linkSave(gameId: number, path: string): void { this.run('INSERT OR IGNORE INTO save_links VALUES (?, ?)', gameId, path) }
  unlinkSave(gameId: number, path: string): void { this.run('DELETE FROM save_links WHERE game_id = ? AND path = ?', gameId, path) }
  backups(): BackupRow[] {
    return this.all(`SELECT b.*, p.name AS profile_name FROM backups b LEFT JOIN profiles p ON p.id = b.profile_id
      ORDER BY b.created_at DESC, b.id DESC`).map((r) => ({
      id: Number(r.id), gameId: r.game_id as number | null, profileId: r.profile_id as number | null,
      profileName: r.profile_name === null ? 'Profil supprimé' : String(r.profile_name), gameTitle: String(r.game_title), gamePath: String(r.game_path),
      createdAt: Number(r.created_at), label: String(r.label), kind: r.kind as BackupKind, folder: String(r.folder),
      files: Number(r.files), size: Number(r.size), fingerprint: String(r.fingerprint)
    }))
  }
  addBackup(b: Omit<BackupRow, 'id' | 'profileName' | 'profileId'>): number {
    return this.insert(`INSERT INTO backups (game_id, profile_id, game_title, game_path, created_at, label, kind, folder, files, size, fingerprint)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      b.gameId, this.profileId, b.gameTitle, b.gamePath, b.createdAt, b.label, b.kind, b.folder, b.files, b.size, b.fingerprint)
  }
  removeBackup(id: number): void { this.run('DELETE FROM backups WHERE id = ?', id) }

  // ─── Notifications ───────────────────────────────────────
  notifications(): Notification[] {
    return this.all('SELECT * FROM notifications ORDER BY id DESC').map((r) => ({
      id: Number(r.id), kind: r.kind as Notification['kind'], title: String(r.title), body: String(r.body),
      createdAt: Number(r.created_at), read: r.read === 1
    }))
  }
  notify(kind: Notification['kind'], title: string, body: string): void {
    this.run('INSERT INTO notifications (kind, title, body, created_at) VALUES (?, ?, ?, ?)', kind, title, body, Date.now())
    this.run('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 50)')
  }
  markNotificationsRead(): void { this.run('UPDATE notifications SET read = 1 WHERE read = 0') }
  clearNotifications(): void { this.run('DELETE FROM notifications') }
}

