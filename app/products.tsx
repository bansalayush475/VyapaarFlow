import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet, Alert, Modal } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { deleteProduct, listProducts, saveProduct } from '../src/db/repository';
import type { Product } from '../src/types';
import { theme } from '../src/constants/theme';
import { getBusinessTypeConfig } from '../src/constants/businessTypes';
import { formatQuantity, loadShopProfile, shareStockReportPdf } from '../src/services/invoice';
import { tryBackgroundSync } from '../src/services/sync';

const CATEGORIES = ['General', 'Grocery', 'Dairy', 'Snacks', 'Beverages', 'Other'];
const UNITS = ['pcs', 'kg', 'g', 'litre', 'ml', 'box'];

export default function Products() {
  const params = useLocalSearchParams<{ filter?: string }>();
  const [items, setItems] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'low'>(params.filter === 'low' ? 'low' : 'all');

  useEffect(() => {
    if (params.filter === 'low') setFilter('low');
    else if (params.filter === 'all') setFilter('all');
  }, [params.filter]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('General');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [lowStockAt, setLowStockAt] = useState('5');
  const [unit, setUnit] = useState('pcs');
  const [unitOptions, setUnitOptions] = useState<string[]>(UNITS);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const load = useCallback(async () => {
    const [list, shop] = await Promise.all([listProducts(), loadShopProfile()]);
    setItems(list);
    const bt = getBusinessTypeConfig(shop.businessType);
    setUnitOptions(bt.units);
    setUnit((prev) => (bt.units.includes(prev) ? prev : bt.defaultUnit));
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const resetForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setName('');
    setSku('');
    setCategory('General');
    setPurchasePrice('');
    setPrice('');
    setStock('');
    setLowStockAt('5');
    setUnit('pcs');
  };

  const startEdit = (item: Product) => {
    setFormOpen(true);
    setEditingId(item.id);
    setName(item.name);
    setSku(item.sku.startsWith('AUTO-') ? '' : item.sku);
    setCategory(item.category || 'General');
    setPurchasePrice(item.purchasePrice > 0 ? String(item.purchasePrice) : '');
    setPrice(String(item.sellingPrice));
    setStock(formatQuantity(item.stock));
    setLowStockAt(String(item.lowStockAt));
    setUnit(item.unit || 'pcs');
  };

  const addOrUpdate = async () => {
    const cleanPrice = Number(price);
    const cleanStock = Number(stock);
    const cleanPurchase = purchasePrice.trim() ? Number(purchasePrice) : 0;
    const cleanLow = lowStockAt.trim() ? Number(lowStockAt) : 5;
    if (
      !name.trim() ||
      !Number.isFinite(cleanPrice) ||
      cleanPrice <= 0 ||
      stock.trim() === '' ||
      !Number.isFinite(cleanStock) ||
      cleanStock < 0 ||
      !unit.trim()
    ) {
      Alert.alert('Check details', 'Enter product name, a valid selling price, stock quantity, and unit.');
      return;
    }
    try {
      await saveProduct({
        id: editingId ?? undefined,
        name: name.trim(),
        sku: sku.trim(),
        category: category.trim() || 'General',
        purchasePrice: Number.isFinite(cleanPurchase) && cleanPurchase >= 0 ? cleanPurchase : 0,
        sellingPrice: cleanPrice,
        stock: cleanStock,
        lowStockAt: Number.isFinite(cleanLow) && cleanLow >= 0 ? cleanLow : 5,
        unit: unit.trim(),
      });
      resetForm();
      load();
      tryBackgroundSync();
    } catch (e: any) {
      Alert.alert('Could not save product', e.message ?? 'Please try again.');
    }
  };

  const quickRestock = async (item: Product, delta: number) => {
    await saveProduct({
      id: item.id,
      name: item.name,
      sku: item.sku,
      category: item.category,
      purchasePrice: item.purchasePrice,
      sellingPrice: item.sellingPrice,
      stock: Math.round((item.stock + delta) * 1000) / 1000,
      lowStockAt: item.lowStockAt,
      unit: item.unit,
    });
    load();
    tryBackgroundSync();
  };

  const confirmDelete = (item: Product) => {
    Alert.alert('Delete product', `Remove "${item.name}" from your catalogue?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteProduct(item.id);
          if (editingId === item.id) resetForm();
          load();
          tryBackgroundSync();
        },
      },
    ]);
  };

  const filtered = items.filter((p) => {
    if (filter === 'low' && p.stock > p.lowStockAt) return false;
    const term = search.toLowerCase();
    return (
      p.name.toLowerCase().includes(term) ||
      p.sku.toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term)
    );
  });

  return (
    <SafeAreaView style={s.safe}>
      <FlatList
        data={filtered}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingBottom: 30 }}
        ListHeaderComponent={
          <View>
            <View style={s.headerRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.kicker}>YOUR CATALOGUE</Text>
                <Text style={s.title}>Products</Text>
                <Text style={s.sub}>{items.length} products in your shop</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={[s.addToggle, { backgroundColor: theme.colors.sageSoft, borderWidth: 1, borderColor: '#DCE5D5' }]}
                  onPress={async () => {
                    try {
                      const shop = await loadShopProfile();
                      await shareStockReportPdf(items, shop);
                    } catch (e: any) {
                      Alert.alert('Stock PDF failed', e?.message || 'Could not generate stock report PDF.');
                    }
                  }}
                >
                  <Text style={[s.addToggleText, { color: theme.colors.primaryDark }]}>PDF</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.addToggle}
                onPress={() => {
                  if (formOpen && !editingId) setFormOpen(false);
                  else {
                    resetForm();
                    setFormOpen(true);
                  }
                }}
              >
                <Ionicons name={formOpen ? 'close' : 'add'} size={18} color="#FFF" />
                <Text style={s.addToggleText}>{formOpen ? 'Close' : 'Add Product'}</Text>
              </TouchableOpacity>
              </View>
            </View>

            <TextInput
              style={s.search}
              placeholder="Search name, category, or SKU"
              placeholderTextColor={theme.colors.muted}
              value={search}
              onChangeText={setSearch}
            />

            <View style={s.chips}>
              <TouchableOpacity style={[s.chip, filter === 'all' && s.chipActive]} onPress={() => setFilter('all')}>
                <Text style={[s.chipText, filter === 'all' && s.chipTextActive]}>All ({items.length})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.chip, filter === 'low' && s.chipActive]} onPress={() => setFilter('low')}>
                <Text style={[s.chipText, filter === 'low' && s.chipTextActive]}>
                  Low stock ({items.filter((p) => p.stock <= p.lowStockAt).length})
                </Text>
              </TouchableOpacity>
            </View>

            {formOpen && (
              <View style={s.form}>
                <View style={s.formHead}>
                  <Text style={s.formTitle}>{editingId ? 'Edit product' : 'Add a product'}</Text>
                  <TouchableOpacity onPress={resetForm}>
                    <Text style={s.cancelText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} placeholder="Product name" placeholderTextColor={theme.colors.muted} value={name} onChangeText={setName} />
                  <TouchableOpacity
                    style={{
                      backgroundColor: theme.colors.sageSoft,
                      borderWidth: 1,
                      borderColor: '#DCE5D5',
                      borderRadius: 11,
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
                <View style={s.row}>
                  <TextInput style={[s.input, s.half]} placeholder="Selling price ₹ *" placeholderTextColor={theme.colors.muted} keyboardType="decimal-pad" value={price} onChangeText={setPrice} />
                  <TextInput style={[s.input, s.half]} placeholder="Cost price ₹ (optional)" placeholderTextColor={theme.colors.muted} keyboardType="decimal-pad" value={purchasePrice} onChangeText={setPurchasePrice} />
                </View>
                <View style={s.row}>
                  <TextInput style={[s.input, s.half]} placeholder="Stock qty * (e.g. 10.5)" placeholderTextColor={theme.colors.muted} keyboardType="decimal-pad" value={stock} onChangeText={setStock} />
                  <TextInput style={[s.input, s.half]} placeholder="Low stock alert at" placeholderTextColor={theme.colors.muted} keyboardType="decimal-pad" value={lowStockAt} onChangeText={setLowStockAt} />
                </View>
                <View style={s.row}>
                  <TextInput style={[s.input, s.half]} placeholder="Unit * (pcs/kg/litre)" placeholderTextColor={theme.colors.muted} value={unit} onChangeText={setUnit} />
                  <TextInput style={[s.input, s.half]} placeholder="SKU / Code (optional)" placeholderTextColor={theme.colors.muted} value={sku} onChangeText={setSku} />
                </View>
                <View style={s.pillRow}>
                  {unitOptions.map((u) => (
                    <TouchableOpacity key={u} style={[s.miniPill, unit === u && s.miniPillActive]} onPress={() => setUnit(u)}>
                      <Text style={[s.miniPillText, unit === u && { color: '#FFF' }]}>{u}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity style={s.primary} onPress={addOrUpdate}>
                  <Text style={s.primaryText}>{editingId ? 'Save changes' : '＋ Save product'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={<Text style={s.empty}>No products match your filter.</Text>}
        renderItem={({ item }) => (
          <View style={s.item}>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{item.name}</Text>
              <Text style={s.meta}>
                {item.sku.startsWith('AUTO-') ? 'No SKU' : item.sku}
                {item.purchasePrice > 0 ? ` · Cost ₹${item.purchasePrice.toFixed(2)}` : ''}
              </Text>
              <View style={s.itemActions}>
                <TouchableOpacity onPress={() => quickRestock(item, 1)}>
                  <Text style={s.restockPill}>+1 {item.unit}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => quickRestock(item, 5)}>
                  <Text style={s.restockPill}>+5 {item.unit}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => startEdit(item)}>
                  <Text style={s.editLink}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDelete(item)}>
                  <Text style={s.deleteLink}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.price}>₹{item.sellingPrice.toFixed(2)}/{item.unit}</Text>
              <Text style={[s.meta, item.stock <= item.lowStockAt && { color: theme.colors.danger, fontWeight: '700' }]}>
                {formatQuantity(item.stock)} {item.unit} left
              </Text>
            </View>
          </View>
        )}
      />
      <Modal visible={scannerOpen} transparent animationType="slide" onRequestClose={() => setScannerOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 18 }}>
          <View style={{ backgroundColor: theme.colors.surface, borderRadius: 18, padding: 14 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.text }}>Scan Product Barcode</Text>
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
                  const existing = items.find((p) => p.sku.toLowerCase() === code.toLowerCase());
                  if (existing) {
                    startEdit(existing);
                    Alert.alert('Product found', `Loaded "${existing.name}" for editing.`);
                  } else {
                    setSku(code);
                    Alert.alert('Barcode scanned', `Barcode "${code}" added. Enter the product name and price to save.`);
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
  headerRow: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingBottom: 10 },
  addToggle: { backgroundColor: theme.colors.primaryDark, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  addToggleText: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  kicker: { fontSize: 10, color: theme.colors.primary, fontWeight: '800', letterSpacing: 1.3 },
  title: { fontSize: 28, fontWeight: '800', color: theme.colors.text, marginTop: 5 },
  sub: { fontSize: 12, color: theme.colors.muted, marginTop: 4 },
  search: { marginHorizontal: 18, marginBottom: 10, backgroundColor: theme.colors.surface, borderRadius: 13, padding: 13, borderWidth: 1, borderColor: theme.colors.border, color: theme.colors.text },
  chips: { flexDirection: 'row', gap: 8, marginHorizontal: 18, marginBottom: 12 },
  chip: { paddingVertical: 7, paddingHorizontal: 13, borderRadius: 999, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  chipActive: { backgroundColor: theme.colors.primaryDark, borderColor: theme.colors.primaryDark },
  chipText: { fontSize: 11, fontWeight: '700', color: theme.colors.text },
  chipTextActive: { color: '#FFF' },
  form: { marginHorizontal: 18, marginBottom: 14, backgroundColor: theme.colors.sageSoft, borderRadius: 18, padding: 15 },
  formHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  formTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  cancelText: { fontSize: 12, fontWeight: '700', color: theme.colors.danger },
  input: { backgroundColor: theme.colors.surface, borderRadius: 11, padding: 12, marginBottom: 9, color: theme.colors.text, borderWidth: 1, borderColor: theme.colors.border, fontSize: 13 },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 9 },
  miniPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  miniPillActive: { backgroundColor: theme.colors.primaryDark, borderColor: theme.colors.primaryDark },
  miniPillText: { fontSize: 11, fontWeight: '700', color: theme.colors.text },
  primary: { backgroundColor: theme.colors.primaryDark, borderRadius: 11, padding: 13, alignItems: 'center', marginTop: 2 },
  primaryText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  item: { marginHorizontal: 18, backgroundColor: theme.colors.surface, padding: 15, borderRadius: 14, marginBottom: 9, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border },
  name: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  meta: { fontSize: 11, color: theme.colors.muted, marginTop: 4 },
  itemActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8, alignItems: 'center' },
  restockPill: { fontSize: 11, fontWeight: '700', color: theme.colors.primaryDark, backgroundColor: theme.colors.sageSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  editLink: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  deleteLink: { fontSize: 12, fontWeight: '700', color: theme.colors.danger },
  price: { fontSize: 14, fontWeight: '800', color: theme.colors.text },
  empty: { textAlign: 'center', color: theme.colors.muted, padding: 25 },
});
