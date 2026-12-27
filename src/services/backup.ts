import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getDb } from '../db/database';
import { readTable, writeTable } from '../db/fallbackStorage';
import { SHOP_STORAGE_KEY } from './invoice';

const AUTO_BACKUP_KEY = 'vyapaarflow.autoBackup';

export type BackupSnapshot = {
  version: number;
  createdAt: string;
  shopProfile: Record<string, unknown> | null;
  products: Record<string, unknown>[];
  customers: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  saleItems: Record<string, unknown>[];
  purchases: Record<string, unknown>[];
};

/** Build a complete JSON snapshot of all local business records. */
export async function createBackupSnapshot(): Promise<BackupSnapshot> {
  const rawShop = await AsyncStorage.getItem(SHOP_STORAGE_KEY);
  const shopProfile = rawShop ? JSON.parse(rawShop) : null;
  const db = await getDb();

  if (!db) {
    const [products, customers, sales, saleItems] = await Promise.all([
      readTable('products'),
      readTable('customers'),
      readTable('sales'),
      readTable('saleItems'),
    ]);
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      shopProfile,
      products: products as unknown as Record<string, unknown>[],
      customers: customers as unknown as Record<string, unknown>[],
      sales: sales as unknown as Record<string, unknown>[],
      saleItems: saleItems as unknown as Record<string, unknown>[],
      purchases: [],
    };
  }

  const [products, customers, sales, saleItems] = await Promise.all([
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM products'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM customers'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM sales'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM sale_items'),
  ]);
  let purchases: Record<string, unknown>[] = [];
  try {
    purchases = await db.getAllAsync<Record<string, unknown>>('SELECT * FROM purchases');
  } catch {
    purchases = [];
  }

  return {
    version: 1,
    createdAt: new Date().toISOString(),
    shopProfile,
    products,
    customers,
    sales,
    saleItems,
    purchases,
  };
}

/** Save an automatic local backup snapshot in AsyncStorage. */
export async function runAutoBackup(): Promise<string> {
  const snapshot = await createBackupSnapshot();
  await AsyncStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(snapshot));
  return snapshot.createdAt;
}

/** Return the timestamp of the last automatic local backup, if any. */
export async function getLastAutoBackupTime(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(AUTO_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BackupSnapshot>;
    return parsed.createdAt ?? null;
  } catch {
    return null;
  }
}

/** Export all business records to a portable JSON backup file. */
export async function exportBackupToFile(): Promise<void> {
  const snapshot = await createBackupSnapshot();
  const json = JSON.stringify(snapshot, null, 2);
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `VyapaarFlow-Backup-${dateTag}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const { File, Paths } = await import('expo-file-system');
  const file = new File(Paths.cache, filename);
  await file.write(json);

  const Sharing = await import('expo-sharing');
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Save VyapaarFlow Backup',
    });
  }
}

/** Restore business records from a user-selected JSON backup file. */
export async function restoreBackupFromFile(): Promise<{
  products: number;
  customers: number;
  sales: number;
}> {
  const DocumentPicker = await import('expo-document-picker');
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', '*/*'],
    copyToCacheDirectory: true,
  });
  if (picked.canceled || !picked.assets?.length) {
    throw new Error('Backup restore cancelled.');
  }

  const asset = picked.assets[0];
  let rawText = '';
  if (Platform.OS === 'web') {
    const res = await fetch(asset.uri);
    rawText = await res.text();
  } else {
    const { File } = await import('expo-file-system');
    const file = new File(asset.uri);
    rawText = await file.text();
  }

  const parsed = JSON.parse(rawText) as Partial<BackupSnapshot>;
  if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales)) {
    throw new Error('Invalid VyapaarFlow backup file.');
  }

  if (parsed.shopProfile) {
    await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(parsed.shopProfile));
  }

  const db = await getDb();
  if (!db) {
    await Promise.all([
      writeTable('products', parsed.products as any),
      writeTable('customers', (parsed.customers ?? []) as any),
      writeTable('sales', parsed.sales as any),
      writeTable('saleItems', (parsed.saleItems ?? []) as any),
    ]);
    return {
      products: parsed.products.length,
      customers: (parsed.customers ?? []).length,
      sales: parsed.sales.length,
    };
  }

  await db.withTransactionAsync(async () => {
    for (const p of parsed.products ?? []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO products (id, name, sku, category, purchase_price, selling_price, stock, low_stock_at, unit, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(p.id), String(p.name), String(p.sku), String(p.category ?? 'General'),
          Number(p.purchase_price ?? 0), Number(p.selling_price ?? 0), Number(p.stock ?? 0),
          Number(p.low_stock_at ?? 5), String(p.unit ?? 'pcs'), String(p.updated_at ?? new Date().toISOString()),
          p.deleted_at ? String(p.deleted_at) : null,
        ]
      );
    }
    for (const c of parsed.customers ?? []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO customers (id, name, phone, address, created_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          String(c.id), String(c.name), String(c.phone ?? ''), String(c.address ?? ''),
          String(c.created_at ?? new Date().toISOString()), c.deleted_at ? String(c.deleted_at) : null,
        ]
      );
    }
    for (const s of parsed.sales ?? []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO sales (id, invoice_no, customer_id, customer_name, customer_address, subtotal, discount, tax, total, payment_mode, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(s.id), String(s.invoice_no), s.customer_id ? String(s.customer_id) : null,
          String(s.customer_name ?? 'Walk-in Customer'), String(s.customer_address ?? ''),
          Number(s.subtotal ?? 0), Number(s.discount ?? 0), Number(s.tax ?? 0), Number(s.total ?? 0),
          String(s.payment_mode ?? 'cash'), String(s.created_at ?? new Date().toISOString()),
        ]
      );
    }
    for (const item of parsed.saleItems ?? []) {
      await db.runAsync(
        `INSERT OR REPLACE INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price, line_total, unit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(item.id), String(item.sale_id), String(item.product_id), String(item.product_name),
          Number(item.quantity ?? 1), Number(item.unit_price ?? 0), Number(item.line_total ?? 0),
          String(item.unit ?? 'pcs'),
        ]
      );
    }
  });

  return {
    products: parsed.products.length,
    customers: (parsed.customers ?? []).length,
    sales: parsed.sales.length,
  };
}
