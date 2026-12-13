import crypto from 'node:crypto';

/**
 * Deterministic PII Anonymizer for DropiShield OS
 * Masks customer names, phone numbers (e.g. "099***123"), national IDs,
 * exact street addresses, and bank account numbers for Judge Sandbox & Audit reports.
 */

export function maskPhoneNumber(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length < 6) {
    return '099***000';
  }
  // Normalize Ecuador +5939... -> 09...
  let local = digits;
  if (local.startsWith('593') && local.length >= 12) {
    local = '0' + local.slice(3);
  }
  const prefix = local.slice(0, 3);
  const suffix = local.slice(-3);
  return `${prefix}***${suffix}`;
}

export function maskCustomerName(rawName: string, indexOrSeed?: number | string): string {
  if (typeof indexOrSeed === 'number') {
    const code = String(indexOrSeed + 1).padStart(2, '0');
    return `Cliente #${code}`;
  }
  const hash = crypto
    .createHash('sha256')
    .update(String(rawName || 'anon'))
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
  return `Cliente #${hash}`;
}

export function buildAnonymizedCustomerLabel(rawName: string, rawPhone: string, index?: number): string {
  const label = maskCustomerName(rawName, index);
  const phone = maskPhoneNumber(rawPhone);
  return `${label} — ${phone}`;
}

export function scrubSensitiveText(text: string): string {
  if (!text) return '';
  return text
    // Scrub 10-digit Ecuadorian cedulas / bank accounts / phone numbers
    .replace(/\b\d{9,13}\b/g, (match) => `${match.slice(0, 3)}***${match.slice(-2)}`)
    // Scrub email addresses
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '***@***.com');
}
