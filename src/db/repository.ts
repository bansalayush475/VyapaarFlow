import { getDb } from './database';
import {
  readTable,
  writeTable,
  type StoredCustomer,
  type StoredProduct,
  type StoredSaleItem,
  type StoredSyncItem,
} from './fallbackStorage';
import type { Product, Customer, CartLine, Sale } from '../types';
import { loadShopProfile } from '../services/invoice';

const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const now = () => new Date().toISOString();
const byName = <T extends { name: string }>(a: T, b: T) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export async function listProducts(): Promise<Product[]> {
  const db = await getDb();
  if (!db) {
    const rows = await readTable<StoredProduct>('products');
    return rows
      .filter((r) => !r.deletedAt)
      .sort(byName)
      .map(({ deletedAt: _deletedAt, ...product }) => product);
  }
  const rows = await db.getAllAsync<any>('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE');
  return rows.map((r) => ({ id:r.id, name:r.name, sku:r.sku, category:r.category, purchasePrice:r.purchase_price, sellingPrice:r.selling_price, stock:r.stock, lowStockAt:r.low_stock_at, unit:r.unit, updatedAt:r.updated_at }));
}

export async function saveProduct(input: Omit<Product, 'id'|'updatedAt'> & { id?: string }) {
  const db = await getDb(); const productId = input.id ?? id(); const stamp = now();
  const storedSku = input.sku.trim() || `AUTO-${productId.slice(-8).toUpperCase()}`;
  const productRecord: Product = {
    id: productId, name: input.name, sku: storedSku, category: input.category,
    purchasePrice: input.purchasePrice, sellingPrice: input.sellingPrice,
    stock: input.stock, lowStockAt: input.lowStockAt, unit: input.unit, updatedAt: stamp,
  };
  const syncPayload = JSON.stringify(productRecord);
  if (!db) {
    const [rows, syncQueue] = await Promise.all([
      readTable<StoredProduct>('products'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    const duplicateSku = rows.find((r) => r.sku === storedSku && r.id !== productId);
    if (duplicateSku) throw new Error(`A product with SKU "${storedSku}" already exists.`);
    const record: StoredProduct = { ...productRecord, deletedAt: null };
    const idx = rows.findIndex((r) => r.id === productId);
    if (idx >= 0) rows[idx] = record;
    else rows.push(record);
    syncQueue.push({ id: id(), entity: 'product', entityId: productId, operation: 'upsert', payload: syncPayload, createdAt: stamp, attempts: 0 });
    await Promise.all([writeTable('products', rows), writeTable('syncQueue', syncQueue)]);
    return productId;
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync(`INSERT INTO products(id,name,sku,category,purchase_price,selling_price,stock,low_stock_at,unit,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,sku=excluded.sku,category=excluded.category,purchase_price=excluded.purchase_price,selling_price=excluded.selling_price,stock=excluded.stock,low_stock_at=excluded.low_stock_at,unit=excluded.unit,updated_at=excluded.updated_at,deleted_at=NULL`,
      productId,input.name,storedSku,input.category,input.purchasePrice,input.sellingPrice,input.stock,input.lowStockAt,input.unit,stamp);
    await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
      id(), 'product', productId, 'upsert', syncPayload, stamp);
  });
  return productId;
}

/** Soft-delete a product locally and queue its deletion for cloud sync. */
export async function deleteProduct(productId: string): Promise<void> {
  const db = await getDb();
  const stamp = now();
  const syncPayload = JSON.stringify({ id: productId, deletedAt: stamp, updatedAt: stamp });
  if (!db) {
    const [rows, syncQueue] = await Promise.all([
      readTable<StoredProduct>('products'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    const next = rows.map((r) => (r.id === productId ? { ...r, deletedAt: stamp, updatedAt: stamp } : r));
    syncQueue.push({ id: id(), entity: 'product', entityId: productId, operation: 'delete', payload: syncPayload, createdAt: stamp, attempts: 0 });
    await Promise.all([writeTable('products', next), writeTable('syncQueue', syncQueue)]);
    return;
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE products SET deleted_at=?, updated_at=? WHERE id=?', stamp, stamp, productId);
    await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
      id(), 'product', productId, 'delete', syncPayload, stamp);
  });
}

export async function listCustomers(): Promise<Customer[]> {
  const db = await getDb();
  if (!db) {
    const rows = await readTable<StoredCustomer>('customers');
    return rows
      .filter((r) => !r.deletedAt)
      .sort(byName)
      .map(({ deletedAt: _deletedAt, ...customer }) => customer);
  }
  const rows = await db.getAllAsync<any>('SELECT * FROM customers WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE');
  return rows.map(r => ({id:r.id,name:r.name,phone:r.phone,address:r.address ?? '',createdAt:r.created_at}));
}

export async function saveCustomer(name: string, phone: string, idOverride?: string, address = '') {
  const db = await getDb();
  const cleanName = name.trim(); const cleanPhone = phone.trim(); const cleanAddress = address.trim();
  const stamp = now();
  if (!db) {
    const [rows, syncQueue] = await Promise.all([
      readTable<StoredCustomer>('customers'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    if (idOverride) {
      const idx = rows.findIndex((r) => r.id === idOverride);
      const updated: Customer = {
        id: idOverride,
        name: cleanName,
        phone: cleanPhone,
        address: cleanAddress,
        createdAt: idx >= 0 ? rows[idx].createdAt : stamp,
      };
      if (idx >= 0) rows[idx] = { ...updated, deletedAt: null };
      else rows.push({ ...updated, deletedAt: null });
      syncQueue.push({ id: id(), entity: 'customer', entityId: idOverride, operation: 'upsert', payload: JSON.stringify(updated), createdAt: stamp, attempts: 0 });
      await Promise.all([writeTable('customers', rows), writeTable('syncQueue', syncQueue)]);
      return idOverride;
    }
    const matches = rows
      .filter((r) => !r.deletedAt && r.name.toLowerCase() === cleanName.toLowerCase() && (r.phone === cleanPhone || cleanPhone === ''))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (matches[0]) return matches[0].id;
    const customerId = id();
    const customer: Customer = { id: customerId, name: cleanName, phone: cleanPhone, address: cleanAddress, createdAt: stamp };
    rows.push({ ...customer, deletedAt: null });
    syncQueue.push({ id: id(), entity: 'customer', entityId: customerId, operation: 'upsert', payload: JSON.stringify(customer), createdAt: stamp, attempts: 0 });
    await Promise.all([writeTable('customers', rows), writeTable('syncQueue', syncQueue)]);
    return customerId;
  }
  if (idOverride) {
    const existingRow = await db.getFirstAsync<{ created_at: string }>('SELECT created_at FROM customers WHERE id=?', idOverride);
    const createdAt = existingRow?.created_at ?? stamp;
    const syncPayload = JSON.stringify({ id: idOverride, name: cleanName, phone: cleanPhone, address: cleanAddress, createdAt });
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'INSERT INTO customers(id,name,phone,address,created_at,deleted_at) VALUES(?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, address=excluded.address, deleted_at=NULL',
        idOverride, cleanName, cleanPhone, cleanAddress, createdAt
      );
      await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
        id(), 'customer', idOverride, 'upsert', syncPayload, stamp);
    });
    return idOverride;
  }
  const existing = await db.getFirstAsync<{id:string}>(`SELECT id FROM customers WHERE deleted_at IS NULL AND lower(name)=lower(?) AND (phone=? OR ?='') ORDER BY created_at DESC LIMIT 1`, cleanName, cleanPhone, cleanPhone);
  if (existing) return existing.id;
  const customerId=id();
  const syncPayload = JSON.stringify({ id: customerId, name: cleanName, phone: cleanPhone, address: cleanAddress, createdAt: stamp });
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT INTO customers(id,name,phone,address,created_at) VALUES(?,?,?,?,?)',customerId,cleanName,cleanPhone,cleanAddress,stamp);
    await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
      id(), 'customer', customerId, 'upsert', syncPayload, stamp);
  });
  return customerId;
}

/** Soft-delete a customer locally and queue the deletion for cloud sync. */
export async function deleteCustomer(customerId: string): Promise<void> {
  const db = await getDb();
  const stamp = now();
  const syncPayload = JSON.stringify({ id: customerId, deletedAt: stamp });
  if (!db) {
    const [rows, syncQueue] = await Promise.all([
      readTable<StoredCustomer>('customers'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    const next = rows.map((r) => (r.id === customerId ? { ...r, deletedAt: stamp } : r));
    syncQueue.push({ id: id(), entity: 'customer', entityId: customerId, operation: 'delete', payload: syncPayload, createdAt: stamp, attempts: 0 });
    await Promise.all([writeTable('customers', next), writeTable('syncQueue', syncQueue)]);
    return;
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE customers SET deleted_at=? WHERE id=?', stamp, customerId);
    await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
      id(), 'customer', customerId, 'delete', syncPayload, stamp);
  });
}

export type CustomerSummary = Customer & {
  billCount: number;
  totalSpent: number;
  creditDue: number;
};

/** List saved customers enriched with bill count, total spent, and pending credit balance. */
export async function listCustomerSummaries(): Promise<CustomerSummary[]> {
  const [customers, sales] = await Promise.all([listCustomers(), listSales()]);
  const stats = new Map<string, { billCount: number; totalSpent: number; creditDue: number }>();
  for (const s of sales) {
    if (!s.customerId || s.status === 'cancelled' || s.status === 'returned') continue;
    const prev = stats.get(s.customerId) ?? { billCount: 0, totalSpent: 0, creditDue: 0 };
    prev.billCount += 1;
    prev.totalSpent += s.total;
    if (s.paymentMode === 'credit') {
      prev.creditDue += Math.max(0, s.total - (s.paidAmount ?? 0));
    }
    stats.set(s.customerId, prev);
  }
  return customers.map((c) => {
    const agg = stats.get(c.id) ?? { billCount: 0, totalSpent: 0, creditDue: 0 };
    return { ...c, ...agg };
  });
}

/** Settle a credit (Udhar) bill by updating its payment mode and queuing the update. */
export async function markSalePaid(saleId: string, mode: 'cash' | 'upi' | 'card'): Promise<void> {
  const db = await getDb();
  const stamp = now();
  const syncPayload = JSON.stringify({ saleId, paymentMode: mode, settledAt: stamp });
  if (!db) {
    const [sales, syncQueue] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    const nextSales = sales.map((s) => (s.id === saleId ? { ...s, paymentMode: mode, synced: 0 } : s));
    syncQueue.push({ id: id(), entity: 'sale', entityId: saleId, operation: 'settle', payload: syncPayload, createdAt: stamp, attempts: 0 });
    await Promise.all([writeTable('sales', nextSales), writeTable('syncQueue', syncQueue)]);
    return;
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE sales SET payment_mode=?, paid_amount=total, synced=0 WHERE id=?', mode, saleId);
    await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
      id(), 'sale', saleId, 'settle', syncPayload, stamp);
  });
}

/** Record a partial Udhar payment against a credit bill and settle automatically once fully paid. */
export async function recordPartialPayment(
  saleId: string,
  amount: number,
  mode: 'cash' | 'upi' | 'card'
): Promise<{ paidAmount: number; remaining: number; settled: boolean }> {
  const cleanAmount = Math.max(0, Number(amount) || 0);
  if (cleanAmount <= 0) throw new Error('Enter a valid payment amount greater than 0.');
  const db = await getDb();
  const stamp = now();

  if (!db) {
    const [sales, syncQueue] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    const target = sales.find((s) => s.id === saleId);
    if (!target) throw new Error('Bill not found.');
    const nextPaid = Math.min(target.total, (target.paidAmount ?? 0) + cleanAmount);
    const settled = nextPaid >= target.total - 0.01;
    const nextSales = sales.map((s) =>
      s.id === saleId
        ? { ...s, paidAmount: settled ? s.total : nextPaid, paymentMode: settled ? mode : s.paymentMode, synced: 0 }
        : s
    );
    if (settled) {
      syncQueue.push({
        id: id(), entity: 'sale', entityId: saleId, operation: 'settle',
        payload: JSON.stringify({ saleId, paymentMode: mode, settledAt: stamp }), createdAt: stamp, attempts: 0,
      });
    }
    await Promise.all([writeTable('sales', nextSales), writeTable('syncQueue', syncQueue)]);
    return { paidAmount: settled ? target.total : nextPaid, remaining: Math.max(0, target.total - nextPaid), settled };
  }

  let result = { paidAmount: 0, remaining: 0, settled: false };
  await db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ total: number; paid_amount: number }>(
      'SELECT total, COALESCE(paid_amount, 0) AS paid_amount FROM sales WHERE id=?',
      saleId
    );
    if (!row) throw new Error('Bill not found.');
    const nextPaid = Math.min(row.total, (row.paid_amount ?? 0) + cleanAmount);
    const settled = nextPaid >= row.total - 0.01;
    const finalPaid = settled ? row.total : nextPaid;
    if (settled) {
      await db.runAsync('UPDATE sales SET payment_mode=?, paid_amount=?, synced=0 WHERE id=?', mode, finalPaid, saleId);
      await db.runAsync(
        'INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',
        id(), 'sale', saleId, 'settle', JSON.stringify({ saleId, paymentMode: mode, settledAt: stamp }), stamp
      );
    } else {
      await db.runAsync('UPDATE sales SET paid_amount=?, synced=0 WHERE id=?', finalPaid, saleId);
    }
    result = { paidAmount: finalPaid, remaining: Math.max(0, row.total - finalPaid), settled };
  });
  return result;
}

/** Cancel or return an invoice and automatically restore sold item quantities back to stock. */
export async function cancelOrReturnSale(saleId: string, status: 'returned' | 'cancelled'): Promise<void> {
  const db = await getDb();
  const stamp = now();

  if (!db) {
    const [sales, saleItems, products] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredSaleItem>('saleItems'),
      readTable<StoredProduct>('products'),
    ]);
    const target = sales.find((s) => s.id === saleId);
    if (!target) throw new Error('Bill not found.');
    if (target.status === 'returned' || target.status === 'cancelled') return;

    const items = saleItems.filter((item) => item.saleId === saleId);
    const qtyByProduct = new Map<string, number>();
    for (const item of items) {
      qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity);
    }
    const nextProducts = products.map((p) => {
      const restore = qtyByProduct.get(p.id);
      return restore ? { ...p, stock: p.stock + restore, updatedAt: stamp } : p;
    });
    const nextSales = sales.map((s) => (s.id === saleId ? { ...s, status, synced: 0 } : s));
    await Promise.all([writeTable('products', nextProducts), writeTable('sales', nextSales)]);
    return;
  }

  await db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ status: string }>('SELECT COALESCE(status, \'active\') AS status FROM sales WHERE id=?', saleId);
    if (!row) throw new Error('Bill not found.');
    if (row.status === 'returned' || row.status === 'cancelled') return;

    const items = await db.getAllAsync<{ product_id: string; quantity: number }>(
      'SELECT product_id, quantity FROM sale_items WHERE sale_id=?',
      saleId
    );
    for (const item of items) {
      await db.runAsync('UPDATE products SET stock=stock+?, updated_at=? WHERE id=?', item.quantity, stamp, item.product_id);
    }
    await db.runAsync('UPDATE sales SET status=?, synced=0 WHERE id=?', status, saleId);
  });
}

/** Edit an existing invoice by replacing its line items, recalculating totals, and adjusting stock safely. */
export async function updateSaleItems(
  saleId: string,
  newLines: CartLine[],
  discount: number,
  taxAmount: number
): Promise<void> {
  if (!newLines.length) throw new Error('An invoice must have at least one item. Use Cancel Bill to remove all items.');
  const db = await getDb();
  const stamp = now();
  const subtotal = newLines.reduce((sum, l) => sum + l.product.sellingPrice * l.quantity, 0);
  const safeDiscount = Math.max(0, Math.min(discount, subtotal));
  const safeTax = Math.max(0, taxAmount);
  const total = Math.max(0, subtotal - safeDiscount + safeTax);

  if (!db) {
    const [sales, saleItems, products] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredSaleItem>('saleItems'),
      readTable<StoredProduct>('products'),
    ]);
    const target = sales.find((s) => s.id === saleId);
    if (!target) throw new Error('Bill not found.');
    const oldItems = saleItems.filter((item) => item.saleId === saleId);

    const stockDelta = new Map<string, number>();
    for (const item of oldItems) {
      stockDelta.set(item.productId, (stockDelta.get(item.productId) ?? 0) + item.quantity);
    }
    for (const line of newLines) {
      stockDelta.set(line.product.id, (stockDelta.get(line.product.id) ?? 0) - line.quantity);
    }

    const updatedProducts = products.map((p) => {
      const delta = stockDelta.get(p.id);
      return delta ? { ...p, stock: Math.max(0, p.stock + delta), updatedAt: stamp } : p;
    });

    const otherItems = saleItems.filter((item) => item.saleId !== saleId);
    for (const line of newLines) {
      otherItems.push({
        id: id(),
        saleId,
        productId: line.product.id,
        productName: line.product.name,
        unit: line.product.unit || 'pcs',
        quantity: line.quantity,
        unitPrice: line.product.sellingPrice,
        lineTotal: line.product.sellingPrice * line.quantity,
      });
    }

    const nextSales = sales.map((s) =>
      s.id === saleId ? { ...s, subtotal, discount: safeDiscount, tax: safeTax, total, synced: 0 } : s
    );

    await Promise.all([
      writeTable('products', updatedProducts),
      writeTable('saleItems', otherItems),
      writeTable('sales', nextSales),
    ]);
    return;
  }

  await db.withTransactionAsync(async () => {
    const oldItems = await db.getAllAsync<{ product_id: string; quantity: number }>(
      'SELECT product_id, quantity FROM sale_items WHERE sale_id=?',
      saleId
    );
    for (const item of oldItems) {
      await db.runAsync('UPDATE products SET stock=stock+?, updated_at=? WHERE id=?', item.quantity, stamp, item.product_id);
    }
    await db.runAsync('DELETE FROM sale_items WHERE sale_id=?', saleId);
    for (const line of newLines) {
      await db.runAsync('UPDATE products SET stock=MAX(0, stock-?), updated_at=? WHERE id=?', line.quantity, stamp, line.product.id);
      await db.runAsync(
        'INSERT INTO sale_items(id,sale_id,product_id,product_name,unit,quantity,unit_price,line_total) VALUES(?,?,?,?,?,?,?,?)',
        id(), saleId, line.product.id, line.product.name, line.product.unit || 'pcs',
        line.quantity, line.product.sellingPrice, line.product.sellingPrice * line.quantity
      );
    }
    await db.runAsync(
      'UPDATE sales SET subtotal=?, discount=?, tax=?, total=?, synced=0 WHERE id=?',
      subtotal, safeDiscount, safeTax, total, saleId
    );
  });
}

export async function createSale(
  lines: CartLine[],
  customerName: string,
  customerId: string|null,
  discount: number,
  taxRate: number,
  paymentMode: Sale['paymentMode'],
  customerAddress = ''
) {
  if (!lines.length) throw new Error('Add at least one product to the bill.');
  const db = await getDb(); const saleId=id(); const stamp=now();
  const cleanAddress = customerAddress.trim();
  const subtotal=lines.reduce((sum,line)=>sum+line.product.sellingPrice*line.quantity,0);
  const safeDiscount=Math.max(0,Math.min(discount,subtotal)); const taxable=Math.max(0,subtotal-safeDiscount);
  const tax=taxable*taxRate/100; const total=taxable+tax;
  const shop = await loadShopProfile();
  const rawPrefix = (shop.invoicePrefix ?? 'INV-').trim().toUpperCase() || 'INV-';
  const startNum = Math.max(1, Math.floor(Number(shop.invoiceStartNumber) || 1));
  let nextSeq = startNum;
  if (!db) {
    const existingSales = await readTable<Sale>('sales');
    for (const s of existingSales) {
      if (s.invoiceNo.toUpperCase().startsWith(rawPrefix)) {
        const tail = s.invoiceNo.slice(rawPrefix.length).match(/^(\d+)/);
        if (tail) {
          const parsed = parseInt(tail[1], 10);
          if (!Number.isNaN(parsed) && parsed >= nextSeq) nextSeq = parsed + 1;
        }
      }
    }
  } else {
    const existingRows = await db.getAllAsync<{ invoice_no: string }>(
      'SELECT invoice_no FROM sales WHERE UPPER(invoice_no) LIKE ?',
      `${rawPrefix}%`
    );
    for (const row of existingRows) {
      if (row.invoice_no.toUpperCase().startsWith(rawPrefix)) {
        const tail = row.invoice_no.slice(rawPrefix.length).match(/^(\d+)/);
        if (tail) {
          const parsed = parseInt(tail[1], 10);
          if (!Number.isNaN(parsed) && parsed >= nextSeq) nextSeq = parsed + 1;
        }
      }
    }
  }
  const invoiceNo = `${rawPrefix}${String(nextSeq).padStart(4, '0')}`;
  const syncPayload = JSON.stringify({saleId,invoiceNo,customerId,customerName,customerAddress:cleanAddress,lines,subtotal,discount:safeDiscount,tax,total,paymentMode,createdAt:stamp});
  if (!db) {
    const [products, sales, saleItems, syncQueue] = await Promise.all([
      readTable<StoredProduct>('products'),
      readTable<Sale>('sales'),
      readTable<StoredSaleItem>('saleItems'),
      readTable<StoredSyncItem>('syncQueue'),
    ]);
    for (const line of lines) {
      const current = products.find((p) => p.id === line.product.id && !p.deletedAt);
      if (!current || current.stock < line.quantity) {
        throw new Error(`Insufficient stock for ${line.product.name}. Available: ${current?.stock ?? 0}`);
      }
    }
    const updatedProducts = products.map((product) => {
      const line = lines.find((l) => l.product.id === product.id);
      return line ? { ...product, stock: product.stock - line.quantity, updatedAt: stamp } : product;
    });
    sales.push({ id: saleId, invoiceNo, customerId, customerName, customerAddress: cleanAddress, subtotal, discount: safeDiscount, tax, total, paymentMode, createdAt: stamp, synced: 0 });
    for (const line of lines) {
      saleItems.push({
        id: id(), saleId, productId: line.product.id, productName: line.product.name,
        unit: line.product.unit || 'pcs', quantity: line.quantity,
        unitPrice: line.product.sellingPrice, lineTotal: line.product.sellingPrice * line.quantity,
      });
    }
    syncQueue.push({ id: id(), entity: 'sale', entityId: saleId, operation: 'create', payload: syncPayload, createdAt: stamp, attempts: 0 });
    await Promise.all([
      writeTable('products', updatedProducts),
      writeTable('sales', sales),
      writeTable('saleItems', saleItems),
      writeTable('syncQueue', syncQueue),
    ]);
    return {id:saleId,invoiceNo,customerAddress:cleanAddress,subtotal,discount:safeDiscount,tax,total,createdAt:stamp};
  }
  await db.withTransactionAsync(async () => {
    for (const line of lines) {
      const current=await db.getFirstAsync<{stock:number}>('SELECT stock FROM products WHERE id=? AND deleted_at IS NULL',[line.product.id]);
      if (!current || current.stock < line.quantity) throw new Error(`Insufficient stock for ${line.product.name}. Available: ${current?.stock ?? 0}`);
    }
    await db.runAsync('INSERT INTO sales(id,invoice_no,customer_id,customer_name,customer_address,subtotal,discount,tax,total,payment_mode,created_at,synced) VALUES(?,?,?,?,?,?,?,?,?,?,?,0)',saleId,invoiceNo,customerId,customerName,cleanAddress,subtotal,safeDiscount,tax,total,paymentMode,stamp);
    for (const line of lines) {
      await db.runAsync('UPDATE products SET stock=stock-?,updated_at=? WHERE id=?',line.quantity,stamp,line.product.id);
      await db.runAsync('INSERT INTO sale_items(id,sale_id,product_id,product_name,unit,quantity,unit_price,line_total) VALUES(?,?,?,?,?,?,?,?)',id(),saleId,line.product.id,line.product.name,line.product.unit || 'pcs',line.quantity,line.product.sellingPrice,line.product.sellingPrice*line.quantity);
    }
    await db.runAsync('INSERT INTO sync_queue(id,entity,entity_id,operation,payload,created_at) VALUES(?,?,?,?,?,?)',id(),'sale',saleId,'create',syncPayload,stamp);
  });
  return {id:saleId,invoiceNo,customerAddress:cleanAddress,subtotal,discount:safeDiscount,tax,total,createdAt:stamp};
}

export type SaleHistoryItem = Sale & { itemCount: number; customerPhone: string; customerAddress: string };
export type SaleDetail = { sale: Sale; lines: CartLine[]; customerPhone: string; customerAddress: string };

export async function listSales(search = ''): Promise<SaleHistoryItem[]> {
  const db = await getDb();
  if (!db) {
    const clean = search.trim().toLowerCase();
    const [sales, saleItems, customers] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredSaleItem>('saleItems'),
      readTable<StoredCustomer>('customers'),
    ]);
    const customerById = new Map(customers.map((c) => [c.id, c]));
    const countBySale = new Map<string, number>();
    for (const item of saleItems) countBySale.set(item.saleId, (countBySale.get(item.saleId) ?? 0) + 1);
    return sales
      .filter((s) => !clean || s.invoiceNo.toLowerCase().includes(clean) || s.customerName.toLowerCase().includes(clean))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => {
        const cust = s.customerId ? customerById.get(s.customerId) : undefined;
        return {
          ...s,
          itemCount: countBySale.get(s.id) ?? 0,
          customerPhone: cust?.phone ?? '',
          customerAddress: s.customerAddress || cust?.address || '',
        };
      });
  }
  const term = `%${search.trim()}%`;
  const rows = await db.getAllAsync<any>(`SELECT s.*, COUNT(si.id) AS item_count, COALESCE(c.phone, '') AS customer_phone, COALESCE(NULLIF(s.customer_address, ''), c.address, '') AS resolved_address
    FROM sales s LEFT JOIN sale_items si ON si.sale_id=s.id
    LEFT JOIN customers c ON c.id=s.customer_id
    WHERE (? = '%%' OR s.invoice_no LIKE ? OR s.customer_name LIKE ?)
    GROUP BY s.id ORDER BY s.created_at DESC`, term, term, term);
  return rows.map((r) => ({
    id:r.id, invoiceNo:r.invoice_no, customerId:r.customer_id, customerName:r.customer_name,
    customerAddress: r.resolved_address ?? '',
    subtotal:r.subtotal, discount:r.discount, tax:r.tax, total:r.total,
    paidAmount: r.paid_amount ?? 0,
    status: (r.status === 'returned' || r.status === 'cancelled' ? r.status : 'active'),
    paymentMode:r.payment_mode, createdAt:r.created_at, synced:r.synced,
    itemCount:r.item_count ?? 0, customerPhone:r.customer_phone ?? ''
  }));
}

export async function getSaleDetail(saleId: string): Promise<SaleDetail | null> {
  const db = await getDb();
  if (!db) {
    const [sales, saleItems, customers] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredSaleItem>('saleItems'),
      readTable<StoredCustomer>('customers'),
    ]);
    const sale = sales.find((s) => s.id === saleId);
    if (!sale) return null;
    const cust = sale.customerId ? customers.find((c) => c.id === sale.customerId) : undefined;
    const customerPhone = cust?.phone ?? '';
    const customerAddress = sale.customerAddress || cust?.address || '';
    const lines: CartLine[] = saleItems
      .filter((item) => item.saleId === saleId)
      .map((item) => ({
        quantity: item.quantity,
        product: {
          id: item.productId, name: item.productName, sku: '', category: '', purchasePrice: 0,
          sellingPrice: item.unitPrice, stock: 0, lowStockAt: 0, unit: item.unit || 'pcs', updatedAt: sale.createdAt,
        },
      }));
    return { sale: { ...sale, customerAddress }, lines, customerPhone, customerAddress };
  }
  const row = await db.getFirstAsync<any>(`SELECT s.*, COALESCE(c.phone, '') AS customer_phone, COALESCE(NULLIF(s.customer_address, ''), c.address, '') AS resolved_address
    FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?`, saleId);
  if (!row) return null;
  const items = await db.getAllAsync<any>('SELECT * FROM sale_items WHERE sale_id=? ORDER BY rowid', saleId);
  const customerAddress = row.resolved_address ?? '';
  const sale: Sale = {
    id:row.id, invoiceNo:row.invoice_no, customerId:row.customer_id, customerName:row.customer_name,
    customerAddress,
    subtotal:row.subtotal, discount:row.discount, tax:row.tax, total:row.total,
    paymentMode:row.payment_mode, createdAt:row.created_at, synced:row.synced
  };
  const lines: CartLine[] = items.map((item) => ({
    quantity:item.quantity,
    product:{ id:item.product_id, name:item.product_name, sku:'', category:'', purchasePrice:0,
      sellingPrice:item.unit_price, stock:0, lowStockAt:0, unit:item.unit || 'pcs', updatedAt:row.created_at }
  }));
  return { sale, lines, customerPhone:row.customer_phone ?? '', customerAddress };
}

export async function getDashboardStats() {
  const db=await getDb();
  const today=new Date(); today.setHours(0,0,0,0);
  const todayIso = today.toISOString();
  if (!db) {
    const [sales, products] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredProduct>('products'),
    ]);
    const todaySalesList = sales.filter((s) => s.createdAt >= todayIso);
    const activeProducts = products.filter((p) => !p.deletedAt);
    return {
      todaySales: todaySalesList.reduce((sum, s) => sum + s.total, 0),
      todayBills: todaySalesList.length,
      totalProducts: activeProducts.length,
      lowStock: activeProducts.filter((p) => p.stock <= p.lowStockAt).length,
    };
  }
  const sales=await db.getFirstAsync<{total:number;count:number}>('SELECT COALESCE(SUM(total),0) total, COUNT(*) count FROM sales WHERE created_at>=?',[todayIso]);
  const products=await db.getFirstAsync<{count:number}>('SELECT COUNT(*) count FROM products WHERE deleted_at IS NULL');
  const low=await db.getFirstAsync<{count:number}>('SELECT COUNT(*) count FROM products WHERE deleted_at IS NULL AND stock<=low_stock_at');
  return {todaySales:sales?.total??0,todayBills:sales?.count??0,totalProducts:products?.count??0,lowStock:low?.count??0};
}

export type ReportsSummary = {
  todayTotal: number;
  todayCount: number;
  weekTotal: number;
  weekCount: number;
  monthTotal: number;
  monthCount: number;
  allTimeTotal: number;
  allTimeCount: number;
  creditDueTotal: number;
  estimatedProfit: number;
  hasCostData: boolean;
  paymentBreakdown: { mode: Sale['paymentMode']; count: number; total: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
  stockValuation: number;
  lowStockCount: number;
  productCount: number;
};

/** Compute sales, payment-mode, credit, estimated profit, top-product, and inventory analytics. */
export async function getReportsSummary(): Promise<ReportsSummary> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const weekAgo = new Date(startOfToday);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const monthStart = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), 1);
  const todayIso = startOfToday.toISOString();
  const weekIso = weekAgo.toISOString();
  const monthIso = monthStart.toISOString();

  const db = await getDb();
  let sales: Sale[] = [];
  let products: Product[] = [];
  let items: { productId: string; productName: string; quantity: number; lineTotal: number }[] = [];

  if (!db) {
    const [rawSales, rawProducts, rawItems] = await Promise.all([
      readTable<Sale>('sales'),
      readTable<StoredProduct>('products'),
      readTable<StoredSaleItem>('saleItems'),
    ]);
    sales = rawSales;
    products = rawProducts.filter((p) => !p.deletedAt);
    items = rawItems.map((i) => ({ productId: i.productId, productName: i.productName, quantity: i.quantity, lineTotal: i.lineTotal }));
  } else {
    const [sRows, pRows, iRows] = await Promise.all([
      db.getAllAsync<any>('SELECT * FROM sales'),
      db.getAllAsync<any>('SELECT * FROM products WHERE deleted_at IS NULL'),
      db.getAllAsync<any>('SELECT product_id, product_name, quantity, line_total FROM sale_items'),
    ]);
    sales = sRows.map((r) => ({
      id: r.id, invoiceNo: r.invoice_no, customerId: r.customer_id, customerName: r.customer_name,
      subtotal: r.subtotal, discount: r.discount, tax: r.tax, total: r.total,
      paidAmount: r.paid_amount ?? 0,
      status: (r.status === 'returned' || r.status === 'cancelled' ? r.status : 'active'),
      paymentMode: r.payment_mode, createdAt: r.created_at, synced: r.synced,
    }));
    products = pRows.map((r) => ({
      id: r.id, name: r.name, sku: r.sku, category: r.category,
      purchasePrice: r.purchase_price, sellingPrice: r.selling_price,
      stock: r.stock, lowStockAt: r.low_stock_at, unit: r.unit, updatedAt: r.updated_at,
    }));
    items = iRows.map((r) => ({ productId: r.product_id, productName: r.product_name, quantity: r.quantity, lineTotal: r.line_total }));
  }

  let todayTotal = 0, todayCount = 0, weekTotal = 0, weekCount = 0, monthTotal = 0, monthCount = 0, allTimeTotal = 0, allTimeCount = 0, creditDueTotal = 0;
  const modes: Record<Sale['paymentMode'], { count: number; total: number }> = {
    cash: { count: 0, total: 0 },
    upi: { count: 0, total: 0 },
    card: { count: 0, total: 0 },
    credit: { count: 0, total: 0 },
  };
  for (const s of sales) {
    if (s.status === 'cancelled' || s.status === 'returned') continue;
    allTimeTotal += s.total;
    allTimeCount++;
    if (s.createdAt >= todayIso) { todayTotal += s.total; todayCount++; }
    if (s.createdAt >= weekIso) { weekTotal += s.total; weekCount++; }
    if (s.createdAt >= monthIso) { monthTotal += s.total; monthCount++; }
    if (modes[s.paymentMode]) {
      modes[s.paymentMode].count++;
      modes[s.paymentMode].total += s.total;
    }
    if (s.paymentMode === 'credit') {
      creditDueTotal += Math.max(0, s.total - (s.paidAmount ?? 0));
    }
  }

  const purchasePriceById = new Map(products.map((p) => [p.id, p.purchasePrice]));
  const hasCostData = products.some((p) => p.purchasePrice > 0);
  let estimatedProfit = 0;

  const productAgg = new Map<string, { name: string; quantity: number; revenue: number }>();
  for (const item of items) {
    const existing = productAgg.get(item.productName) ?? { name: item.productName, quantity: 0, revenue: 0 };
    existing.quantity += item.quantity;
    existing.revenue += item.lineTotal;
    productAgg.set(item.productName, existing);

    const cost = purchasePriceById.get(item.productId) ?? 0;
    if (cost > 0) estimatedProfit += item.lineTotal - cost * item.quantity;
  }
  const topProducts = [...productAgg.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

  return {
    todayTotal,
    todayCount,
    weekTotal,
    weekCount,
    monthTotal,
    monthCount,
    allTimeTotal,
    allTimeCount,
    creditDueTotal,
    estimatedProfit,
    hasCostData,
    paymentBreakdown: (['cash', 'upi', 'card', 'credit'] as const).map((mode) => ({ mode, ...modes[mode] })),
    topProducts,
    stockValuation: products.reduce((sum, p) => sum + p.sellingPrice * p.stock, 0),
    lowStockCount: products.filter((p) => p.stock <= p.lowStockAt).length,
    productCount: products.length,
  };
}

/** Count queued local changes waiting to be uploaded to Supabase. */
export async function getPendingSyncCount(): Promise<number> {
  const db = await getDb();
  if (!db) {
    const queue = await readTable<StoredSyncItem>('syncQueue');
    return queue.length;
  }
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) count FROM sync_queue');
  return row?.count ?? 0;
}

/** Merge remote cloud snapshots into the local database without overwriting newer local changes. */
export async function mergeCloudSnapshot(snapshot: {
  products: (Product & { deletedAt?: string | null })[];
  customers: (Customer & { deletedAt?: string | null })[];
  sales: Sale[];
  saleItems: StoredSaleItem[];
}): Promise<void> {
  const db = await getDb();
  if (!db) {
    const [localProducts, localCustomers, localSales, localSaleItems] = await Promise.all([
      readTable<StoredProduct>('products'),
      readTable<StoredCustomer>('customers'),
      readTable<Sale>('sales'),
      readTable<StoredSaleItem>('saleItems'),
    ]);
    const prodMap = new Map(localProducts.map((p) => [p.id, p]));
    for (const remote of snapshot.products) {
      const existing = prodMap.get(remote.id);
      if (!existing || remote.updatedAt > existing.updatedAt) {
        prodMap.set(remote.id, { ...remote, deletedAt: remote.deletedAt ?? null });
      }
    }
    const custMap = new Map(localCustomers.map((c) => [c.id, c]));
    for (const remote of snapshot.customers) {
      custMap.set(remote.id, { ...remote, deletedAt: remote.deletedAt ?? null });
    }
    const saleMap = new Map(localSales.map((s) => [s.id, s]));
    for (const remote of snapshot.sales) {
      const existing = saleMap.get(remote.id);
      saleMap.set(remote.id, {
        ...remote,
        customerAddress: remote.customerAddress || existing?.customerAddress || '',
        synced: 1,
      });
    }
    const itemMap = new Map(localSaleItems.map((i) => [i.id, i]));
    for (const remote of snapshot.saleItems) {
      if (!itemMap.has(remote.id)) itemMap.set(remote.id, remote);
    }
    await Promise.all([
      writeTable('products', [...prodMap.values()]),
      writeTable('customers', [...custMap.values()]),
      writeTable('sales', [...saleMap.values()]),
      writeTable('saleItems', [...itemMap.values()]),
    ]);
    return;
  }
  await db.withTransactionAsync(async () => {
    for (const p of snapshot.products) {
      await db.runAsync(
        `INSERT INTO products(id,name,sku,category,purchase_price,selling_price,stock,low_stock_at,unit,updated_at,deleted_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
         name=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.name ELSE products.name END,
         sku=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.sku ELSE products.sku END,
         category=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.category ELSE products.category END,
         purchase_price=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.purchase_price ELSE products.purchase_price END,
         selling_price=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.selling_price ELSE products.selling_price END,
         stock=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.stock ELSE products.stock END,
         low_stock_at=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.low_stock_at ELSE products.low_stock_at END,
         unit=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.unit ELSE products.unit END,
         updated_at=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.updated_at ELSE products.updated_at END,
         deleted_at=CASE WHEN excluded.updated_at>products.updated_at THEN excluded.deleted_at ELSE products.deleted_at END`,
        p.id, p.name, p.sku, p.category, p.purchasePrice, p.sellingPrice, p.stock, p.lowStockAt, p.unit, p.updatedAt, p.deletedAt ?? null
      );
    }
    for (const c of snapshot.customers) {
      await db.runAsync(
        `INSERT INTO customers(id,name,phone,address,created_at,deleted_at) VALUES(?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, address=excluded.address, deleted_at=excluded.deleted_at`,
        c.id, c.name, c.phone, c.address ?? '', c.createdAt, c.deletedAt ?? null
      );
    }
    for (const s of snapshot.sales) {
      await db.runAsync(
        `INSERT INTO sales(id,invoice_no,customer_id,customer_name,customer_address,subtotal,discount,tax,total,payment_mode,created_at,synced)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,1)
         ON CONFLICT(id) DO UPDATE SET
         customer_address=CASE WHEN excluded.customer_address!='' THEN excluded.customer_address ELSE sales.customer_address END,
         payment_mode=excluded.payment_mode,
         synced=1`,
        s.id, s.invoiceNo, s.customerId, s.customerName, s.customerAddress ?? '', s.subtotal, s.discount, s.tax, s.total, s.paymentMode, s.createdAt
      );
    }
    for (const item of snapshot.saleItems) {
      await db.runAsync(
        'INSERT OR IGNORE INTO sale_items(id,sale_id,product_id,product_name,unit,quantity,unit_price,line_total) VALUES(?,?,?,?,?,?,?,?)',
        item.id, item.saleId, item.productId, item.productName, item.unit, item.quantity, item.unitPrice, item.lineTotal
      );
    }
  });
}

/** Clear local shop tables when switching between different shop accounts on the same device. */
export async function clearLocalStore(): Promise<void> {
  const db = await getDb();
  if (!db) {
    await Promise.all([
      writeTable('products', []),
      writeTable('customers', []),
      writeTable('sales', []),
      writeTable('saleItems', []),
      writeTable('syncQueue', []),
    ]);
    return;
  }
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DELETE FROM sale_items;
      DELETE FROM sales;
      DELETE FROM products;
      DELETE FROM customers;
      DELETE FROM sync_queue;
    `);
  });
}
