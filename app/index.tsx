import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, RefreshControl, Modal, Share } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatCard } from '../src/components/StatCard';
import { getCurrentGreeting } from '../src/constants/greetings';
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
import {
  getReadDeveloperMessageIds,
  listDeveloperMessages,
  markDeveloperMessagesRead,
  type DeveloperMessage,
} from '../src/services/notifications';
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
  const [devMessages, setDevMessages] = useState<DeveloperMessage[]>([]);
  const [readMsgIds, setReadMsgIds] = useState<Set<string>>(new Set());
  const [notifOpen, setNotifOpen] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [closingData, setClosingData] = useState({ cash: 0, upi: 0, card: 0, credit: 0, total: 0, count: 0 });
  const [greeting, setGreeting] = useState(() => getCurrentGreeting());

  useEffect(() => {
    const timer = setInterval(() => setGreeting(getCurrentGreeting()), 10_000);
    return () => clearInterval(timer);
  }, []);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [s, p, c, bills, rep, shop, msgs, readIds] = await Promise.all([
      getDashboardStats(),
      listProducts(),
      listCustomers(),
      listSales(),
      getReportsSummary(),
      loadShopProfile(),
      listDeveloperMessages(),
      getReadDeveloperMessageIds(),
    ]);
    setStats(s);
    setLowProducts(p.filter((x) => x.stock <= x.lowStockAt));
    setCustomerCount(c.length);
    setRecentBills(bills.slice(0, 3));
    setCreditDue(rep.creditDueTotal);
    setBusinessName(shop.name && shop.name !== DEFAULT_SHOP.name ? shop.name.trim() : '');
    setShopPan((shop.pan ?? '').trim());
    setShopGstin((shop.gstin ?? '').trim());
    setDevMessages(msgs);
    setReadMsgIds(readIds);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const unreadDevMessages = devMessages.filter((m) => !readMsgIds.has(m.id));
  const totalBadgeCount = lowProducts.length + unreadDevMessages.length;

  const openNotifications = async () => {
    setNotifOpen(true);
    if (unreadDevMessages.length > 0) {
      const ids = devMessages.map((m) => m.id);
      await markDeveloperMessagesRead(ids);
      setReadMsgIds(new Set([...readMsgIds, ...ids]));
    }
  };

  const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const displayBusiness = businessName || 'VyapaarFlow';
  const avatarLetter = displayBusiness.slice(0, 1).toUpperCase();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.colors.primaryDark} />}
      >
        <View style={styles.top}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.eyebrow}>{greeting}</Text>
            <Text style={styles.title} numberOfLines={2}>{displayBusiness}</Text>
          </View>

          <View style={styles.topRight}>
            <TouchableOpacity style={styles.bellBtn} onPress={openNotifications} accessibilityLabel="Notifications">
              <Ionicons name="notifications-outline" size={22} color={theme.colors.primaryDark} />
              {totalBadgeCount > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>
                    {totalBadgeCount > 9 ? '9+' : String(totalBadgeCount)}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.avatar} onPress={() => router.push('/settings')}>
              <Text style={styles.avatarText}>{avatarLetter}</Text>
            </TouchableOpacity>
          </View>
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
          <View style={[styles.heroActions, { marginTop: 10 }]}>
            <TouchableOpacity
              style={[styles.historyButton, { flex: 1, paddingHorizontal: 12 }]}
              onPress={() => router.push('/customers')}
            >
              <Ionicons name="person-add-outline" size={16} color="#FFFFFF" />
              <Text style={styles.historyButtonText}>Customers</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.historyButton, { flex: 1, paddingHorizontal: 12 }]}
              onPress={() => router.push('/reports')}
            >
              <Ionicons name="bar-chart-outline" size={16} color="#FFFFFF" />
              <Text style={styles.historyButtonText}>Daily Report</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Business overview</Text>
        <View style={styles.grid}>
          <StatCard
            label="Products"
            value={String(stats.totalProducts)}
            detail="Tap to view catalogue"
            icon="cube-outline"
            onPress={() => router.push({ pathname: '/products', params: { filter: 'all' } })}
          />
          <StatCard
            label="Low stock"
            value={String(stats.lowStock)}
            detail={stats.lowStock > 0 ? 'Tap to restock' : 'All healthy'}
            icon="alert-circle-outline"
            tone={stats.lowStock > 0 ? 'warning' : 'success'}
            accent
            onPress={() => router.push({ pathname: '/products', params: { filter: 'low' } })}
          />
        </View>
        <View style={styles.grid}>
          <StatCard
            label="Udhar due"
            value={money(creditDue)}
            detail="Tap to view credit bills"
            icon="wallet-outline"
            tone={creditDue > 0 ? 'warning' : 'success'}
            onPress={() => router.push({ pathname: '/bills', params: { mode: 'credit' } })}
          />
          <StatCard
            label="Customers"
            value={String(customerCount)}
            detail="Tap to open directory"
            icon="people-outline"
            onPress={() => router.push('/customers')}
          />
        </View>

        <Text style={styles.sectionTitle}>Quick actions</Text>
        <View style={styles.actions}>
          <Action icon="receipt-outline" title="New Bill" color={theme.colors.primaryDark} bg={theme.colors.sageSoft} onPress={() => router.push('/billing')} />
          <Action icon="cube-outline" title="Inventory" color="#2B6CB0" bg="#EAF2FB" onPress={() => router.push('/products')} />
          <Action icon="people-outline" title="Customers" color="#8C5A1A" bg={theme.colors.amberSoft} onPress={() => router.push('/customers')} />
          <Action icon="bar-chart-outline" title="Reports" color="#1E824C" bg="#E8F6EE" onPress={() => router.push('/reports')} />
          <Action
            icon="checkmark-done-outline"
            title="Close Day"
            color={theme.colors.primaryDark}
            bg={theme.colors.sageSoft}
            onPress={async () => {
              const todayKey = new Date().toISOString().slice(0, 10);
              const all = await listSales();
              const today = all.filter((s) => s.createdAt.slice(0, 10) === todayKey);
              const acc = { cash: 0, upi: 0, card: 0, credit: 0, total: 0, count: today.length };
              for (const b of today) {
                acc.total += b.total;
                if (b.paymentMode === 'cash') acc.cash += b.total;
                else if (b.paymentMode === 'upi') acc.upi += b.total;
                else if (b.paymentMode === 'card') acc.card += b.total;
                else if (b.paymentMode === 'credit') acc.credit += b.total;
              }
              setClosingData(acc);
              setClosingOpen(true);
            }}
          />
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
          <TouchableOpacity onPress={() => router.push({ pathname: '/products', params: { filter: 'low' } })}>
            <Text style={styles.viewAll}>Manage</Text>
          </TouchableOpacity>
        </View>
        {lowProducts.length ? (
          lowProducts.slice(0, 4).map((p) => (
            <TouchableOpacity
              key={p.id}
              style={styles.alert}
              onPress={() => router.push({ pathname: '/products', params: { filter: 'low' } })}
            >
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
        <View style={{ height: 24 }} />
      </ScrollView>

      <Modal visible={notifOpen} transparent animationType="slide" onRequestClose={() => setNotifOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalKicker}>ALERTS & UPDATES</Text>
                <Text style={styles.modalTitle}>Notifications</Text>
              </View>
              <TouchableOpacity style={styles.closeBtn} onPress={() => setNotifOpen(false)}>
                <Ionicons name="close" size={20} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false}>
              <Text style={styles.notifSection}>Stock alerts ({lowProducts.length})</Text>
              {lowProducts.length > 0 ? (
                lowProducts.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={styles.notifItem}
                    onPress={() => {
                      setNotifOpen(false);
                      router.push({ pathname: '/products', params: { filter: 'low' } });
                    }}
                  >
                    <View style={[styles.notifIcon, { backgroundColor: theme.colors.amberSoft }]}>
                      <Ionicons name="warning-outline" size={17} color={theme.colors.warning} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.notifTitle}>{p.name}</Text>
                      <Text style={styles.notifBody}>
                        Only {formatQuantity(p.stock)} {p.unit} left (alert at {formatQuantity(p.lowStockAt)} {p.unit}). Tap to restock.
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
              ) : (
                <View style={styles.notifEmpty}>
                  <Text style={styles.notifBody}>All products have healthy stock levels.</Text>
                </View>
              )}

              <Text style={[styles.notifSection, { marginTop: 14 }]}>
                Developer messages ({devMessages.length})
              </Text>
              {devMessages.map((msg) => {
                const isAlert = msg.level === 'alert';
                const isUpdate = msg.level === 'update';
                return (
                  <View key={msg.id} style={styles.notifItem}>
                    <View
                      style={[
                        styles.notifIcon,
                        {
                          backgroundColor: isAlert
                            ? theme.colors.peach
                            : isUpdate
                            ? theme.colors.sageSoft
                            : '#EAF2FB',
                        },
                      ]}
                    >
                      <Ionicons
                        name={isAlert ? 'megaphone-outline' : isUpdate ? 'sparkles-outline' : 'information-circle-outline'}
                        size={17}
                        color={isAlert ? theme.colors.danger : isUpdate ? theme.colors.primaryDark : '#2B6CB0'}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.notifTitle}>{msg.title}</Text>
                      <Text style={styles.notifBody}>{msg.body}</Text>
                      <Text style={styles.notifDate}>
                        {new Date(msg.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal visible={closingOpen} transparent animationType="slide" onRequestClose={() => setClosingOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Daily Closing Summary</Text>
              <TouchableOpacity onPress={() => setClosingOpen(false)}>
                <Ionicons name="close" size={22} color={theme.colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={styles.recentMeta}>
              {displayBusiness} · {new Date().toLocaleDateString('en-IN')} ({closingData.count} bills)
            </Text>
            <View style={{ marginTop: 12, gap: 8 }}>
              <View style={styles.sectionRow}><Text style={styles.alertName}>Cash</Text><Text style={styles.recentAmt}>{money(closingData.cash)}</Text></View>
              <View style={styles.sectionRow}><Text style={styles.alertName}>UPI</Text><Text style={styles.recentAmt}>{money(closingData.upi)}</Text></View>
              <View style={styles.sectionRow}><Text style={styles.alertName}>Card</Text><Text style={styles.recentAmt}>{money(closingData.card)}</Text></View>
              <View style={styles.sectionRow}><Text style={styles.alertName}>Udhar (Credit)</Text><Text style={[styles.recentAmt, { color: theme.colors.warning }]}>{money(closingData.credit)}</Text></View>
              <View style={[styles.sectionRow, { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 8, marginTop: 4 }]}>
                <Text style={styles.modalTitle}>Total Sales</Text>
                <Text style={[styles.modalTitle, { color: theme.colors.primaryDark }]}>{money(closingData.total)}</Text>
              </View>
            </View>
            <TouchableOpacity
              style={{
                backgroundColor: theme.colors.primaryDark,
                borderRadius: 12,
                paddingVertical: 13,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginTop: 16,
              }}
              onPress={() =>
                Share.share({
                  title: `${displayBusiness} - Daily Closing`,
                  message: `*${displayBusiness} - Daily Closing (${new Date().toLocaleDateString('en-IN')})*\nBills: ${closingData.count}\nCash: ${money(closingData.cash)}\nUPI: ${money(closingData.upi)}\nCard: ${money(closingData.card)}\nUdhar: ${money(closingData.credit)}\n*Total: ${money(closingData.total)}*`,
                })
              }
            >
              <Ionicons name="share-outline" size={16} color="#FFF" />
              <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 13 }}>Share Closing Summary</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  eyebrow: { fontSize: 18, letterSpacing: 0.4, color: theme.colors.primaryDark, fontWeight: '900', marginBottom: 2 },
  title: { fontSize: 25, fontWeight: '900', color: theme.colors.text, marginTop: 3 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  recordBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: theme.colors.sageSoft, borderWidth: 1, borderColor: '#D6E2D0', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  recordBadgeText: { fontSize: 10, fontWeight: '800', color: theme.colors.primaryDark },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  bellBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, alignItems: 'center', justifyContent: 'center', ...theme.shadow },
  bellBadge: { position: 'absolute', top: -4, right: -4, minWidth: 19, height: 19, borderRadius: 999, backgroundColor: theme.colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 1.5, borderColor: theme.colors.background },
  bellBadgeText: { color: '#FFF', fontSize: 10, fontWeight: '900' },
  avatar: { width: 46, height: 46, borderRadius: 15, backgroundColor: theme.colors.primaryDark, alignItems: 'center', justifyContent: 'center', ...theme.shadow },
  avatarText: { fontSize: 19, fontWeight: '900', color: '#FFFFFF' },
  salesCard: { backgroundColor: theme.colors.primaryDark, borderRadius: theme.radius.xl, padding: 20, marginBottom: 22, ...theme.shadow },
  salesHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  salesLabel: { fontSize: 10, letterSpacing: 1.4, color: '#DCE5D5', fontWeight: '700' },
  salesValue: { fontSize: 34, color: '#FFFFFF', fontWeight: '900', marginTop: 6 },
  salesFoot: { fontSize: 12, color: '#DCE5D5', marginTop: 3 },
  salesBadge: { width: 42, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  billButton: { flex: 1, backgroundColor: '#FFFFFF', paddingVertical: 13, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, ...theme.shadow },
  billButtonText: { fontWeight: '800', color: theme.colors.primaryDark, fontSize: 13.5 },
  historyButton: { backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(30, 36, 28, 0.45)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: theme.colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 28, borderTopWidth: 1, borderColor: theme.colors.border },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalKicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: theme.colors.primary },
  modalTitle: { fontSize: 22, fontWeight: '900', color: theme.colors.text, marginTop: 2 },
  closeBtn: { width: 36, height: 36, borderRadius: 12, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, alignItems: 'center', justifyContent: 'center' },
  notifSection: { fontSize: 12, fontWeight: '800', color: theme.colors.muted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 },
  notifItem: { backgroundColor: theme.colors.surface, borderRadius: 15, padding: 13, borderWidth: 1, borderColor: theme.colors.border, flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginBottom: 8 },
  notifIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  notifTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.text },
  notifBody: { fontSize: 12, color: theme.colors.muted, lineHeight: 17, marginTop: 3 },
  notifDate: { fontSize: 10, color: theme.colors.muted, marginTop: 5 },
  notifEmpty: { backgroundColor: theme.colors.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: theme.colors.border },
});
