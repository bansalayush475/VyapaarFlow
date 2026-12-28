import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../constants/theme';
import { STRINGS, type AppLanguage } from '../constants/i18n';

export const APP_PIN_KEY = 'vyapaarflow.appLockPin';

export async function getAppLockPin(): Promise<string | null> {
  try {
    const pin = await AsyncStorage.getItem(APP_PIN_KEY);
    return pin && /^\d{4}$/.test(pin) ? pin : null;
  } catch {
    return null;
  }
}

export async function setAppLockPin(pin: string | null): Promise<void> {
  if (!pin) {
    await AsyncStorage.removeItem(APP_PIN_KEY);
    return;
  }
  await AsyncStorage.setItem(APP_PIN_KEY, pin);
}

type Props = {
  expectedPin: string;
  language?: AppLanguage;
  onUnlock: () => void;
};

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export function PinLockGate({ expectedPin, language = 'en', onUnlock }: Props) {
  const [entered, setEntered] = useState('');
  const [error, setError] = useState('');
  const t = STRINGS[language] ?? STRINGS.en;

  const press = (k: string) => {
    if (!k) return;
    if (k === 'del') {
      setEntered((p) => p.slice(0, -1));
      setError('');
      return;
    }
    if (entered.length >= 4) return;
    const next = entered + k;
    setEntered(next);
    setError('');
    if (next.length === 4) {
      if (next === expectedPin) {
        onUnlock();
      } else {
        setError(t.wrongPin);
        setTimeout(() => setEntered(''), 200);
      }
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.wrap}>
        <View style={s.badge}>
          <Ionicons name="lock-closed" size={28} color={theme.colors.primaryDark} />
        </View>
        <Text style={s.title}>VyapaarFlow</Text>
        <Text style={s.sub}>{t.unlockPrompt}</Text>

        <View style={s.dots}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[s.dot, entered.length > i && s.dotFilled]} />
          ))}
        </View>

        {error ? <Text style={s.err}>{error}</Text> : <View style={{ height: 18 }} />}

        <View style={s.pad}>
          {KEYS.map((k, idx) => (
            <TouchableOpacity
              key={`${k}-${idx}`}
              style={[s.key, !k && { opacity: 0 }]}
              disabled={!k}
              onPress={() => press(k)}
            >
              {k === 'del' ? (
                <Ionicons name="backspace-outline" size={22} color={theme.colors.text} />
              ) : (
                <Text style={s.keyText}>{k}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: theme.colors.sageSoft,
    borderWidth: 1,
    borderColor: '#DCE5D5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 24, fontWeight: '900', color: theme.colors.text },
  sub: { fontSize: 13, color: theme.colors.muted, marginTop: 6, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 16, marginTop: 24, marginBottom: 12 },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: theme.colors.primaryDark,
    backgroundColor: 'transparent',
  },
  dotFilled: { backgroundColor: theme.colors.primaryDark },
  err: { fontSize: 12, color: theme.colors.danger, fontWeight: '700', height: 18 },
  pad: {
    width: 264,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
    marginTop: 18,
  },
  key: {
    width: 74,
    height: 64,
    borderRadius: 18,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 22, fontWeight: '800', color: theme.colors.text },
});
