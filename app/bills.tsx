import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../src/constants/theme';
import {
  cancelOrReturnSale,
  getSaleDetail,
  listProducts,
  listSales,
  markSalePaid,
  recordPartialPayment,
  updateSaleItems,
  type SaleDetail,
  type SaleHistoryItem,
} from '../src/db/repository';
import {
  createInvoicePdf,
  formatQuantity,
  loadShopProfile,
  openInvoicePdf,
  printInvoicePdf,
  shareInvoiceOnWhatsApp,
} from '../src/services/invoice';
import { tryBackgroundSync } from '../src/services/sync';
import type { CartLine, Product, Sale } from '../src/types';

const money = (n: number) => `₹${Number(n || 0).toFixed(2)}`;
const dateLabel = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const MODES: ('all' | Sale['paymentMode'])[] = ['all', 'cash', 'upi', 'card', 'credit'];

export default function BillsScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | Sale['paymentMode']>(
    params.mode === 'credit' || params.mode === 'cash' || params.mode === 'upi' || params.mode === 'card'
      ? params.mode
      : 'all'
  );

  useEffect(() => {
    if (
      params.mode === 'all' ||
      params.mode === 'credit' ||
      params.mode === 'cash' ||
      params.mode === 'upi' ||
      params.mode === 'card'
    ) {
      setModeFilter(params.mode);
    }
  }, [params.mode]);
  const [rows, setRows] = useState<SaleHistoryItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, SaleDetail>>({});
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [waModalBill, setWaModalBill] = useState<SaleHistoryItem | null>(null);
  const [waPhone, setWaPhone] = useState('');
  const [payModalBill, setPayModalBill] = useState<SaleHistoryItem | null>(null);
  const [settleModalBill, setSettleModalBill] = useState<SaleHistoryItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'upi' | 'card'>('cash');
  const [editBill, setEditBill] = useState<SaleHistoryItem | null>(null);
  const [editLines, setEditLines] = useState<CartLine[]>([]);
  const [editProducts, setEditProducts] = useState<Product[]>([]);
  const [editSearch, setEditSearch] = useState('');
  const [editDiscount, setEditDiscount] = useState('0');
  const [editTax, setEditTax] = useState('0');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listSales(query));
      setError('');
    } catch {
      setError('Could not load bills. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!details[id]) {
      const detail = await getSaleDetail(id);
      if (detail) setDetails((prev) => ({ ...prev, [id]: detail }));
    }
  };

  const openOldBillPdf = async (id: string) => {
    setSharing(id);
    setError('');
    try {
      const [detail, shop] = await Promise.all([getSaleDetail(id), loadShopProfile()]);
      if (!detail) throw new Error('This bill could not be found.');
      await openInvoicePdf(detail.sale, detail.lines, shop, detail.customerPhone, detail.customerAddress);
    } catch (e: any) {
      const msg = e?.message || 'Unable to open invoice PDF.';
      setError(msg);
      Alert.alert('PDF unavailable', msg);
    } finally {
      setSharing(null);
    }
  };

  const shareOldBill = async (id: string) => {
    setSharing(id);
    setError('');
    try {
      const [detail, shop] = await Promise.all([getSaleDetail(id), loadShopProfile()]);
      if (!detail) throw new Error('This bill could not be found.');
      await createInvoicePdf(detail.sale, detail.lines, shop, detail.customerPhone, detail.customerAddress);
    } catch (e: any) {
      const msg = e?.message || 'Unable to share invoice PDF.';
      setError(msg);
      Alert.alert('PDF unavailable', msg);
    } finally {
      setSharing(null);
    }
  };

  const printOldBill = async (id: string) => {
    setSharing(id);
    setError('');
    try {
      const [detail, shop] = await Promise.all([getSaleDetail(id), loadShopProfile()]);
      if (!detail) throw new Error('This bill could not be found.');
      await printInvoicePdf(detail.sale, detail.lines, shop, detail.customerPhone, detail.customerAddress);
    } catch (e: any) {
      Alert.alert('Print unavailable', e?.message || 'Unable to open print preview.');
    } finally {
      setSharing(null);
    }
  };

  const sendBillToWhatsApp = async (billId: string, phoneOverride?: string) => {
    setSharing(billId);
    setError('');
    try {
      const [detail, shop] = await Promise.all([getSaleDetail(billId), loadShopProfile()]);
      if (!detail) throw new Error('This bill could not be found.');
      await shareInvoiceOnWhatsApp(detail.sale, detail.lines, shop, phoneOverride ?? detail.customerPhone);
      setWaModalBill(null);
    } catch (e: any) {
      Alert.alert('WhatsApp unavailable', e?.message || 'Could not open WhatsApp.');
    } finally {
      setSharing(null);
    }
  };

  const openWhatsAppPrompt = (item: SaleHistoryItem) => {
    if (item.customerPhone.trim()) {
      sendBillToWhatsApp(item.id, item.customerPhone);
      return;
    }
    setWaPhone('');
    setWaModalBill(item);
  };

  const settleCreditBill = (item: SaleHistoryItem) => {
    setSettleModalBill(item);
  };

  const confirmSettleMode = async (mode: 'cash' | 'upi' | 'card') => {
    if (!settleModalBill) return;
    const target = settleModalBill;
    setSettleModalBill(null);
    await markSalePaid(target.id, mode);
    setDetails((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    await load();
    tryBackgroundSync();
  };

  const confirmReturnOrCancel = (item: SaleHistoryItem, type: 'returned' | 'cancelled') => {
    const label = type === 'returned' ? 'Return Bill' : 'Cancel Bill';
    Alert.alert(
      label,
      `${type === 'returned' ? 'Mark' : 'Cancel'} ${item.invoiceNo} (${money(item.total)})? Sold item quantities will be automatically added back to stock.`,
      [
        { text: 'Keep Bill', style: 'cancel' },
        {
          text: label,
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelOrReturnSale(item.id, type);
              setDetails((prev) => {
                const next = { ...prev };
                delete next[item.id];
                return next;
              });
              await load();
              tryBackgroundSync();
              Alert.alert('Done', `Bill ${item.invoiceNo} marked as ${type} and stock restored.`);
            } catch (e: any) {
              Alert.alert('Failed', e?.message || 'Could not update bill.');
            }
          },
        },
      ]
    );
  };

  const filteredRows = rows.filter((r) => modeFilter === 'all' || r.paymentMode === modeFilter);

  const renderItem = ({ item }: { item: SaleHistoryItem }) => {
    const isExpanded = expandedId === item.id;
    const detail = details[item.id];
    return (
      <View style={styles.card}>
        <Pressable style={styles.cardTop} onPress={() => toggleExpand(item.id)}>
          <View style={{ flex: 1 }}>
            <Text style={styles.invoice}>{item.invoiceNo}</Text>
            <Text style={styles.customer}>{item.customerName || 'Walk-in Customer'}</Text>
            <Text style={styles.meta}>
              {dateLabel(item.createdAt)}
              {item.customerPhone ? ` · ${item.customerPhone}` : ''}
            </Text>
          </View>
          <View style={styles.amountBox}>
            <Text style={[styles.amount, (item.status === 'cancelled' || item.status === 'returned') && { textDecorationLine: 'line-through', color: theme.colors.muted }]}>
              {money(item.total)}
            </Text>
            {item.status === 'returned' || item.status === 'cancelled' ? (
              <Text style={[styles.payment, { color: theme.colors.danger }]}>
                {item.status.toUpperCase()}
              </Text>
            ) : (
              <Text style={[styles.payment, item.paymentMode === 'credit' && { color: theme.colors.warning }]}>
                {item.paymentMode.toUpperCase()}
              </Text>
            )}
            {item.paymentMode === 'credit' && item.status !== 'returned' && item.status !== 'cancelled' && (item.paidAmount ?? 0) > 0 && (
              <Text style={[styles.expandHint, { color: theme.colors.warning }]}>
                Due {money(Math.max(0, item.total - (item.paidAmount ?? 0)))}
              </Text>
            )}
            <Text style={styles.expandHint}>{isExpanded ? 'Hide items ▲' : 'View items ▼'}</Text>
          </View>
        </Pressable>

        {isExpanded && detail && (
          <View style={styles.detailBox}>
            {detail.lines.map((l, idx) => (
              <View key={`${l.product.id}-${idx}`} style={styles.detailRow}>
                <Text style={styles.detailName}>
                  {l.product.name} ({formatQuantity(l.quantity)} {l.product.unit} × {money(l.product.sellingPrice)})
                </Text>
                <Text style={styles.detailAmt}>{money(l.product.sellingPrice * l.quantity)}</Text>
              </View>
            ))}
            {detail.sale.discount > 0 && (
              <View style={styles.detailRow}>
                <Text style={styles.meta}>Discount</Text>
                <Text style={styles.meta}>−{money(detail.sale.discount)}</Text>
              </View>
            )}
            {detail.sale.tax > 0 && (
              <View style={styles.detailRow}>
                <Text style={styles.meta}>Tax / GST</Text>
                <Text style={styles.meta}>{money(detail.sale.tax)}</Text>
              </View>
            )}
          </View>
        )}

        <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Pressable style={[styles.waButton, { flex: 1, justifyContent: 'center' }]} onPress={() => openWhatsAppPrompt(item)} disabled={sharing === item.id}>
              <Ionicons name="logo-whatsapp" size={14} color="#fff" />
              <Text style={styles.shareText}>WhatsApp</Text>
            </Pressable>
            <Pressable style={styles.printButton} onPress={() => shareOldBill(item.id)} disabled={sharing === item.id}>
              <Ionicons name="share-outline" size={15} color={theme.colors.primaryDark} />
            </Pressable>
            <Pressable style={styles.printButton} onPress={() => printOldBill(item.id)} disabled={sharing === item.id}>
              <Ionicons name="print-outline" size={15} color={theme.colors.primaryDark} />
            </Pressable>
            <Pressable style={[styles.shareButton, { flex: 1, justifyContent: 'center' }]} onPress={() => openOldBillPdf(item.id)} disabled={sharing === item.id}>
              {sharing === item.id ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="document-text-outline" size={15} color="#fff" />
              )}
              <Text style={styles.shareText}>{sharing === item.id ? 'Opening' : 'PDF'}</Text>
            </Pressable>
          </View>

          {item.status !== 'returned' && item.status !== 'cancelled' && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {item.paymentMode === 'credit' && (
                <>
                  <Pressable
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: '#FFF4E8',
                      borderWidth: 1,
                      borderColor: '#F3D2AE',
                    }}
                    onPress={() => settleCreditBill(item)}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: theme.colors.warning }}>Mark Paid</Text>
                  </Pressable>
                  <Pressable
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: theme.colors.sageSoft,
                      borderWidth: 1,
                      borderColor: '#DCE5D5',
                    }}
                    onPress={() => {
                      const due = Math.max(0, item.total - (item.paidAmount ?? 0));
                      setPayAmount(due.toFixed(0));
                      setPayMode('cash');
                      setPayModalBill(item);
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: theme.colors.primaryDark }}>Add Payment</Text>
                  </Pressable>
                </>
              )}
              <Pressable
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  backgroundColor: theme.colors.sageSoft,
                  borderWidth: 1,
                  borderColor: '#DCE5D5',
                }}
                onPress={async () => {
                  const [detail, prods] = await Promise.all([getSaleDetail(item.id), listProducts()]);
                  if (!detail) return;
                  setEditBill(item);
                  setEditLines(detail.lines.map((l) => ({ ...l })));
                  setEditProducts(prods);
                  setEditSearch('');
                  setEditDiscount(String(detail.sale.discount ?? 0));
                  setEditTax(String(detail.sale.tax ?? 0));
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: theme.colors.primaryDark }}>Edit</Text>
              </Pressable>
              <Pressable
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  backgroundColor: '#FDECEC',
                  borderWidth: 1,
                  borderColor: '#F6C8C8',
                }}
                onPress={() => confirmReturnOrCancel(item, 'returned')}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: theme.colors.danger }}>Return</Text>
              </Pressable>
              <Pressable
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  backgroundColor: theme.colors.background,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
                onPress={() => confirmReturnOrCancel(item, 'cancelled')}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: theme.colors.muted }}>Cancel</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.kicker}>SALES RECORDS</Text>
        <Text style={styles.title}>Bill history</Text>
        <Text style={styles.subtitle}>Tap a bill to inspect items, print, or share via PDF / WhatsApp.</Text>
      </View>
      <View style={styles.searchWrap}>
        <Ionicons name="search-outline" size={19} color={theme.colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search invoice number or customer"
          placeholderTextColor={theme.colors.muted}
          style={styles.search}
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery('')}>
            <Ionicons name="close-circle" size={18} color={theme.colors.muted} />
          </Pressable>
        )}
      </View>
      <View style={styles.chips}>
        {MODES.map((m) => (
          <Pressable key={m} style={[styles.chip, modeFilter === m && styles.chipActive]} onPress={() => setModeFilter(m)}>
            <Text style={[styles.chipText, modeFilter === m && { color: '#FFF' }]}>{m.toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && rows.length === 0 ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={theme.colors.primary} />
      ) : (
        <FlatList
          data={filteredRows}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={filteredRows.length ? styles.list : styles.emptyList}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={theme.colors.primary} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={38} color={theme.colors.muted} />
              <Text style={styles.emptyTitle}>No bills found</Text>
              <Text style={styles.emptyText}>
                {query || modeFilter !== 'all'
                  ? 'Try clearing the search or payment filter.'
                  : 'Completed bills will appear here automatically.'}
              </Text>
            </View>
          }
        />
      )}

      <Modal visible={Boolean(waModalBill)} transparent animationType="fade" onRequestClose={() => setWaModalBill(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Send {waModalBill?.invoiceNo} on WhatsApp</Text>
            <Text style={styles.modalSub}>Enter the customer's WhatsApp number, or leave blank to pick a contact in WhatsApp.</Text>
            <TextInput
              style={styles.modalInput}
              value={waPhone}
              onChangeText={setWaPhone}
              placeholder="Customer WhatsApp number (optional)"
              placeholderTextColor={theme.colors.muted}
              keyboardType="phone-pad"
            />
            <TouchableOpacity
              style={styles.modalPrimary}
              onPress={() => waModalBill && sendBillToWhatsApp(waModalBill.id, waPhone)}
            >
              <Ionicons name="logo-whatsapp" size={16} color="#FFF" />
              <Text style={styles.modalPrimaryText}>Open WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setWaModalBill(null)}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal visible={Boolean(payModalBill)} transparent animationType="fade" onRequestClose={() => setPayModalBill(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Record Partial Payment</Text>
            <Text style={styles.modalSub}>
              {payModalBill?.invoiceNo} · Total {money(payModalBill?.total ?? 0)} · Paid {money(payModalBill?.paidAmount ?? 0)} · Due{' '}
              {money(Math.max(0, (payModalBill?.total ?? 0) - (payModalBill?.paidAmount ?? 0)))}
            </Text>
            <TextInput
              style={styles.modalInput}
              value={payAmount}
              onChangeText={setPayAmount}
              placeholder="Amount received (₹)"
              placeholderTextColor={theme.colors.muted}
              keyboardType="decimal-pad"
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              {(['cash', 'upi', 'card'] as const).map((m) => (
                <Pressable
                  key={m}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: payMode === m ? theme.colors.primaryDark : theme.colors.border,
                    backgroundColor: payMode === m ? theme.colors.primaryDark : theme.colors.background,
                    alignItems: 'center',
                  }}
                  onPress={() => setPayMode(m)}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: payMode === m ? '#FFF' : theme.colors.text }}>
                    {m.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable style={[styles.modalCancel, { flex: 1, alignItems: 'center' }]} onPress={() => setPayModalBill(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{
                  flex: 1,
                  backgroundColor: theme.colors.primaryDark,
                  borderRadius: 12,
                  paddingVertical: 12,
                  alignItems: 'center',
                }}
                onPress={async () => {
                  if (!payModalBill) return;
                  try {
                    const res = await recordPartialPayment(payModalBill.id, Number(payAmount), payMode);
                    setPayModalBill(null);
                    await load();
                    tryBackgroundSync();
                    Alert.alert(
                      res.settled ? 'Bill Settled!' : 'Payment Recorded',
                      res.settled
                        ? `${payModalBill.invoiceNo} is now fully paid.`
                        : `Paid ${money(res.paidAmount)} total. Remaining due: ${money(res.remaining)}.`
                    );
                  } catch (e: any) {
                    Alert.alert('Invalid amount', e?.message || 'Could not record payment.');
                  }
                }}
              >
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Save Payment</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Modal visible={Boolean(editBill)} transparent animationType="slide" onRequestClose={() => setEditBill(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>Edit Invoice {editBill?.invoiceNo}</Text>
            <Text style={styles.modalSub}>Adjust quantities, remove items, add more products, or cancel this bill.</Text>

            <FlatList
              data={editLines}
              keyExtractor={(l, idx) => `${l.product.id}-${idx}`}
              style={{ maxHeight: 200, marginTop: 8 }}
              renderItem={({ item: line, index }) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.text }} numberOfLines={1}>{line.product.name}</Text>
                    <Text style={{ fontSize: 11, color: theme.colors.muted }}>{money(line.product.sellingPrice)} / {line.product.unit || 'pcs'}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Pressable
                      style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: theme.colors.sageSoft }}
                      onPress={() => {
                        const nextQty = Math.max(0.5, Number((line.quantity - (line.quantity <= 1 ? 0.5 : 1)).toFixed(2)));
                        setEditLines((prev) => prev.map((l, i) => (i === index ? { ...l, quantity: nextQty } : l)));
                      }}
                    >
                      <Text style={{ fontWeight: '800', color: theme.colors.primaryDark }}>−</Text>
                    </Pressable>
                    <Text style={{ fontSize: 12, fontWeight: '800', minWidth: 26, textAlign: 'center' }}>{formatQuantity(line.quantity)}</Text>
                    <Pressable
                      style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: theme.colors.sageSoft }}
                      onPress={() => {
                        const nextQty = Number((line.quantity + 1).toFixed(2));
                        setEditLines((prev) => prev.map((l, i) => (i === index ? { ...l, quantity: nextQty } : l)));
                      }}
                    >
                      <Text style={{ fontWeight: '800', color: theme.colors.primaryDark }}>＋</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setEditLines((prev) => prev.filter((_, i) => i !== index))}
                      style={{ marginLeft: 4 }}
                    >
                      <Ionicons name="trash-outline" size={16} color={theme.colors.danger} />
                    </Pressable>
                  </View>
                </View>
              )}
            />

            <TextInput
              style={[styles.modalInput, { marginTop: 10 }]}
              value={editSearch}
              onChangeText={setEditSearch}
              placeholder="Search product to add..."
              placeholderTextColor={theme.colors.muted}
            />
            {editSearch.trim().length > 0 && (
              <View style={{ maxHeight: 110, marginTop: 4 }}>
                {editProducts
                  .filter((p) => p.name.toLowerCase().includes(editSearch.toLowerCase()))
                  .slice(0, 4)
                  .map((p) => (
                    <Pressable
                      key={p.id}
                      style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}
                      onPress={() => {
                        setEditLines((prev) => {
                          const existing = prev.findIndex((l) => l.product.id === p.id);
                          if (existing >= 0) {
                            return prev.map((l, i) => (i === existing ? { ...l, quantity: l.quantity + 1 } : l));
                          }
                          return [...prev, { product: p, quantity: 1 }];
                        });
                        setEditSearch('');
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.text }}>{p.name}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark }}>+ {money(p.sellingPrice)}</Text>
                    </Pressable>
                  ))}
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: theme.colors.muted, marginBottom: 2 }}>Discount (₹)</Text>
                <TextInput style={styles.modalInput} value={editDiscount} onChangeText={setEditDiscount} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: theme.colors.muted, marginBottom: 2 }}>Tax (₹)</Text>
                <TextInput style={styles.modalInput} value={editTax} onChangeText={setEditTax} keyboardType="decimal-pad" />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Pressable style={[styles.modalCancel, { flex: 1, alignItems: 'center' }]} onPress={() => setEditBill(null)}>
                <Text style={styles.modalCancelText}>Close</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, backgroundColor: theme.colors.danger, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}
                onPress={() => {
                  const target = editBill;
                  setEditBill(null);
                  if (target) confirmReturnOrCancel(target, 'cancelled');
                }}
              >
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 12 }}>Cancel Bill</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, backgroundColor: theme.colors.primaryDark, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}
                onPress={async () => {
                  if (!editBill) return;
                  try {
                    await updateSaleItems(editBill.id, editLines, Number(editDiscount) || 0, Number(editTax) || 0);
                    setDetails((prev) => {
                      const next = { ...prev };
                      delete next[editBill.id];
                      return next;
                    });
                    setEditBill(null);
                    await load();
                    tryBackgroundSync();
                    Alert.alert('Invoice Updated', `${editBill.invoiceNo} updated and stock adjusted.`);
                  } catch (e: any) {
                    Alert.alert('Update failed', e?.message || 'Could not update invoice.');
                  }
                }}
              >
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 12 }}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Modal visible={Boolean(settleModalBill)} transparent animationType="fade" onRequestClose={() => setSettleModalBill(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.modalTitle}>Mark Bill as Paid</Text>
              <Pressable onPress={() => setSettleModalBill(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color={theme.colors.text} />
              </Pressable>
            </View>
            <Text style={styles.modalSub}>
              {settleModalBill?.invoiceNo} · {settleModalBill?.customerName || 'Walk-in Customer'} · {money(settleModalBill?.total ?? 0)}
            </Text>
            <Text style={{ fontSize: 12, color: theme.colors.muted, marginTop: 6, marginBottom: 12 }}>
              Select payment method received (or close if tapped by mistake):
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['cash', 'upi', 'card'] as const).map((m) => (
                <Pressable
                  key={m}
                  style={{
                    flex: 1,
                    backgroundColor: theme.colors.primaryDark,
                    borderRadius: 12,
                    paddingVertical: 12,
                    alignItems: 'center',
                  }}
                  onPress={() => confirmSettleMode(m)}
                >
                  <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>{m.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              style={[styles.modalCancel, { alignItems: 'center', marginTop: 12 }]}
              onPress={() => setSettleModalBill(null)}
            >
              <Text style={styles.modalCancelText}>Close (Cancel)</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
  kicker: { fontSize: 10, color: theme.colors.primary, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 28, fontWeight: '800', color: theme.colors.text, marginTop: 5 },
  subtitle: { fontSize: 12, color: theme.colors.muted, marginTop: 4 },
  searchWrap: { marginHorizontal: 18, marginBottom: 10, paddingHorizontal: 13, height: 48, borderRadius: 14, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, color: theme.colors.text, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginHorizontal: 18, marginBottom: 12 },
  chip: { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 999, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  chipActive: { backgroundColor: theme.colors.primaryDark, borderColor: theme.colors.primaryDark },
  chipText: { fontSize: 10, fontWeight: '800', color: theme.colors.text },
  list: { paddingHorizontal: 16, paddingBottom: 18 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 18, borderWidth: 1, borderColor: theme.colors.border, padding: 15, marginBottom: 11 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  invoice: { fontSize: 12, fontWeight: '800', color: theme.colors.primaryDark },
  customer: { fontSize: 16, fontWeight: '800', color: theme.colors.text, marginTop: 5 },
  meta: { fontSize: 11, color: theme.colors.muted, marginTop: 4 },
  amountBox: { alignItems: 'flex-end' },
  amount: { fontSize: 17, fontWeight: '900', color: theme.colors.text },
  payment: { fontSize: 9, fontWeight: '800', color: theme.colors.primary, marginTop: 4 },
  expandHint: { fontSize: 10, color: theme.colors.muted, marginTop: 4 },
  detailBox: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, gap: 5 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  detailName: { flex: 1, fontSize: 12, color: theme.colors.text },
  detailAmt: { fontSize: 12, fontWeight: '700', color: theme.colors.text },
  cardBottom: { marginTop: 13, paddingTop: 11, borderTopWidth: 1, borderTopColor: theme.colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  leftFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemCount: { fontSize: 11, color: theme.colors.muted },
  settleLink: { fontSize: 11, fontWeight: '800', color: theme.colors.warning },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  waButton: { backgroundColor: '#1F7A4D', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  printButton: { backgroundColor: theme.colors.sageSoft, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#DCE5D5' },
  shareButton: { backgroundColor: theme.colors.primaryDark, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  shareText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  emptyList: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 30 },
  empty: { alignItems: 'center', maxWidth: 260 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.text, marginTop: 12 },
  emptyText: { fontSize: 12, lineHeight: 18, color: theme.colors.muted, textAlign: 'center', marginTop: 6 },
  error: { color: theme.colors.danger, marginHorizontal: 20, marginBottom: 8, fontSize: 12 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(37, 42, 34, 0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: theme.colors.background, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.colors.border },
  modalTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text },
  modalSub: { fontSize: 12, color: theme.colors.muted, marginTop: 6, marginBottom: 12, lineHeight: 17 },
  modalInput: { backgroundColor: theme.colors.surface, borderRadius: 11, padding: 13, borderWidth: 1, borderColor: theme.colors.border, color: theme.colors.text, fontSize: 13, marginBottom: 12 },
  modalPrimary: { backgroundColor: '#1F7A4D', borderRadius: 11, padding: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  modalPrimaryText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  modalCancel: { marginTop: 10, padding: 10, alignItems: 'center' },
  modalCancelText: { color: theme.colors.muted, fontWeight: '700', fontSize: 13 },
});
