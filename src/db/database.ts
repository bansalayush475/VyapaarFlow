import { requireOptionalNativeModule } from 'expo';
import type * as SQLite from 'expo-sqlite';
import { initializeFallbackStorage } from './fallbackStorage';

let dbPromise: Promise<SQLite.SQLiteDatabase | null> | null = null;
let warnedFallback = false;

/** Check whether the ExpoSQLite native module is registered in the current runtime. */
export function isSqliteAvailable(): boolean {
  return Boolean(requireOptionalNativeModule('ExpoSQLite'));
}

export async function getDb(): Promise<SQLite.SQLiteDatabase | null> {
  if (!isSqliteAvailable()) {
    if (!warnedFallback) {
      warnedFallback = true;
      console.warn('ExpoSQLite native module is unavailable in this runtime; using AsyncStorage fallback.');
    }
    return null;
  }
  if (!dbPromise) {
    // Require expo-sqlite lazily so missing native bindings in Expo Go do not crash at import time.
    const SQLiteModule = require('expo-sqlite') as typeof import('expo-sqlite');
    dbPromise = SQLiteModule.openDatabaseAsync('dukaanease.db');
  }
  return dbPromise;
}

export async function initializeDatabase() {
  const db = await getDb();
  if (!db) {
    await initializeFallbackStorage();
    return null;
  }
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, sku TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT 'General', purchase_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0, stock REAL NOT NULL DEFAULT 0,
      low_stock_at REAL NOT NULL DEFAULT 5, unit TEXT NOT NULL DEFAULT 'pcs',
      updated_at TEXT NOT NULL, deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY NOT NULL, invoice_no TEXT NOT NULL UNIQUE,
      customer_id TEXT, customer_name TEXT NOT NULL, customer_address TEXT NOT NULL DEFAULT '',
      subtotal REAL NOT NULL,
      discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL, payment_mode TEXT NOT NULL, created_at TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sale_items (
      id TEXT PRIMARY KEY NOT NULL, sale_id TEXT NOT NULL REFERENCES sales(id),
      product_id TEXT NOT NULL, product_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'pcs',
      quantity REAL NOT NULL, unit_price REAL NOT NULL, line_total REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL,
      operation TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
  `);
  // Safe migration for databases created by earlier app versions.
  try { await db.execAsync("ALTER TABLE sale_items ADD COLUMN unit TEXT NOT NULL DEFAULT 'pcs'"); } catch { /* Column already exists. */ }
  try { await db.execAsync("ALTER TABLE customers ADD COLUMN address TEXT NOT NULL DEFAULT ''"); } catch { /* Column already exists. */ }
  try { await db.execAsync("ALTER TABLE sales ADD COLUMN customer_address TEXT NOT NULL DEFAULT ''"); } catch { /* Column already exists. */ }
  try { await db.execAsync("ALTER TABLE sales ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0"); } catch { /* Column already exists. */ }
  try { await db.execAsync("ALTER TABLE sales ADD COLUMN status TEXT NOT NULL DEFAULT 'active'"); } catch { /* Column already exists. */ }
  return db;
}
