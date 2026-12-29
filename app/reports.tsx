import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Share, Alert } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../src/constants/theme';
import { getReportsSummary, type ReportsSummary } from '../src/db/repository';
import { formatQuantity, loadShopProfile, shareReportPdf } from '../src/services/invoice';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function Reports() {
  const router = useRouter();
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setSummary(await getReportsSummary());
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const handleShareReport = async () => {
    if (!summary) return;
    const shop = await loadShopProfile();
    const lines = [
      `*${shop.name} - Business Report*`,
      `Today: ${money(summary.todayTotal)} (${summary.todayCount} bills)`,
      `Last 7 days: ${money(summary.weekTotal)} (${summary.weekCount} bills)`,
      `This month: ${money(summary.monthTotal)} (${summary.monthCount} bills)`,
      `All time: ${money(summary.allTimeTotal)} (${summary.allTimeCount} bills)`,
      `Pending Credit (Udhar): ${money(summary.creditDueTotal)}`,
      summary.hasCostData ? `Estimated Profit: ${money(summary.estimatedProfit)}` : '',
      `Inventory Value: ${money(summary.stockValuation)} (${summary.lowStockCount} low stock)`,
    ].filter(Boolean);
    await Share.share({ title: `${shop.name} Report`, message: lines.join('\n') });
  };

  const handleExportReportPdf = async (mode: 'today' | 'all' = 'all') => {
    if (!summary) return;
    try {
      const shop = await loadShopProfile();
      const isToday = mode === 'today';
      const total = isToday ? summary.todayTotal : summary.allTimeTotal;
      const count = isToday ? summary.todayCount : summary.allTimeCount;
      await shareReportPdf(
        {
          periodLabel: isToday ? 'Today' : 'All Time',
          totalSales: total,
          billCount: count,
          averageBill: count ? total / count : 0,
          creditDueTotal: summary.creditDueTotal,
          estimatedProfit: summary.estimatedProfit,
          hasCostData: summary.hasCostData,
          inventoryValue: summary.stockValuation,
          lowStockCount: summary.lowStockCount,
          byPayment: summary.paymentBreakdown.map((p) => ({
            paymentMode: p.mode,
            total: p.total,
            count: p.count,
          })),
          topProducts: summary.topProducts.map((p) => ({
            name: p.name,
            qty: p.quantity,
            revenue: p.revenue,
          })),
        },
        shop
      );
    } catch (e: any) {
      Alert.alert('Report PDF failed', e?.message || 'Could not generate report PDF.');
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <View style={s.headRow}>
          <TouchableOpacity
            onPress={() => router.push('/')}
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              backgroundColor: theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 10,
            }}
            accessibilityLabel="Back to Home"
          >
            <Ionicons name="arrow-back" size={20} color={theme.colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>KNOW YOUR BUSINESS</Text>
            <Text style={s.title}>Reports</Text>
            <Text style={s.sub}>Sales, Udhar due, profit estimates, and inventory value.</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
          <TouchableOpacity style={[s.shareSummaryBtn, { flex: 1, alignItems: 'center' }]} onPress={() => handleExportReportPdf('today')}>
            <Text style={s.shareSummaryText}>Today PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.shareSummaryBtn, { flex: 1, alignItems: 'center' }]} onPress={() => handleExportReportPdf('all')}>
            <Text style={s.shareSummaryText}>Full PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.shareSummaryBtn, { flex: 1, alignItems: 'center' }]} onPress={handleShareReport}>
            <Text style={s.shareSummaryText}>Share</Text>
          </TouchableOpacity>
        </View>

        <View style={s.grid}>
          <PeriodCard label="Today" total={summary?.todayTotal ?? 0} count={summary?.todayCount ?? 0} accent />
          <PeriodCard label="Last 7 days" total={summary?.weekTotal ?? 0} count={summary?.weekCount ?? 0} />
        </View>
        <View style={s.grid}>
          <PeriodCard label="This month" total={summary?.monthTotal ?? 0} count={summary?.monthCount ?? 0} />
          <PeriodCard label="All time" total={summary?.allTimeTotal ?? 0} count={summary?.allTimeCount ?? 0} />
        </View>

        <View style={s.grid}>
          <View style={s.metricBox}>
            <Text style={s.metricLabel}>UDHAR / CREDIT DUE</Text>
            <Text style={[s.metricValue, (summary?.creditDueTotal ?? 0) > 0 && { color: theme.colors.warning }]}>
              {money(summary?.creditDueTotal ?? 0)}
            </Text>
            <Text style={s.meta}>Settle anytime in Bill history</Text>
          </View>
          <View style={s.metricBox}>
            <Text style={s.metricLabel}>ESTIMATED PROFIT</Text>
            <Text style={[s.metricValue, { color: theme.colors.success }]}>
              {summary?.hasCostData ? money(summary.estimatedProfit) : '—'}
            </Text>
            <Text style={s.meta}>
              {summary?.hasCostData ? 'From products with cost price' : 'Add cost price in Products'}
            </Text>
          </View>
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>Payment breakdown</Text>
          {(summary?.paymentBreakdown ?? []).map((row) => (
            <View key={row.mode} style={s.row}>
              <Text style={s.rowLabel}>{row.mode.toUpperCase()} ({row.count})</Text>
              <Text style={s.rowValue}>{money(row.total)}</Text>
            </View>
          ))}
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>Top selling products</Text>
          {summary?.topProducts.length ? (
            summary.topProducts.map((p, idx) => (
              <View key={`${p.name}-${idx}`} style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowLabel}>{p.name}</Text>
                  <Text style={s.meta}>{formatQuantity(p.quantity)} sold</Text>
                </View>
                <Text style={s.rowValue}>{money(p.revenue)}</Text>
              </View>
            ))
          ) : (
            <Text style={s.body}>Complete a bill to see your top selling items.</Text>
          )}
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>Inventory valuation</Text>
          <View style={s.row}>
            <Text style={s.rowLabel}>Catalog products</Text>
            <Text style={s.rowValue}>{summary?.productCount ?? 0}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.rowLabel}>Low stock alerts</Text>
            <Text style={[s.rowValue, (summary?.lowStockCount ?? 0) > 0 && { color: theme.colors.warning }]}>
              {summary?.lowStockCount ?? 0}
            </Text>
          </View>
          <View style={[s.row, { borderBottomWidth: 0 }]}>
            <Text style={s.rowLabel}>Stock selling value</Text>
            <Text style={s.rowValue}>{money(summary?.stockValuation ?? 0)}</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PeriodCard({ label, total, count, accent = false }: { label: string; total: number; count: number; accent?: boolean }) {
  return (
    <View style={[s.periodCard, accent && s.periodAccent]}>
      <Text style={[s.periodLabel, accent && { color: '#DCE5D5' }]}>{label.toUpperCase()}</Text>
      <Text style={[s.periodValue, accent && { color: '#FFF' }]}>{money(total)}</Text>
      <Text style={[s.periodCount, accent && { color: '#E2E9DD' }]}>{count} bill{count === 1 ? '' : 's'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 18, paddingBottom: 30 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  kicker: { fontSize: 10, color: theme.colors.primary, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 28, fontWeight: '800', color: theme.colors.text, marginTop: 5 },
  sub: { fontSize: 12, color: theme.colors.muted, marginTop: 4 },
  shareSummaryBtn: { backgroundColor: theme.colors.sageSoft, borderWidth: 1, borderColor: '#DCE5D5', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 11 },
  shareSummaryText: { fontSize: 12, fontWeight: '800', color: theme.colors.primaryDark },
  grid: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  periodCard: { flex: 1, backgroundColor: theme.colors.surface, borderRadius: 18, padding: 15, borderWidth: 1, borderColor: theme.colors.border },
  periodAccent: { backgroundColor: theme.colors.primaryDark, borderColor: theme.colors.primaryDark },
  periodLabel: { fontSize: 10, fontWeight: '800', color: theme.colors.muted, letterSpacing: 1 },
  periodValue: { fontSize: 21, fontWeight: '800', color: theme.colors.text, marginTop: 6 },
  periodCount: { fontSize: 11, color: theme.colors.muted, marginTop: 4 },
  metricBox: { flex: 1, backgroundColor: theme.colors.surface, borderRadius: 18, padding: 15, borderWidth: 1, borderColor: theme.colors.border },
  metricLabel: { fontSize: 10, fontWeight: '800', color: theme.colors.muted, letterSpacing: 0.9 },
  metricValue: { fontSize: 20, fontWeight: '800', color: theme.colors.text, marginTop: 6 },
  card: { marginTop: 10, padding: 17, backgroundColor: theme.colors.surface, borderRadius: 18, borderWidth: 1, borderColor: theme.colors.border },
  cardTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginBottom: 8 },
  body: { fontSize: 12, lineHeight: 19, color: theme.colors.muted },
  meta: { fontSize: 11, color: theme.colors.muted, marginTop: 3 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  rowLabel: { fontSize: 13, fontWeight: '600', color: theme.colors.text },
  rowValue: { fontSize: 13, fontWeight: '800', color: theme.colors.primaryDark },
  syncBtn: { backgroundColor: theme.colors.primaryDark, borderRadius: 11, padding: 12, alignItems: 'center', marginTop: 12 },
  syncBtnText: { color: '#FFF', fontWeight: '800', fontSize: 12 },
});
