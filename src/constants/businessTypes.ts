export type BusinessTypeId =
  | 'retail'
  | 'clothing'
  | 'electronics'
  | 'wholesale'
  | 'hardware'
  | 'services'
  | 'restaurant'
  | 'other';

export type BusinessTypeConfig = {
  id: BusinessTypeId;
  label: string;
  units: string[];
  defaultUnit: string;
  skuLabel: string;
  skuPlaceholder: string;
  billingNote: string;
};

export const BUSINESS_TYPES: BusinessTypeConfig[] = [
  {
    id: 'retail',
    label: 'Retail and general store',
    units: ['pcs', 'kg', 'g', 'ltr', 'ml', 'pkt', 'box'],
    defaultUnit: 'pcs',
    skuLabel: 'Barcode / SKU (optional)',
    skuPlaceholder: 'Scan or enter barcode',
    billingNote: 'Supports fractional weights (0.25, 0.5 kg) & quick MRP billing',
  },
  {
    id: 'clothing',
    label: 'Clothing and footwear',
    units: ['pcs', 'pair', 'set', 'box'],
    defaultUnit: 'pcs',
    skuLabel: 'Style / Size Code (optional)',
    skuPlaceholder: 'e.g. M-BLUE-42',
    billingNote: 'Track sizes, pairs, and seasonal stock',
  },
  {
    id: 'electronics',
    label: 'Electronics',
    units: ['pcs', 'unit', 'set', 'box'],
    defaultUnit: 'pcs',
    skuLabel: 'Model / Serial / IMEI (optional)',
    skuPlaceholder: 'e.g. SN-98421',
    billingNote: 'Include model/serial numbers on invoices',
  },
  {
    id: 'wholesale',
    label: 'Wholesale',
    units: ['box', 'dozen', 'kg', 'ton', 'bag', 'pcs'],
    defaultUnit: 'box',
    skuLabel: 'Item / HSN Code (optional)',
    skuPlaceholder: 'e.g. HSN-1006',
    billingNote: 'Bulk quantity & GST-ready wholesale invoicing',
  },
  {
    id: 'hardware',
    label: 'Hardware',
    units: ['pcs', 'kg', 'ft', 'm', 'box', 'ltr'],
    defaultUnit: 'pcs',
    skuLabel: 'Part / Size Code (optional)',
    skuPlaceholder: 'e.g. 2-INCH-SS',
    billingNote: 'Supports lengths, weights, and hardware parts',
  },
  {
    id: 'services',
    label: 'Services',
    units: ['job', 'hr', 'visit', 'month', 'pcs'],
    defaultUnit: 'job',
    skuLabel: 'Service Code (optional)',
    skuPlaceholder: 'e.g. SRV-REPAIR',
    billingNote: 'Bill by job, hour, or service visit',
  },
  {
    id: 'restaurant',
    label: 'Restaurant and café',
    units: ['plate', 'cup', 'pcs', 'pkt', 'ltr'],
    defaultUnit: 'plate',
    skuLabel: 'Menu Code (optional)',
    skuPlaceholder: 'e.g. MENU-01',
    billingNote: 'Fast counter billing by plate, cup, or parcel',
  },
  {
    id: 'other',
    label: 'Other',
    units: ['pcs', 'kg', 'g', 'ltr', 'box', 'pkt'],
    defaultUnit: 'pcs',
    skuLabel: 'SKU / Code (optional)',
    skuPlaceholder: 'Optional item code',
    billingNote: 'Flexible billing for any business',
  },
];

export function getBusinessTypeConfig(id?: string): BusinessTypeConfig {
  return BUSINESS_TYPES.find((b) => b.id === id) ?? BUSINESS_TYPES[0];
}
