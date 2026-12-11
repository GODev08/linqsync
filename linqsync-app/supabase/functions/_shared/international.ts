/** Deno — mirror of src/lib/international.ts phone rules for edge functions. */

export function isValidInternationalPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (!/^[\d\s().+\-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidOptionalPhone(value: string | undefined | null): boolean {
  if (!value?.trim()) return true;
  return isValidInternationalPhone(value);
}

const CONNECT_COUNTRY = /^[A-Z]{2}$/;

export function isValidConnectCountry(code: string): boolean {
  return CONNECT_COUNTRY.test(code.trim().toUpperCase());
}
