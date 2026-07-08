import pg from 'pg'

const { Pool } = pg

// ---------------------------------------------------------------------------
// Connection Pool
// SSL is required for all hosted PostgreSQL connections (e.g. Supabase).
// It is disabled automatically when connecting to localhost so local dev works
// without a certificate.
// ---------------------------------------------------------------------------
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost')
    ? false
    : { rejectUnauthorized: false }
})

// ---------------------------------------------------------------------------
// Schema initialisation
// All tables and indexes use IF NOT EXISTS so this is safe to run on every
// server start against an existing Supabase database — nothing is dropped or
// altered, only created when missing.
// ---------------------------------------------------------------------------
export async function initDb() {
  // --- users ----------------------------------------------------------------
  // Stores registered accounts. Passwords are stored as bcrypt hashes.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id         SERIAL       PRIMARY KEY,
      name       TEXT         NOT NULL,
      email      TEXT         UNIQUE NOT NULL,
      password   TEXT         NOT NULL,
      created_at TIMESTAMPTZ  DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // --- spaces ---------------------------------------------------------------
  // Named containers tied to a specific person. Deleting a space cascades to
  // remove all analyses inside it (via the FK on analyses.space_id).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS spaces (
      id          SERIAL       PRIMARY KEY,
      user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name        TEXT         NOT NULL,
      person_name TEXT         NOT NULL,
      created_at  TIMESTAMPTZ  DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // --- analyses -------------------------------------------------------------
  // One row per audio submission. hume_emotions and chat_history are stored as
  // JSON text so that the schema stays simple; they are parsed in the
  // application layer before being sent to the client.
  // space_id is SET NULL on space deletion so the analysis is preserved even
  // after its space is removed.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS analyses (
      id                SERIAL       PRIMARY KEY,
      user_id           INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      space_id          INTEGER      REFERENCES spaces(id) ON DELETE SET NULL,
      audio_path        TEXT,
      transcription     TEXT         NOT NULL,
      language          TEXT,
      hume_emotions     TEXT,                   -- JSON: full Behavioral Signals voice profile
      primary_emotion   TEXT         NOT NULL,  -- 2-3 sentence Groq summary
      detailed_analysis TEXT         NOT NULL,  -- full psychological paragraph from Groq
      chat_history      TEXT,                   -- JSON array of { role, content } messages
      created_at        TIMESTAMPTZ  DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // --- speaker_profiles -----------------------------------------------------
  // Optional speaker embeddings used for automatic space matching.
  // embedding stores a JSON array of floats produced by Behavioral Signals.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS speaker_profiles (
      id           SERIAL       PRIMARY KEY,
      user_id      INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT         NOT NULL,
      space_id     INTEGER      REFERENCES spaces(id) ON DELETE SET NULL,
      embedding    TEXT,                   -- JSON array of floats (speaker voice embedding)
      created_at   TIMESTAMPTZ  DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // --- indexes --------------------------------------------------------------
  // Cover the most common WHERE clauses: filtering by user, filtering by space.
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_analyses_user_id      ON analyses(user_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_analyses_space_id     ON analyses(space_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_spaces_user_id        ON spaces(user_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_speaker_profiles_user ON speaker_profiles(user_id)`)

  // --- guest account support ------------------------------------------------
  // These columns are added safely to any existing database. Rows created
  // before this migration simply get is_guest = false and expires_at = null,
  // which is the correct default for permanent accounts.
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest   BOOLEAN     DEFAULT FALSE`)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ DEFAULT NULL`)

  // Purge expired guest accounts (and their analyses/spaces via CASCADE) on
  // every server start so stale data doesn't accumulate in the database.
  await pool.query(`DELETE FROM users WHERE is_guest = TRUE AND expires_at < NOW()`)
}

// ---------------------------------------------------------------------------
// Query helpers
// All queries use native PostgreSQL positional parameters ($1, $2, …).
// ---------------------------------------------------------------------------

/** Run any query and return the full pg Result object. */
export function query(text, params) {
  return pool.query(text, params)
}

/** Run a SELECT and return the first matching row, or null. */
export async function getOne(text, params) {
  const result = await pool.query(text, params)
  return result.rows[0] ?? null
}

/** Run a SELECT and return all matching rows as an array. */
export async function getAll(text, params) {
  const result = await pool.query(text, params)
  return result.rows
}

/**
 * Run an INSERT, UPDATE, or DELETE.
 * For INSERTs, RETURNING id is appended automatically so that
 * result.lastInsertRowid always contains the new row's id.
 * result.changes contains the number of rows affected.
 */
export async function run(text, params) {
  const isInsert = /^\s*INSERT/i.test(text)
  const finalText = isInsert ? `${text} RETURNING id` : text
  const result = await pool.query(finalText, params)
  return {
    lastInsertRowid: result.rows[0]?.id ?? null,
    changes: result.rowCount
  }
}

export default pool
