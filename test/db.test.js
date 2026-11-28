const assert = require("node:assert/strict");
const { test } = require("node:test");
const Database = require("better-sqlite3");
const { decryptContact, hashContact } = require("../contact-data");
const { initializeDatabase } = require("../db");

test("migrates legacy phone accounts to optional-phone auth without losing farm data", () => {
  const db = new Database(":memory:");
  const contactDataKey = Buffer.alloc(32, 11);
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

    initializeDatabase(db, contactDataKey);

    const userColumns = db.pragma("table_info(users)").map(column => column.name);
    assert.ok(userColumns.includes("email_ciphertext"));
    assert.ok(userColumns.includes("email_hash"));
    assert.ok(userColumns.includes("password_hash"));
    assert.ok(userColumns.includes("google_sub"));
    assert.ok(userColumns.includes("phone_ciphertext"));
    assert.ok(userColumns.includes("phone_hash"));
    assert.equal(userColumns.includes("email"), false);
    assert.equal(userColumns.includes("phone"), false);
    const user = db.prepare("SELECT id, name, farm_name, email_ciphertext, email_hash, password_hash, google_sub, phone_ciphertext, phone_hash, location, language, farm_photo, onboarding_complete FROM users WHERE id = 7").get();
    assert.equal(user.id, 7);
    assert.equal(user.name, "Existing Farmer");
    assert.equal(user.farm_name, "");
    assert.equal(user.email_ciphertext, null);
    assert.equal(user.email_hash, null);
    assert.equal(user.password_hash, null);
    assert.equal(user.google_sub, null);
    assert.equal(user.location, "Anand");
    assert.equal(user.language, "gu");
    assert.equal(user.farm_photo, null);
    assert.equal(user.onboarding_complete, 1);
    assert.equal(decryptContact(user.phone_ciphertext, "phone", contactDataKey), "+919876543210");
    assert.equal(user.phone_hash, hashContact("+919876543210", "phone", contactDataKey));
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
