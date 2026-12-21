import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Customer, Product, Sale } from '../types';

export type StoredProduct = Product & { deletedAt?: string | null };
export type StoredCustomer = Customer & { deletedAt?: string | null };
export type StoredSaleItem = {
  id: string;
  saleId: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};
export type StoredSyncItem = {
  id: string;
  entity: string;
  entityId: string;
  operation: string;
  payload: string;
  createdAt: string;
  attempts: number;
};

const KEYS = {
  products: 'dukaanease.fallback.products',
  customers: 'dukaanease.fallback.customers',
  sales: 'dukaanease.fallback.sales',
  saleItems: 'dukaanease.fallback.saleItems',
  syncQueue: 'dukaanease.fallback.syncQueue',
} as const;

export type FallbackTable = keyof typeof KEYS;

/** Read a typed JSON array collection from AsyncStorage for Expo Go fallback mode. */
export async function readTable<T>(table: FallbackTable): Promise<T[]> {
  const raw = await AsyncStorage.getItem(KEYS[table]);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

/** Persist a typed JSON array collection to AsyncStorage for Expo Go fallback mode. */
export async function writeTable<T>(table: FallbackTable, rows: T[]): Promise<void> {
  await AsyncStorage.setItem(KEYS[table], JSON.stringify(rows));
}

/** Ensure fallback storage keys are readable when SQLite native bindings are unavailable. */
export async function initializeFallbackStorage(): Promise<void> {
  await Promise.all(
    (Object.keys(KEYS) as FallbackTable[]).map(async (table) => {
      const existing = await AsyncStorage.getItem(KEYS[table]);
      if (existing === null) {
        await AsyncStorage.setItem(KEYS[table], '[]');
      }
    })
  );
}

export type FallbackSchemaTypes = {
  products: StoredProduct;
  customers: StoredCustomer;
  sales: Sale;
  saleItems: StoredSaleItem;
  syncQueue: StoredSyncItem;
};
