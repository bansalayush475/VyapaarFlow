import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDb } from '../db/database';
import { readTable, writeTable, type StoredSyncItem } from '../db/fallbackStorage';
import { clearLocalStore, getPendingSyncCount, mergeCloudSnapshot } from '../db/repository';
import type { CartLine, Customer, Product, Sale } from '../types';
import { isValidPan, normalizeGstin, normalizePan } from '../utils/validation';
import { DEFAULT_SHOP, SHOP_STORAGE_KEY, loadShopProfile, type InvoiceShop } from './invoice';
import { isSupabaseConfigured, supabase } from './supabase';

const LAST_SYNC_KEY = 'dukaanease.lastSyncedAt';
const ACTIVE_SHOP_KEY = 'dukaanease.activeShopId';
const OFFLINE_MODE_KEY = 'dukaanease.offlineApproved';

export type SyncStatus = {
  configured: boolean;
  signedIn: boolean;
  shopId: string | null;
  email: string | null;
  pendingCount: number;
  lastSyncedAt: string | null;
};

type QueueRow = {
  id: string;
  entity: string;
  entityId: string;
  operation: string;
  payload: string;
  createdAt: string;
};

async function ensureShopIsolation(shopId: string): Promise<void> {
  const activeShopId = await AsyncStorage.getItem(ACTIVE_SHOP_KEY);
  if (activeShopId && activeShopId !== shopId) {
    await clearLocalStore();
    await AsyncStorage.multiRemove([SHOP_STORAGE_KEY, LAST_SYNC_KEY]);
  }
  if (activeShopId !== shopId) {
    await AsyncStorage.setItem(ACTIVE_SHOP_KEY, shopId);
  }
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist|schema cache/i.test(error.message ?? '')));
}

async function pushQueueItem(client: SupabaseClient, shopId: string, item: QueueRow): Promise<boolean> {
  const payload = JSON.parse(item.payload);
  const { error: eventError } = await client.from('sync_events').upsert({
    id: item.id,
    shop_id: shopId,
    entity: item.entity,
    entity_id: item.entityId,
    operation: item.operation,
    payload,
    created_at: item.createdAt,
  });
  if (eventError) return false;

  if (item.entity === 'product') {
    if (item.operation === 'delete') {
      const { error } = await client
        .from('products')
        .update({ deleted_at: payload.deletedAt ?? item.createdAt, updated_at: payload.updatedAt ?? item.createdAt })
        .eq('id', item.entityId)
        .eq('shop_id', shopId);
      if (error) return false;
    } else {
      const p = payload as Product;
      const { error } = await client.from('products').upsert({
        id: p.id, shop_id: shopId, name: p.name, sku: p.sku, category: p.category,
        purchase_price: p.purchasePrice, selling_price: p.sellingPrice,
        stock: p.stock, low_stock_at: p.lowStockAt, unit: p.unit, updated_at: p.updatedAt, deleted_at: null,
      });
      if (error) return false;
    }
  } else if (item.entity === 'customer') {
    if (item.operation === 'delete') {
      const { error } = await client
        .from('customers')
        .update({ deleted_at: payload.deletedAt ?? item.createdAt })
        .eq('id', item.entityId)
        .eq('shop_id', shopId);
      if (error) return false;
    } else {
      const c = payload as Customer;
      const baseCustomer = {
        id: c.id, shop_id: shopId, name: c.name, phone: c.phone ?? '', created_at: c.createdAt, deleted_at: null,
      };
      let { error } = await client.from('customers').upsert({ ...baseCustomer, address: c.address ?? '' });
      if (isMissingColumnError(error)) {
        ({ error } = await client.from('customers').upsert(baseCustomer));
      }
      if (error) return false;
    }
  } else if (item.entity === 'sale') {
    if (item.operation === 'settle') {
      let { error } = await client
        .from('sales')
        .update({ payment_mode: payload.paymentMode, updated_at: payload.settledAt ?? item.createdAt })
        .eq('id', item.entityId)
        .eq('shop_id', shopId);
      if (isMissingColumnError(error)) {
        ({ error } = await client
          .from('sales')
          .update({ payment_mode: payload.paymentMode })
          .eq('id', item.entityId)
          .eq('shop_id', shopId));
      }
      if (error) return false;
      return true;
    }
    const s = payload as {
      saleId: string; invoiceNo: string; customerId: string | null; customerName: string;
      customerAddress?: string; lines: CartLine[]; subtotal: number; discount: number; tax: number; total: number;
      paymentMode: Sale['paymentMode']; createdAt: string;
    };
    const baseSale = {
      id: s.saleId, shop_id: shopId, invoice_no: s.invoiceNo,
      customer_id: s.customerId, customer_name: s.customerName,
      subtotal: s.subtotal, discount: s.discount, tax: s.tax, total: s.total,
      payment_mode: s.paymentMode, created_at: s.createdAt,
    };
    let { error: saleError } = await client.from('sales').upsert({
      ...baseSale,
      customer_address: s.customerAddress ?? '',
      updated_at: s.createdAt,
    });
    if (isMissingColumnError(saleError)) {
      ({ error: saleError } = await client.from('sales').upsert(baseSale));
    }
    if (saleError) return false;

    const itemRows = (s.lines || []).map((line, index) => ({
      id: `${s.saleId}-item-${index}`,
      shop_id: shopId,
      sale_id: s.saleId,
      product_id: line.product.id,
      product_name: line.product.name,
      unit: line.product.unit || 'pcs',
      quantity: line.quantity,
      unit_price: line.product.sellingPrice,
      line_total: line.product.sellingPrice * line.quantity,
    }));
    if (itemRows.length > 0) {
      const { error: itemsError } = await client.from('sale_items').upsert(itemRows);
      if (itemsError) return false;
    }
  }
  return true;
}

/** Return central Supabase configuration status, signed-in shop account, and pending local sync count. */
export async function getSyncStatus(): Promise<SyncStatus> {
  const [pendingCount, lastSyncedAt] = await Promise.all([
    getPendingSyncCount(),
    AsyncStorage.getItem(LAST_SYNC_KEY),
  ]);
  if (!supabase) {
    return { configured: false, signedIn: false, shopId: null, email: null, pendingCount, lastSyncedAt };
  }
  try {
    const { data } = await supabase.auth.getUser();
    return {
      configured: true,
      signedIn: Boolean(data.user),
      shopId: data.user?.id ?? null,
      email: data.user?.email ?? null,
      pendingCount,
      lastSyncedAt,
    };
  } catch {
    return { configured: true, signedIn: false, shopId: null, email: null, pendingCount, lastSyncedAt };
  }
}

/** Push queued offline changes for the currently signed-in shop to the central Supabase database. */
export async function syncPendingChanges() {
  if (!supabase) return { synced: 0, skipped: true as const };
  const { data: userData } = await supabase.auth.getUser();
  const shopId = userData.user?.id;
  if (!shopId) return { synced: 0, skipped: true as const, reason: 'auth_required' as const };

  await ensureShopIsolation(shopId);

  const db = await getDb();
  if (!db) {
    const [queue, sales] = await Promise.all([
      readTable<StoredSyncItem>('syncQueue'),
      readTable<Sale>('sales'),
    ]);
    const pending = [...queue].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, 50);
    const syncedIds = new Set<string>();
    const syncedSaleIds = new Set<string>();
    const failedIds = new Set<string>();
    for (const item of pending) {
      const ok = await pushQueueItem(supabase, shopId, item);
      if (!ok) { failedIds.add(item.id); continue; }
      syncedIds.add(item.id);
      if (item.entity === 'sale') syncedSaleIds.add(item.entityId);
    }
    const nextQueue = queue
      .filter((item) => !syncedIds.has(item.id))
      .map((item) => (failedIds.has(item.id) ? { ...item, attempts: item.attempts + 1 } : item));
    const nextSales = sales.map((s) => (syncedSaleIds.has(s.id) ? { ...s, synced: 1 } : s));
    await Promise.all([writeTable('syncQueue', nextQueue), writeTable('sales', nextSales)]);
    return { synced: syncedIds.size, skipped: false as const };
  }

  const pending = await db.getAllAsync<any>('SELECT * FROM sync_queue ORDER BY created_at LIMIT 50');
  let synced = 0;
  for (const row of pending) {
    const ok = await pushQueueItem(supabase, shopId, {
      id: row.id, entity: row.entity, entityId: row.entity_id,
      operation: row.operation, payload: row.payload, createdAt: row.created_at,
    });
    if (!ok) {
      await db.runAsync('UPDATE sync_queue SET attempts=attempts+1 WHERE id=?', row.id);
      continue;
    }
    await db.runAsync('DELETE FROM sync_queue WHERE id=?', row.id);
    synced++;
    if (row.entity === 'sale') await db.runAsync('UPDATE sales SET synced=1 WHERE id=?', row.entity_id);
  }
  return { synced, skipped: false as const };
}

/** Pull this shop's isolated products, customers, sales, and profile from the central Supabase project. */
export async function pullFromSupabase(): Promise<{ pulled: number; skipped: boolean }> {
  if (!supabase) return { pulled: 0, skipped: true };
  const { data: userData } = await supabase.auth.getUser();
  const shopId = userData.user?.id;
  if (!shopId) return { pulled: 0, skipped: true };

  await ensureShopIsolation(shopId);

  const [prodRes, custRes, saleRes, itemRes, shopRes] = await Promise.all([
    supabase.from('products').select('*').eq('shop_id', shopId),
    supabase.from('customers').select('*').eq('shop_id', shopId),
    supabase.from('sales').select('*').eq('shop_id', shopId),
    supabase.from('sale_items').select('*').eq('shop_id', shopId),
    supabase.from('shops').select('*').eq('shop_id', shopId).maybeSingle(),
  ]);
  if (prodRes.error || custRes.error || saleRes.error || itemRes.error) {
    throw new Error(prodRes.error?.message || custRes.error?.message || saleRes.error?.message || itemRes.error?.message || 'Cloud pull failed.');
  }

  const products = (prodRes.data ?? []).map((r: any) => ({
    id: r.id, name: r.name, sku: r.sku, category: r.category,
    purchasePrice: Number(r.purchase_price ?? 0), sellingPrice: Number(r.selling_price ?? 0),
    stock: Number(r.stock ?? 0), lowStockAt: Number(r.low_stock_at ?? 5),
    unit: r.unit ?? 'pcs', updatedAt: r.updated_at, deletedAt: r.deleted_at ?? null,
  }));
  const customers = (custRes.data ?? []).map((r: any) => ({
    id: r.id, name: r.name, phone: r.phone ?? '', address: r.address ?? '', createdAt: r.created_at, deletedAt: r.deleted_at ?? null,
  }));
  const sales: Sale[] = (saleRes.data ?? []).map((r: any) => ({
    id: r.id, invoiceNo: r.invoice_no, customerId: r.customer_id ?? null, customerName: r.customer_name,
    customerAddress: r.customer_address ?? '',
    subtotal: Number(r.subtotal ?? 0), discount: Number(r.discount ?? 0),
    tax: Number(r.tax ?? 0), total: Number(r.total ?? 0),
    paymentMode: r.payment_mode, createdAt: r.created_at, synced: 1,
  }));
  const saleItems = (itemRes.data ?? []).map((r: any) => ({
    id: r.id, saleId: r.sale_id, productId: r.product_id, productName: r.product_name,
    unit: r.unit ?? 'pcs', quantity: Number(r.quantity ?? 0),
    unitPrice: Number(r.unit_price ?? 0), lineTotal: Number(r.line_total ?? 0),
  }));

  await mergeCloudSnapshot({ products, customers, sales, saleItems });

  if (shopRes.data) {
    const localShop = await loadShopProfile();
    const isLocalIncomplete =
      localShop.name === DEFAULT_SHOP.name || !isValidPan(localShop.pan ?? '');
    if (isLocalIncomplete && shopRes.data.business_name) {
      const mergedProfile: InvoiceShop = {
        name: shopRes.data.business_name || DEFAULT_SHOP.name,
        address: shopRes.data.address || DEFAULT_SHOP.address,
        phone: shopRes.data.phone || '',
        gstin: shopRes.data.gstin || '',
        bankName: shopRes.data.bank_name || '',
        upiId: shopRes.data.upi_id || '',
        accountNo: shopRes.data.account_no || '',
        ifsc: shopRes.data.ifsc || '',
        pan: shopRes.data.pan || '',
      };
      await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(mergedProfile));
    }
  } else {
    // Ensure a `shops` row exists once for accounts created via email-verification redirect.
    const meta = (userData.user?.user_metadata ?? {}) as Record<string, unknown>;
    const metaName = typeof meta.business_name === 'string' ? meta.business_name.trim() : '';
    const localShop = await loadShopProfile();
    const effectiveProfile: InvoiceShop =
      localShop.name === DEFAULT_SHOP.name && metaName
        ? {
            ...localShop,
            name: metaName,
            address: typeof meta.address === 'string' && meta.address.trim() ? meta.address.trim() : localShop.address,
            phone: typeof meta.phone === 'string' ? meta.phone.trim() : localShop.phone,
            pan: typeof meta.pan === 'string' ? normalizePan(meta.pan) : localShop.pan,
            gstin: typeof meta.gstin === 'string' ? normalizeGstin(meta.gstin) : localShop.gstin,
            upiId: typeof meta.upi_id === 'string' ? meta.upi_id.trim() : localShop.upiId,
          }
        : localShop;

    // Pull developer-managed subscription fields (read-only on device).
    try {
      const { data: subRow } = await supabase
        .from('shops')
        .select('subscription_plan, subscription_valid_till')
        .eq('shop_id', shopId)
        .maybeSingle();
      if (subRow) {
        if (typeof subRow.subscription_plan === 'string' && subRow.subscription_plan.trim()) {
          effectiveProfile.subscriptionPlan = subRow.subscription_plan.trim();
        }
        if (typeof subRow.subscription_valid_till === 'string' && subRow.subscription_valid_till.trim()) {
          effectiveProfile.subscriptionValidTill = subRow.subscription_valid_till.trim();
        }
      }
    } catch {
      /* Columns may not exist in older schemas yet. */
    }

    if (effectiveProfile.name && effectiveProfile.name !== DEFAULT_SHOP.name) {
      await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(effectiveProfile));
      await syncShopProfileToCloud(effectiveProfile).catch(() => {});
    }
  }
  return { pulled: products.length + customers.length + sales.length, skipped: false };
}

/** Upload the shop owner's profile to their isolated `shops` row in Supabase. */
export async function syncShopProfileToCloud(profile: InvoiceShop): Promise<void> {
  if (!supabase) return;
  const { data: userData } = await supabase.auth.getUser();
  const shopId = userData.user?.id;
  if (!shopId) return;
  const baseShop = {
    shop_id: shopId,
    business_name: profile.name,
    address: profile.address,
    phone: profile.phone ?? '',
    gstin: profile.gstin ?? '',
    bank_name: profile.bankName ?? '',
    upi_id: profile.upiId ?? '',
    account_no: profile.accountNo ?? '',
    ifsc: profile.ifsc ?? '',
    pan: profile.pan ?? '',
    updated_at: new Date().toISOString(),
  };
  let { error } = await supabase.from('shops').upsert({
    ...baseShop,
    owner_email: userData.user?.email ?? '',
  });
  if (isMissingColumnError(error)) {
    await supabase.from('shops').upsert(baseShop);
  }
}

/** Push local pending changes and pull remote updates for the signed-in shop. */
export async function syncWithCloud(): Promise<{ pushed: number; pulled: number }> {
  if (!isSupabaseConfigured()) {
    throw new Error('Cloud sync is not configured in .env yet.');
  }
  const push = await syncPendingChanges();
  if (push.skipped) {
    throw new Error('Sign in to your Shop Cloud Account in Settings first.');
  }
  const pull = await pullFromSupabase();
  const profile = await loadShopProfile();
  if (profile.name && profile.name !== DEFAULT_SHOP.name) {
    await syncShopProfileToCloud(profile).catch(() => {});
  }
  await AsyncStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
  return { pushed: push.synced, pulled: pull.pulled };
}

/** Fetch the latest developer-managed subscription plan & validity from Supabase and cache locally. */
export async function refreshSubscriptionFromCloud(): Promise<InvoiceShop | null> {
  if (!supabase) return null;
  try {
    const { data: userData } = await supabase.auth.getUser();
    const shopId = userData.user?.id;
    if (!shopId) return null;
    const { data: row } = await supabase
      .from('shops')
      .select('subscription_plan, subscription_valid_till')
      .eq('shop_id', shopId)
      .maybeSingle();
    if (!row) return null;
    const localShop = await loadShopProfile();
    const updated: InvoiceShop = {
      ...localShop,
      subscriptionPlan:
        typeof row.subscription_plan === 'string' && row.subscription_plan.trim()
          ? row.subscription_plan.trim()
          : localShop.subscriptionPlan,
      subscriptionValidTill:
        typeof row.subscription_valid_till === 'string'
          ? row.subscription_valid_till.trim()
          : localShop.subscriptionValidTill,
    };
    await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return null;
  }
}

/** Sign in an existing shop owner account and sync their isolated shop data. */
export async function signInShop(email: string, password: string) {
  if (!supabase) throw new Error('Cloud sync is not configured in .env yet.');
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  if (data.user) {
    await ensureShopIsolation(data.user.id);
    await AsyncStorage.removeItem(OFFLINE_MODE_KEY);
  }
  return syncWithCloud();
}

/** Send a Supabase password reset email to the shop owner. */
export async function sendPasswordResetEmail(email: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured in .env yet.');
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: Linking.createURL('/'),
  });
  if (error) throw error;
}

/** Update the currently signed-in shop owner's password in Supabase Auth. */
export async function updateShopPassword(newPassword: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured in .env yet.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

/** Check whether the shop owner chose to continue locally while deferring cloud login. */
export async function isOfflineModeApproved(): Promise<boolean> {
  return (await AsyncStorage.getItem(OFFLINE_MODE_KEY)) === '1';
}

/** Allow entering the app locally after mandatory shop details & PAN are saved. */
export async function approveOfflineMode(): Promise<void> {
  await AsyncStorage.setItem(OFFLINE_MODE_KEY, '1');
}
/** Check whether the shop owner has saved all mandatory shop record fields (including valid PAN). */
export function isShopRecordComplete(profile: InvoiceShop): boolean {
  return Boolean(
    profile.name.trim() &&
      profile.name.trim() !== DEFAULT_SHOP.name &&
      profile.address.trim() &&
      profile.address.trim() !== DEFAULT_SHOP.address &&
      (profile.phone ?? '').trim().length >= 10 &&
      isValidPan(profile.pan ?? '')
  );
}

/** Register a new shop owner account in the shared Supabase database with an isolated shop row. */
export async function signUpShop(
  email: string,
  password: string,
  shopDetails?: Partial<InvoiceShop> | string
) {
  if (!supabase) throw new Error('Cloud sync is not configured in .env yet.');
  const details: Partial<InvoiceShop> =
    typeof shopDetails === 'string' ? { name: shopDetails } : shopDetails ?? {};
  const cleanName = details.name?.trim() ?? '';
  const cleanAddress = details.address?.trim() ?? '';
  const cleanPhone = details.phone?.trim() ?? '';
  const cleanPan = normalizePan(details.pan ?? '');
  const cleanGstin = normalizeGstin(details.gstin ?? '');
  const cleanUpi = details.upiId?.trim() ?? '';

  const current = await loadShopProfile();
  const nextProfile: InvoiceShop = {
    ...current,
    ...(cleanName ? { name: cleanName } : {}),
    ...(cleanAddress ? { address: cleanAddress } : {}),
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    ...(cleanPan ? { pan: cleanPan } : {}),
    ...(cleanGstin ? { gstin: cleanGstin } : {}),
    ...(cleanUpi ? { upiId: cleanUpi } : {}),
  };
  await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(nextProfile));

  const emailRedirectTo = Linking.createURL('settings');
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo,
      data: {
        business_name: nextProfile.name,
        address: nextProfile.address,
        phone: nextProfile.phone ?? '',
        pan: nextProfile.pan ?? '',
        gstin: nextProfile.gstin ?? '',
        upi_id: nextProfile.upiId ?? '',
      },
    },
  });
  if (error) throw error;
  if (!data.session || !data.user) {
    return { needsConfirmation: true as const, pushed: 0, pulled: 0 };
  }
  await ensureShopIsolation(data.user.id);
  await AsyncStorage.removeItem(OFFLINE_MODE_KEY);
  await syncShopProfileToCloud(nextProfile).catch(() => {});
  const res = await syncWithCloud();
  return { needsConfirmation: false as const, ...res };
}

/** Resend the signup verification email with the app deep-link redirect. */
export async function resendVerificationEmail(email: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured in .env yet.');
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: Linking.createURL('settings') },
  });
  if (error) {
    if (/rate limit|too many/i.test(error.message)) {
      throw new Error('Supabase free email limit reached (2 emails/hour). Turn OFF "Confirm email" in Supabase Auth -> Providers -> Email, or wait an hour.');
    }
    throw error;
  }
}

/** Verify a shop owner email using the OTP code from the confirmation email. */
export async function verifyEmailOtp(email: string, token: string, businessName?: string) {
  if (!supabase) throw new Error('Cloud sync is not configured in .env yet.');
  const cleanEmail = email.trim();
  const cleanToken = token.trim();
  let result = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanToken,
    type: 'signup',
  });
  if (result.error) {
    result = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'email',
    });
  }
  if (result.error) throw result.error;
  if (result.data.user) {
    await ensureShopIsolation(result.data.user.id);
    await AsyncStorage.removeItem(OFFLINE_MODE_KEY);
    if (businessName?.trim()) {
      const current = await loadShopProfile();
      const updated = { ...current, name: businessName.trim() };
      await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(updated));
      await syncShopProfileToCloud(updated).catch(() => {});
    }
  }
  return syncWithCloud();
}

function parseAuthParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const queryStart = url.indexOf('?');
  const hashStart = url.indexOf('#');
  const segments: string[] = [];
  if (queryStart >= 0) {
    const queryEnd = hashStart > queryStart ? hashStart : url.length;
    segments.push(url.slice(queryStart + 1, queryEnd));
  }
  if (hashStart >= 0) {
    segments.push(url.slice(hashStart + 1));
  }
  for (const segment of segments) {
    for (const pair of segment.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const k = decodeURIComponent(eq >= 0 ? pair.slice(0, eq) : pair);
      const v = decodeURIComponent(eq >= 0 ? pair.slice(eq + 1) : '');
      params[k] = v;
    }
  }
  return params;
}

/** Complete Supabase email confirmation or session exchange when opened via deep link. */
export async function handleAuthCallbackUrl(url: string): Promise<{ handled: boolean; message?: string }> {
  if (!supabase || !url) return { handled: false };
  const params = parseAuthParams(url);
  if (params.error_description || params.error) {
    throw new Error(params.error_description || params.error);
  }
  if (params.code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
    if (error) throw error;
    if (data.user) await ensureShopIsolation(data.user.id);
    await syncWithCloud();
    return { handled: true, message: 'Email verified and shop account synced.' };
  }
  if (params.access_token && params.refresh_token) {
    const { data, error } = await supabase.auth.setSession({
      access_token: params.access_token,
      refresh_token: params.refresh_token,
    });
    if (error) throw error;
    if (data.user) await ensureShopIsolation(data.user.id);
    await syncWithCloud();
    return { handled: true, message: 'Email verified and shop account synced.' };
  }
  if (params.token_hash && params.type) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: params.token_hash,
      type: params.type as 'signup' | 'email' | 'recovery' | 'invite' | 'magiclink',
    });
    if (error) throw error;
    if (data.user) await ensureShopIsolation(data.user.id);
    await syncWithCloud();
    return { handled: true, message: 'Email verified and shop account synced.' };
  }
  return { handled: false };
}

/** Sign out the current shop owner and clear cached shop-specific local data on this device. */
export async function signOutShop(): Promise<void> {
  if (supabase) await supabase.auth.signOut();
  await clearLocalStore();
  await AsyncStorage.multiRemove([ACTIVE_SHOP_KEY, LAST_SYNC_KEY, SHOP_STORAGE_KEY, OFFLINE_MODE_KEY]);
}

/** Best-effort non-blocking sync triggered after local saves. */
export function tryBackgroundSync(): void {
  syncPendingChanges()
    .then(async (res) => {
      if (!res.skipped && res.synced > 0) await AsyncStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
    })
    .catch(() => { /* Keep local-first workflow unaffected when offline. */ });
}
