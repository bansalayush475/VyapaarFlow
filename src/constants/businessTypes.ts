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
  termsText: string;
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
    termsText: '1. Goods once sold will not be taken back or exchanged.\n2. Please check goods and bill before leaving the counter.\n3. Perishable items (dairy, fruits, vegetables) are not returnable.\n4. Prices are inclusive of all charges. E&OE.\n5. Subject to local jurisdiction.',
  },
  {
    id: 'clothing',
    label: 'Clothing and footwear',
    units: ['pcs', 'pair', 'set', 'box'],
    defaultUnit: 'pcs',
    skuLabel: 'Style / Size Code (optional)',
    skuPlaceholder: 'e.g. M-BLUE-42',
    billingNote: 'Track sizes, pairs, and seasonal stock',
    termsText: '1. Exchange within 7 days with original tag and bill only.\n2. Altered, washed, or used items cannot be exchanged.\n3. No cash refund; exchange or credit note only.\n4. E&OE. Subject to local jurisdiction.',
  },
  {
    id: 'electronics',
    label: 'Electronics',
    units: ['pcs', 'unit', 'set', 'box'],
    defaultUnit: 'pcs',
    skuLabel: 'Model / Serial / IMEI (optional)',
    skuPlaceholder: 'e.g. SN-98421',
    billingNote: 'Include model/serial numbers on invoices',
    termsText: '1. Warranty as per manufacturer terms; physical/liquid damage not covered.\n2. Original invoice is mandatory for warranty claims.\n3. Goods once sold will not be taken back.\n4. E&OE. Subject to local jurisdiction.',
  },
  {
    id: 'wholesale',
    label: 'Wholesale',
    units: ['box', 'dozen', 'kg', 'ton', 'bag', 'pcs'],
    defaultUnit: 'box',
    skuLabel: 'Item / HSN Code (optional)',
    skuPlaceholder: 'e.g. HSN-1006',
    billingNote: 'Bulk quantity & GST-ready wholesale invoicing',
    termsText: '1. Goods once dispatched will not be taken back.\n2. Payment due as per agreed credit terms.\n3. Any shortage/damage must be reported within 24 hours.\n4. E&OE. Subject to local jurisdiction.',
  },
  {
    id: 'hardware',
    label: 'Hardware',
    units: ['pcs', 'kg', 'ft', 'm', 'box', 'ltr'],
    defaultUnit: 'pcs',
    skuLabel: 'Part / Size Code (optional)',
    skuPlaceholder: 'e.g. 2-INCH-SS',
    billingNote: 'Supports lengths, weights, and hardware parts',
    termsText: '1. Cut-to-length or custom items cannot be returned.\n2. Exchange within 7 days in unused condition with bill.\n3. E&OE. Subject to local jurisdiction.',
  },
  {
    id: 'services',
    label: 'Services',
    units: ['job', 'hr', 'visit', 'month', 'pcs'],
    defaultUnit: 'job',
    skuLabel: 'Service Code (optional)',
    skuPlaceholder: 'e.g. SRV-REPAIR',
    billingNote: 'Bill by job, hour, or service visit',
    termsText: '1. Service charges are payable upon completion.\n2. Parts replaced carry manufacturer warranty only.\n3. E&OE. Subject to local jurisdiction.',
  },
  {
    id: 'restaurant',
    label: 'Restaurant and café',
    units: ['plate', 'cup', 'pcs', 'pkt', 'ltr'],
    defaultUnit: 'plate',
    skuLabel: 'Menu Code (optional)',
    skuPlaceholder: 'e.g. MENU-01',
    billingNote: 'Fast counter billing by plate, cup, or parcel',
    termsText: '1. Food & beverages once served/packed cannot be returned.\n2. Please check parcel items before leaving.\n3. Thank you for dining with us!',
  },
  {
    id: 'other',
    label: 'Other',
    units: ['pcs', 'kg', 'g', 'ltr', 'box', 'pkt'],
    defaultUnit: 'pcs',
    skuLabel: 'SKU / Code (optional)',
    skuPlaceholder: 'Optional item code',
    billingNote: 'Flexible billing for any business',
    termsText: '1. Goods once sold will not be taken back or exchanged.\n2. Please check goods and bill before leaving the counter.\n3. E&OE. Subject to local jurisdiction.',
  },
];

export function getBusinessTypeConfig(id?: string): BusinessTypeConfig {
  return BUSINESS_TYPES.find((b) => b.id === id) ?? BUSINESS_TYPES[0];
}
