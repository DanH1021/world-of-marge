/**
 * Gift card settings shared by the /gift-cards page and the Netlify functions
 * (netlify/functions/giftcard-*.mjs). Change amounts, fees and limits here.
 * Gift cards are good at Marge's Diner, Marge's Supper Club and Marge's Bar.
 */
export const PRESET_AMOUNTS = [25, 50, 100];
export const CUSTOM_MIN = 10;
export const CUSTOM_MAX = 500;
export const MAX_QTY = 10;
export const MAIL_FEE_CENTS = 100; // $1 to mail
export const PICKUP_WINDOW_DAYS = 60;
export const PICKUP_PLACE = "Marge's Diner, 220 N Broadway, Fargo (8am – 2pm)";
export const GIFT_CARD_NOTE = 'Good at Marge’s Diner, Marge’s Supper Club and Marge’s Bar';

const pad = (n) => String(n).padStart(2, '0');

/** Today's date in Fargo as YYYY-MM-DD. */
export function fargoToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(now);
}

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
const weekday = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/**
 * Earliest pickup: the next business day (Mon–Fri) after today, so the team
 * has time to prepare the card. After that, any day the Diner is open.
 */
export function earliestPickup(now = new Date()) {
  let d = addDays(fargoToday(now), 1);
  while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, 1);
  return d;
}

/** Selectable pickup dates, earliest first. */
export function pickupDates(now = new Date()) {
  const first = earliestPickup(now);
  const out = [];
  for (let i = 0; i < PICKUP_WINDOW_DAYS; i++) out.push(addDays(first, i));
  return out;
}

export function isValidPickup(iso, now = new Date()) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && pickupDates(now).includes(iso);
}

/** "2026-12-29" -> "Tuesday, December 29" */
export function formatPickup(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
}

/** Validates an order request; returns { ok, error, order }. Used on both sides. */
export function validateOrder(input, now = new Date()) {
  const amount = Number(input?.amount);
  const qty = Number(input?.qty);
  if (!Number.isInteger(amount) || amount < CUSTOM_MIN || amount > CUSTOM_MAX) {
    return { ok: false, error: `Choose an amount from $${CUSTOM_MIN} to $${CUSTOM_MAX} (whole dollars).` };
  }
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    return { ok: false, error: `You can order 1 to ${MAX_QTY} cards at a time.` };
  }
  const delivery = input?.delivery === 'mail' ? 'mail' : input?.delivery === 'pickup' ? 'pickup' : null;
  if (!delivery) return { ok: false, error: 'Choose pick up or mail.' };
  let pickupDate = null;
  if (delivery === 'pickup') {
    if (!isValidPickup(String(input?.pickupDate || ''), now)) return { ok: false, error: 'Choose a pickup day.' };
    pickupDate = input.pickupDate;
  }
  return { ok: true, order: { amount, qty, delivery, pickupDate } };
}
