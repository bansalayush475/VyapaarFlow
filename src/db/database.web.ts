import { initializeFallbackStorage } from './fallbackStorage';

/** Web browsers use AsyncStorage (localStorage) fallback instead of native ExpoSQLite. */
export function isSqliteAvailable(): boolean {
  return false;
}

export async function getDb(): Promise<null> {
  return null;
}

export async function initializeDatabase() {
  await initializeFallbackStorage();
  return null;
}
