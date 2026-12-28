import { useCallback, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ScrollView, Modal } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { listProducts, createSale, listCustomers, saveCustomer } from '../src/db/repository';
import type { Product, CartLine, Sale, Customer } from '../src/types';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { theme } from '../src/constants/theme';
import {
  createInvoicePdf,
  DEFAULT_SHOP,
  formatQuantity,
  loadShopProfile,
  openInvoicePdf,
  printInvoicePdf,
  shareInvoiceOnWhatsApp,
  type InvoiceShop,
} from '../src/services/invoice';
import { tryBackgroundSync } from '../src/services/sync';

type CompletedBill = {
  sale: Sale;
  lines: CartLine[];
  phone: string;
};

const FRACTIONAL_UNITS = new Set(['kg', 'kgs', 'g', 'gm', 'grams', 'l', 'ltr', 'litre', 'litres', 'ml', 'quintal', 'ton']);
const roundQty = (val: number) => Math.round(val * 1000) / 1000;
const getStep = (unit: string) => (FRACTIONAL_UNITS.has(unit.trim().toLowerCase()) ? 0.5 : 1);
const getPresets = (unit: string) =>
  FRACTIONAL_UNITS.has(unit.trim().toLowerCase()) ? [0.25, 0.5, 1, 2, 5] : [0.5, 1, 2, 5, 10];

export default function Billing() {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [customer, setCustomer] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [discount, setDiscount] = useState('0');
  const [tax, setTax] = useState('0');
  const [payment, setPayment] = useState<Sale['paymentMode']>('cash');
  const [search, setSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [shop, setShop] = useState<InvoiceShop>(DEFAULT_SHOP);
  const [completed, setCompleted] = useState<CompletedBill | null>(null);
  const [whatsAppInput, setWhatsAppInput] = useState('');
  const [busyAction, setBusyAction] = useState<'open' | 'pdf' | 'print' | 'wa' | null>(null);

  const load = useCallback(async () => {
    const [p, c, loadedShop] = await Promise.all([listProducts(), listCustomers(), loadShopProfile()]);
    setProducts(p);
    setCustomers(c);
    setShop(loadedShop);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const suggestions = useMemo(
    () =>
      customer.trim().length
        ? customers.filter((c) => c.name.toLowerCase().includes(customer.trim().toLowerCase())).slice(0, 5)
        : customers.slice(0, 5),
    [customers, customer]
  );

  const setLineQuantity = (id: string, nextQty: number) => {
    const clean = roundQty(nextQty);
    if (clean <= 0) {
      setCart((old) => old.filter((x) => x.product.id !== id));
      setQtyDrafts((old) => {
        const copy = { ...old };
        delete copy[id];
        return copy;
      });
      setPriceDrafts((old) => {
        const copy = { ...old };
        delete copy[id];
        return copy;
      });
      return;
    }
    setCart((old) =>
      old.map((x) => {
        if (x.product.id !== id) return x;
        const clamped = roundQty(Math.min(x.product.stock, clean));
        setQtyDrafts((d) => ({ ...d, [id]: formatQuantity(clamped) }));
        return { ...x, quantity: clamped };
      })
    );
  };

  const add = (p: Product) =>
    setCart((old) => {
      const found = old.find((x) => x.product.id === p.id);
      const step = getStep(p.unit);
      if (found) {
        const next = roundQty(Math.min(p.stock, found.quantity + step));
        setQtyDrafts((d) => ({ ...d, [p.id]: formatQuantity(next) }));
        return old.map((x) => (x.product.id === p.id ? { ...x, quantity: next } : x));
      }
      const initial = roundQty(Math.min(p.stock, 1));
      setQtyDrafts((d) => ({ ...d, [p.id]: formatQuantity(initial) }));
      setPriceDrafts((d) => ({ ...d, [p.id]: String(p.sellingPrice) }));
      return [...old, { product: p, quantity: initial }];
    });

  const handleQtyTextChange = (line: CartLine, rawText: string) => {
    const normalized = rawText.replace(',', '.');
    if (!/^\d*\.?\d*$/.test(normalized)) return;
    setQtyDrafts((d) => ({ ...d, [line.product.id]: normalized }));
    const parsed = Number(normalized);
    if (normalized !== '' && normalized !== '.' && Number.isFinite(parsed) && parsed > 0) {
      const clamped = roundQty(Math.min(line.product.stock, parsed));
      setCart((old) => old.map((x) => (x.product.id === line.product.id ? { ...x, quantity: clamped } : x)));
    }
  };

  const handleQtyBlur = (line: CartLine) => {
    const raw = qtyDrafts[line.product.id] ?? String(line.quantity);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setLineQuantity(line.product.id, 0);
      return;
    }
    const clamped = roundQty(Math.min(line.product.stock, parsed));
    setLineQuantity(line.product.id, clamped);
  };

  const handlePriceTextChange = (line: CartLine, rawText: string) => {
    const normalized = rawText.replace(',', '.');
    if (!/^\d*\.?\d*$/.test(normalized)) return;
    setPriceDrafts((d) => ({ ...d, [line.product.id]: normalized }));
    const parsed = Number(normalized);
    if (normalized !== '' && normalized !== '.' && Number.isFinite(parsed) && parsed >= 0) {
      setCart((old) =>
        old.map((x) => (x.product.id === line.product.id ? { ...x, product: { ...x.product, sellingPrice: parsed } } : x))
      );
    }
  };

  const subtotal = cart.reduce((n, x) => n + x.product.sellingPrice * x.quantity, 0);
  const safeDiscount = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const total = (subtotal - safeDiscount) * (1 + Math.max(0, Number(tax) || 0) / 100);

  const finish = async () => {
    try {
      const completedLines = [...cart];
      const customerName = customer.trim() || 'Walk-in customer';
      const invoiceCustomerPhone = customerPhone.trim();
      const invoiceCustomerAddress = customerAddress.trim();
      let customerId: string | null = null;
      if (customer.trim()) {
        customerId = selectedCustomer?.id ?? (await saveCustomer(customer.trim(), invoiceCustomerPhone, undefined, invoiceCustomerAddress));
      }
      const sale = await createSale(
        completedLines,
        customerName,
        customerId,
        safeDiscount,
        Math.max(0, Number(tax) || 0),
        payment,
        invoiceCustomerAddress
      );
      const invoiceSale: Sale = {
        ...sale,
        customerId,
        customerName,
        customerAddress: invoiceCustomerAddress,
        paymentMode: payment,
        synced: 0,
      };
      setCart([]);
      setQtyDrafts({});
      setPriceDrafts({});
      setDiscount('0');
      setTax('0');
      setCustomer('');
      setCustomerPhone('');
      setCustomerAddress('');
      setSelectedCustomer(null);
      setShowSuggestions(false);
      await load();
      tryBackgroundSync();

      setWhatsAppInput(invoiceCustomerPhone);
      setCompleted({ sale: invoiceSale, lines: completedLines, phone: invoiceCustomerPhone });
    } catch (e: any) {
      Alert.alert('Unable to complete bill', e.message || 'Please try again.');
    }
  };

  const handleOpenPdf = async () => {
    if (!completed) return;
    setBusyAction('open');
    try {
      await openInvoicePdf(completed.sale, completed.lines, shop, whatsAppInput.trim(), completed.sale.customerAddress || '');
    } catch (e: any) {
      Alert.alert('PDF unavailable', e?.message || 'Could not open invoice PDF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePdf = async () => {
    if (!completed) return;
    setBusyAction('pdf');
    try {
      await createInvoicePdf(completed.sale, completed.lines, shop, whatsAppInput.trim(), completed.sale.customerAddress || '');
    } catch (e: any) {
      Alert.alert('PDF unavailable', e?.message || 'Could not generate invoice PDF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintPdf = async () => {
    if (!completed) return;
    setBusyAction('print');
    try {
      await printInvoicePdf(completed.sale, completed.lines, shop, whatsAppInput.trim(), completed.sale.customerAddress || '');
    } catch (e: any) {
      Alert.alert('Print unavailable', e?.message || 'Could not open print preview.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendWhatsApp = async () => {
    if (!completed) return;
    setBusyAction('wa');
    try {
      await shareInvoiceOnWhatsApp(completed.sale, completed.lines, shop, whatsAppInput.trim());
    } catch (e: any) {
      Alert.alert('WhatsApp unavailable', e?.message || 'Could not open WhatsApp.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.header}>
        <Text style={s.kicker}>POINT OF SALE</Text>
        <Text style={s.title}>Create bill</Text>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, paddingTop: 4, paddingBottom: 28 }}>
        <Text style={s.section}>Customer</Text>
        <TextInput
          style={s.input}
          value={customer}
          onChangeText={(v) => {
            setCustomer(v);
            setSelectedCustomer(null);
            setShowSuggestions(true);
          }}
          onFocus={() => setShowSuggestions(true)}
          placeholder="Search existing customer or enter new name"
          placeholderTextColor={theme.colors.muted}
        />
        {showSuggestions && suggestions.length > 0 && (
          <View style={s.suggestions}>
            {suggestions.map((c) => (
              <TouchableOpacity
                key={c.id}
                style={s.suggestion}
                onPress={() => {
                  setCustomer(c.name);
                  setCustomerPhone(c.phone);
                  setCustomerAddress(c.address || '');
                  setSelectedCustomer(c);
                  setShowSuggestions(false);
                }}
              >
                <Text style={s.productName}>{c.name}</Text>
                <Text style={s.meta}>{c.phone || 'No phone number'}{c.address ? ` · ${c.address}` : ''}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        <TextInput
          style={s.input}
          value={customerPhone}
          onChangeText={setCustomerPhone}
          placeholder="Customer WhatsApp / phone number (optional)"
          placeholderTextColor={theme.colors.muted}
          keyboardType="phone-pad"
        />
        <TextInput
          style={s.input}
          value={customerAddress}
          onChangeText={setCustomerAddress}
          placeholder="Customer address (optional, printed on invoice)"
          placeholderTextColor={theme.colors.muted}
        />

        <Text style={s.section}>Add products</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput
            style={[s.input, { flex: 1 }]}
            value={search}
            onChangeText={setSearch}
            placeholder="Search products or scan barcode"
            placeholderTextColor={theme.colors.muted}
          />
          <TouchableOpacity
            style={{
              backgroundColor: theme.colors.sageSoft,
              borderWidth: 1,
              borderColor: '#DCE5D5',
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 11,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
            }}
            onPress={async () => {
              if (!cameraPermission?.granted) {
                const res = await requestCameraPermission();
                if (!res.granted) {
                  Alert.alert('Camera permission', 'Allow camera access to scan product barcodes.');
                  return;
                }
              }
              setScannerOpen(true);
            }}
          >
            <Ionicons name="barcode-outline" size={18} color={theme.colors.primaryDark} />
            <Text style={{ color: theme.colors.primaryDark, fontWeight: '700', fontSize: 12 }}>Scan</Text>
          </TouchableOpacity>
        </View>
        {products
          .filter(
            (p) =>
              p.name.toLowerCase().includes(search.toLowerCase()) ||
              (!p.sku.startsWith('AUTO-') && p.sku.toLowerCase().includes(search.toLowerCase()))
          )
          .slice(0, 12)
          .map((p) => (
            <TouchableOpacity
              key={p.id}
              style={s.product}
              onPress={() => (p.stock > 0 ? add(p) : Alert.alert('Out of stock', p.name + ' is unavailable'))}
            >
              <View style={{ flex: 1 }}>
                <Text style={s.productName}>{p.name}</Text>
                <Text style={s.meta}>
                  {formatQuantity(p.stock)} {p.unit} available
                </Text>
              </View>
              <Text style={s.productPrice}>₹{p.sellingPrice.toFixed(2)}/{p.unit} ＋</Text>
            </TouchableOpacity>
          ))}

        <Text style={s.section}>Bill items ({cart.length})</Text>
        {cart.length === 0 ? (
          <Text style={s.meta}>Tap a product above to add it to this bill. You can edit decimal quantities like 0.5 kg.</Text>
        ) : (
          cart.map((x) => {
            const step = getStep(x.product.unit);
            const presets = getPresets(x.product.unit).filter((val) => val <= x.product.stock);
            return (
              <View key={x.product.id} style={s.cartCard}>
                <View style={s.cartTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.productName}>{x.product.name}</Text>
                    <Text style={s.meta}>
                      Max {formatQuantity(x.product.stock)} {x.product.unit} · Line total ₹
                      {(x.product.sellingPrice * x.quantity).toFixed(2)}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setLineQuantity(x.product.id, 0)}>
                    <Ionicons name="trash-outline" size={18} color={theme.colors.danger} />
                  </TouchableOpacity>
                </View>

                <View style={s.cartControls}>
                  <View style={s.qtyBox}>
                    <TouchableOpacity style={s.stepBtn} onPress={() => setLineQuantity(x.product.id, x.quantity - step)}>
                      <Text style={s.qty}>−</Text>
                    </TouchableOpacity>
                    <TextInput
                      style={s.qtyInput}
                      value={qtyDrafts[x.product.id] ?? formatQuantity(x.quantity)}
                      onChangeText={(txt) => handleQtyTextChange(x, txt)}
                      onBlur={() => handleQtyBlur(x)}
                      keyboardType="decimal-pad"
                      selectTextOnFocus
                    />
                    <Text style={s.unitTag}>{x.product.unit}</Text>
                    <TouchableOpacity style={s.stepBtn} onPress={() => setLineQuantity(x.product.id, x.quantity + step)}>
                      <Text style={s.qty}>＋</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={s.rateBox}>
                    <Text style={s.ratePrefix}>₹</Text>
                    <TextInput
                      style={s.rateInput}
                      value={priceDrafts[x.product.id] ?? String(x.product.sellingPrice)}
                      onChangeText={(txt) => handlePriceTextChange(x, txt)}
                      keyboardType="decimal-pad"
                      selectTextOnFocus
                    />
                  </View>
                </View>

                {presets.length > 0 && (
                  <View style={s.presets}>
                    {presets.map((val) => (
                      <TouchableOpacity
                        key={val}
                        style={[s.presetChip, Math.abs(x.quantity - val) < 0.001 && s.presetActive]}
                        onPress={() => setLineQuantity(x.product.id, val)}
                      >
                        <Text style={[s.presetText, Math.abs(x.quantity - val) < 0.001 && { color: '#FFF' }]}>
                          {val} {x.product.unit}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            );
          })
        )}

        <View style={s.summary}>
          <Text style={s.section}>Discount &amp; Tax</Text>
          <View style={s.row}>
            <View style={s.small}>
              <Text style={s.meta}>Discount (₹)</Text>
              <TextInput
                style={s.input}
                value={discount}
                onChangeText={setDiscount}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={theme.colors.muted}
              />
            </View>
            {shop.gstEnabled !== false && (
              <View style={s.small}>
                <Text style={s.meta}>Tax (%)</Text>
                <TextInput
                  style={s.input}
                  value={tax}
                  onChangeText={setTax}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={theme.colors.muted}
                />
              </View>
            )}
          </View>
        </View>

        <View style={s.summary}>
          <Text style={s.section}>Bill summary</Text>
          <View style={s.row}>
            <Text style={s.meta}>Subtotal</Text>
            <Text style={s.amount}>₹{subtotal.toFixed(2)}</Text>
          </View>
          {safeDiscount > 0 && (
            <View style={s.row}>
              <Text style={s.meta}>Discount</Text>
              <Text style={s.amount}>-₹{safeDiscount.toFixed(2)}</Text>
            </View>
          )}
          {(Number(tax) || 0) > 0 && (
            <View style={s.row}>
              <Text style={s.meta}>Tax ({tax}%)</Text>
              <Text style={s.amount}>+₹{((subtotal - safeDiscount) * (Math.max(0, Number(tax) || 0) / 100)).toFixed(2)}</Text>
            </View>
          )}
          <View style={s.row}>
            <Text style={s.totalLabel}>Total</Text>
            <Text style={s.total}>₹{total.toFixed(2)}</Text>
          </View>
          <Text style={s.section}>Payment method</Text>
          <View style={s.payments}>
            {(['cash', 'upi', 'card', 'credit'] as const).map((p) => (
              <TouchableOpacity key={p} onPress={() => setPayment(p)} style={[s.pay, payment === p && s.paySelected]}>
                <Text style={[s.payText, payment === p && { color: '#FFF' }]}>{p.toUpperCase()}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity style={[s.finish, !cart.length && { opacity: 0.5 }]} onPress={finish} disabled={!cart.length}>
            <Text style={s.finishText}>Complete bill · ₹{total.toFixed(2)}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal visible={Boolean(completed)} transparent animationType="fade" onRequestClose={() => setCompleted(null)}>
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text style={s.modalKicker}>BILL COMPLETED</Text>
            <Text style={s.modalTitle}>{completed?.sale.invoiceNo}</Text>
            <Text style={s.modalSub}>
              {completed?.sale.customerName} · ₹{completed?.sale.total.toFixed(2)}
            </Text>

            <Text style={s.modalLabel}>Customer WhatsApp number</Text>
            <TextInput
              style={s.input}
              value={whatsAppInput}
              onChangeText={setWhatsAppInput}
              placeholder="10-digit WhatsApp number (optional)"
              placeholderTextColor={theme.colors.muted}
              keyboardType="phone-pad"
            />

            <TouchableOpacity style={s.modalPrimary} onPress={handleOpenPdf} disabled={busyAction !== null}>
              <Ionicons name="document-text-outline" size={18} color="#FFF" />
              <Text style={s.modalPrimaryText}>
                {busyAction === 'open' ? 'Opening PDF...' : 'Open Invoice PDF'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.modalPrint} onPress={handleSharePdf} disabled={busyAction !== null}>
              <Ionicons name="share-outline" size={18} color={theme.colors.primaryDark} />
              <Text style={s.modalPrintText}>
                {busyAction === 'pdf' ? 'Preparing PDF...' : 'Share Invoice PDF'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.modalPrint} onPress={handlePrintPdf} disabled={busyAction !== null}>
              <Ionicons name="print-outline" size={18} color={theme.colors.primaryDark} />
              <Text style={s.modalPrintText}>
                {busyAction === 'print' ? 'Opening Print...' : 'Print / Save PDF'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.modalWhatsApp} onPress={handleSharePdf} disabled={busyAction !== null}>
              <Ionicons name="logo-whatsapp" size={18} color="#FFF" />
              <Text style={s.modalPrimaryText}>
                {busyAction === 'pdf' ? 'Preparing PDF...' : 'Share Invoice PDF to WhatsApp'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.modalPrint} onPress={handleSendWhatsApp} disabled={busyAction !== null}>
              <Ionicons name="chatbubble-outline" size={18} color={theme.colors.primaryDark} />
              <Text style={s.modalPrintText}>
                {busyAction === 'wa'
                  ? 'Opening WhatsApp...'
                  : whatsAppInput.trim()
                  ? `Send Text to WhatsApp (${whatsAppInput.trim()})`
                  : 'Send Text Summary on WhatsApp'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.modalDone} onPress={() => setCompleted(null)}>
              <Text style={s.modalDoneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal visible={scannerOpen} transparent animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={[s.modalCard, { padding: 14 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={s.modalTitle}>Scan Product Barcode</Text>
              <TouchableOpacity onPress={() => setScannerOpen(false)}>
                <Ionicons name="close" size={22} color={theme.colors.text} />
              </TouchableOpacity>
            </View>
            <View style={{ height: 260, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' }}>
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                onBarcodeScanned={({ data }) => {
                  setScannerOpen(false);
                  const code = String(data || '').trim();
                  const match = products.find((p) => p.sku.toLowerCase() === code.toLowerCase());
                  if (match) {
                    add(match);
                    Alert.alert('Added', `${match.name} added to bill.`);
                  } else {
                    setSearch(code);
                    Alert.alert('Barcode scanned', `No exact SKU match for "${code}". Showing search results.`);
                  }
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  header: { padding: 20, paddingBottom: 12 },
  kicker: { fontSize: 10, color: theme.colors.primary, fontWeight: '800', letterSpacing: 1.3 },
  title: { fontSize: 28, fontWeight: '800', color: theme.colors.text, marginTop: 5 },
  input: { backgroundColor: theme.colors.surface, borderRadius: 12, padding: 13, marginBottom: 10, borderWidth: 1, borderColor: theme.colors.border, color: theme.colors.text, fontSize: 13 },
  section: { fontSize: 16, fontWeight: '800', color: theme.colors.text, marginTop: 12, marginBottom: 10 },
  suggestions: { backgroundColor: theme.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, marginTop: -7, marginBottom: 10, overflow: 'hidden' },
  suggestion: { padding: 12, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  product: { backgroundColor: theme.colors.surface, padding: 13, borderRadius: 13, marginBottom: 7, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border },
  productName: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  meta: { fontSize: 11, color: theme.colors.muted, marginTop: 4 },
  productPrice: { fontSize: 12, fontWeight: '800', color: theme.colors.primaryDark },
  cartCard: { backgroundColor: theme.colors.surface, padding: 12, borderRadius: 14, marginBottom: 8, borderWidth: 1, borderColor: theme.colors.border },
  cartTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  cartControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 },
  qtyBox: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.background, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 4 },
  stepBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  qty: { fontSize: 18, fontWeight: '800', color: theme.colors.primaryDark },
  qtyInput: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '800', color: theme.colors.text, paddingVertical: 6, minWidth: 44 },
  unitTag: { fontSize: 11, fontWeight: '700', color: theme.colors.muted, marginRight: 4 },
  rateBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.background, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 8, minWidth: 88 },
  ratePrefix: { fontSize: 12, fontWeight: '700', color: theme.colors.muted },
  rateInput: { fontSize: 13, fontWeight: '700', color: theme.colors.text, paddingVertical: 7, paddingHorizontal: 4, minWidth: 56, textAlign: 'right' },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  presetChip: { paddingVertical: 5, paddingHorizontal: 9, borderRadius: 999, backgroundColor: theme.colors.sageSoft, borderWidth: 1, borderColor: '#DCE5D5' },
  presetActive: { backgroundColor: theme.colors.primaryDark, borderColor: theme.colors.primaryDark },
  presetText: { fontSize: 11, fontWeight: '700', color: theme.colors.primaryDark },
  summary: { backgroundColor: theme.colors.sageSoft, padding: 15, borderRadius: 18, marginTop: 15 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 },
  amount: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  small: { flex: 1, marginTop: 8, marginRight: 6 },
  totalLabel: { fontSize: 16, fontWeight: '800', color: theme.colors.text },
  total: { fontSize: 22, fontWeight: '900', color: theme.colors.primaryDark },
  payments: { flexDirection: 'row', gap: 7, flexWrap: 'wrap' },
  pay: { paddingVertical: 10, paddingHorizontal: 13, borderRadius: 10, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  paySelected: { backgroundColor: theme.colors.primaryDark, borderColor: theme.colors.primaryDark },
  payText: { fontSize: 10, fontWeight: '800', color: theme.colors.text },
  finish: { backgroundColor: theme.colors.primaryDark, padding: 15, borderRadius: 13, alignItems: 'center', marginTop: 17 },
  finishText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(37, 42, 34, 0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: theme.colors.background, borderRadius: 22, padding: 20, borderWidth: 1, borderColor: theme.colors.border },
  modalKicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1.3, color: theme.colors.success },
  modalTitle: { fontSize: 20, fontWeight: '800', color: theme.colors.text, marginTop: 4 },
  modalSub: { fontSize: 13, color: theme.colors.muted, marginTop: 4, marginBottom: 14 },
  modalLabel: { fontSize: 12, fontWeight: '700', color: theme.colors.text, marginBottom: 6 },
  modalPrimary: { backgroundColor: theme.colors.primaryDark, borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4 },
  modalPrint: { backgroundColor: theme.colors.sageSoft, borderRadius: 12, padding: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 9, borderWidth: 1, borderColor: '#DCE5D5' },
  modalPrintText: { color: theme.colors.primaryDark, fontWeight: '800', fontSize: 13 },
  modalWhatsApp: { backgroundColor: '#1F7A4D', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 9 },
  modalPrimaryText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  modalDone: { marginTop: 12, padding: 12, alignItems: 'center' },
  modalDoneText: { color: theme.colors.muted, fontWeight: '700', fontSize: 13 },
});
