import { useCallback, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet, Alert } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  deleteCustomer,
  listCustomerSummaries,
  saveCustomer,
  type CustomerSummary,
} from '../src/db/repository';
import { theme } from '../src/constants/theme';
import { loadShopProfile, shareUdharReminderOnWhatsApp } from '../src/services/invoice';
import { tryBackgroundSync } from '../src/services/sync';

export default function Customers() {
  const router = useRouter();
  const [items, setItems] = useState<CustomerSummary[]>([]);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const load = useCallback(() => {
    listCustomerSummaries().then(setItems);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const resetForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setName('');
    setPhone('');
    setAddress('');
  };

  const addOrUpdate = async () => {
    if (!name.trim()) {
      Alert.alert('Customer name required');
      return;
    }
    await saveCustomer(name, phone, editingId ?? undefined, address);
    resetForm();
    load();
    tryBackgroundSync();
  };

  const startEdit = (item: CustomerSummary) => {
    setFormOpen(true);
    setEditingId(item.id);
    setName(item.name);
    setPhone(item.phone);
    setAddress(item.address || '');
  };

  const confirmDelete = (item: CustomerSummary) => {
    Alert.alert('Delete customer', `Remove "${item.name}" from your customer list?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteCustomer(item.id);
          if (editingId === item.id) resetForm();
          load();
          tryBackgroundSync();
        },
      },
    ]);
  };

  const filtered = items.filter((c) => {
    const q = search.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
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
                <Text style={s.kicker}>PEOPLE WHO SHOP WITH YOU</Text>
                <Text style={s.title}>Customers</Text>
                <Text style={s.sub}>{items.length} saved customers</Text>
              </View>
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
                <Ionicons name={formOpen ? 'close' : 'person-add-outline'} size={16} color="#FFF" />
                <Text style={s.addToggleText}>{formOpen ? 'Close' : 'Add'}</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={s.search}
              placeholder="Search customer name or phone"
              placeholderTextColor={theme.colors.muted}
              value={search}
              onChangeText={setSearch}
            />
            {formOpen && (
              <View style={s.form}>
                <View style={s.formHead}>
                  <Text style={s.formTitle}>{editingId ? 'Edit customer' : 'Add customer'}</Text>
                  <TouchableOpacity onPress={resetForm}>
                    <Text style={s.cancelText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
                <TextInput style={s.input} placeholder="Customer name" placeholderTextColor={theme.colors.muted} value={name} onChangeText={setName} />
                <TextInput style={s.input} placeholder="WhatsApp / phone number (optional)" placeholderTextColor={theme.colors.muted} keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
                <TextInput style={s.input} placeholder="Address / city (optional)" placeholderTextColor={theme.colors.muted} value={address} onChangeText={setAddress} />
                <TouchableOpacity style={s.button} onPress={addOrUpdate}>
                  <Text style={s.buttonText}>{editingId ? 'Save customer changes' : '＋ Add customer'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={<Text style={s.empty}>No customers found.</Text>}
        renderItem={({ item }) => (
          <View style={s.item}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{item.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{item.name}</Text>
              <Text style={s.phone}>
                {item.phone || 'No phone number'}
                {item.address ? ` · ${item.address}` : ''}
              </Text>
              <Text style={s.stats}>
                {item.billCount} bill{item.billCount === 1 ? '' : 's'} · ₹{item.totalSpent.toFixed(0)} spent
                {item.creditDue > 0 ? ` · Udhar ₹${item.creditDue.toFixed(0)}` : ''}
              </Text>
              <View style={s.actions}>
                <TouchableOpacity onPress={() => router.push('/billing')}>
                  <Text style={s.link}>New Bill</Text>
                </TouchableOpacity>
                {item.creditDue > 0 && (
                  <TouchableOpacity
                    onPress={async () => {
                      try {
                        const shop = await loadShopProfile();
                        await shareUdharReminderOnWhatsApp(item.name, item.phone, item.creditDue, shop);
                      } catch (e: any) {
                        Alert.alert('WhatsApp Reminder', e?.message || 'Could not open WhatsApp.');
                      }
                    }}
                  >
                    <Text style={[s.link, { color: theme.colors.warning }]}>Send Reminder</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => startEdit(item)}>
                  <Text style={s.link}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDelete(item)}>
                  <Text style={s.deleteLink}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  headerRow: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingBottom: 10 },
  addToggle: { backgroundColor: theme.colors.primaryDark, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  addToggleText: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  kicker: { fontSize: 10, color: theme.colors.primary, fontWeight: '800', letterSpacing: 1.2 },
  title: { fontSize: 28, fontWeight: '800', color: theme.colors.text, marginTop: 5 },
  sub: { fontSize: 12, color: theme.colors.muted, marginTop: 4 },
  search: { marginHorizontal: 18, marginBottom: 12, backgroundColor: theme.colors.surface, borderRadius: 13, padding: 13, borderWidth: 1, borderColor: theme.colors.border, color: theme.colors.text },
  form: { marginHorizontal: 18, marginBottom: 14, padding: 15, backgroundColor: theme.colors.sageSoft, borderRadius: 17 },
  formHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  formTitle: { fontSize: 14, fontWeight: '800', color: theme.colors.text },
  cancelText: { fontSize: 12, fontWeight: '700', color: theme.colors.danger },
  input: { backgroundColor: theme.colors.surface, padding: 13, borderRadius: 11, marginBottom: 9, color: theme.colors.text, borderWidth: 1, borderColor: theme.colors.border },
  button: { backgroundColor: theme.colors.primaryDark, padding: 13, borderRadius: 11, alignItems: 'center' },
  buttonText: { color: '#FFF', fontWeight: '800' },
  item: { marginHorizontal: 18, backgroundColor: theme.colors.surface, padding: 14, borderRadius: 13, marginBottom: 8, flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: theme.colors.border },
  avatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: theme.colors.sageSoft, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  avatarText: { fontWeight: '800', color: theme.colors.primaryDark },
  name: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  phone: { fontSize: 11, color: theme.colors.muted, marginTop: 2 },
  stats: { fontSize: 11, color: theme.colors.primaryDark, fontWeight: '700', marginTop: 5 },
  actions: { flexDirection: 'row', gap: 14, marginTop: 8 },
  link: { fontSize: 12, fontWeight: '700', color: theme.colors.primaryDark },
  deleteLink: { fontSize: 12, fontWeight: '700', color: theme.colors.danger },
  empty: { textAlign: 'center', padding: 25, color: theme.colors.muted },
});
