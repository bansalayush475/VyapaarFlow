export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Normalize a PAN string to uppercase alphanumeric characters (max 10). */
export function normalizePan(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

/** Validate a standard 10-character Indian PAN number (e.g. ABCDE1234F). */
export function isValidPan(value: string): boolean {
  return PAN_REGEX.test(normalizePan(value));
}

/** Normalize GSTIN input to uppercase alphanumeric characters (max 15). */
export function normalizeGstin(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
}

/** Validate an optional 15-character Indian GSTIN. */
export function isValidGstin(value: string): boolean {
  const clean = normalizeGstin(value);
  return clean.length === 0 || GSTIN_REGEX.test(clean);
}

/** Check whether a phone number has at least 10 digits. */
export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}
