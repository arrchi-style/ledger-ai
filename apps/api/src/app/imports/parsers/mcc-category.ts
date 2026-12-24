import type { CategoryId } from '@ledger-ai/shared/models';

/**
 * Merchant Category Codes (ISO 18245) → our categories. MCC is set by the merchant's acquiring
 * bank, so it categorizes most card payments without AI. Codes not listed here fall back to
 * `other`; the AI step later looks only at those.
 */
const BY_MCC: Readonly<Record<number, CategoryId>> = {
  // Groceries
  5411: 'groceries',
  5422: 'groceries',
  5441: 'groceries',
  5451: 'groceries',
  5462: 'groceries',
  5499: 'groceries',
  // Cafés and restaurants
  5812: 'restaurants',
  5813: 'restaurants',
  5814: 'restaurants',
  // Transport: taxi, public transport, fuel, parking, tolls
  4111: 'transport',
  4121: 'transport',
  4131: 'transport',
  4784: 'transport',
  4789: 'transport',
  5541: 'transport',
  5542: 'transport',
  7523: 'transport',
  // Subscriptions and digital goods (4899 = cable and streaming: Netflix, YouTube Premium)
  4816: 'subscriptions',
  4899: 'subscriptions',
  5735: 'subscriptions',
  5815: 'subscriptions',
  5816: 'subscriptions',
  5817: 'subscriptions',
  5818: 'subscriptions',
  7372: 'subscriptions',
  // Utilities and mobile
  4812: 'utilities',
  4814: 'utilities',
  4900: 'utilities',
  // Housing: rent paid by card to a landlord or a rental agency (6513 = real estate agents and
  // managers, rentals). Short stays (Booking, Airbnb, Agoda: 4722, 7011) stay travel.
  6513: 'housing',
  // Health
  5122: 'health',
  5912: 'health',
  8011: 'health',
  8021: 'health',
  8043: 'health',
  8062: 'health',
  8099: 'health',
  // Travel: airlines, lodging, travel agencies, car rental
  3000: 'travel',
  4411: 'travel',
  4511: 'travel',
  4722: 'travel',
  7011: 'travel',
  7512: 'travel',
  // Sport: gyms, yoga, surf and other membership clubs; sports clubs and venues
  7941: 'sport',
  7992: 'sport',
  7997: 'sport',
  // Beauty and care: barbers and salons, spa and massage
  7230: 'beauty',
  7297: 'beauty',
  7298: 'beauty',
  // Shopping (5262 = online marketplaces)
  5045: 'shopping',
  5262: 'shopping',
  5200: 'shopping',
  5311: 'shopping',
  5331: 'shopping',
  5399: 'shopping',
  5651: 'shopping',
  5661: 'shopping',
  5691: 'shopping',
  5699: 'shopping',
  5732: 'shopping',
  5942: 'shopping',
  5943: 'shopping',
  5945: 'shopping',
  5948: 'shopping',
  5977: 'shopping',
  5999: 'shopping',
  // Cash withdrawals (6010 = at a bank counter, 6011 = ATM). Counted as spending: cash is not
  // tracked note by note, so the withdrawal is the moment the money is spent.
  6010: 'atm',
  6011: 'atm',
};

/**
 * Money transfers: card-to-card, top-ups, Monobank jars. The MCC cannot tell a move between own
 * accounts (not spending) from paying a person (spending): the user decides, once per
 * description, with a rule.
 */
export const TRANSFER_MCCS: ReadonlySet<number> = new Set([
  4829, 6012, 6538, 6540,
]);

/**
 * Category for a statement row. Incoming money is `income` (refunds included, for now);
 * transfer MCCs become `transfers` but are not marked as own transfers: the user's rules
 * (by description) decide that at import time.
 */
export function categoryFor(
  mcc: number | null,
  amountMinor: number,
): CategoryId {
  if (mcc !== null && TRANSFER_MCCS.has(mcc)) return 'transfers';
  if (amountMinor > 0) return 'income';
  // Airlines have one MCC each in 3000–3299, hotels in 3501–3999.
  if (mcc !== null && mcc >= 3000 && mcc <= 3999) return 'travel';
  return (mcc !== null && BY_MCC[mcc]) || 'other';
}
