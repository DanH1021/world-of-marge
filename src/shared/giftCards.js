/**
 * Gift card settings shared by the /gift-cards page and the Netlify functions
 * (netlify/functions/giftcard-*.mjs). Change amounts, fees and limits here.
 * Gift cards are good at Marge's Diner, Marge's Supper Club and Marge's Bar.
 */
export const PRESET_AMOUNTS = [25, 50, 100];
export const CUSTOM_MIN = 5;
export const CUSTOM_MAX = 500;
export const MAX_QTY = 10;
export const MAIL_FEE_CENTS = 100; // $1 to mail
export const PICKUP_WINDOW_DAYS = 60;
export const READY_HOURS = 48; // cards are ready this long after the order is placed
export const GIFT_CARD_NOTE = 'Good at all Marge’s locations: Marge’s Diner, Marge’s Supper Club and Marge’s Bar';
export const GIFT_CARD_LOCATIONS = ["Marge's Diner", "Marge's Supper Club", "Marge's Bar"];

/** Where gift cards can be picked up, and when. Weekdays: 0 = Sun … 6 = Sat. */
export const PICKUP_LOCATIONS = {
  diner: {
    label: "Marge's Diner",
    place: "Marge's Diner, 220 N Broadway, Fargo",
    hours: 'Every day, 8am – 2pm',
    days: [0, 1, 2, 3, 4, 5, 6],
    open: '08:00',
    close: '14:00',
  },
  supperClub: {
    label: "Marge's Supper Club",
    place: "Marge's Supper Club, Roberts Alley, Downtown Fargo",
    hours: 'Thursday – Saturday, after 3pm',
    days: [4, 5, 6],
    open: '15:00',
    close: '23:00',
  },
};

const pad = (n) => String(n).padStart(2, '0');

/** Fargo date + time ("YYYY-MM-DD", "HH:MM") for an instant. */
function fargoParts(d) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const g = (t) => parts.find((p) => p.type === t)?.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
}

/** Today's date in Fargo as YYYY-MM-DD. */
export function fargoToday(now = new Date()) {
  return fargoParts(now).date;
}

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
const weekday = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** When a card ordered now is ready: { date, time } in Fargo, READY_HOURS later. */
export function readyAt(now = new Date()) {
  return fargoParts(new Date(now.getTime() + READY_HOURS * 3600 * 1000));
}

/**
 * Selectable pickup days for a location: days it's open for pickup, starting
 * the first one where the card is ready (48 hours after ordering) before that
 * location's pickup window closes.
 */
export function pickupDates(location = 'diner', now = new Date()) {
  const loc = PICKUP_LOCATIONS[location];
  if (!loc) return [];
  const ready = readyAt(now);
  const out = [];
  for (let i = 0; i < PICKUP_WINDOW_DAYS; i++) {
    const d = addDays(ready.date, i);
    if (!loc.days.includes(weekday(d))) continue;
    if (i === 0 && ready.time >= loc.close) continue;
    out.push(d);
  }
  return out;
}

/** On the first pickup day, the card may only be ready partway through the window. */
export function readyNote(location, iso, now = new Date()) {
  const loc = PICKUP_LOCATIONS[location];
  const ready = readyAt(now);
  if (!loc || iso !== ready.date || ready.time <= loc.open) return '';
  const [h, m] = ready.time.split(':').map(Number);
  return `ready after ${(h % 12) || 12}:${pad(m)}${h < 12 ? 'am' : 'pm'}`;
}

export function isValidPickup(location, iso, now = new Date()) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && pickupDates(location, now).includes(iso);
}

/** "2026-12-29" -> "Tuesday, December 29" */
export function formatPickup(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
}

/** "Pick up at Marge's Supper Club (Roberts Alley …), Friday, January 2 · Thursday – Saturday, after 3pm" */
export function pickupSummary(location, iso) {
  const loc = PICKUP_LOCATIONS[location];
  if (!loc || !iso) return '';
  return `${formatPickup(iso)} at ${loc.place} (${loc.hours})`;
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
  let pickupLocation = null;
  if (delivery === 'pickup') {
    pickupLocation = PICKUP_LOCATIONS[input?.pickupLocation] ? input.pickupLocation : null;
    if (!pickupLocation) return { ok: false, error: 'Choose where to pick up.' };
    if (!isValidPickup(pickupLocation, String(input?.pickupDate || ''), now)) return { ok: false, error: 'Choose a pickup day.' };
    pickupDate = input.pickupDate;
  }
  return { ok: true, order: { amount, qty, delivery, pickupLocation, pickupDate } };
}
