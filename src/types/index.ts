export type Product = {
  id: string; name: string; sku: string; category: string;
  purchasePrice: number; sellingPrice: number; stock: number;
  lowStockAt: number; unit: string; updatedAt: string;
};
export type Customer = { id: string; name: string; phone: string; address?: string; createdAt: string };
export type CartLine = { product: Product; quantity: number };
export type Sale = {
  id: string; invoiceNo: string; customerId: string | null; customerName: string;
  customerAddress?: string;
  subtotal: number; discount: number; tax: number; total: number;
  paidAmount?: number;
  status?: 'active' | 'returned' | 'cancelled';
  paymentMode: 'cash' | 'upi' | 'card' | 'credit'; createdAt: string; synced: number;
};
