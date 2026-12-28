import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { Linking, Platform, Share } from 'react-native';
import type { CartLine, Sale } from '../types';

export const SHOP_STORAGE_KEY = 'dukaanease.shopProfile';

export type InvoiceShop = {
  name: string; address: string; phone?: string; gstin?: string;
  bankName?: string; upiId?: string; accountNo?: string; ifsc?: string; pan?: string;
  ownerName?: string; ownerPhone?: string; owner2Name?: string; owner2Phone?: string;
  defaultTaxPercent?: number; invoicePrefix?: string; invoiceStartNumber?: number; termsText?: string; gstEnabled?: boolean;
  businessType?: string; logoUri?: string;
  subscriptionPlan?: string; subscriptionValidTill?: string;
};

export const DEFAULT_INVOICE_TERMS = [
  '1. Goods once sold will not be taken back or exchanged.',
  '2. Please check goods and bill before leaving the counter.',
  '3. Perishable items (dairy, fruits, vegetables) are not returnable.',
  '4. Prices are inclusive of all charges. E&OE (Errors and Omissions Excepted).',
  '5. This is a computer-generated invoice. Subject to local jurisdiction.',
].join('\n');

// These are intentionally editable placeholders. Shop profile settings will populate them later.
export const DEFAULT_SHOP: InvoiceShop = {
  name: 'YOUR SHOP NAME', address: 'Your shop address, City, PIN',
  phone: '', gstin: '', bankName: '', upiId: '', accountNo: '', ifsc: '', pan: '',
  defaultTaxPercent: 0, invoicePrefix: 'INV-', termsText: DEFAULT_INVOICE_TERMS,
};

/** Load the saved shop profile merged with defaults. */
export async function loadShopProfile(): Promise<InvoiceShop> {
  try {
    const raw = await AsyncStorage.getItem(SHOP_STORAGE_KEY);
    if (raw) return { ...DEFAULT_SHOP, ...JSON.parse(raw) };
  } catch { /* Fall back to default shop profile. */ }
  return DEFAULT_SHOP;
}

const money = (n: number) => `₹${n.toFixed(2)}`;
const plainMoney = (n: number) => n.toFixed(2);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string, string>)[c]);

/** Format integer or fractional quantities (e.g. 0.5, 1.25, 2) without floating-point noise. */
export function formatQuantity(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function amountInWords(value: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const under1000 = (n: number): string => {
    let out = '';
    if (n >= 100) out += `${ones[Math.floor(n / 100)]} Hundred `;
    n %= 100;
    if (n >= 20) out += `${tens[Math.floor(n / 10)]} ${ones[n % 10]} `;
    else if (n > 0) out += `${ones[n]} `;
    return out.trim();
  };
  let n = Math.max(0, Math.round(value));
  if (n === 0) return 'Rupees Zero Only';
  const parts: string[] = [];
  const units: [number, string][] = [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']];
  for (const [size, label] of units) { if (n >= size) { parts.push(`${under1000(Math.floor(n / size))} ${label}`); n %= size; } }
  if (n) parts.push(under1000(n));
  return `Rupees ${parts.join(' ')} Only`;
}

function formatInvoiceDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function formatPaymentLabel(mode: Sale['paymentMode']): string {
  if (mode === 'upi') return 'UPI';
  return mode.charAt(0).toUpperCase() + mode.slice(1);
}

function toTitleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Normalize a customer phone number into international digits for WhatsApp links. */
export function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

/** Format a human-readable invoice summary for WhatsApp or plain-text sharing. */
export function buildInvoiceText(sale: Sale, lines: CartLine[], shop: InvoiceShop = DEFAULT_SHOP): string {
  const shopName = shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name : 'VyapaarFlow Store';
  const date = formatInvoiceDate(sale.createdAt);
  const itemLines = lines.map(
    (l, idx) =>
      `${idx + 1}. ${l.product.name} (${formatQuantity(l.quantity)} ${l.product.unit || 'pcs'} x ${money(l.product.sellingPrice)}) = ${money(l.product.sellingPrice * l.quantity)}`
  );
  const parts = [
    `*${shopName}*`,
    shop.address && shop.address !== DEFAULT_SHOP.address ? shop.address : '',
    shop.ownerName || shop.ownerPhone ? [shop.ownerName, shop.ownerPhone].filter(Boolean).join(' · ') : '',
    shop.owner2Name || shop.owner2Phone ? [shop.owner2Name, shop.owner2Phone].filter(Boolean).join(' · ') : '',
    shop.phone ? `Phone: ${shop.phone}` : '',
    shop.gstin ? `GSTIN: ${shop.gstin}` : '',
    '',
    `Invoice: *${sale.invoiceNo}*`,
    `Date: ${date}`,
    `Customer: ${sale.customerName}`,
    sale.customerAddress ? `Address: ${sale.customerAddress}` : '',
    `Payment: ${formatPaymentLabel(sale.paymentMode)}`,
    '',
    '*Items:*',
    ...itemLines,
    '',
    `Subtotal: ${money(sale.subtotal)}`,
    sale.discount > 0 ? `Discount: -${money(sale.discount)}` : '',
    sale.tax > 0 ? `Tax / GST: ${money(sale.tax)}` : '',
    `*Grand Total: ${money(Math.round(sale.total))}*`,
    shop.upiId ? `UPI ID: ${shop.upiId}` : '',
    '',
    `Thank you for shopping at ${shopName}!`,
  ];
  return parts.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n').trim();
}

/** Render the printable HTML invoice sheet matching the reference retail invoice layout. */
export function buildInvoiceHtml(
  sale: Sale,
  lines: CartLine[],
  shop: InvoiceShop = DEFAULT_SHOP,
  customerPhone = '',
  customerAddress = ''
): string {
  const date = formatInvoiceDate(sale.createdAt);
  const paymentLabel = formatPaymentLabel(sale.paymentMode);
  const resolvedShopName = shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name : 'VyapaarFlow Store';
  const shopSignatureName = toTitleCase(resolvedShopName);
  const resolvedAddress = customerAddress.trim() || sale.customerAddress?.trim() || '—';

  const rows = lines
    .map(
      (line, i) =>
        `<tr>
          <td class="center">${i + 1}</td>
          <td>${esc(line.product.name)}</td>
          <td class="right">${esc(formatQuantity(line.quantity))} ${esc(line.product.unit || '')}</td>
          <td class="right">${plainMoney(line.product.sellingPrice)}</td>
          <td class="right">${plainMoney(line.product.sellingPrice * line.quantity)}</td>
        </tr>`
    )
    .join('');

  const rawRoundOff = Math.round(sale.total) - sale.total;
  const roundOff = Math.abs(rawRoundOff) < 0.005 ? 0 : rawRoundOff;
  const grandTotal = Math.round(sale.total);
  const totalQtyLabel = lines.length === 1 ? formatQuantity(lines[0].quantity) : String(lines.length);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11px; background: #fff; }
  .sheet { border: 1.5px solid #222; width: 100%; min-height: 277mm; display: flex; flex-direction: column; }
  .shop { position: relative; text-align: center; padding: 14px 14px 14px; border-bottom: 1.5px solid #222; }
  .corner-row { display: table; width: 100%; table-layout: fixed; margin-bottom: 6px; font-size: 10.5px; line-height: 1.35; color: #111; }
  .corner-left { display: table-cell; width: 50%; text-align: left; vertical-align: top; }
  .corner-right { display: table-cell; width: 50%; text-align: right; vertical-align: top; }
  .shop h1 { font-size: 21px; font-weight: 800; margin: 0 0 6px; letter-spacing: 0.4px; text-transform: uppercase; }
  .shop p { margin: 2px 0; font-size: 11px; color: #222; }
  .title-gap { height: 7px; border-bottom: 1.5px solid #222; }
  .invoice-title { text-align: center; background: #e6e6e6; border-bottom: 1.5px solid #222; padding: 6px 8px; font-weight: 700; letter-spacing: 4px; font-size: 13px; }
  .meta { display: table; width: 100%; table-layout: fixed; border-bottom: 1.5px solid #222; }
  .meta-col { display: table-cell; vertical-align: top; padding: 9px 12px; line-height: 1.85; font-size: 11.5px; }
  .meta-left { width: 62%; border-right: 1.5px solid #222; }
  .meta-right { width: 38%; }
  .items { width: 100%; border-collapse: collapse; table-layout: fixed; flex: 1; }
  .items th { background: #e6e6e6; border-bottom: 1.5px solid #222; border-right: 1.5px solid #222; padding: 7px 8px; text-align: center; font-weight: 700; font-size: 11px; }
  .items th:last-child { border-right: 0; }
  .items td { border-right: 1.5px solid #222; padding: 6px 8px; vertical-align: top; font-size: 11px; }
  .items td:last-child { border-right: 0; }
  .items tr.spacer td { height: 100%; min-height: 180px; }
  .center { text-align: center; }
  .right { text-align: right; }
  .summary { display: table; width: 100%; table-layout: fixed; border-top: 1.5px solid #222; }
  .words { display: table-cell; width: 62%; vertical-align: top; padding: 10px 12px; border-right: 1.5px solid #222; }
  .words-block { min-height: 62px; line-height: 1.6; }
  .words-foot { line-height: 1.6; margin-top: 10px; }
  .totals { display: table-cell; width: 38%; vertical-align: top; }
  .totals-table { width: 100%; border-collapse: collapse; }
  .totals-table td { padding: 6px 9px; border-bottom: 1px solid #222; font-size: 11px; }
  .totals-table tr:last-child td { border-bottom: 0; font-weight: 700; font-size: 12px; }
  .totals-table td.val { text-align: right; }
  .bank-title { text-align: center; background: #e6e6e6; padding: 6px 8px; font-weight: 700; font-size: 12px; border-top: 1.5px solid #222; border-bottom: 1.5px solid #222; }
  .bank { display: table; width: 100%; table-layout: fixed; }
  .bank-left { display: table-cell; width: 62%; vertical-align: top; border-right: 1.5px solid #222; }
  .bank-table { width: 100%; border-collapse: collapse; }
  .bank-table td { padding: 5px 9px; border-bottom: 1px solid #222; font-size: 10.5px; }
  .bank-table tr:last-child td { border-bottom: 0; }
  .bank-table td.lbl { width: 35%; border-right: 1px solid #222; }
  .sign { display: table-cell; width: 38%; vertical-align: middle; text-align: center; padding: 18px 10px; }
  .sign-title { font-weight: 700; font-size: 11.5px; margin-bottom: 6px; }
  .sign-for { font-size: 10px; color: #222; }
  .terms { padding: 9px 11px; border-top: 1.5px solid #222; line-height: 1.55; font-size: 10px; }
  .terms b { font-size: 11px; display: inline-block; margin-bottom: 3px; }
  .thanks { text-align: center; font-weight: 700; font-size: 11.5px; padding: 8px; border-top: 1.5px solid #222; }
</style>
</head>
<body>
  <div class="sheet">
    <header class="shop">
      ${
        shop.ownerName || shop.ownerPhone || shop.owner2Name || shop.owner2Phone
          ? `<div class="corner-row">
              <div class="corner-left">
                ${shop.ownerName ? `<b>${esc(shop.ownerName)}</b><br/>` : ''}
                ${shop.ownerPhone ? `${esc(shop.ownerPhone)}` : ''}
              </div>
              <div class="corner-right">
                ${
                  shop.owner2Name || shop.owner2Phone
                    ? `${shop.owner2Name ? `<b>${esc(shop.owner2Name)}</b><br/>` : ''}${shop.owner2Phone ? `${esc(shop.owner2Phone)}` : ''}`
                    : ''
                }
              </div>
            </div>`
          : ''
      }
      ${shop.logoUri ? `<img src="${esc(shop.logoUri)}" style="max-height:46px;max-width:140px;object-fit:contain;margin-bottom:6px;" /><br/>` : ''}
      <h1>${esc(resolvedShopName)}</h1>
      <p>${esc(shop.address)}</p>
      ${shop.phone ? `<p>Phone: ${esc(shop.phone)}</p>` : ''}
      ${shop.gstin ? `<p>GSTIN: ${esc(shop.gstin)}</p>` : ''}
    </header>
    <div class="title-gap"></div>
    <div class="invoice-title">I N V O I C E</div>

    <section class="meta">
      <div class="meta-col meta-left">
        <b>Client Name :- ${esc(sale.customerName)}</b><br/>
        Address :- ${esc(resolvedAddress)}<br/><br/>
        Phone :- ${esc(customerPhone || '—')}
      </div>
      <div class="meta-col meta-right">
        <b>Invoice No :- ${esc(sale.invoiceNo)}</b><br/>
        Invoice Date :- ${esc(date)}<br/>
        Payment Mode :- ${esc(paymentLabel)}
      </div>
    </section>

    <table class="items">
      <thead>
        <tr>
          <th style="width:8%">Sr No</th>
          <th style="width:48%">Description of Goods</th>
          <th style="width:14%">Qty</th>
          <th style="width:14%">Rate</th>
          <th style="width:16%">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr class="spacer"><td></td><td></td><td></td><td></td><td></td></tr>
      </tbody>
    </table>

    <section class="summary">
      <div class="words">
        <div class="words-block">
          <b>Amount in Words:</b><br/>
          ${esc(amountInWords(grandTotal))}
        </div>
        <div class="words-foot">
          <b>Total Items: ${esc(lines.length > 1 ? String(lines.length) : totalQtyLabel)}</b><br/>
          Paid by ${esc(paymentLabel)}
        </div>
      </div>
      <div class="totals">
        <table class="totals-table">
          <tr><td>Subtotal</td><td class="val">${plainMoney(sale.subtotal)}</td></tr>
          <tr><td>Discount</td><td class="val">${plainMoney(sale.discount)}</td></tr>
          ${sale.tax > 0 ? `<tr><td>Tax / GST</td><td class="val">${plainMoney(sale.tax)}</td></tr>` : ''}
          <tr><td>Round Off</td><td class="val">${plainMoney(roundOff)}</td></tr>
          <tr><td>Grand Total</td><td class="val">${plainMoney(grandTotal)}</td></tr>
        </table>
      </div>
    </section>

    <div class="bank-title">Bank Details</div>
    <section class="bank">
      <div class="bank-left">
        <table class="bank-table">
          <tr><td class="lbl">Bank Name</td><td>${esc(shop.bankName || '')}</td></tr>
          <tr><td class="lbl">UPI ID</td><td>${esc(shop.upiId || '')}</td></tr>
          <tr><td class="lbl">Bank Account No</td><td>${esc(shop.accountNo || '')}</td></tr>
          <tr><td class="lbl">Bank IFSC Code</td><td>${esc(shop.ifsc || '')}</td></tr>
          <tr><td class="lbl">PAN Number</td><td>${esc(shop.pan || '')}</td></tr>
        </table>
      </div>
      <div class="sign">
        <div class="sign-title">Auth. Signatory</div>
        <div class="sign-for">For ${esc(shopSignatureName)}</div>
      </div>
    </section>

    <section class="terms">
      <b>Terms &amp; Conditions</b><br/>
      ${(shop.termsText?.trim() || DEFAULT_INVOICE_TERMS)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => esc(line))
        .join('<br/>\n      ')}
    </section>

    <footer class="thanks">Thank you for shopping at ${esc(shopSignatureName)}!</footer>
  </div>
</body>
</html>`;
}

async function prepareInvoicePdfFile(
  html: string,
  invoiceNo: string
): Promise<{ uri: string; file?: import('expo-file-system').File }> {
  const Print = require('expo-print') as typeof import('expo-print');
  const printed = await Print.printToFileAsync({ html, width: 595, height: 842, base64: true });

  if (Platform.OS === 'web') {
    return { uri: printed.uri };
  }

  try {
    const fs = require('expo-file-system') as typeof import('expo-file-system');
    const safeName = `Invoice-${invoiceNo.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
    const dest = new fs.File(fs.Paths.cache, safeName);

    if (printed.base64) {
      dest.create({ overwrite: true, intermediates: true });
      await dest.write(printed.base64, { encoding: 'base64' });
    } else {
      const source = new fs.File(printed.uri);
      await source.copy(dest, { overwrite: true });
    }

    if (dest.exists && dest.size > 0) {
      return { uri: dest.uri, file: dest };
    }
  } catch {
    // Fall back to the original URI returned by expo-print if cache relocation fails.
  }

  return { uri: printed.uri };
}

async function sharePdfFile(uri: string, invoiceNo: string): Promise<void> {
  if (Platform.OS === 'web' || requireOptionalNativeModule('ExpoSharing')) {
    const Sharing = require('expo-sharing') as typeof import('expo-sharing');
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: `Invoice ${invoiceNo}`,
        UTI: 'com.adobe.pdf',
      });
      return;
    }
  }
  if (Platform.OS === 'web' || requireOptionalNativeModule('ExpoPrint')) {
    const Print = require('expo-print') as typeof import('expo-print');
    await Print.printAsync({ uri });
  }
}

/** Generate an invoice PDF file named after the invoice number and open it directly in a PDF viewer (falling back to Share). */
export async function openInvoicePdf(
  sale: Sale,
  lines: CartLine[],
  shop: InvoiceShop = DEFAULT_SHOP,
  customerPhone = '',
  customerAddress = ''
): Promise<string | null> {
  const html = buildInvoiceHtml(sale, lines, shop, customerPhone, customerAddress);
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoPrint')) {
    await Share.share({ title: `Invoice ${sale.invoiceNo}`, message: buildInvoiceText(sale, lines, shop) });
    return null;
  }

  const { uri, file } = await prepareInvoicePdfFile(html, sale.invoiceNo);
  if (file) {
    try {
      const canPreview = await file.canPreview({ mimeType: 'application/pdf' });
      if (canPreview) {
        await file.preview({ mimeType: 'application/pdf', title: `Invoice ${sale.invoiceNo}` });
        return uri;
      }
    } catch {
      // Fall back to the system share sheet if direct preview fails on this device.
    }
  }

  await sharePdfFile(uri, sale.invoiceNo);
  return uri;
}

/** Generate an invoice PDF file named after the invoice number and open the system share sheet. */
export async function createInvoicePdf(
  sale: Sale,
  lines: CartLine[],
  shop: InvoiceShop = DEFAULT_SHOP,
  customerPhone = '',
  customerAddress = ''
): Promise<string | null> {
  const html = buildInvoiceHtml(sale, lines, shop, customerPhone, customerAddress);
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoPrint')) {
    await Share.share({ title: `Invoice ${sale.invoiceNo}`, message: buildInvoiceText(sale, lines, shop) });
    return null;
  }
  const { uri } = await prepareInvoicePdfFile(html, sale.invoiceNo);
  await sharePdfFile(uri, sale.invoiceNo);
  return uri;
}

/** Open the native print / Save-as-PDF preview dialog directly. */
export async function printInvoicePdf(
  sale: Sale,
  lines: CartLine[],
  shop: InvoiceShop = DEFAULT_SHOP,
  customerPhone = '',
  customerAddress = ''
): Promise<void> {
  const html = buildInvoiceHtml(sale, lines, shop, customerPhone, customerAddress);
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoPrint')) {
    throw new Error('Native printing is not available in this Expo Go runtime.');
  }
  const Print = require('expo-print') as typeof import('expo-print');
  await Print.printAsync({ html });
}

/** Open WhatsApp directly to the customer's number (or contact picker) with a formatted invoice summary. */
export async function shareInvoiceOnWhatsApp(
  sale: Sale,
  lines: CartLine[],
  shop: InvoiceShop = DEFAULT_SHOP,
  customerPhone = ''
): Promise<void> {
  const digits = normalizeWhatsAppPhone(customerPhone);
  const message = encodeURIComponent(buildInvoiceText(sale, lines, shop));
  const deepLink = digits
    ? `whatsapp://send?phone=${digits}&text=${message}`
    : `whatsapp://send?text=${message}`;
  const webLink = digits
    ? `https://wa.me/${digits}?text=${message}`
    : `https://wa.me/?text=${message}`;

  const canOpenNative = await Linking.canOpenURL(deepLink).catch(() => false);
  if (canOpenNative) {
    await Linking.openURL(deepLink);
    return;
  }
  const canOpenWeb = await Linking.canOpenURL(webLink).catch(() => false);
  if (canOpenWeb) {
    await Linking.openURL(webLink);
    return;
  }
  throw new Error('WhatsApp is not installed on this device.');
}

export type ReportPdfPayload = {
  periodLabel: string;
  totalSales: number;
  billCount: number;
  averageBill: number;
  creditDueTotal: number;
  estimatedProfit: number;
  hasCostData: boolean;
  inventoryValue: number;
  lowStockCount: number;
  byPayment: { paymentMode: string; total: number; count: number }[];
  topProducts: { name: string; qty: number; revenue: number }[];
};

/** Render a full-page formatted business report HTML document for PDF export. */
export function buildReportHtml(report: ReportPdfPayload, shop: InvoiceShop = DEFAULT_SHOP): string {
  const shopName = shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name : 'VyapaarFlow Store';
  const generatedOn = formatInvoiceDate(new Date().toISOString());

  const paymentRows = report.byPayment.length
    ? report.byPayment
        .map(
          (row) => `
          <tr>
            <td>${esc(row.paymentMode.toUpperCase())}</td>
            <td class="right">${row.count}</td>
            <td class="right">${money(row.total)}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="3" class="center">No bills recorded in this period</td></tr>';

  const productRows = report.topProducts.length
    ? report.topProducts
        .map(
          (p, i) => `
          <tr>
            <td class="center">${i + 1}</td>
            <td>${esc(p.name)}</td>
            <td class="right">${esc(formatQuantity(p.qty))}</td>
            <td class="right">${money(p.revenue)}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="4" class="center">No product sales in this period</td></tr>';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1a241c; margin: 0; font-size: 11px; background: #fff; }
  .sheet { border: 1.5px solid #233b29; padding: 16px; min-height: 272mm; display: flex; flex-direction: column; }
  .header { border-bottom: 2px solid #233b29; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; }
  .header h1 { margin: 0 0 4px; font-size: 20px; color: #233b29; text-transform: uppercase; }
  .header p { margin: 2px 0; color: #4a554c; font-size: 11px; }
  .badge { background: #e8efe6; color: #233b29; padding: 6px 10px; border-radius: 6px; font-weight: 700; font-size: 11px; }
  .grid { display: table; width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 8px; margin: 0 -8px 14px; }
  .kpi { display: table-cell; border: 1px solid #d5ddd6; border-radius: 8px; padding: 10px; background: #f8faf8; }
  .kpi-lbl { font-size: 10px; color: #5b665d; font-weight: 700; text-transform: uppercase; }
  .kpi-val { font-size: 16px; font-weight: 800; color: #1a241c; margin-top: 4px; }
  h2 { font-size: 13px; color: #233b29; border-bottom: 1px solid #d5ddd6; padding-bottom: 4px; margin: 14px 0 8px; text-transform: uppercase; letter-spacing: 0.4px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th { background: #e8efe6; color: #233b29; text-align: left; padding: 7px 8px; border: 1px solid #cbd5cc; font-size: 11px; }
  td { padding: 6px 8px; border: 1px solid #dce3dd; font-size: 11px; }
  .right { text-align: right; }
  .center { text-align: center; }
  .footer { margin-top: auto; padding-top: 10px; border-top: 1px solid #d5ddd6; text-align: center; font-size: 10px; color: #5b665d; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1>${esc(shopName)}</h1>
        <p>${esc(shop.address)}</p>
        ${shop.pan ? `<p>PAN: ${esc(shop.pan)}${shop.gstin ? ` · GSTIN: ${esc(shop.gstin)}` : ''}</p>` : ''}
      </div>
      <div class="badge">BUSINESS REPORT · ${esc(report.periodLabel.toUpperCase())}<br/>Generated: ${esc(generatedOn)}</div>
    </div>

    <div class="grid">
      <div class="kpi"><div class="kpi-lbl">Total Sales</div><div class="kpi-val">${money(report.totalSales)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Bills</div><div class="kpi-val">${report.billCount}</div></div>
      <div class="kpi"><div class="kpi-lbl">Avg Bill</div><div class="kpi-val">${money(report.averageBill)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Udhar Due</div><div class="kpi-val">${money(report.creditDueTotal)}</div></div>
    </div>

    <div class="grid">
      <div class="kpi"><div class="kpi-lbl">Est. Profit</div><div class="kpi-val">${report.hasCostData ? money(report.estimatedProfit) : '—'}</div></div>
      <div class="kpi"><div class="kpi-lbl">Inventory Value</div><div class="kpi-val">${money(report.inventoryValue)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Low Stock Items</div><div class="kpi-val">${report.lowStockCount}</div></div>
      <div class="kpi"><div class="kpi-lbl">Report Period</div><div class="kpi-val">${esc(report.periodLabel)}</div></div>
    </div>

    <h2>Payment Mode Breakdown</h2>
    <table>
      <thead><tr><th>Payment Mode</th><th class="right">Bills</th><th class="right">Total Amount</th></tr></thead>
      <tbody>${paymentRows}</tbody>
    </table>

    <h2>Top Selling Products</h2>
    <table>
      <thead><tr><th class="center" style="width:44px">#</th><th>Product Name</th><th class="right">Qty Sold</th><th class="right">Revenue</th></tr></thead>
      <tbody>${productRows}</tbody>
    </table>

    <div class="footer">Generated by VyapaarFlow · Offline-First Indian Retail Billing &amp; Inventory</div>
  </div>
</body>
</html>`;
}

/** Generate and share/print the formatted business report PDF. */
export async function shareReportPdf(report: ReportPdfPayload, shop: InvoiceShop = DEFAULT_SHOP): Promise<void> {
  const html = buildReportHtml(report, shop);
  const safeName = `VyapaarFlow-Report-${report.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  if (Platform.OS === 'web') {
    const Print = await import('expo-print');
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await prepareInvoicePdfFile(html, safeName);
  const Sharing = await import('expo-sharing');
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Share ${report.periodLabel} Report PDF` });
    return;
  }
  const Print = await import('expo-print');
  await Print.printAsync({ html });
}

/** Open WhatsApp with a polite Udhar/credit payment reminder for a customer. */
export async function shareUdharReminderOnWhatsApp(
  customerName: string,
  customerPhone: string,
  dueAmount: number,
  shop: InvoiceShop = DEFAULT_SHOP
): Promise<void> {
  const shopName = shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name : 'VyapaarFlow Store';
  const digits = normalizeWhatsAppPhone(customerPhone);
  const text = [
    `Namaskar ${customerName},`,
    `This is a gentle reminder from *${shopName}* regarding your pending Udhar balance of *₹${dueAmount.toFixed(2)}*.`,
    shop.upiId ? `You can pay via UPI: *${shop.upiId}*` : '',
    `Thank you!`,
  ]
    .filter(Boolean)
    .join('\n');
  const message = encodeURIComponent(text);
  const deepLink = digits
    ? `whatsapp://send?phone=${digits}&text=${message}`
    : `whatsapp://send?text=${message}`;
  const webLink = digits
    ? `https://wa.me/${digits}?text=${message}`
    : `https://wa.me/?text=${message}`;
  const canOpenNative = await Linking.canOpenURL(deepLink).catch(() => false);
  if (canOpenNative) {
    await Linking.openURL(deepLink);
    return;
  }
  const canOpenWeb = await Linking.canOpenURL(webLink).catch(() => false);
  if (canOpenWeb) {
    await Linking.openURL(webLink);
    return;
  }
  throw new Error('WhatsApp is not installed on this device.');
}

export type StockReportItem = {
  name: string;
  sku: string;
  unit: string;
  stock: number;
  lowStockAt: number;
  purchasePrice: number;
  sellingPrice: number;
};

/** Render a full-page A4 Stock / Inventory report HTML for PDF export. */
export function buildStockReportHtml(items: StockReportItem[], shop: InvoiceShop = DEFAULT_SHOP): string {
  const shopName = shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name : 'VyapaarFlow Store';
  const generatedOn = formatInvoiceDate(new Date().toISOString());
  const lowCount = items.filter((p) => p.stock <= p.lowStockAt).length;
  const totalValue = items.reduce((sum, p) => sum + Math.max(0, p.stock) * p.sellingPrice, 0);

  const rows = items.length
    ? items
        .map(
          (p, i) => `
          <tr${p.stock <= p.lowStockAt ? ' style="background:#fff4ec;"' : ''}>
            <td class="center">${i + 1}</td>
            <td>${esc(p.name)}${p.stock <= p.lowStockAt ? ' <b>(LOW)</b>' : ''}</td>
            <td>${esc(p.sku.startsWith('AUTO-') ? '—' : p.sku)}</td>
            <td class="right">${esc(formatQuantity(p.stock))} ${esc(p.unit)}</td>
            <td class="right">${money(p.purchasePrice)}</td>
            <td class="right">${money(p.sellingPrice)}</td>
            <td class="right">${money(Math.max(0, p.stock) * p.sellingPrice)}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="7" class="center">No products in inventory</td></tr>';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1a241c; margin: 0; font-size: 11px; background: #fff; }
  .sheet { border: 1.5px solid #233b29; padding: 16px; min-height: 272mm; display: flex; flex-direction: column; }
  .header { border-bottom: 2px solid #233b29; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
  .header h1 { margin: 0 0 4px; font-size: 20px; color: #233b29; text-transform: uppercase; }
  .header p { margin: 2px 0; color: #4a554c; font-size: 11px; }
  .badge { background: #e8efe6; color: #233b29; padding: 6px 10px; border-radius: 6px; font-weight: 700; font-size: 11px; }
  .grid { display: table; width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 8px; margin: 0 -8px 12px; }
  .kpi { display: table-cell; border: 1px solid #d5ddd6; border-radius: 8px; padding: 10px; background: #f8faf8; }
  .kpi-lbl { font-size: 10px; color: #5b665d; font-weight: 700; text-transform: uppercase; }
  .kpi-val { font-size: 16px; font-weight: 800; color: #1a241c; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th { background: #e8efe6; color: #233b29; text-align: left; padding: 6px 7px; border: 1px solid #cbd5cc; font-size: 10.5px; }
  td { padding: 5px 7px; border: 1px solid #dce3dd; font-size: 10.5px; }
  .right { text-align: right; }
  .center { text-align: center; }
  .footer { margin-top: auto; padding-top: 10px; border-top: 1px solid #d5ddd6; text-align: center; font-size: 10px; color: #5b665d; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1>${esc(shopName)}</h1>
        <p>${esc(shop.address)}</p>
        ${shop.ownerName || shop.ownerPhone ? `<p>Owner: ${esc([shop.ownerName, shop.ownerPhone].filter(Boolean).join(' · '))}</p>` : ''}
      </div>
      <div class="badge">STOCK REPORT<br/>Date: ${esc(generatedOn)}</div>
    </div>
    <div class="grid">
      <div class="kpi"><div class="kpi-lbl">Total Products</div><div class="kpi-val">${items.length}</div></div>
      <div class="kpi"><div class="kpi-lbl">Low Stock Items</div><div class="kpi-val">${lowCount}</div></div>
      <div class="kpi"><div class="kpi-lbl">Total Stock Value</div><div class="kpi-val">${money(totalValue)}</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th class="center" style="width:32px">#</th>
          <th>Product Name</th>
          <th>SKU</th>
          <th class="right">Stock Qty</th>
          <th class="right">Cost</th>
          <th class="right">Rate</th>
          <th class="right">Value</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="footer">Generated by VyapaarFlow · Offline-First Indian Retail Billing &amp; Inventory</div>
  </div>
</body>
</html>`;
}

/** Generate and share/print the formatted Stock Report PDF. */
export async function shareStockReportPdf(items: StockReportItem[], shop: InvoiceShop = DEFAULT_SHOP): Promise<void> {
  const html = buildStockReportHtml(items, shop);
  const safeName = `VyapaarFlow-Stock-Report-${new Date().toISOString().slice(0, 10)}`;
  if (Platform.OS === 'web') {
    const Print = await import('expo-print');
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await prepareInvoicePdfFile(html, safeName);
  const Sharing = await import('expo-sharing');
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Share Stock Report PDF' });
    return;
  }
  const Print = await import('expo-print');
  await Print.printAsync({ html });
}
