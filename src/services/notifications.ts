import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

export type DeveloperMessage = {
  id: string;
  title: string;
  body: string;
  level: 'info' | 'update' | 'alert';
  createdAt: string;
};

const CACHE_KEY = 'vyapaarflow.devMessagesCache';
const READ_IDS_KEY = 'vyapaarflow.readDevMessageIds';

const DEFAULT_WELCOME_MESSAGE: DeveloperMessage = {
  id: 'welcome-v1',
  title: 'Welcome to VyapaarFlow',
  body: 'Tip: You can edit decimal quantities like 0.5 kg in Billing, share PDFs & WhatsApp bills, and manage cloud sync anytime in Settings.',
  level: 'info',
  createdAt: '2026-12-01T09:00:00.000Z',
};

/** Fetch active developer announcements from Supabase (with offline cache fallback). */
export async function listDeveloperMessages(): Promise<DeveloperMessage[]> {
  let cached: DeveloperMessage[] = [];
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) cached = parsed;
    }
  } catch { /* Ignore malformed cache. */ }

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('developer_messages')
        .select('id, title, body, level, created_at')
        .eq('active', true)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!error && Array.isArray(data)) {
        const mapped: DeveloperMessage[] = data.map((r: any) => ({
          id: String(r.id),
          title: String(r.title ?? 'Developer Notice'),
          body: String(r.body ?? ''),
          level: r.level === 'alert' || r.level === 'update' ? r.level : 'info',
          createdAt: String(r.created_at ?? new Date().toISOString()),
        }));
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(mapped)).catch(() => {});
        return mapped.length > 0 ? mapped : [DEFAULT_WELCOME_MESSAGE];
      }
    } catch { /* Fall back to cached messages when offline or table not yet created. */ }
  }

  return cached.length > 0 ? cached : [DEFAULT_WELCOME_MESSAGE];
}

/** Return the set of developer message IDs already read by this shop. */
export async function getReadDeveloperMessageIds(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(READ_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

/** Mark the given developer message IDs as read on this device. */
export async function markDeveloperMessagesRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const existing = await getReadDeveloperMessageIds();
  for (const id of ids) existing.add(id);
  await AsyncStorage.setItem(READ_IDS_KEY, JSON.stringify([...existing]));
}
