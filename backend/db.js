/**
 * SmartPark – SQLite Database Bootstrap
 * ======================================
 * Uses better-sqlite3 (synchronous, zero-config).
 * Database file: smartpark.db (auto-created on first run)
 *
 * Tables:
 *  - users         : registered users (email/phone/google)
 *  - slots         : parking lot state (18 slots: 3 floors × 6 slots)
 *  - transactions  : payment records
 *  - logs          : activity log
 *  - settings      : key-value store (rates, UPI, etc.)
 */

const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
require('dotenv').config();

// On Render, use the project source dir which persists across restarts.
// Locally, use the backend folder.
const DB_PATH = process.env.DB_PATH ||
  (process.env.RENDER ? '/opt/render/project/src/smartpark.db' : './smartpark.db');

console.log(`[DB] Database path: ${path.resolve(DB_PATH)}`);
const db = new Database(path.resolve(DB_PATH));

// Enable WAL for better concurrent read performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ──────────────────────────────────────────────
// SCHEMA
// ──────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    email       TEXT UNIQUE,
    phone       TEXT UNIQUE,
    password    TEXT,
    provider    TEXT DEFAULT 'email',
    avatar      TEXT,
    role        TEXT DEFAULT 'user',
    join_date   INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
  );

  CREATE TABLE IF NOT EXISTS slots (
    id          TEXT PRIMARY KEY,   -- "F1-S1" format
    floor       INTEGER NOT NULL,
    slot        INTEGER NOT NULL,
    type        TEXT NOT NULL,      -- BIKE | CAR | TRUCK
    occupied    INTEGER DEFAULT 0,
    vehicle_num TEXT,
    user_id     TEXT,
    entry_time  INTEGER,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    txn_id       TEXT PRIMARY KEY,
    user_id      TEXT,
    user_name    TEXT,
    vehicle_num  TEXT NOT NULL,
    vehicle_type TEXT NOT NULL,
    floor        INTEGER,
    slot_num     INTEGER,
    mins         INTEGER,
    hours        INTEGER,
    amount       REAL NOT NULL,
    method       TEXT,
    upi_id       TEXT,
    ts           INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
  );

  CREATE TABLE IF NOT EXISTS logs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    type        TEXT NOT NULL,
    msg         TEXT NOT NULL,
    user_id     TEXT,
    ts          INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL
  );
`);

// ──────────────────────────────────────────────
// SEED: Slot layout (3 floors × 6 slots)
// ──────────────────────────────────────────────
function slotType(slotNum) {
  const m = slotNum % 6;
  if (m === 1) return 'TRUCK';
  if (m === 2 || m === 3) return 'BIKE';
  return 'CAR';
}

const countSlots = db.prepare('SELECT COUNT(*) as c FROM slots').get();
if (countSlots.c === 0) {
  const insert = db.prepare(`
    INSERT INTO slots (id, floor, slot, type, occupied)
    VALUES (@id, @floor, @slot, @type, 0)
  `);
  const seedSlots = db.transaction(() => {
    for (let f = 1; f <= 3; f++) {
      for (let s = 1; s <= 6; s++) {
        insert.run({ id: `F${f}-S${s}`, floor: f, slot: s, type: slotType(s) });
      }
    }
  });
  seedSlots();
  console.log('[DB] Seeded 18 parking slots (3 floors × 6 slots)');
}

// ──────────────────────────────────────────────
// SEED: Default settings
// ──────────────────────────────────────────────
const upsertSetting = db.prepare(`
  INSERT INTO settings (key, value) VALUES (@key, @value)
  ON CONFLICT(key) DO NOTHING
`);
upsertSetting.run({ key: 'rate_BIKE', value: '20' });
upsertSetting.run({ key: 'rate_CAR', value: '50' });
upsertSetting.run({ key: 'rate_TRUCK', value: '100' });
upsertSetting.run({ key: 'upi_id', value: 'anuraganand8522@oksbi' });
upsertSetting.run({ key: 'upi_name', value: 'SmartPark Parking' });

// ──────────────────────────────────────────────
// SEED: Admin user
// ──────────────────────────────────────────────
const adminExists = db.prepare("SELECT id FROM users WHERE role = 'admin'").get();
if (!adminExists) {
  const hash = bcrypt.hashSync(process.env.ADMIN_PASS || 'smartpark@2024', 10);
  db.prepare(`
    INSERT INTO users (id, name, email, password, role, join_date)
    VALUES ('admin', 'Admin', 'admin@smartpark.local', ?, 'admin', ?)
  `).run(hash, Date.now());
  console.log('[DB] Admin user created  →  ID: admin  |  Pass: smartpark@2024');
}

// ──────────────────────────────────────────────
// HELPER QUERIES (exported for use in routes)
// ──────────────────────────────────────────────
module.exports = {
  db,

  // Settings helpers
  getSetting: (key) => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : null;
  },
  setSetting: (key, value) => {
    db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, String(value));
  },

  getRates: () => {
    const r = {};
    ['BIKE', 'CAR', 'TRUCK'].forEach(t => {
      const row = db.prepare(`SELECT value FROM settings WHERE key = 'rate_${t}'`).get();
      r[t] = row ? parseFloat(row.value) : (t === 'BIKE' ? 20 : t === 'CAR' ? 50 : 100);
    });
    return r;
  },

  // Log helper
  addLog: (type, msg, userId = null) => {
    db.prepare('INSERT INTO logs (type, msg, user_id, ts) VALUES (?, ?, ?, ?)')
      .run(type, msg, userId, Date.now());
  },
};
