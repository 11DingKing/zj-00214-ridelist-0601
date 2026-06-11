const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'ridelist.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS stations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      route_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      address TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      gender TEXT,
      grade TEXT,
      class_no TEXT,
      station_id INTEGER NOT NULL,
      seat_number INTEGER,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (station_id) REFERENCES stations(id)
    );

    CREATE TABLE IF NOT EXISTS parents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      relation TEXT,
      student_id INTEGER NOT NULL,
      is_primary INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      leave_date TEXT NOT NULL,
      reason_type TEXT NOT NULL,
      reason_detail TEXT,
      status TEXT DEFAULT 'approved',
      submitted_by TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS daily_rides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ride_date TEXT NOT NULL,
      route_id INTEGER NOT NULL,
      shift TEXT DEFAULT 'morning',
      status TEXT DEFAULT 'scheduled',
      driver TEXT,
      checker TEXT,
      depart_time TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      UNIQUE(ride_date, route_id, shift),
      FOREIGN KEY (route_id) REFERENCES routes(id)
    );

    CREATE TABLE IF NOT EXISTS ride_attendances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      daily_ride_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      station_id INTEGER NOT NULL,
      seat_number INTEGER,
      should_ride INTEGER DEFAULT 1,
      actual_ride INTEGER DEFAULT 0,
      check_in_time TEXT,
      status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (daily_ride_id) REFERENCES daily_rides(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id),
      FOREIGN KEY (station_id) REFERENCES stations(id)
    );

    CREATE TABLE IF NOT EXISTS seatbelt_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      daily_ride_id INTEGER NOT NULL,
      seat_number INTEGER NOT NULL,
      student_id INTEGER,
      is_buckled INTEGER DEFAULT 0,
      check_time TEXT,
      checker TEXT,
      remark TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (daily_ride_id) REFERENCES daily_rides(id) ON DELETE CASCADE
    );
  `);
}

initDatabase();

module.exports = db;
