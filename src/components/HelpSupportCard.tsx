import { Alert, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../constants/theme';

export const DEVELOPER_CONTACT = {
  name: 'Ayush Bansal',
  phone: '9872791266',
  phoneE164: '+919872791266',
  email: 'bansayush475@gmail.com',
} as const;

type Props = {
  shopName?: string;
  compact?: boolean;
};

/** Help & Support card allowing shop owners to contact the developer via Call, SMS, or Email. */
export function HelpSupportCard({ shopName, compact = false }: Props) {
  const contextNote = shopName?.trim()
    ? `Hi Ayush, I need help with VyapaarFlow for my shop "${shopName.trim()}".`
    : 'Hi Ayush, I need help with VyapaarFlow.';

  const openUrl = async (url: string, fallbackMessage: string) => {
    try {
      const supported = await Linking.canOpenURL(url).catch(() => true);
      if (!supported) {
        Alert.alert('Unable to open app', fallbackMessage);
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open app', fallbackMessage);
    }
  };

  const handleCall = () =>
    openUrl(
      `tel:${DEVELOPER_CONTACT.phoneE164}`,
      `Call ${DEVELOPER_CONTACT.name} directly at ${DEVELOPER_CONTACT.phone}.`
    );

  const handleSms = () => {
    const sep = Platform.OS === 'ios' ? '&' : '?';
    const body = encodeURIComponent(contextNote);
    return openUrl(
      `sms:${DEVELOPER_CONTACT.phoneE164}${sep}body=${body}`,
      `Send an SMS to ${DEVELOPER_CONTACT.phone}.`
    );
  };

  const handleEmail = () => {
    const subject = encodeURIComponent(
      shopName?.trim() ? `VyapaarFlow Support - ${shopName.trim()}` : 'VyapaarFlow Support Request'
    );
    const body = encodeURIComponent(`${contextNote}\n\nIssue details:\n`);
    return openUrl(
      `mailto:${DEVELOPER_CONTACT.email}?subject=${subject}&body=${body}`,
      `Email ${DEVELOPER_CONTACT.name} at ${DEVELOPER_CONTACT.email}.`
    );
  };

  return (
    <View style={[s.card, compact && s.cardCompact]}>
      <View style={s.header}>
        <View style={s.badge}>
          <Ionicons name="help-buoy" size={20} color={theme.colors.primaryDark} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.kicker}>HELP ME · DEVELOPER SUPPORT</Text>
          <Text style={s.title}>{DEVELOPER_CONTACT.name}</Text>
          <Text style={s.meta}>
            {DEVELOPER_CONTACT.phone} · {DEVELOPER_CONTACT.email}
          </Text>
        </View>
      </View>

      <View style={s.actions}>
        <TouchableOpacity style={[s.btn, s.callBtn]} onPress={handleCall}>
          <Ionicons name="call-outline" size={16} color="#FFF" />
          <Text style={s.btnTextWhite}>Call</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.btn, s.smsBtn]} onPress={handleSms}>
          <Ionicons name="chatbubble-ellipses-outline" size={16} color={theme.colors.primaryDark} />
          <Text style={s.btnTextDark}>SMS</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.btn, s.mailBtn]} onPress={handleEmail}>
          <Ionicons name="mail-outline" size={16} color={theme.colors.primaryDark} />
          <Text style={s.btnTextDark}>Email</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow,
  },
  cardCompact: {
    marginTop: 14,
    padding: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  badge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: theme.colors.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#D6E2D0',
  },
  kicker: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: theme.colors.primary,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
    marginTop: 2,
  },
  meta: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 13,
  },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
  },
  callBtn: {
    backgroundColor: theme.colors.primaryDark,
  },
  smsBtn: {
    backgroundColor: theme.colors.sageSoft,
    borderWidth: 1,
    borderColor: '#D6E2D0',
  },
  mailBtn: {
    backgroundColor: theme.colors.amberSoft,
    borderWidth: 1,
    borderColor: '#ECD9BA',
  },
  btnTextWhite: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
  btnTextDark: {
    color: theme.colors.primaryDark,
    fontSize: 12,
    fontWeight: '800',
  },
});
