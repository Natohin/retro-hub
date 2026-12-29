-- Schéma réel de la version 1, figé pour tester la mise à niveau.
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
PRAGMA user_version = 1;
