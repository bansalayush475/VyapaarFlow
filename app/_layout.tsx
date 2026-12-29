import { Tabs } from 'expo-router';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useState } from 'react';
import { View, ActivityIndicator, Alert, Text, StyleSheet, Image } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { initializeDatabase } from '../src/db/database';
import { theme } from '../src/constants/theme';
import { getAppLanguage, STRINGS, type AppLanguage } from '../src/constants/i18n';
import { getAppLockPin, PinLockGate } from '../src/components/PinLockGate';
import { ShopAuthGate } from '../src/components/ShopAuthGate';
import { DEFAULT_SHOP, loadShopProfile, type InvoiceShop } from '../src/services/invoice';
import { runAutoBackup } from '../src/services/backup';
import { applyOtaUpdate, checkForAppUpdates, openApkDownload } from '../src/services/updates';
import { supabase } from '../src/services/supabase';
import {
  getSyncStatus,
  handleAuthCallbackUrl,
  isOfflineModeApproved,
  isShopRecordComplete,
  type SyncStatus,
} from '../src/services/sync';

const icons: Record<string, { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }> = {
  index: { active: 'home', inactive: 'home-outline' },
  products: { active: 'cube', inactive: 'cube-outline' },
  billing: { active: 'add-circle', inactive: 'add-circle-outline' },
  customers: { active: 'people', inactive: 'people-outline' },
  bills: { active: 'document-text', inactive: 'document-text-outline' },
  reports: { active: 'bar-chart', inactive: 'bar-chart-outline' },
  settings: { active: 'settings', inactive: 'settings-outline' },
};

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <RootLayoutInner />
    </SafeAreaProvider>
  );
}

function RootLayoutInner() {
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [offlineApproved, setOfflineApproved] = useState(false);
  const [shopProfile, setShopProfile] = useState<InvoiceShop>(DEFAULT_SHOP);
  const [language, setLanguage] = useState<AppLanguage>('en');
  const [appPin, setAppPin] = useState<string | null>(null);
  const [pinUnlocked, setPinUnlocked] = useState(false);

  const refreshGateState = useCallback(async () => {
    const [status, profile, offline, lang, pin] = await Promise.all([
      getSyncStatus(),
      loadShopProfile(),
      isOfflineModeApproved(),
      getAppLanguage(),
      getAppLockPin(),
    ]);
    setSyncStatus(status);
    setShopProfile(profile);
    setOfflineApproved(offline);
    setLanguage(lang);
    setAppPin(pin);
  }, []);

  useEffect(() => {
    Promise.all([initializeDatabase(), refreshGateState()])
      .then(() => {
        setReady(true);
        runAutoBackup().catch(() => {});
        checkForAppUpdates()
          .then((status) => {
            if (status.otaAvailable) {
              Alert.alert(
                'Update available',
                'A new version of VyapaarFlow is ready. Apply now to get the latest features?',
                [
                  { text: 'Later', style: 'cancel' },
                  {
                    text: 'Update Now',
                    onPress: () => {
                      applyOtaUpdate().catch(() =>
                        Alert.alert('Update failed', 'Please check your internet connection and try again.')
                      );
                    },
                  },
                ]
              );
            } else if (status.newerApkAvailable && status.apkDownloadUrl) {
              Alert.alert(
                `New APK v${status.latestApkVersion}`,
                status.apkNotes || 'A newer APK version is available to install.',
                [
                  { text: 'Later', style: 'cancel' },
                  { text: 'Download APK', onPress: () => openApkDownload(status.apkDownloadUrl!) },
                ]
              );
            }
          })
          .catch(() => {});
      })
      .catch(console.error);
  }, [refreshGateState]);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange(() => {
      refreshGateState().catch(() => {});
    });
    return () => data.subscription.unsubscribe();
  }, [refreshGateState]);

  useEffect(() => {
    const processUrl = (url: string | null) => {
      if (!url) return;
      handleAuthCallbackUrl(url)
        .then(async (res) => {
          if (res.handled) {
            await refreshGateState();
            Alert.alert('Verified', res.message || 'Your shop email is verified.');
          }
        })
        .catch((e: any) =>
          Alert.alert('Verification link failed', e?.message || 'Try signing in or entering the verification code.')
        );
    };

    Linking.getInitialURL().then(processUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => processUrl(url));
    return () => sub.remove();
  }, [refreshGateState]);

  if (!ready || !syncStatus) {
    return (
      <View style={styles.splash}>
        <View style={styles.splashCenter}>
          <View style={styles.splashGlow}>
            <View style={styles.splashIcon}>
              <Image
                source={require('../assets/adaptive-icon.png')}
                style={{ width: 64, height: 64 }}
                resizeMode="contain"
              />
            </View>
          </View>
          <Text style={styles.splashTitle}>VyapaarFlow</Text>
          <Text style={styles.splashSub}>Smart Billing · Inventory · Cloud Sync</Text>
          <ActivityIndicator color="#DCEFE3" size="small" style={{ marginTop: 26 }} />
          <Text style={styles.splashHint}>Preparing your business workspace...</Text>
        </View>
        <View style={styles.splashFoot}>
          <Ionicons name="shield-checkmark-outline" size={14} color="#9AC4AC" />
          <Text style={styles.splashFootText}>Offline-first · Secure &amp; Fast</Text>
        </View>
      </View>
    );
  }

  if (syncStatus.configured && !syncStatus.signedIn && !offlineApproved) {
    return (
      <ShopAuthGate
        mode="auth"
        initialProfile={shopProfile}
        onComplete={refreshGateState}
      />
    );
  }

  if (!isShopRecordComplete(shopProfile)) {
    return (
      <ShopAuthGate
        mode="complete-profile"
        initialProfile={shopProfile}
        signedInEmail={syncStatus.email}
        onComplete={refreshGateState}
      />
    );
  }

  if (appPin && !pinUnlocked) {
    return (
      <PinLockGate
        expectedPin={appPin}
        language={language}
        onUnlock={() => setPinUnlocked(true)}
      />
    );
  }

  const t = STRINGS[language] ?? STRINGS.en;
  const bottomPad = Math.max(insets.bottom, 8);

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        sceneStyle: { backgroundColor: theme.colors.background },
        tabBarActiveTintColor: theme.colors.primaryDark,
        tabBarInactiveTintColor: theme.colors.muted,
        tabBarStyle: {
          height: 62 + bottomPad,
          paddingTop: 6,
          paddingBottom: bottomPad,
          backgroundColor: theme.colors.surface,
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
          elevation: 10,
        },
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '800', marginTop: 1 },
        tabBarIcon: ({ color, size, focused }) => {
          const pair = icons[route.name];
          const iconName = pair ? (focused ? pair.active : pair.inactive) : 'ellipse-outline';
          const isBill = route.name === 'billing';
          const iconSize = isBill ? size + 5 : size;
          return (
            <View
              style={{
                paddingHorizontal: focused ? 14 : 6,
                paddingVertical: 3,
                borderRadius: 999,
                backgroundColor: focused ? theme.colors.sageSoft : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons
                name={iconName}
                size={iconSize}
                color={isBill && focused ? theme.colors.primaryDark : typeof color === 'string' ? color : theme.colors.muted}
              />
            </View>
          );
        },
      })}
    >
      <Tabs.Screen name="index" options={{ title: t.tabHome }} />
      <Tabs.Screen name="products" options={{ title: t.tabStock }} />
      <Tabs.Screen name="billing" options={{ title: t.tabBill }} />
      <Tabs.Screen name="bills" options={{ title: t.tabBills }} />
      <Tabs.Screen name="settings" options={{ title: t.tabSettings }} />
      {/* Secondary screens hidden from bottom bar (still navigable via router.push) */}
      <Tabs.Screen
        name="customers"
        options={{
          title: t.tabCustomers,
          tabBarButton: () => null,
          tabBarItemStyle: { display: 'none' },
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: t.tabReports,
          tabBarButton: () => null,
          tabBarItemStyle: { display: 'none' },
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: theme.colors.primaryDeep, padding: 28, justifyContent: 'space-between', alignItems: 'center' },
  splashCenter: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  splashGlow: { width: 112, height: 112, borderRadius: 34, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  splashIcon: { width: 84, height: 84, borderRadius: 26, backgroundColor: theme.colors.primaryDark, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center', ...theme.shadow },
  splashTitle: { fontSize: 30, fontWeight: '900', color: '#FFFFFF', letterSpacing: 0.4 },
  splashSub: { fontSize: 12.5, color: '#B8D8C6', fontWeight: '600', marginTop: 6, letterSpacing: 0.3 },
  splashHint: { fontSize: 11.5, color: '#8CB49E', marginTop: 10 },
  splashFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 14 },
  splashFootText: { fontSize: 11.5, color: '#9AC4AC', fontWeight: '600', letterSpacing: 0.2 },
});
