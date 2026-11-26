/** INR / lakh formatting helpers (ported from the standalone panel). */

export function inr(n: number): string {
  return '₹' + Number(n).toLocaleString('en-IN');
}

export function lakhs(n: number): string {
  return '₹' + (n / 100000).toFixed(1) + 'L';
}

export function freightPrice(low: number | null, high: number | null): string {
  if (low == null || high == null) return '—';
  return low === high ? inr(low) : `${inr(low)}–${high}`;
}

/** Commission labels shared by the category, broker and trade screens (API §22A). */
export const COMMISSION_TYPE_LABEL: Record<string, string> = {
  per_bag: '₹ / bag',
  percent: '% of value',
};

export function commissionLabel(type: string | null, rate: number | null): string {
  if (type == null || rate == null) return 'Not set';
  return type === 'percent' ? `${rate}%` : `${inr(rate)} / bag`;
}

/**
 * Validates the rate rules from §22A/§22B: a non-negative number with at most
 * two decimals, never more than 100 for a percent rate. Returns null when OK.
 */
export function commissionRateError(raw: string, type: string): string | null {
  const value = Number(raw);
  if (!raw.trim() || !Number.isFinite(value) || value < 0) {
    return 'Enter a non-negative commission rate.';
  }
  if (Math.round(value * 100) !== value * 100) {
    return 'Rate can have at most 2 decimal places.';
  }
  if (type === 'percent' && value > 100) {
    return 'Percent commission cannot exceed 100.';
  }
  return null;
}

/** Snapshot amount copied onto a trade at confirmation (or set by an admin). */
export function commissionAmount(
  type: string | null,
  rate: number | null,
  bags: number,
  finalPrice: number,
): number | null {
  if (type == null || rate == null) return null;
  const amount = type === 'percent' ? finalPrice * bags * rate / 100 : rate * bags;
  return Math.round(amount * 100) / 100;
}

/**
 * Notification delivery rows use template codes (NEW_MESSAGE, TRADE_CONFIRMED,
 * ...) instead of a title, so the same labels are shared by the bell and admin
 * table. Unknown codes are humanised rather than shown raw.
 */
export const NOTIFICATION_TEMPLATE_LABELS: Record<string, string> = {
  ACTED_ON_YOUR_BEHALF: 'Acted on your behalf',
  COUNTER_RECEIVED: 'Counter offer received',
  NEW_MESSAGE: 'New message',
  NEGOTIATION_WITHDRAWN: 'Negotiation withdrawn',
  OFFER_DECLINED: 'Offer declined',
  OFFER_PRICE_LOWERED: 'Offer price lowered',
  OFFER_RECEIVED: 'Offer received',
  OFFER_RETRACTED: 'Offer retracted',
  PARTIAL_FILL_PROPOSED: 'Partial fill proposed',
  QUANTITY_MISMATCH: 'Quantity mismatch',
  TRADE_CONFIRMED: 'Trade confirmed',
};

export function notificationTemplateLabel(template: string): string {
  const known = NOTIFICATION_TEMPLATE_LABELS[template];
  if (known) return known;
  return template
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export const NOTIFICATION_STATUS_LABELS: Record<string, string> = {
  queued: 'Queued',
  pending: 'Queued',
  sent: 'Sent',
  failed: 'Failed',
};

export function notificationStatusLabel(status: string): string {
  return NOTIFICATION_STATUS_LABELS[status] ?? (status || '—');
}

