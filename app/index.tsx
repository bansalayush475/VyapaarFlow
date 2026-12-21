import { useCallback, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, RefreshControl, Alert } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { HelpSupportCard } from '../src/components/HelpSupportCard';
import { StatCard } from '../src/components/StatCard';
import {
  getDashboardStats,
  getReportsSummary,
  listCustomers,
  listProducts,
  listSales,
  type SaleHistoryItem,
} from '../src/db/repository';
import { theme } from '../src/constants/theme';
import { DEFAULT_SHOP, formatQuantity, loadShopProfile } from '../src/services/invoice';
import { getSyncStatus, syncWithCloud, type SyncStatus } from '../src/services/sync';
import type { Product } from '../src/types';

export default function Dashboard() {
  const router = useRouter();
  const [stats, setStats] = useState({ todaySales: 0, todayBills: 0, totalProducts: 0, lowStock: 0 });
  const [creditDue, setCreditDue] = useState(0);
  const [customerCount, setCustomerCount] = useState(0);
  const [lowProducts, setLowProducts] = useState<Product[]>([]);
  const [recentBills, setRecentBills] = useState<SaleHistoryItem[]>([]);
  const [businessName, setBusinessName] = useState('');
  const [shopPan, setShopPan] = useState('');
  const [shopGstin, setShopGstin] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [s, p, c, bills, rep, shop, sync] = await Promise.all([
      getDashboardStats(),
      listProducts(),
      listCustomers(),
      listSales(),
      getReportsSummary(),
      loadShopProfile(),
      getSyncStatus(),
    ]);
    setStats(s);
    setLowProducts(p.filter((x) => x.stock <= x.lowStockAt).slice(0, 4));
    setCustomerCount(c.length);
    setRecentBills(bills.slice(0, 3));
    setCreditDue(rep.creditDueTotal);
    setBusinessName(shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name.trim() : '');
    setShopPan((shop.pan ?? '').trim());
    setShopGstin((shop.gstin ?? '').trim());
    setSyncStatus(sync);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const handleSyncPress = async () => {
    if (!syncStatus?.configured || !syncStatus.signedIn) {
      router.push('/settings');
      return;
    }
    setSyncing(true);
    try {
      const result = await syncWithCloud();
      await load();
      Alert.alert('Cloud synced', `Pushed ${result.pushed} change(s) and refreshed ${result.pulled} record(s).`);
    } catch (e: any) {
      Alert.alert('Sync failed', e?.message || 'Please check your internet connection and Supabase settings.');
    } finally {
      setSyncing(false);
    }
  };

  const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const displayBusiness = businessName || 'VyapaarFlow';
  const avatarLetter = displayBusiness.slice(0, 1).toUpperCase();

  let syncLabel = 'Offline mode';
  if (syncStatus?.configured && !syncStatus.signedIn) {
    syncLabel = 'Sign in to sync';
  } else if (syncStatus?.signedIn) {
    syncLabel = syncStatus.pendingCount > 0 ? `${syncStatus.pendingCount} pending sync` : 'Cloud synced';
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.colors.primaryDark} />}
      >
        <View style={styles.top}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.eyebrow}>NAMASKAR!</Text>
            <Text style={styles.title} numberOfLines={2}>{displayBusiness}</Text>
            <View style={styles.badgeRow}>
              {shopPan ? (
                <View style={styles.recordBadge}>
                  <Ionicons name="shield-checkmark" size={12} color={theme.colors.success} />
                  <Text style={styles.recordBadgeText}>PAN: {shopPan}</Text>
                </View>
              ) : null}
              {shopGstin ? (
                <View style={styles.recordBadge}>
                  <Text style={styles.recordBadgeText}>GST: {shopGstin}</Text>
                </View>
              ) : null}
              <TouchableOpacity style={styles.syncPill} onPress={handleSyncPress} disabled={syncing}>
                <View style={[styles.syncDot, syncStatus?.signedIn ? styles.syncDotOnline : styles.syncDotLocal]} />
                <Text style={styles.syncText}>{syncing ? 'Syncing...' : syncLabel}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity style={styles.avatar} onPress={() => router.push('/settings')}>
            <Text style={styles.avatarText}>{avatarLetter}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.salesCard}>
          <View style={styles.salesHead}>
            <View>
              <Text style={styles.salesLabel}>TODAY'S SALES</Text>
              <Text style={styles.salesValue}>{money(stats.todaySales)}</Text>
              <Text style={styles.salesFoot}>{stats.todayBills} bill{stats.todayBills === 1 ? '' : 's'} created today</Text>
            </View>
            <View style={styles.salesBadge}>
              <Ionicons name="trending-up" size={22} color="#DCE5D5" />
            </View>
          </View>

          <View style={styles.heroActions}>
            <TouchableOpacity style={styles.billButton} onPress={() => router.push('/billing')}>
              <Ionicons name="add-circle" size={18} color={theme.colors.primaryDark} />
              <Text style={styles.billButtonText}>Create New Bill</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyButton} onPress={() => router.push('/bills')}>
              <Ionicons name="receipt-outline" size={17} color="#FFFFFF" />
              <Text style={styles.historyButtonText}>Bills</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Business overview</Text>
        <View style={styles.grid}>
          <StatCard label="Products" value={String(stats.totalProducts)} detail="In catalogue" icon="cube-outline" />
          <StatCard
            label="Low stock"
            value={String(stats.lowStock)}
            detail={stats.lowStock > 0 ? 'Restock soon' : 'All healthy'}
            icon="alert-circle-outline"
            tone={stats.lowStock > 0 ? 'warning' : 'success'}
            accent
          />
        </View>
        <View style={styles.grid}>
          <StatCard
            label="Udhar due"
            value={money(creditDue)}
            detail="Pending credit"
            icon="wallet-outline"
            tone={creditDue > 0 ? 'warning' : 'success'}
          />
          <StatCard label="Customers" value={String(customerCount)} detail="Saved directory" icon="people-outline" />
        </View>

        <Text style={styles.sectionTitle}>Quick actions</Text>
        <View style={styles.actions}>
          <Action icon="receipt-outline" title="New Bill" color={theme.colors.primaryDark} bg={theme.colors.sageSoft} onPress={() => router.push('/billing')} />
          <Action icon="cube-outline" title="Inventory" color="#2B6CB0" bg="#EAF2FB" onPress={() => router.push('/products')} />
          <Action icon="people-outline" title="Customers" color="#8C5A1A" bg={theme.colors.amberSoft} onPress={() => router.push('/customers')} />
          <Action icon="bar-chart-outline" title="Reports" color="#1E824C" bg="#E8F6EE" onPress={() => router.push('/reports')} />
        </View>

        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle}>Recent bills</Text>
          <TouchableOpacity onPress={() => router.push('/bills')}>
            <Text style={styles.viewAll}>View all</Text>
          </TouchableOpacity>
        </View>
        {recentBills.length ? (
          recentBills.map((b) => (
            <TouchableOpacity key={b.id} style={styles.recentCard} onPress={() => router.push('/bills')}>
              <View style={styles.recentIcon}>
                <Ionicons name="document-text-outline" size={18} color={theme.colors.primaryDark} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.alertName}>{b.customerName || 'Walk-in Customer'}</Text>
                <Text style={styles.recentMeta}>
                  {b.invoiceNo} · {b.paymentMode.toUpperCase()}
                </Text>
              </View>
              <Text style={styles.recentAmt}>{money(b.total)}</Text>
            </TouchableOpacity>
          ))
        ) : (
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={24} color={theme.colors.muted} />
            <Text style={styles.emptyTitle}>No bills yet</Text>
            <Text style={styles.emptyText}>Tap "Create New Bill" above to generate your first invoice.</Text>
          </View>
        )}

        <View style={[styles.sectionRow, { marginTop: 18 }]}>
          <Text style={styles.sectionTitle}>Stock alerts</Text>
          <TouchableOpacity onPress={() => router.push('/products')}>
            <Text style={styles.viewAll}>Manage</Text>
          </TouchableOpacity>
        </View>
        {lowProducts.length ? (
          lowProducts.map((p) => (
            <TouchableOpacity key={p.id} style={styles.alert} onPress={() => router.push('/products')}>
              <View style={styles.alertDot} />
              <Text style={styles.alertName}>{p.name}</Text>
              <Text style={styles.alertText}>
                {formatQuantity(p.stock)} {p.unit} left
              </Text>
            </TouchableOpacity>
          ))
        ) : (
          <View style={styles.empty}>
            <Ionicons name="checkmark-circle" size={24} color={theme.colors.success} />
            <Text style={styles.emptyTitle}>You're all stocked up</Text>
            <Text style={styles.emptyText}>Products running low will appear here automatically.</Text>
          </View>
        )}
        <View style={{ marginTop: 18 }}>
          <HelpSupportCard shopName={businessName} />
        </View>
        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Action({
  icon,
  title,
  color,
  bg,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  color: string;
  bg: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.action} onPress={onPress}>
      <View style={[styles.actionBadge, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <Text style={styles.actionText}>{title}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 18, paddingBottom: 24 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  eyebrow: { fontSize: 11, letterSpacing: 1.5, color: theme.colors.primary, fontWeight: '800' },
  title: { fontSize: 25, fontWeight: '900', color: theme.colors.text, marginTop: 3 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  recordBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: theme.colors.sageSoft, borderWidth: 1, borderColor: '#D6E2D0', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  recordBadgeText: { fontSize: 10, fontWeight: '800', color: theme.colors.primaryDark },
  syncPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, gap: 5 },
  syncDot: { width: 7, height: 7, borderRadius: 4 },
  syncDotOnline: { backgroundColor: theme.colors.success },
  syncDotLocal: { backgroundColor: theme.colors.warning },
  syncText: { fontSize: 10, fontWeight: '700', color: theme.colors.text },
  avatar: { width: 46, height: 46, borderRadius: 15, backgroundColor: theme.colors.primaryDark, alignItems: 'center', justifyContent: 'center', ...theme.shadow },
  avatarText: { fontSize: 19, fontWeight: '900', color: '#FFFFFF' },
  salesCard: { backgroundColor: theme.colors.primaryDark, borderRadius: theme.radius.xl, padding: 20, marginBottom: 22, ...theme.shadow },
  salesHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  salesLabel: { fontSize: 10, letterSpacing: 1.4, color: '#DCE5D5', fontWeight: '700' },
  salesValue: { fontSize: 34, color: '#FFFFFF', fontWeight: '900', marginTop: 6 },
  salesFoot: { fontSize: 12, color: '#DCE5D5', marginTop: 3 },
  salesBadge: { width: 42, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  billButton: { flex: 1, backgroundColor: '#F6F4ED', paddingVertical: 13, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  billButtonText: { fontWeight: '800', color: theme.colors.primaryDark, fontSize: 13 },
  historyButton: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 16, paddingVertical: 13, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  historyButtonText: { fontWeight: '800', color: '#FFFFFF', fontSize: 13 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.text, marginBottom: 11 },
  grid: { flexDirection: 'row', gap: 11, marginBottom: 11 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 2, marginBottom: 22 },
  action: { width: '48%', backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 11, ...theme.shadow },
  actionBadge: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 13, fontWeight: '800', color: theme.colors.text },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  viewAll: { fontSize: 12, color: theme.colors.primaryDark, fontWeight: '700', marginBottom: 11 },
  recentCard: { backgroundColor: theme.colors.surface, borderRadius: 15, padding: 13, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 11, borderWidth: 1, borderColor: theme.colors.border },
  recentIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: theme.colors.sageSoft, alignItems: 'center', justifyContent: 'center' },
  recentMeta: { fontSize: 11, color: theme.colors.muted, marginTop: 2 },
  recentAmt: { fontSize: 14, fontWeight: '900', color: theme.colors.primaryDark },
  alert: { backgroundColor: theme.colors.surface, borderRadius: 13, padding: 13, marginBottom: 8, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border },
  alertDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.warning, marginRight: 10 },
  alertName: { flex: 1, fontSize: 13, color: theme.colors.text, fontWeight: '700' },
  alertText: { fontSize: 11, fontWeight: '700', color: theme.colors.warning },
  empty: { backgroundColor: theme.colors.surface, borderRadius: 16, padding: 18, alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: theme.colors.text, marginTop: 7 },
  emptyText: { fontSize: 11, color: theme.colors.muted, marginTop: 4, textAlign: 'center' },
});
