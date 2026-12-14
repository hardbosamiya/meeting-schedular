import { parsePhoneNumberFromString } from 'libphonenumber-js/min';

/** Collapse internal whitespace and trim. */
export function normalizeWhitespace(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/**
 * Email normalisation for duplicate detection: trim + lowercase only.
 * Deliberately does NOT strip dots or "+tags" — different aliases are not assumed
 * to belong to the same person.
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Normalise a phone number to E.164 (e.g. "+919876543210").
 * Numbers without a country code are interpreted as Indian (+91).
 * Returns null when the number is not a valid phone number.
 */
export function normalizePhone(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw.length > 32) return null;
  if (!/^[+\d][\d\s().-]*$/.test(raw)) return null;
  const parsed = parsePhoneNumberFromString(raw, 'IN');
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number; // E.164
}

/**
 * Personal names: letters and combining marks from any script, plus spaces,
 * apostrophes, hyphens and periods (e.g. "Ananya D'Souza", "José", "Ng Wei-Ling", "S. Raman").
 */
export const PERSON_NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}'’ .-]*$/u;
