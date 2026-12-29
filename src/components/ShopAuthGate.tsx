import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../constants/theme';
import { getCurrentGreeting } from '../constants/greetings';
import { BUSINESS_TYPES, type BusinessTypeId } from '../constants/businessTypes';
import { DEFAULT_SHOP, SHOP_STORAGE_KEY, type InvoiceShop } from '../services/invoice';
import {
  clearEmailJsOtp,
  isEmailJsOtpConfigured,
  sendEmailJsOtp,
  verifyEmailJsOtp,
} from '../services/emailOtp';
import {
  approveOfflineMode,
  resendVerificationEmail,
  sendPasswordResetEmail,
  signInShop,
  signOutShop,
  signUpShop,
  syncShopProfileToCloud,
  verifyEmailOtp,
} from '../services/sync';
import { isValidGstin, isValidPan, isValidPhone, normalizeGstin, normalizePan, normalizePhone } from '../utils/validation';

type Props = {
  mode: 'auth' | 'complete-profile';
  initialProfile: InvoiceShop;
  signedInEmail?: string | null;
  onComplete: () => Promise<void> | void;
};

/** One-time shop owner authentication and mandatory shop-record (with PAN) onboarding screen. */
export function ShopAuthGate({ mode, initialProfile, signedInEmail, onComplete }: Props) {
  const [tab, setTab] = useState<'signup' | 'signin'>('signup');
  const [businessName, setBusinessName] = useState(
    initialProfile.name !== DEFAULT_SHOP.name ? initialProfile.name : ''
  );
  const [pan, setPan] = useState(normalizePan(initialProfile.pan ?? ''));
  const [phone, setPhone] = useState(initialProfile.phone ?? '');
  const [address, setAddress] = useState(
    initialProfile.address !== DEFAULT_SHOP.address ? initialProfile.address : ''
  );
  const [gstin, setGstin] = useState(normalizeGstin(initialProfile.gstin ?? ''));
  const [upiId, setUpiId] = useState(initialProfile.upiId ?? '');
  const [businessType, setBusinessType] = useState<BusinessTypeId>(
    (initialProfile.businessType as BusinessTypeId) || 'retail'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [verifySource, setVerifySource] = useState<'emailjs' | 'supabase' | null>(null);
  const [pendingShopPayload, setPendingShopPayload] = useState<InvoiceShop | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);

  const panOk = isValidPan(pan);

  const validateShopFields = (): InvoiceShop | null => {
    const cleanName = businessName.trim();
    const cleanAddress = address.trim();
    const cleanPhone = phone.trim();
    const cleanPan = normalizePan(pan);
    const cleanGstin = normalizeGstin(gstin);

    if (!cleanName) {
      Alert.alert('Shop name required', 'Enter your accurate business or shop name.');
      return null;
    }
    if (!isValidPan(cleanPan)) {
      Alert.alert(
        'Valid PAN number required',
        'PAN number is mandatory for shop owner records (10 characters, e.g. ABCDE1234F).'
      );
      return null;
    }
    if (!isValidPhone(cleanPhone)) {
      Alert.alert('Valid phone required', 'Enter a valid 10-digit shop mobile number.');
      return null;
    }
    if (cleanAddress.length < 4) {
      Alert.alert('Shop address required', 'Enter your complete shop address for invoices.');
      return null;
    }
    if (!isValidGstin(cleanGstin)) {
      Alert.alert('Invalid GSTIN', 'Leave GSTIN blank if unregistered, or enter a valid 15-character GSTIN.');
      return null;
    }

    return {
      ...initialProfile,
      name: cleanName,
      address: cleanAddress,
      phone: cleanPhone,
      pan: cleanPan,
      gstin: cleanGstin,
      upiId: upiId.trim(),
      businessType,
    };
  };

  const handleCompleteProfile = async () => {
    const validated = validateShopFields();
    if (!validated) return;
    setBusy(true);
    try {
      await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(validated));
      await syncShopProfileToCloud(validated);
      await onComplete();
    } catch (e: any) {
      Alert.alert('Could not save shop record', e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const completeSupabaseSignUp = async (validated: InvoiceShop) => {
    const result = await signUpShop(email, password, validated);
    if (result.needsConfirmation) {
      setPendingVerifyEmail(email.trim());
      setVerifySource('supabase');
      setTab('signin');
      Alert.alert(
        'Verify your email',
        `Shop "${validated.name}" was created. Confirm ${email.trim()} via the email link or enter the verification code, then tap Sign In.`
      );
    } else {
      clearEmailJsOtp();
      setPendingShopPayload(null);
      setVerifySource(null);
      await onComplete();
    }
  };

  const handleSignUp = async () => {
    const validated = validateShopFields();
    if (!validated) return;
    if (!email.trim() || !email.includes('@') || password.length < 6) {
      Alert.alert('Check login credentials', 'Enter a valid email address and a password of at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      if (isEmailJsOtpConfigured()) {
        await sendEmailJsOtp(email, validated.name);
        setPendingShopPayload(validated);
        setPendingVerifyEmail(email.trim());
        setVerifySource('emailjs');
        Alert.alert('OTP Sent', `A 6-digit verification OTP has been sent to ${email.trim()}.`);
        return;
      }
      await completeSupabaseSignUp(validated);
    } catch (e: any) {
      const msg = e?.message || 'Could not register shop account.';
      if (/already registered/i.test(msg)) {
        setTab('signin');
        Alert.alert('Shop already exists', 'This email is already registered. Sign in with your password.');
      } else if (/email logins are disabled/i.test(msg)) {
        Alert.alert(
          'Enable Email Provider in Supabase',
          'In Supabase Dashboard -> Authentication -> Providers -> Email: turn ON "Enable Email provider", turn OFF "Confirm email", and click Save.'
        );
      } else {
        Alert.alert('Registration failed', msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignIn = async () => {
    if (!email.trim() || password.length < 6) {
      Alert.alert('Check login details', 'Enter your shop email and password (at least 6 characters).');
      return;
    }
    setBusy(true);
    try {
      await signInShop(email, password);
      setPendingVerifyEmail('');
      await onComplete();
    } catch (e: any) {
      const msg = e?.message || 'Could not sign in.';
      if (/email not confirmed/i.test(msg)) {
        setPendingVerifyEmail(email.trim());
        setVerifySource('supabase');
      }
      if (/email logins are disabled/i.test(msg)) {
        Alert.alert(
          'Enable Email Provider in Supabase',
          'In Supabase Dashboard -> Authentication -> Providers -> Email: turn ON "Enable Email provider", turn OFF "Confirm email", and click Save.'
        );
      } else {
        Alert.alert('Sign in failed', msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    const targetEmail = (pendingVerifyEmail || email).trim();
    if (!targetEmail || !otpCode.trim()) {
      Alert.alert('Enter code', 'Enter the 6-digit verification OTP sent to your email.');
      return;
    }
    setBusy(true);
    try {
      if (verifySource === 'emailjs') {
        if (!verifyEmailJsOtp(targetEmail, otpCode)) {
          Alert.alert('Invalid OTP', 'The 6-digit OTP is incorrect or expired. Tap Resend Email to get a new code.');
          return;
        }
        const shopPayload = pendingShopPayload ?? validateShopFields();
        if (!shopPayload) return;
        setOtpCode('');
        await completeSupabaseSignUp(shopPayload);
        return;
      }
      await verifyEmailOtp(targetEmail, otpCode);
      setOtpCode('');
      setPendingVerifyEmail('');
      setVerifySource(null);
      await onComplete();
    } catch (e: any) {
      Alert.alert('Verification failed', e?.message || 'Invalid or expired code.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    const targetEmail = (pendingVerifyEmail || email).trim();
    if (!targetEmail) return;
    setBusy(true);
    try {
      if (verifySource === 'emailjs' || isEmailJsOtpConfigured()) {
        await sendEmailJsOtp(targetEmail, pendingShopPayload?.name || businessName || 'VyapaarFlow Shop');
        setVerifySource('emailjs');
        Alert.alert('OTP Sent', `Sent a fresh 6-digit OTP to ${targetEmail}.`);
      } else {
        await resendVerificationEmail(targetEmail);
        Alert.alert('Sent', `Verification email sent to ${targetEmail}.`);
      }
    } catch (e: any) {
      Alert.alert('Resend failed', e?.message || 'Please wait before trying again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    try {
      await signOutShop();
      await onComplete();
    } finally {
      setBusy(false);
    }
  };

  const handleContinueOffline = async () => {
    const validated = validateShopFields();
    if (!validated) return;
    setBusy(true);
    try {
      await AsyncStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(validated));
      await approveOfflineMode();
      await onComplete();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.hero}>
            <View style={s.brandRow}>
              <View style={s.brandBadge}>
                <Image
                  source={require('../../assets/adaptive-icon.png')}
                  style={{ width: 38, height: 38 }}
                  resizeMode="contain"
                />
              </View>
              <View style={{ flex: 1 }}>
                <View style={s.greetingPill}>
                  <Text style={s.brandKicker}>{getCurrentGreeting()}</Text>
                </View>
                <Text style={s.brandName}>VyapaarFlow</Text>
              </View>
            </View>
            <Text style={s.heroSub}>
              {mode === 'complete-profile'
                ? `Signed in as ${signedInEmail || 'your business'}. Complete your mandatory PAN & business details to continue.`
                : 'One-time secure setup with your business details & owner PAN for verified invoices and cloud backup.'}
            </Text>
          </View>

          <View style={s.card}>
            {mode === 'auth' && (
              <View style={s.tabs}>
                <TouchableOpacity
                  style={[s.tab, tab === 'signup' && s.tabActive]}
                  onPress={() => setTab('signup')}
                >
                  <Text style={[s.tabText, tab === 'signup' && s.tabTextActive]}>New Business</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.tab, tab === 'signin' && s.tabActive]}
                  onPress={() => setTab('signin')}
                >
                  <Text style={[s.tabText, tab === 'signin' && s.tabTextActive]}>Sign In</Text>
                </TouchableOpacity>
              </View>
            )}

            {(mode === 'complete-profile' || tab === 'signup') && (
              <View>
                <Text style={s.label}>Business Type *</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  {BUSINESS_TYPES.map((bt) => (
                    <TouchableOpacity
                      key={bt.id}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: businessType === bt.id ? theme.colors.primaryDark : theme.colors.border,
                        backgroundColor: businessType === bt.id ? theme.colors.primaryDark : theme.colors.background,
                      }}
                      onPress={() => setBusinessType(bt.id)}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: businessType === bt.id ? '#FFF' : theme.colors.text }}>
                        {bt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={s.label}>Business Name *</Text>
                <TextInput
                  style={s.input}
                  value={businessName}
                  onChangeText={setBusinessName}
                  placeholder="e.g. Sharma Karyana & General Store"
                  placeholderTextColor={theme.colors.muted}
                />

                <View style={s.labelRow}>
                  <Text style={s.label}>Business Owner PAN Number *</Text>
                  <Text style={[s.panHint, panOk ? s.panValid : undefined]}>
                    {pan.length === 0 ? 'Mandatory (ABCDE1234F)' : panOk ? 'Valid PAN ✓' : `${pan.length}/10 chars`}
                  </Text>
                </View>
                <TextInput
                  style={[s.input, pan.length > 0 && !panOk && s.inputWarn]}
                  value={pan}
                  onChangeText={(v) => setPan(normalizePan(v))}
                  placeholder="ABCDE1234F"
                  placeholderTextColor={theme.colors.muted}
                  autoCapitalize="characters"
                  maxLength={10}
                />

                <Text style={s.label}>Business Mobile / Phone (10 digits) *</Text>
                <TextInput
                  style={s.input}
                  value={phone}
                  onChangeText={(v) => setPhone(normalizePhone(v))}
                  placeholder="10-digit mobile number"
                  placeholderTextColor={theme.colors.muted}
                  keyboardType="phone-pad"
                  maxLength={10}
                />

                <Text style={s.label}>Business Address *</Text>
                <TextInput
                  style={[s.input, { minHeight: 62 }]}
                  value={address}
                  onChangeText={setAddress}
                  placeholder="Shop No, Street, Village/City, PIN"
                  placeholderTextColor={theme.colors.muted}
                  multiline
                />

                <View style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>GSTIN (optional)</Text>
                    <TextInput
                      style={s.input}
                      value={gstin}
                      onChangeText={(v) => setGstin(normalizeGstin(v))}
                      placeholder="15-char GSTIN"
                      placeholderTextColor={theme.colors.muted}
                      autoCapitalize="characters"
                      maxLength={15}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>UPI ID (optional)</Text>
                    <TextInput
                      style={s.input}
                      value={upiId}
                      onChangeText={setUpiId}
                      placeholder="shop@upi"
                      placeholderTextColor={theme.colors.muted}
                      autoCapitalize="none"
                    />
                  </View>
                </View>
              </View>
            )}

            {mode === 'auth' && (
              <View>
                <Text style={s.label}>Business Email *</Text>
                <TextInput
                  style={s.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="owner@shop.com"
                  placeholderTextColor={theme.colors.muted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                {!forgotMode && (
                  <>
                    <Text style={s.label}>Password *</Text>
                    <View style={s.passwordWrap}>
                      <TextInput
                        style={s.passwordInput}
                        value={password}
                        onChangeText={setPassword}
                        placeholder="Minimum 6 characters"
                        placeholderTextColor={theme.colors.muted}
                        secureTextEntry={!showPassword}
                      />
                      <TouchableOpacity
                        style={s.eyeBtn}
                        onPress={() => setShowPassword((prev) => !prev)}
                        accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      >
                        <Ionicons
                          name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={20}
                          color={theme.colors.muted}
                        />
                      </TouchableOpacity>
                    </View>
                  </>
                )}

                {tab === 'signin' && (
                  <TouchableOpacity
                    style={s.forgotBtn}
                    onPress={() => setForgotMode((prev) => !prev)}
                    disabled={busy}
                  >
                    <Text style={s.forgotText}>
                      {forgotMode ? 'Back to Sign In' : 'Forgot Password?'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <TouchableOpacity
              style={[s.primaryBtn, busy && { opacity: 0.7 }]}
              disabled={busy}
              onPress={async () => {
                if (mode === 'complete-profile') {
                  await handleCompleteProfile();
                } else if (tab === 'signup') {
                  await handleSignUp();
                } else if (forgotMode) {
                  if (!email.trim()) {
                    Alert.alert('Email required', 'Enter your registered shop email to reset your password.');
                    return;
                  }
                  setBusy(true);
                  try {
                    await sendPasswordResetEmail(email);
                    Alert.alert(
                      'Reset link sent',
                      `Check ${email.trim()} for the password reset link. After signing in, you can also update your password anytime in Settings.`
                    );
                    setForgotMode(false);
                  } catch (e: any) {
                    Alert.alert('Reset failed', e?.message || 'Could not send reset email.');
                  } finally {
                    setBusy(false);
                  }
                } else {
                  await handleSignIn();
                }
              }}
            >
              {busy ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={s.primaryBtnText}>
                  {mode === 'complete-profile'
                    ? 'Save Business Record & Continue'
                    : tab === 'signup'
                    ? 'Create Business Account (Once)'
                    : forgotMode
                    ? 'Send Password Reset Email'
                    : 'Sign In to My Business'}
                </Text>
              )}
            </TouchableOpacity>

            {mode === 'auth' && tab === 'signup' && (
              <TouchableOpacity style={[s.linkBtn, { opacity: 0.65, paddingVertical: 6 }]} onPress={handleContinueOffline} disabled={busy}>
                <Text style={[s.linkBtnText, { fontSize: 11 }]}>Continue offline (cloud backup recommended)</Text>
              </TouchableOpacity>
            )}

            {mode === 'complete-profile' && (
              <TouchableOpacity style={s.linkBtn} onPress={handleSwitchAccount} disabled={busy}>
                <Text style={s.linkBtnText}>Use a different shop account</Text>
              </TouchableOpacity>
            )}

            {mode === 'auth' && pendingVerifyEmail ? (
              <View style={s.verifyBox}>
                <Text style={s.verifyTitle}>
                  {verifySource === 'emailjs'
                    ? `Enter 6-digit OTP sent to ${pendingVerifyEmail}`
                    : `Email verification pending (${pendingVerifyEmail})`}
                </Text>
                <Text style={s.verifySub}>
                  {verifySource === 'emailjs'
                    ? 'Enter the 6-digit EmailJS OTP from your inbox (or Spam) to finish creating your shop account.'
                    : `Supabase sends a clickable link by default (not a 6-digit OTP unless your email template includes {{ .Token }}), and its free built-in mailer is limited to 2 emails/hour. Check Spam, tap Sign In if you already clicked the link, or continue offline for now:`}
                </Text>
                <TextInput
                  style={s.input}
                  value={otpCode}
                  onChangeText={setOtpCode}
                  placeholder="6-digit code (if enabled in Supabase)"
                  placeholderTextColor={theme.colors.muted}
                  keyboardType="number-pad"
                />
                <View style={s.row}>
                  <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={handleVerifyOtp} disabled={busy}>
                    <Text style={s.secondaryBtnText}>Verify Code</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.secondaryBtn, { flex: 1 }]} onPress={handleResend} disabled={busy}>
                    <Text style={s.secondaryBtnText}>Resend Email</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity style={s.offlineBtn} onPress={handleContinueOffline} disabled={busy}>
                  <Text style={s.offlineBtnText}>Save Shop Record & Continue Offline</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          <View style={s.trustFoot}>
            <Ionicons name="shield-checkmark-outline" size={15} color={theme.colors.primaryDark} />
            <Text style={s.trustText}>
              One-time login · Your shop data & PAN stay isolated and encrypted under your shop account.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  scroll: { padding: 18, paddingBottom: 32 },
  hero: { backgroundColor: theme.colors.primaryDeep, borderRadius: 24, padding: 20, marginBottom: 14, ...theme.shadow },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  brandBadge: { width: 52, height: 52, borderRadius: 17, backgroundColor: theme.colors.primaryDark, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  greetingPill: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, marginBottom: 4 },
  brandKicker: { fontSize: 12, fontWeight: '800', letterSpacing: 0.3, color: '#D7EFE2' },
  brandName: { fontSize: 26, fontWeight: '900', color: '#FFFFFF', letterSpacing: 0.3 },
  heroSub: { fontSize: 12, lineHeight: 18, color: '#C2DEC9', marginTop: 12 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 22, padding: 18, borderWidth: 1, borderColor: theme.colors.border, ...theme.shadow },
  tabs: { flexDirection: 'row', backgroundColor: theme.colors.surfaceAlt, borderRadius: 13, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabActive: { backgroundColor: theme.colors.primaryDark, ...theme.shadow },
  tabText: { fontSize: 13, fontWeight: '700', color: theme.colors.muted },
  tabTextActive: { color: '#FFF', fontWeight: '800' },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.text, marginTop: 10, marginBottom: 5 },
  panHint: { fontSize: 11, fontWeight: '700', color: theme.colors.warning, marginTop: 10 },
  panValid: { color: theme.colors.success },
  input: { backgroundColor: theme.colors.background, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: theme.colors.border, color: theme.colors.text, fontSize: 13, minHeight: 44 },
  inputWarn: { borderColor: theme.colors.warning },
  passwordWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.background, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, minHeight: 44 },
  passwordInput: { flex: 1, paddingHorizontal: 12, paddingVertical: 11, color: theme.colors.text, fontSize: 13 },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  forgotBtn: { alignSelf: 'flex-end', marginTop: 8, paddingVertical: 4 },
  forgotText: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  row: { flexDirection: 'row', gap: 10 },
  primaryBtn: { backgroundColor: theme.colors.primaryDark, borderRadius: 14, padding: 15, alignItems: 'center', marginTop: 18 },
  primaryBtnText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  linkBtn: { padding: 12, alignItems: 'center', marginTop: 6 },
  linkBtnText: { fontSize: 12, fontWeight: '700', color: theme.colors.muted },
  verifyBox: { marginTop: 14, padding: 13, borderRadius: 14, backgroundColor: theme.colors.peach, borderWidth: 1, borderColor: theme.colors.border },
  verifyTitle: { fontSize: 12, fontWeight: '800', color: theme.colors.text },
  verifySub: { fontSize: 11, color: theme.colors.muted, marginTop: 4, marginBottom: 8 },
  secondaryBtn: { backgroundColor: theme.colors.sageSoft, borderRadius: 11, padding: 12, alignItems: 'center', marginTop: 8, borderWidth: 1, borderColor: '#DCE5D5' },
  secondaryBtnText: { color: theme.colors.primaryDark, fontWeight: '800', fontSize: 12 },
  offlineBtn: { backgroundColor: theme.colors.surface, borderRadius: 11, padding: 12, alignItems: 'center', marginTop: 8, borderWidth: 1, borderColor: theme.colors.border },
  offlineBtnText: { color: theme.colors.text, fontWeight: '700', fontSize: 12 },
  trustFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 16, paddingHorizontal: 10 },
  trustText: { fontSize: 11, color: theme.colors.muted, flex: 1, lineHeight: 16 },
});
