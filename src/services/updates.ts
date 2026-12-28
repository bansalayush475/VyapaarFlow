import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { supabase } from './supabase';

export type UpdateStatus = {
  otaAvailable: boolean;
  newerApkAvailable: boolean;
  latestApkVersion?: string;
  apkDownloadUrl?: string;
  apkNotes?: string;
};

/** Compare semantic versions like 1.0.1 vs 1.0.0. */
function isNewerVersion(latest: string, current: string): boolean {
  const a = latest.split('.').map((n) => parseInt(n, 10) || 0);
  const b = current.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

/** Check for both Expo EAS OTA updates and newer native APK releases (safe offline). */
export async function checkForAppUpdates(): Promise<UpdateStatus> {
  const result: UpdateStatus = { otaAvailable: false, newerApkAvailable: false };

  if (Platform.OS !== 'web' && !__DEV__) {
    try {
      const Updates = await import('expo-updates');
      if (Updates.isEnabled) {
        const check = await Updates.checkForUpdateAsync();
        if (check.isAvailable) {
          result.otaAvailable = true;
        }
      }
    } catch {
      /* Offline or updates unavailable; keep billing functional. */
    }
  }

  if (supabase && Platform.OS === 'android') {
    try {
      const currentVersion = Constants.expoConfig?.version ?? '1.0.2';
      const { data } = await supabase
        .from('developer_messages')
        .select('title, body')
        .eq('is_active', true)
        .ilike('title', 'APK_UPDATE:%')
        .order('created_at', { ascending: false })
        .limit(1);

      const row = data?.[0];
      if (row) {
        const versionMatch = row.title.replace(/^APK_UPDATE:\s*/i, '').trim();
        const urlMatch = row.body.match(/https?:\/\/\S+/i)?.[0];
        if (versionMatch && isNewerVersion(versionMatch, currentVersion) && urlMatch) {
          result.newerApkAvailable = true;
          result.latestApkVersion = versionMatch;
          result.apkDownloadUrl = urlMatch;
          result.apkNotes = row.body.replace(urlMatch, '').trim();
        }
      }
    } catch {
      /* Offline; ignore. */
    }
  }

  return result;
}

/** Download and apply an available Expo EAS OTA update immediately. */
export async function applyOtaUpdate(): Promise<void> {
  const Updates = await import('expo-updates');
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}

/** Open the direct APK download link in the device browser. */
export async function openApkDownload(url: string): Promise<void> {
  await Linking.openURL(url);
}
