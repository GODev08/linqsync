/** Shared validation for international phone numbers and free-text locations. */

/** E.164-style: 7–15 digits; optional leading +; allows common separators while typing. */
export function isValidInternationalPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (!/^[\d\s().+\-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function normalizePhoneForTel(value: string): string {
  const trimmed = value.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function isValidEmail(contact: string): boolean {
  const trimmed = contact.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidInviteContact(contact: string): boolean {
  const trimmed = contact.trim();
  if (!trimmed) return false;
  return isValidEmail(trimmed) || isValidInternationalPhone(trimmed);
}

/** City, region, country — any international free text; not US-only. */
export function isValidInternationalLocation(value: string): boolean {
  const t = value.trim();
  if (t.length < 2 || t.length > 200) return false;
  if (/^\d[\d\s\-]*$/.test(t)) return false;
  return true;
}

/** ISO 3166-1 alpha-2 countries supported for Stripe Connect Express (expand in Dashboard). */
export const STRIPE_CONNECT_COUNTRY_OPTIONS: { code: string; label: string }[] = [
  { code: 'US', label: 'United States' },
  { code: 'CA', label: 'Canada' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'IE', label: 'Ireland' },
  { code: 'AU', label: 'Australia' },
  { code: 'NZ', label: 'New Zealand' },
  { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' },
  { code: 'NL', label: 'Netherlands' },
  { code: 'BE', label: 'Belgium' },
  { code: 'ES', label: 'Spain' },
  { code: 'IT', label: 'Italy' },
  { code: 'PT', label: 'Portugal' },
  { code: 'CH', label: 'Switzerland' },
  { code: 'AT', label: 'Austria' },
  { code: 'SE', label: 'Sweden' },
  { code: 'NO', label: 'Norway' },
  { code: 'DK', label: 'Denmark' },
  { code: 'FI', label: 'Finland' },
  { code: 'PL', label: 'Poland' },
  { code: 'CZ', label: 'Czech Republic' },
  { code: 'RO', label: 'Romania' },
  { code: 'HU', label: 'Hungary' },
  { code: 'GR', label: 'Greece' },
  { code: 'MX', label: 'Mexico' },
  { code: 'BR', label: 'Brazil' },
  { code: 'SG', label: 'Singapore' },
  { code: 'HK', label: 'Hong Kong' },
  { code: 'JP', label: 'Japan' },
  { code: 'IN', label: 'India' },
  { code: 'AE', label: 'United Arab Emirates' },
  { code: 'ZA', label: 'South Africa' },
];

export const PHONE_INPUT_HINT =
  'Include country code when outside your home country';

export const LOCATION_INPUT_HINT =
  'City, region, and country — any format worldwide';
