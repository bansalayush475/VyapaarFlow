export const GREETINGS = [
  'नमस्ते जी',
  'राधे राधे जी',
  'जय श्री राम',
  'हर हर महादेव',
  'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੀ',
  'السلام عليكم',
  'जय जिनेन्द्र',
  'नमो बुद्धाय',
  'प्रभु की स्तुति हो',
  'هم زور هم اشو',
  'שלום',
  'الله أبهى',
  'जोहार',
] as const;

const ROTATION_MS = 12 * 60 * 1000; // Rotate every 12 minutes

/** Return the current greeting from the rotating 12-minute script. */
export function getCurrentGreeting(now = Date.now()): string {
  const index = Math.floor(now / ROTATION_MS) % GREETINGS.length;
  return GREETINGS[index];
}
