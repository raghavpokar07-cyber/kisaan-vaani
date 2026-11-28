const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { initializeDatabase } = require("../db");

test("migrates legacy phone accounts to optional-phone auth without losing farm data", () => {
  const db = new Database(":memory:");
  try {
    db.pragma("foreign_keys = ON");
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT NOT NULL UNIQUE,
        location TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'en',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE phone_otp_challenges (
        id TEXT PRIMARY KEY,
        phone TEXT NOT NULL,
        otp_hash TEXT,
        expires_at TEXT NOT NULL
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
      INSERT INTO users (id, name, phone, location, language)
      VALUES (7, 'Existing Farmer', '+919876543210', 'Anand', 'gu');
      INSERT INTO phone_otp_challenges (id, phone, otp_hash, expires_at)
      VALUES ('old-challenge', '+919876543210', 'stale-hash', '2026-01-01');
      INSERT INTO crops (user_id, name, location, growth_stage)
      VALUES (7, 'Cotton', 'Anand', 'Seedling');
      INSERT INTO tasks (user_id, title, due_at) VALUES (7, 'Water cotton', '2026-01-01');
      INSERT INTO produce_listings (user_id, name, quantity_kg, price_inr_per_kg, location)
      VALUES (7, 'Tomatoes', 25, 30, 'Anand');
    `);

    initializeDatabase(db);

    const userColumns = db.pragma("table_info(users)");
    assert.ok(userColumns.some(column => column.name === "email"));
    assert.ok(userColumns.some(column => column.name === "password_hash"));
    assert.ok(userColumns.some(column => column.name === "google_sub"));
    assert.equal(userColumns.find(column => column.name === "phone").notnull, 0);
    const user = db.prepare("SELECT id, name, farm_name, email, password_hash, google_sub, phone, location, language, farm_photo FROM users WHERE id = 7").get();
    assert.deepEqual(user, {
      id: 7,
      name: "Existing Farmer",
      farm_name: "",
      email: null,
      password_hash: null,
      google_sub: null,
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
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'phone_otp_challenges'").get(), undefined);
  } finally {
    db.close();
  }
});
