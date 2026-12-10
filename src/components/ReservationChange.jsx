import { useEffect, useMemo, useState } from 'react';
import {
  formatDateLabel,
  formatTime12h,
  getBookableDates,
  computeAvailableTimes,
  toDateKey,
  MAX_PARTY_SIZE,
  TABLES,
} from '../data/reservationConfig';
import { changeReservation, fetchOccupiedKeys } from '../lib/firebaseReservations';

const PARTY_SIZE_OPTIONS = Array.from({ length: MAX_PARTY_SIZE }, (_, i) => i + 1);
const TABLE_CAPACITY = Object.fromEntries(TABLES.map((t) => [t.id, t.capacity]));

/** Online changes are allowed for upcoming reservations, until the same-day cutoff. */
export function canChangeOnline(r) {
  if (r.status !== 'confirmed') return false;
  const today = toDateKey(new Date());
  if (r.date > today) return true;
  return r.date === today && getBookableDates().includes(today);
}

/**
 * Inline editor on Manage My Reservation: pick a new party size, date and
 * time for an existing reservation. Availability is live; the guest's own
 * current table counts as free for them, so they can keep their time and
 * just change the party size.
 */
export default function ReservationChange({ reservation, onChanged, onClose }) {
  const bookableDates = useMemo(() => getBookableDates(), []);

  const [partySize, setPartySize] = useState(String(reservation.partySize));
  const [dateKey, setDateKey] = useState(bookableDates.includes(reservation.date) ? reservation.date : '');
  const [times, setTimes] = useState([]);
  const [timesStatus, setTimesStatus] = useState('idle'); // idle | loading | ready | error
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(null);
  const [saveState, setSaveState] = useState('idle'); // idle | saving | error
  const [saveError, setSaveError] = useState('');

  const largeParty = partySize === '11+';

  useEffect(() => {
    if (!dateKey || largeParty) {
      setTimes([]);
      setTimesStatus('idle');
      setSelected(null);
      return undefined;
    }
    let cancelled = false;
    setTimesStatus('loading');
    setSelected(null);
    fetchOccupiedKeys(dateKey)
      .then((occupied) => {
        if (cancelled) return;
        const sameDay = dateKey === reservation.date;
        // The guest's own table doesn't block them.
        if (sameDay) occupied.delete(`${reservation.tableId}_${reservation.time}`);
        const size = Number(partySize);
        const list = computeAvailableTimes(size, occupied);
        // Keep their current table at their current time if it still fits.
        if (sameDay) {
          const current = list.find((t) => t.time === reservation.time);
          if (current && size <= (TABLE_CAPACITY[reservation.tableId] || 0)) current.tableId = reservation.tableId;
        }
        setTimes(list);
        setTimesStatus('ready');
        if (sameDay) setSelected(list.find((t) => t.time === reservation.time) || null);
      })
      .catch(() => {
        if (!cancelled) setTimesStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [dateKey, partySize, largeParty, refresh, reservation.date, reservation.time, reservation.tableId]);

  const unchanged =
    !!selected &&
    dateKey === reservation.date &&
    selected.time === reservation.time &&
    Number(partySize) === Number(reservation.partySize);

  async function save() {
    if (!selected || unchanged || largeParty) return;
    setSaveState('saving');
    setSaveError('');
    const next = { date: dateKey, time: selected.time, tableId: selected.tableId, partySize: Number(partySize) };
    try {
      const result = await changeReservation(reservation, next);
      onChanged(
        { ...reservation, ...next, confirmationNumber: result.confirmationNumber, status: 'confirmed' },
        { oldNumber: reservation.confirmationNumber, oldCancelled: result.oldCancelled }
      );
    } catch (err) {
      console.error('Change failed:', err);
      setSaveState('error');
      if (err?.restoredConfirmation) {
        setSaveError(
          `That time was just taken. Your original reservation is still held under confirmation #${err.restoredConfirmation}.`
        );
        onChanged(
          { ...reservation, confirmationNumber: err.restoredConfirmation, status: 'confirmed' },
          { oldNumber: reservation.confirmationNumber, oldCancelled: true, restored: true }
        );
      } else {
        setSaveError('That time may have just been taken. Please pick another time. Your reservation has not changed.');
        setRefresh((n) => n + 1);
      }
    }
  }

  return (
    <div className="manage-change">
      <p className="manage-change-title">Change this reservation</p>
      <div className="manage-change-row">
        <label className="manage-field">
          <span>Party size</span>
          <select value={partySize} onChange={(e) => setPartySize(e.target.value)} disabled={saveState === 'saving'}>
            {PARTY_SIZE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'guest' : 'guests'}
              </option>
            ))}
            <option value="11+">11+ guests</option>
          </select>
        </label>
        <label className="manage-field">
          <span>Date</span>
          <select
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            disabled={largeParty || saveState === 'saving'}
          >
            <option value="" disabled>
              Select&hellip;
            </option>
            {bookableDates.map((dk) => (
              <option key={dk} value={dk}>
                {formatDateLabel(dk)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {largeParty && (
        <p className="manage-note">
          For parties of 11 or more, please call the Supper Club directly so we can seat your group across tables.
        </p>
      )}

      {!largeParty && dateKey && (
        <div className="manage-change-times" aria-live="polite">
          <p className="manage-change-label">Time</p>
          {timesStatus === 'loading' && <p className="manage-note">Checking open tables&hellip;</p>}
          {timesStatus === 'error' && (
            <p className="manage-note-error">We couldn&rsquo;t load availability just now. Please try again.</p>
          )}
          {timesStatus === 'ready' && times.length === 0 && (
            <p className="manage-note">
              No tables for a party of {partySize} on {formatDateLabel(dateKey)}. Try another date.
            </p>
          )}
          {timesStatus === 'ready' && times.length > 0 && (
            <div className="res-time-grid">
              {times.map((t) => {
                const isCurrent = dateKey === reservation.date && t.time === reservation.time;
                const isSelected = selected?.time === t.time;
                return (
                  <button
                    key={t.time}
                    type="button"
                    className={`res-option ${isSelected ? 'is-selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelected(t)}
                    disabled={saveState === 'saving'}
                  >
                    {formatTime12h(t.time)}
                    {isCurrent && <span className="manage-current-tag">current</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {saveState === 'error' && (
        <p className="manage-note-error" role="alert">
          {saveError}
        </p>
      )}
      {unchanged && <p className="manage-note">Pick a different party size, date or time to make a change.</p>}

      <div className="manage-cancel-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={save}
          disabled={!selected || unchanged || largeParty || saveState === 'saving'}
        >
          {saveState === 'saving' ? 'Saving…' : 'Save Changes'}
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onClose} disabled={saveState === 'saving'}>
          Never Mind
        </button>
      </div>
    </div>
  );
}
