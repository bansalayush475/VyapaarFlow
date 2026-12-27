import { useCallback, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert, Switch } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../src/constants/theme';
import { BUSINESS_TYPES } from '../src/constants/businessTypes';
import { HelpSupportCard } from '../src/components/HelpSupportCard';
import { exportBackupToFile, restoreBackupFromFile, runAutoBackup } from '../src/services/backup';
import { applyOtaUpdate, checkForAppUpdates, openApkDownload } from '../src/services/updates';
import { DEFAULT_INVOICE_TERMS, DEFAULT_SHOP, SHOP_STORAGE_KEY, loadShopProfile, type InvoiceShop } from '../src/services/invoice';
import { isEmailJsOtpConfigured, sendEmailJsOtp, verifyEmailJsOtp } from '../src/services/emailOtp';
import {
  getSyncStatus,
  resendVerificationEmail,
  signInShop,
  signOutShop,
  signUpShop,
  syncShopProfileToCloud,
  syncWithCloud,
  updateShopPassword,
  verifyEmailOtp,
  type SyncStatus,
} from '../src/services/sync';
import { isValidGstin, isValidPan, isValidPhone, normalizeGstin, normalizePan, normalizePhone } from '../src/utils/validation';

const fields: {
  key: keyof InvoiceShop;
  label: string;
  placeholder: string;
  autoCaps?: 'characters' | 'none' | 'sentences';
  maxLength?: number;
  keyboardType?: 'default' | 'phone-pad';
}[] = [
  { key: 'name', label: 'Shop / Business name *', placeholder: 'Your shop name' },
  { key: 'pan', label: 'Owner PAN number * (Mandatory)', placeholder: 'ABCDE1234F', autoCaps: 'characters', maxLength: 10 },
  { key: 'phone', label: 'Shop mobile / phone * (10 digits)', placeholder: '10-digit shop contact number', keyboardType: 'phone-pad', maxLength: 10 },
  { key: 'address', label: 'Shop address *', placeholder: 'Street, village/city, PIN' },
  { key: 'gstin', label: 'GSTIN (optional)', placeholder: '15-character GSTIN', autoCaps: 'characters', maxLength: 15 },
  { key: 'upiId', label: 'UPI ID', placeholder: 'shop@upi', autoCaps: 'none' },
  { key: 'bankName', label: 'Bank name', placeholder: 'Bank name' },
  { key: 'accountNo', label: 'Bank account number', placeholder: 'Account number' },
  { key: 'ifsc', label: 'IFSC code', placeholder: 'Bank IFSC', autoCaps: 'characters' },
  { key: 'invoicePrefix', label: 'Invoice prefix (fixed for every bill)', placeholder: 'INV-', autoCaps: 'characters' },
  { key: 'termsText', label: 'Invoice Terms & Conditions (fixed for every bill)', placeholder: DEFAULT_INVOICE_TERMS },
];

export default function Settings() {
  const [profile, setProfile] = useState<InvoiceShop>(DEFAULT_SHOP);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [verifySource, setVerifySource] = useState<'emailjs' | 'supabase' | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [loadedProfile, status] = await Promise.all([loadShopProfile(), getSyncStatus()]);
      setProfile(loadedProfile);
      setSyncStatus(status);
    } catch {
      Alert.alert('Could not load settings');
    }
  }, []);

  useFocusEffect(useCallback(() => { loadAll(); }, [loadAll]));

  const update = (key: keyof InvoiceShop, value: string) => {
    const formatted =
      key === 'pan' ? normalizePan(value) : key === 'gstin' ? normalizeGstin(value) : value;
    setProfile((old) => ({ ...old, [key]: formatted }));
  };

  const saveShop = async () => {
    const cleanName = profile.name.trim();
    const cleanAddress = profile.address.trim();
    const cleanPhone = (profile.phone ?? '').trim();
    const cleanPan = normalizePan(profile.pan ?? '');
    const cleanGstin = normalizeGstin(profile.gstin ?? '');

    if (!cleanName || cleanName === DEFAULT_SHOP.name) {
      Alert.alert('Shop name required', 'Please enter your business name.');
      return;
    }
    if (!isValidPan(cleanPan)) {
      Alert.alert('Valid PAN required', 'Owner PAN number is mandatory (10 characters, e.g. ABCDE1234F).');
      return;
    }
    if (!isValidPhone(cleanPhone)) {
      Alert.alert('Valid phone required', 'Please enter a valid 10-digit shop phone number.');
      return;
    }
    if (!cleanAddress || cleanAddress === DEFAULT_SHOP.address) {
      Alert.alert('Shop address required', 'Please enter your shop address.');
      return;
    }
    if (!isValidGstin(cleanGstin)) {
      Alert.alert('Invalid GSTIN', 'Leave GSTIN blank for non-GST shops, or enter a valid 15-character GSTIN.');
      return;
    }

    const cleanProfile: InvoiceShop = {
      ...profile,
      name: cleanName,
      address: cleanAddress,
      phone: cleanPhone,
      pan: cleanPan,
      gstin: cleanGstin,
    };

    try {
      await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(cleanProfile));
      setProfile(cleanProfile);
      await syncShopProfileToCloud(cleanProfile).catch(() => {});
      Alert.alert('Settings saved', 'Your verified shop record & PAN will appear on Home and invoices.');
    } catch {
      Alert.alert('Save failed', 'Please try again.');
    }
  };

  const confirmSignOut = () => {
    const pendingMsg = syncStatus?.pendingCount
      ? `You have ${syncStatus.pendingCount} unsynced change(s). Sync first, or signing out will clear cached shop data from this device.`
      : 'Signing out returns to the shop login screen and clears cached shop data from this device.';
    Alert.alert('Sign out of Shop Account', pendingMsg, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await signOutShop();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const handleSyncNow = async () => {
    setBusy(true);
    try {
      const res = await syncWithCloud();
      await loadAll();
      Alert.alert('Cloud synced', `Pushed ${res.pushed} change(s) and refreshed ${res.pulled} record(s).`);
    } catch (e: any) {
      Alert.alert('Sync failed', e?.message || 'Please check your internet connection.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudAuth = async (mode: 'signin' | 'signup') => {
    if (!email.trim() || password.length < 6) {
      Alert.alert('Check login details', 'Enter your shop email and password (at least 6 characters).');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        const res = await signInShop(email, password);
        setPassword('');
        setPendingVerifyEmail('');
        setVerifySource(null);
        await loadAll();
        Alert.alert('Connected & synced', `Pushed ${res.pushed} change(s) and pulled ${res.pulled} record(s).`);
      } else {
        if (isEmailJsOtpConfigured()) {
          await sendEmailJsOtp(email, profile.name);
          setPendingVerifyEmail(email.trim());
          setVerifySource('emailjs');
          Alert.alert('OTP Sent', `A 6-digit OTP was sent to ${email.trim()}. Enter it below to register.`);
          return;
        }
        const res = await signUpShop(email, password, profile);
        await loadAll();
        if (res.needsConfirmation) {
          setPendingVerifyEmail(email.trim());
          setVerifySource('supabase');
          Alert.alert('Verification email sent', `Check ${email.trim()} (including Spam) or enter the verification code below.`);
        } else {
          setPassword('');
          Alert.alert('Shop connected', 'Your shop cloud account is ready and synced.');
        }
      }
    } catch (e: any) {
      const msg = e?.message || 'Cloud login failed.';
      if (/email not confirmed/i.test(msg)) {
        setPendingVerifyEmail(email.trim());
        setVerifySource('supabase');
      }
      Alert.alert('Cloud login failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    const target = (pendingVerifyEmail || email).trim();
    if (!target || !otpCode.trim()) return;
    setBusy(true);
    try {
      if (verifySource === 'emailjs') {
        if (!verifyEmailJsOtp(target, otpCode)) {
          Alert.alert('Invalid OTP', 'The 6-digit OTP is incorrect or expired.');
          return;
        }
        const res = await signUpShop(email, password, profile);
        setOtpCode('');
        setPendingVerifyEmail('');
        setVerifySource(null);
        if (res.needsConfirmation) {
          Alert.alert('Turn off Confirm email in Supabase', 'OTP verified, but Supabase still requires Confirm email OFF for instant login.');
        } else {
          setPassword('');
          await loadAll();
          Alert.alert('Shop connected', `Pushed ${res.pushed} change(s) and synced your shop.`);
        }
        return;
      }
      const res = await verifyEmailOtp(target, otpCode);
      setOtpCode('');
      setPassword('');
      setPendingVerifyEmail('');
      setVerifySource(null);
      await loadAll();
      Alert.alert('Verified & synced', `Pushed ${res.pushed} change(s) and pulled ${res.pulled} record(s).`);
    } catch (e: any) {
      Alert.alert('Verification failed', e?.message || 'Invalid or expired code.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    const target = (pendingVerifyEmail || email).trim();
    if (!target) return;
    setBusy(true);
    try {
      if (verifySource === 'emailjs' || isEmailJsOtpConfigured()) {
        await sendEmailJsOtp(target, profile.name);
        setVerifySource('emailjs');
        Alert.alert('OTP Sent', `A new 6-digit OTP was sent to ${target}.`);
      } else {
        await resendVerificationEmail(target);
        Alert.alert('Sent', `Verification email sent to ${target}.`);
      }
    } catch (e: any) {
      Alert.alert('Resend failed', e?.message || 'Please wait before trying again.');
    } finally {
      setBusy(false);
    }
  };

  const panValid = isValidPan(profile.pan ?? '');

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.kicker}>SHOP PROFILE & COMPLIANCE</Text>
        <Text style={s.title}>Shop settings</Text>
        <Text style={s.sub}>Accurate shop details & owner PAN are stored for invoices and records.</Text>

        <View style={s.card}>
          <View style={s.panStatusRow}>
            <Ionicons
              name={panValid ? 'shield-checkmark' : 'alert-circle'}
              size={18}
              color={panValid ? theme.colors.success : theme.colors.warning}
            />
            <Text style={[s.panStatusText, { color: panValid ? theme.colors.success : theme.colors.warning }]}>
              {panValid ? `Owner PAN Verified Format (${profile.pan})` : 'Owner PAN Number Required (ABCDE1234F)'}
            </Text>
          </View>

          <Text style={s.label}>Business Type</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {BUSINESS_TYPES.map((bt) => {
              const active = (profile.businessType || 'retail') === bt.id;
              return (
                <TouchableOpacity
                  key={bt.id}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.primaryDark : theme.colors.border,
                    backgroundColor: active ? theme.colors.primaryDark : theme.colors.background,
                  }}
                  onPress={() => setProfile((prev) => ({ ...prev, businessType: bt.id }))}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#FFF' : theme.colors.text }}>
                    {bt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {fields.map((f) => (
            <View key={f.key}>
              <Text style={s.label}>{f.label}</Text>
              <TextInput
                style={s.input}
                value={String(profile[f.key] || '')}
                onChangeText={(v) => update(f.key, v)}
                placeholder={f.placeholder}
                placeholderTextColor={theme.colors.muted}
                multiline={f.key === 'address'}
                autoCapitalize={f.autoCaps ?? 'sentences'}
                maxLength={f.maxLength}
                keyboardType={f.keyboardType ?? 'default'}
              />
            </View>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, marginBottom: 4 }}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={s.label}>GST / Tax Billing</Text>
              <Text style={s.metaText}>Turn off for non-GST shops to hide Tax (%) in Billing</Text>
            </View>
            <Switch
              value={profile.gstEnabled !== false}
              onValueChange={(v) => setProfile((prev) => ({ ...prev, gstEnabled: v }))}
              trackColor={{ false: theme.colors.border, true: theme.colors.primaryDark }}
              thumbColor="#FFF"
            />
          </View>
          <TouchableOpacity style={s.button} onPress={saveShop}>
            <Text style={s.buttonText}>Save shop record</Text>
          </TouchableOpacity>
        </View>

        <View style={[s.card, { marginTop: 16 }]}>
          <Text style={s.sectionTitle}>Shop Cloud Account</Text>
          {syncStatus?.signedIn ? (
            <View>
              <Text style={s.helper}>
                Signed in as {syncStatus.email}
                {'\n'}Shop ID: {syncStatus.shopId?.slice(0, 8)}... · {syncStatus.pendingCount} pending change(s)
              </Text>
              {syncStatus.lastSyncedAt && (
                <Text style={s.metaText}>
                  Last synced: {new Date(syncStatus.lastSyncedAt).toLocaleString('en-IN')}
                </Text>
              )}
              <View style={s.row}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: theme.colors.success }} />
                  <Text style={[s.metaText, { color: theme.colors.success, fontWeight: '700' }]}>Backed up</Text>
                </View>
                <TouchableOpacity style={[s.button, { flex: 1 }]} onPress={handleSyncNow} disabled={busy}>
                  <Text style={s.buttonText}>{busy ? 'Syncing...' : 'Backup Now'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.secondaryBtn} onPress={confirmSignOut} disabled={busy}>
                  <Text style={s.secondaryText}>Sign Out</Text>
                </TouchableOpacity>
              </View>

              <Text style={[s.label, { marginTop: 14 }]}>Update Password</Text>
              <View style={s.passwordWrap}>
                <TextInput
                  style={s.passwordInput}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="Enter new password (min 6 chars)"
                  placeholderTextColor={theme.colors.muted}
                  secureTextEntry={!showNewPassword}
                />
                <TouchableOpacity style={s.eyeBtn} onPress={() => setShowNewPassword((p) => !p)}>
                  <Ionicons name={showNewPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.colors.muted} />
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                style={[s.outlineBtn, { marginTop: 8 }]}
                disabled={busy}
                onPress={async () => {
                  if (newPassword.length < 6) {
                    Alert.alert('Weak password', 'Password must be at least 6 characters.');
                    return;
                  }
                  setBusy(true);
                  try {
                    await updateShopPassword(newPassword);
                    setNewPassword('');
                    Alert.alert('Password updated', 'Your new password is saved in the database.');
                  } catch (e: any) {
                    Alert.alert('Update failed', e?.message || 'Could not update password.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Text style={s.outlineText}>Save New Password</Text>
              </TouchableOpacity>
            </View>
          ) : syncStatus?.configured ? (
            <View>
              <Text style={s.helper}>
                Currently in offline mode. Sign in to back up this shop to the cloud.
              </Text>
              <Text style={s.label}>Shop Email</Text>
              <TextInput
                style={s.input}
                value={email}
                onChangeText={setEmail}
                placeholder="owner@shop.com"
                placeholderTextColor={theme.colors.muted}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <Text style={s.label}>Password</Text>
              <View style={s.passwordWrap}>
                <TextInput
                  style={s.passwordInput}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Minimum 6 characters"
                  placeholderTextColor={theme.colors.muted}
                  secureTextEntry={!showPassword}
                />
                <TouchableOpacity style={s.eyeBtn} onPress={() => setShowPassword((p) => !p)}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.colors.muted} />
                </TouchableOpacity>
              </View>
              <View style={s.row}>
                <TouchableOpacity style={[s.button, { flex: 1 }]} onPress={() => handleCloudAuth('signin')} disabled={busy}>
                  <Text style={s.buttonText}>Sign In</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.outlineBtn, { flex: 1 }]} onPress={() => handleCloudAuth('signup')} disabled={busy}>
                  <Text style={s.outlineText}>Register</Text>
                </TouchableOpacity>
              </View>
              {pendingVerifyEmail ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={s.metaText}>
                    Pending verification for {pendingVerifyEmail}. Check Spam or enter code:
                  </Text>
                  <TextInput
                    style={[s.input, { marginTop: 6 }]}
                    value={otpCode}
                    onChangeText={setOtpCode}
                    placeholder="OTP code"
                    placeholderTextColor={theme.colors.muted}
                    keyboardType="number-pad"
                  />
                  <View style={s.row}>
                    <TouchableOpacity style={[s.outlineBtn, { flex: 1 }]} onPress={handleVerifyOtp} disabled={busy}>
                      <Text style={s.outlineText}>Verify Code</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.outlineBtn, { flex: 1 }]} onPress={handleResend} disabled={busy}>
                      <Text style={s.outlineText}>Resend</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            <Text style={s.helper}>
              Offline local store active. Cloud sync will activate once connected.
            </Text>
          )}
        </View>

        <View style={{ marginTop: 16 }}>
          <View style={[s.card, { marginTop: 16 }]}>
          <Text style={s.sectionTitle}>Data Safety &amp; Backup</Text>
          <Text style={s.metaText}>
            Your invoices, customers, and inventory are automatically backed up locally and preserved during updates.
          </Text>
          <View style={[s.row, { marginTop: 10 }]}>
            <TouchableOpacity
              style={[s.button, { flex: 1 }]}
              onPress={async () => {
                try {
                  await runAutoBackup();
                  await exportBackupToFile();
                } catch (e: any) {
                  Alert.alert('Export failed', e?.message || 'Could not export backup file.');
                }
              }}
            >
              <Text style={s.buttonText}>Export Backup</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.outlineBtn, { flex: 1 }]}
              onPress={() => {
                Alert.alert(
                  'Restore Backup',
                  'This will restore products, customers, and invoices from your selected backup file.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Select File',
                      onPress: async () => {
                        try {
                          const res = await restoreBackupFromFile();
                          setProfile(await loadShopProfile());
                          Alert.alert('Restored', `Restored ${res.products} products, ${res.customers} customers, and ${res.sales} invoices.`);
                        } catch (e: any) {
                          if (!/cancelled/i.test(e?.message || '')) {
                            Alert.alert('Restore failed', e?.message || 'Could not restore backup.');
                          }
                        }
                      },
                    },
                  ]
                );
              }}
            >
              <Text style={s.outlineText}>Restore File</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={[s.card, { marginTop: 16 }]}>
          <Text style={s.sectionTitle}>App Updates (v1.0.1)</Text>
          <Text style={s.metaText}>
            Check for instant over-the-air updates or newer APK releases. Billing works offline anytime.
          </Text>
          <TouchableOpacity
            style={[s.outlineBtn, { marginTop: 10 }]}
            onPress={async () => {
              try {
                const status = await checkForAppUpdates();
                if (status.otaAvailable) {
                  Alert.alert('Update Ready', 'A new update is available. Apply now?', [
                    { text: 'Later', style: 'cancel' },
                    { text: 'Update Now', onPress: () => applyOtaUpdate() },
                  ]);
                } else if (status.newerApkAvailable && status.apkDownloadUrl) {
                  Alert.alert(
                    `New APK v${status.latestApkVersion}`,
                    status.apkNotes || 'A newer APK version is available.',
                    [
                      { text: 'Later', style: 'cancel' },
                      { text: 'Download APK', onPress: () => openApkDownload(status.apkDownloadUrl!) },
                    ]
                  );
                } else {
                  Alert.alert('Up to date', 'You are running the latest version of VyapaarFlow (v1.0.1).');
                }
              } catch {
                Alert.alert('Offline', 'Connect to the internet to check for updates.');
              }
            }}
          >
            <Text style={s.outlineText}>Check for Updates</Text>
          </TouchableOpacity>
        </View>

        <HelpSupportCard shopName={profile.name !== DEFAULT_SHOP.name ? profile.name : ''} />
        </View>

        <View style={s.note}>
          <Text style={s.noteTitle}>Invoice & compliance notes</Text>
          <Text style={s.noteText}>
            Owner PAN is mandatory on shop records and printed under Bank & Tax Details on every invoice. GSTIN is optional for non-GST retailers.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 18, paddingBottom: 30 },
  kicker: { fontSize: 10, color: theme.colors.primary, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 28, fontWeight: '900', color: theme.colors.text, marginTop: 5 },
  sub: { fontSize: 12, color: theme.colors.muted, marginTop: 5, marginBottom: 16 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: theme.colors.border, ...theme.shadow },
  panStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: theme.colors.sageSoft, padding: 10, borderRadius: 11, marginBottom: 8 },
  panStatusText: { fontSize: 12, fontWeight: '800' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.text, marginBottom: 6 },
  helper: { fontSize: 12, color: theme.colors.muted, lineHeight: 18, marginBottom: 6 },
  metaText: { fontSize: 11, color: theme.colors.muted, marginTop: 4 },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.text, marginBottom: 6, marginTop: 8 },
  input: { backgroundColor: theme.colors.background, borderRadius: 11, padding: 12, borderWidth: 1, borderColor: theme.colors.border, color: theme.colors.text, fontSize: 13, marginBottom: 4, minHeight: 44 },
  passwordWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.background, borderRadius: 11, borderWidth: 1, borderColor: theme.colors.border, marginBottom: 4, minHeight: 44 },
  passwordInput: { flex: 1, paddingHorizontal: 12, paddingVertical: 11, color: theme.colors.text, fontSize: 13 },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  row: { flexDirection: 'row', gap: 8, marginTop: 10 },
  button: { backgroundColor: theme.colors.primaryDark, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 12 },
  buttonText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  outlineBtn: { backgroundColor: theme.colors.sageSoft, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 12, borderWidth: 1, borderColor: '#D6E2D0' },
  outlineText: { color: theme.colors.primaryDark, fontWeight: '800', fontSize: 13 },
  secondaryBtn: { backgroundColor: theme.colors.surfaceAlt, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, alignItems: 'center', marginTop: 12 },
  secondaryText: { color: theme.colors.danger, fontWeight: '800', fontSize: 13 },
  note: { backgroundColor: theme.colors.sageSoft, borderRadius: 14, padding: 15, marginTop: 14 },
  noteTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.text },
  noteText: { fontSize: 12, color: theme.colors.text, marginTop: 5, lineHeight: 18 },
});
