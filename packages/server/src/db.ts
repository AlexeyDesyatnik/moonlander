import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS lesson_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES lesson_sessions(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  pin TEXT NOT NULL,
  selected_league TEXT NOT NULL,
  progression_json TEXT NOT NULL,
  failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (session_id, name_key)
);

CREATE TABLE IF NOT EXISTS team_leagues (
  team_id INTEGER NOT NULL REFERENCES teams(id),
  league TEXT NOT NULL,
  craft_json TEXT NOT NULL,
  draft_json TEXT,
  draft_updated_at TEXT,
  PRIMARY KEY (team_id, league)
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  team_id INTEGER REFERENCES teams(id),
  expires_at_ms INTEGER
);
`;

/**
 * Opens (creating if needed) the SQLite database in WAL mode and applies the schema.
 * Use `:memory:` for a throwaway database.
 */
export function openDatabase(path: string): Database {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}
