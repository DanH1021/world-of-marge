/**
 * Marge's Reindeer Room — holiday pop-up bar (year two, 2026).
 *
 * Everything the Reindeer Room page shows lives here: the open nights,
 * hours, address, parking, and the menu. Edit this file to change any of it.
 */

export const REINDEER_YEAR = 2026;
/**
 * Hours by night. Saturdays run 2pm – 11pm; every other open night
 * (Thu, Fri and the final Wednesday) runs 4pm – 9pm.
 */
const DEFAULT_HOURS = { label: '4pm – 9pm', short: '4–9', open: '16:00', close: '21:00', closeLabel: '9pm' };
const HOURS_BY_WEEKDAY = {
  6: { label: '2pm – 11pm', short: '2–11', open: '14:00', close: '23:00', closeLabel: '11pm' }, // Saturday
};

/** Hours for a given night ("2026-12-12" -> { label, short, open, close, closeLabel }). */
export function nightHours(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return HOURS_BY_WEEKDAY[weekday] || DEFAULT_HOURS;
}

/** One-line weekly summary, used wherever hours are listed together. */
export const REINDEER_WEEKLY = 'Thu & Fri 4pm – 9pm · Sat 2pm – 11pm';

/** Every night the Reindeer Room is open (YYYY-MM-DD, Fargo time). */
export const OPEN_NIGHTS = [
  '2026-11-27', '2026-11-28',
  '2026-12-03', '2026-12-04', '2026-12-05',
  '2026-12-10', '2026-12-11', '2026-12-12',
  '2026-12-17', '2026-12-18', '2026-12-19',
  '2026-12-23', // one final night
];
export const FINAL_NIGHT = '2026-12-23';

/** Ticketed special events shown on the Open Nights calendar. */
export const SPECIAL_EVENTS = [
  { date: '2026-12-20', name: 'Christmas Karaoke Brunch', tag: 'Karaoke Brunch', to: '/karaoke-brunch' },
];

export const location = {
  address: '212 Broadway',
  city: 'Fargo, ND',
  note: 'In the old Teddy’s location',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=212+Broadway+Fargo+ND',
};

export const parking = {
  name: 'Roberts Commons Parking Garage',
  note: 'Free after 5pm and on weekends',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Roberts+Commons+Parking+Garage+Fargo+ND',
};

/**
 * The menu comes live from the Reindeer Room POS — edit cocktails, prices and
 * descriptions there (Manager → Menu, category "RR Signature") and the
 * website follows within about a minute. Only RR Signature cocktails are
 * published; Santa's Speakeasy drinks are never included.
 */
export const MENU_API = 'https://reindeer.worldofmarge.com/api/menu';

/** Tolerant parse of the POS menu feed. */
export function parseMenuFeed(json) {
  const items = Array.isArray(json?.items) ? json.items : [];
  return items
    .filter((i) => i && typeof i.name === 'string' && i.name.trim())
    .map((i) => ({
      name: i.name.trim(),
      description: typeof i.description === 'string' ? i.description.trim() : '',
      price: typeof i.price_display === 'string' && i.price_display
        ? i.price_display
        : Number.isFinite(i.price) ? '$' + (i.price % 100 ? (i.price / 100).toFixed(2) : String(i.price / 100)) : '',
      naOption: !!i.na_option,
    }));
}

/* ---- Date helpers (all in America/Chicago) ---- */

function fargoNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** "2026-11-27" -> "Fri, Nov 27" (or long form: "Friday, November 27") */
export function formatNight(iso, long = false) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: long ? 'long' : 'short',
    month: long ? 'long' : 'short',
    day: 'numeric',
  });
}

/**
 * Where things stand right now:
 *  { state: 'open' }                      — open right now
 *  { state: 'tonight' }                   — open later today
 *  { state: 'upcoming', next: '2026-…' }  — next open night
 *  { state: 'over' }                      — season's done
 */
export function reindeerStatus() {
  const { date, time } = fargoNow();
  if (OPEN_NIGHTS.includes(date)) {
    const h = nightHours(date);
    if (time < h.open) return { state: 'tonight', next: date, hours: h };
    if (time < h.close) return { state: 'open', next: date, hours: h };
  }
  const next = OPEN_NIGHTS.find((n) => n > date);
  return next ? { state: 'upcoming', next, hours: nightHours(next) } : { state: 'over' };
}

/** True from now until the season's over — used to show/hide promos. */
export function reindeerSeasonActive() {
  return reindeerStatus().state !== 'over';
}

/** Calendar weeks (Sun–Sat) covering the season, for the dates grid. */
export function seasonWeeks() {
  const first = OPEN_NIGHTS[0];
  const last = OPEN_NIGHTS[OPEN_NIGHTS.length - 1];
  const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const toIso = (dt) => dt.toISOString().slice(0, 10);
  const start = toDate(first);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const end = toDate(last);
  end.setUTCDate(end.getUTCDate() + (6 - end.getUTCDay()));
  const weeks = [];
  for (let d = new Date(start); d <= end; ) {
    const week = [];
    for (let i = 0; i < 7; i++) {
      week.push(toIso(d));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}
