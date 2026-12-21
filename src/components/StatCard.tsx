import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../constants/theme';

export function StatCard({
  label,
  value,
  detail,
  icon,
  accent = false,
  tone = 'primary',
}: {
  label: string;
  value: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent?: boolean;
  tone?: 'primary' | 'warning' | 'success';
}) {
  const iconColor =
    tone === 'warning'
      ? theme.colors.warning
      : tone === 'success'
      ? theme.colors.success
      : theme.colors.primaryDark;
  const badgeBg =
    tone === 'warning'
      ? theme.colors.amberSoft
      : tone === 'success'
      ? theme.colors.sageSoft
      : theme.colors.sageSoft;

  return (
    <View style={[styles.card, accent && styles.accent]}>
      <View style={[styles.iconWrap, { backgroundColor: accent ? '#FFFFFF' : badgeBg }]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value} numberOfLines={1}>{value}</Text>
      <Text style={styles.detail} numberOfLines={1}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 15,
    flex: 1,
    minHeight: 124,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow,
  },
  accent: {
    backgroundColor: theme.colors.sageSoft,
    borderColor: '#D6E2D0',
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  label: { fontSize: 12, color: theme.colors.muted, fontWeight: '600' },
  value: { fontSize: 22, fontWeight: '900', color: theme.colors.text, marginTop: 4 },
  detail: { fontSize: 11, color: theme.colors.muted, marginTop: 3 },
});
