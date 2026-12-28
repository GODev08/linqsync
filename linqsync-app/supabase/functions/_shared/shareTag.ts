// Personal share tags (tagged_share_links.tag) arrive from the URL (?via=…).
// Only the shape is checked here; the database decides who, if anyone, is
// credited (set_referral_credit in sql/12_share_link_credit.sql).
export function parseShareTag(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{10}$/.test(value) ? value : null;
}
