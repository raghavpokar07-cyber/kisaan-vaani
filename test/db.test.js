const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { initializeDatabase } = require("../db");

test("migrates legacy email/password users to phone auth without losing farm data", () => {
  const db = new Database(":memory:");
  try {
    db.pragma("foreign_keys = ON");
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        location TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'en',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE crops (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        location TEXT NOT NULL,
        sowing_date TEXT,
        growth_stage TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        crop_id INTEGER REFERENCES crops(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        due_at TEXT,
        completed INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        notified_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE produce_listings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        quantity_kg REAL NOT NULL,
        price_inr_per_kg REAL NOT NULL,
        location TEXT NOT NULL,
        photo_path TEXT,
        status TEXT NOT NULL DEFAULT 'available',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO users (id, name, email, phone, password_hash, location, language)
      VALUES (7, 'Existing Farmer', 'farmer@example.test', '+919876543210', 'old-hash', 'Anand', 'gu');
      INSERT INTO crops (user_id, name, location, growth_stage)
      VALUES (7, 'Cotton', 'Anand', 'Seedling');
      INSERT INTO tasks (user_id, title, due_at) VALUES (7, 'Water cotton', '2026-01-01');
      INSERT INTO produce_listings (user_id, name, quantity_kg, price_inr_per_kg, location)
      VALUES (7, 'Tomatoes', 25, 30, 'Anand');
    `);

    initializeDatabase(db);

    const userColumns = db.pragma("table_info(users)").map(column => column.name);
    assert.equal(userColumns.includes("email"), false);
    assert.equal(userColumns.includes("password_hash"), false);
    const user = db.prepare("SELECT id, name, farm_name, phone, location, language, farm_photo FROM users WHERE id = 7").get();
    assert.deepEqual(user, {
      id: 7,
      name: "Existing Farmer",
      farm_name: "",
      phone: "+919876543210",
      location: "Anand",
      language: "gu",
      farm_photo: null
    });
    assert.deepEqual(db.prepare("SELECT name, location FROM crops WHERE user_id = 7").get(), {
      name: "Cotton",
      location: "Anand"
    });
    assert.deepEqual(db.prepare("SELECT title FROM tasks WHERE user_id = 7").get(), { title: "Water cotton" });
    assert.deepEqual(db.prepare("SELECT name, quantity_kg, location FROM produce_listings WHERE user_id = 7").get(), {
      name: "Tomatoes",
      quantity_kg: 25,
      location: "Anand"
    });
    assert.deepEqual(db.pragma("foreign_key_check"), []);
  } finally {
    db.close();
  }
});

test("adds OTP hash storage to an existing phone challenge table", () => {
  const db = new Database(":memory:");
  try {
    db.exec(`
      CREATE TABLE phone_otp_challenges (
        id TEXT PRIMARY KEY,
        phone TEXT NOT NULL,
        audience TEXT NOT NULL CHECK (audience IN ('vaani', 'bazaar')),
        expires_at TEXT NOT NULL,
        verified_at TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO phone_otp_challenges (id, phone, audience, expires_at)
      VALUES ('old-challenge', '+919876543210', 'vaani', '2026-01-01T00:00:00.000Z');
    `);

    initializeDatabase(db);

    const columns = db.pragma("table_info(phone_otp_challenges)").map(column => column.name);
    assert.ok(columns.includes("otp_hash"));
    assert.equal(db.prepare("SELECT otp_hash FROM phone_otp_challenges WHERE id = 'old-challenge'").get().otp_hash, null);
  } finally {
    db.close();
  }
});
