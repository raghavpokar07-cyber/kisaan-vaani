const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

function initializeDatabase(db) {
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      farm_name TEXT NOT NULL DEFAULT '',
      email TEXT COLLATE NOCASE UNIQUE,
      password_hash TEXT,
      google_sub TEXT UNIQUE,
      phone TEXT UNIQUE,
      location TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      farm_photo TEXT,
      latitude REAL,
      longitude REAL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS crops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      sowing_date TEXT,
      growth_stage TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      crop_id INTEGER REFERENCES crops(id) ON DELETE SET NULL,
      task_key TEXT,
      title TEXT NOT NULL,
      due_at TEXT,
      completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
      completed_at TEXT,
      notified_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS crop_task_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, plan_date)
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS produce_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      quantity_kg REAL NOT NULL CHECK (quantity_kg > 0),
      total_quantity_kg REAL NOT NULL DEFAULT 0 CHECK (total_quantity_kg >= 0),
      price_inr_per_kg REAL NOT NULL CHECK (price_inr_per_kg > 0),
      factory_name TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      photo_path TEXT,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS knowledge_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL UNIQUE,
      content TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS bazaar_handoffs (
      nonce TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_crops_user ON crops(user_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_due ON tasks(user_id, due_at);
    CREATE INDEX IF NOT EXISTS idx_crop_task_plans_date ON crop_task_plans(plan_date);
    CREATE INDEX IF NOT EXISTS idx_listings_location_status ON produce_listings(location, status);
  `);
  const taskColumns = new Set(db.pragma("table_info(tasks)").map(column => column.name));
  let userColumns = new Set(db.pragma("table_info(users)").map(column => column.name));
  const phoneColumn = db.pragma("table_info(users)").find(column => column.name === "phone");
  const listingColumns = new Set(db.pragma("table_info(produce_listings)").map(column => column.name));
  if (!userColumns.has("email") || !userColumns.has("password_hash") || !userColumns.has("google_sub") || phoneColumn?.notnull) {
    const farmName = userColumns.has("farm_name") ? "farm_name" : "''";
    const email = userColumns.has("email") ? "email" : "NULL";
    const passwordHash = userColumns.has("password_hash") ? "password_hash" : "NULL";
    const googleSub = userColumns.has("google_sub") ? "google_sub" : "NULL";
    const phone = userColumns.has("phone") ? "phone" : "NULL";
    const language = userColumns.has("language") ? "language" : "'en'";
    const farmPhoto = userColumns.has("farm_photo") ? "farm_photo" : "NULL";
    const latitude = userColumns.has("latitude") ? "latitude" : "NULL";
    const longitude = userColumns.has("longitude") ? "longitude" : "NULL";
    const createdAt = userColumns.has("created_at") ? "created_at" : "CURRENT_TIMESTAMP";
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE users_auth_migration (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            farm_name TEXT NOT NULL DEFAULT '',
            email TEXT COLLATE NOCASE UNIQUE,
            password_hash TEXT,
            google_sub TEXT UNIQUE,
            phone TEXT UNIQUE,
            location TEXT NOT NULL,
            language TEXT NOT NULL DEFAULT 'en',
            farm_photo TEXT,
            latitude REAL,
            longitude REAL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          INSERT INTO users_auth_migration (id, name, farm_name, email, password_hash, google_sub, phone, location, language, farm_photo, latitude, longitude, created_at)
          SELECT id, name, ${farmName}, ${email}, ${passwordHash}, ${googleSub}, ${phone}, location, ${language}, ${farmPhoto}, ${latitude}, ${longitude}, ${createdAt}
          FROM users;
          DROP TABLE users;
          ALTER TABLE users_auth_migration RENAME TO users;
        `);
      })();
    } finally {
      db.pragma("foreign_keys = ON");
    }
    userColumns = new Set(db.pragma("table_info(users)").map(column => column.name));
  }
  if (!userColumns.has("farm_name")) db.exec("ALTER TABLE users ADD COLUMN farm_name TEXT NOT NULL DEFAULT ''");
  if (!userColumns.has("farm_photo")) db.exec("ALTER TABLE users ADD COLUMN farm_photo TEXT");
  if (!userColumns.has("latitude")) db.exec("ALTER TABLE users ADD COLUMN latitude REAL");
  if (!userColumns.has("longitude")) db.exec("ALTER TABLE users ADD COLUMN longitude REAL");
  if (!listingColumns.has("factory_name")) db.exec("ALTER TABLE produce_listings ADD COLUMN factory_name TEXT NOT NULL DEFAULT ''");
  if (!listingColumns.has("latitude")) db.exec("ALTER TABLE produce_listings ADD COLUMN latitude REAL");
  if (!listingColumns.has("longitude")) db.exec("ALTER TABLE produce_listings ADD COLUMN longitude REAL");
  if (!listingColumns.has("total_quantity_kg")) {
    db.exec("ALTER TABLE produce_listings ADD COLUMN total_quantity_kg REAL NOT NULL DEFAULT 0 CHECK (total_quantity_kg >= 0)");
  }
  db.exec("UPDATE produce_listings SET total_quantity_kg = quantity_kg WHERE total_quantity_kg = 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_listings_coordinates_status ON produce_listings(status, latitude, longitude)");
  if (!taskColumns.has("task_key")) db.exec("ALTER TABLE tasks ADD COLUMN task_key TEXT");
  if (!taskColumns.has("last_reminded_at")) db.exec("ALTER TABLE tasks ADD COLUMN last_reminded_at TEXT");
  if (!taskColumns.has("reminder_count")) db.exec("ALTER TABLE tasks ADD COLUMN reminder_count INTEGER NOT NULL DEFAULT 0");
  if (!taskColumns.has("completed_at")) db.exec("ALTER TABLE tasks ADD COLUMN completed_at TEXT");
  db.exec("DROP TABLE IF EXISTS phone_otp_challenges");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_user_key ON tasks(user_id, task_key) WHERE task_key IS NOT NULL");
  return db;
}

function openDatabase(databasePath) {
  const resolvedPath = path.resolve(databasePath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  return initializeDatabase(new Database(resolvedPath));
}

module.exports = { initializeDatabase, openDatabase };
