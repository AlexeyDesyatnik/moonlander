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
  hidden INTEGER NOT NULL DEFAULT 0,
  failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (session_id, name_key)
);

CREATE TABLE IF NOT EXISTS team_leagues (
  team_id INTEGER NOT NULL REFERENCES teams(id),
  league TEXT NOT NULL,
  seed TEXT NOT NULL DEFAULT '',
  craft_json TEXT NOT NULL,
  draft_json TEXT,
  draft_updated_at TEXT,
  submissions_count INTEGER NOT NULL DEFAULT 0,
  best_victory_rank TEXT,
  best_efficiency_percent REAL,
  best_avg_remaining_fuel_kg REAL,
  best_total_fuel_burned_kg REAL,
  best_elapsed_time_s REAL,
  best_submitted_at TEXT,
  PRIMARY KEY (team_id, league)
);

CREATE TABLE IF NOT EXISTS submission_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL REFERENCES teams(id),
  league TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  elapsed_time_s REAL NOT NULL,
  passed INTEGER NOT NULL,
  victory_rank TEXT,
  efficiency_percent REAL,
  failed_scenario_number INTEGER
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  team_id INTEGER REFERENCES teams(id),
  expires_at_ms INTEGER
);
`;

const TEAM_LEAGUE_MIGRATIONS: ReadonlyArray<{ readonly column: string; readonly ddl: string }> = [
  { column: 'seed', ddl: "TEXT NOT NULL DEFAULT ''" },
  { column: 'submissions_count', ddl: 'INTEGER NOT NULL DEFAULT 0' },
  { column: 'best_victory_rank', ddl: 'TEXT' },
  { column: 'best_efficiency_percent', ddl: 'REAL' },
  { column: 'best_avg_remaining_fuel_kg', ddl: 'REAL' },
  { column: 'best_total_fuel_burned_kg', ddl: 'REAL' },
  { column: 'best_elapsed_time_s', ddl: 'REAL' },
  { column: 'best_submitted_at', ddl: 'TEXT' },
];

function migrateTeamsColumns(db: Database): void {
  const columns = db.prepare('PRAGMA table_info(teams)').all() as Array<{ name: string }>;
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('hidden')) {
    db.exec('ALTER TABLE teams ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  }
}

function migrateTeamLeaguesColumns(db: Database): void {
  const columns = db.prepare('PRAGMA table_info(team_leagues)').all() as Array<{ name: string }>;
  const existing = new Set(columns.map((c) => c.name));
  for (const { column, ddl } of TEAM_LEAGUE_MIGRATIONS) {
    if (!existing.has(column)) {
      db.exec(`ALTER TABLE team_leagues ADD COLUMN ${column} ${ddl}`);
    }
  }
  db.exec("UPDATE team_leagues SET seed = 'legacy-' || team_id WHERE seed = ''");
}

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
  migrateTeamsColumns(db);
  migrateTeamLeaguesColumns(db);
  return db;
}
