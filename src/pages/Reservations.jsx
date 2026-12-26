import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHero from '../components/PageHero';
import { images } from '../data/placeholderImages';
import {
  MAX_PARTY_SIZE,
  computeAvailableTimes,
  formatDateLabel,
  formatTime12h,
  getBookableDates,
} from '../data/reservationConfig';
import { bookReservation, fetchOccupiedKeys, fetchClosedDates, findSameDayReservations } from '../lib/firebaseReservations';
import { reindeerSeasonActive, location as reindeerLocation, REINDEER_WEEKLY } from '../data/reindeerRoom';
import './Reservations.css';

const PARTY_SIZE_OPTIONS = Array.from({ length: MAX_PARTY_SIZE }, (_, i) => i + 1);

function emptyContact() {
  return { name: '', phone: '', email: '', notes: '' };
}

/** Big "this is NOT the Reindeer Room" notice — shown while the pop-up is running. */
function ReindeerNotice() {
  if (!reindeerSeasonActive()) return null;
  return (
    <aside className="res-rr-notice" aria-labelledby="res-rr-notice-title">
      <p className="res-rr-notice-kicker">Heads up: Supper Club only</p>
      <h2 id="res-rr-notice-title">
        Looking for the Reindeer Room? <span>No reservation needed.</span>
      </h2>
      <p>
        This page books tables at <strong>Marge&rsquo;s Supper Club only</strong> (Roberts Alley).
        We do <strong>not</strong> take reservations for <strong>Marge&rsquo;s Reindeer Room</strong>{' '}
        at {reindeerLocation.address}. Just come on in: {REINDEER_WEEKLY}.
      </p>
      <Link to="/fargo/reindeer-room" className="res-rr-notice-link">Reindeer Room dates &amp; info &rarr;</Link>
    </aside>
  );
}

export default function Reservations() {
  const seasonOn = reindeerSeasonActive();
  const [understood, setUnderstood] = useState(false);
  // Possible-duplicate warning: existing same-day bookings for this guest
  const [duplicates, setDuplicates] = useState(null);
  const dupOkFor = useRef(''); // guest said "yes, book another" for this date/name/phone
  const dupRef = useRef(null);
  const allBookableDates = useMemo(() => getBookableDates(), []);

  // Staff can mark specific one-off dates closed (holidays, private events)
  // from the Team Portal — those must never be offered here even if they'd
  // otherwise fall on a normal Thu/Fri/Sat. null = still loading; a failed
  // fetch fails open (shows all dates) since the booking rule itself still
  // blocks a closed date server-side as a backstop.
  const [closedDateSet, setClosedDateSet] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchClosedDates()
      .then((set) => { if (!cancelled) setClosedDateSet(set); })
      .catch((err) => {
        console.error('Failed to load closed dates (continuing):', err);
        if (!cancelled) setClosedDateSet(new Set());
      });
    return () => { cancelled = true; };
  }, []);
  const datesReady = closedDateSet !== null;
  const bookableDates = useMemo(
    () => (closedDateSet ? allBookableDates.filter((dk) => !closedDateSet.has(dk)) : allBookableDates),
    [allBookableDates, closedDateSet]
  );

  const [partySize, setPartySize] = useState('');
  const [largeParty, setLargeParty] = useState(false);
  const [dateKey, setDateKey] = useState('');

  const [timesStatus, setTimesStatus] = useState('idle'); // idle | loading | ready | error
  const [times, setTimes] = useState([]);
  const [selectedTime, setSelectedTime] = useState(null); // { time, tableId }

  const [contact, setContact] = useState(emptyContact());
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitStatus, setSubmitStatus] = useState('idle'); // idle | submitting | conflict | error
  const [confirmation, setConfirmation] = useState(null);

  const readyForTimes = dateKey && partySize && !largeParty;

  useEffect(() => {
    if (!readyForTimes) {
      setTimes([]);
      setTimesStatus('idle');
      setSelectedTime(null);
      return;
    }

    let cancelled = false;
    setTimesStatus('loading');
    setSelectedTime(null);

    fetchOccupiedKeys(dateKey)
      .then((occupied) => {
        if (cancelled) return;
        setTimes(computeAvailableTimes(Number(partySize), occupied));
        setTimesStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load availability:', err);
        setTimesStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [dateKey, partySize, readyForTimes]);

  useEffect(() => {
    if (duplicates && dupRef.current) dupRef.current.focus();
  }, [duplicates]);

  useEffect(() => {
    setDuplicates(null);
  }, [contact.name, contact.phone, dateKey, selectedTime]);

  function handlePartySizeChange(value) {
    if (value === '11+') {
      setLargeParty(true);
      setPartySize('');
    } else {
      setLargeParty(false);
      setPartySize(value);
    }
  }

  function validateContact() {
    const errors = {};
    const digits = contact.phone.replace(/\D/g, '');
    if (!contact.name.trim()) errors.name = 'Name is required.';
    else if (contact.name.trim().length > 80) errors.name = 'Name is too long.';
    if (!contact.phone.trim()) errors.phone = 'Phone number is required.';
    else if (digits.length < 4) errors.phone = 'Enter at least the last 4 digits of a real phone number.';
    else if (contact.phone.length > 30) errors.phone = 'Phone number is too long.';
    if (contact.email && contact.email.length > 120) errors.email = 'Email is too long.';
    if (contact.notes.length > 500) errors.notes = 'Notes are limited to 500 characters.';
    if (seasonOn && !understood) errors.understood = 'Please confirm this reservation is for the Supper Club, not the Reindeer Room.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!selectedTime || !validateContact()) return;

    setSubmitStatus('submitting');

    // Before booking, check whether this guest already has a table that day.
    // If so, show a notice and let them decide. A failed check never blocks booking.
    const dupSig = `${dateKey}|${contact.name.trim().toLowerCase()}|${contact.phone.replace(/\D/g, '')}`;
    if (dupOkFor.current !== dupSig) {
      try {
        const existing = await findSameDayReservations(contact.name.trim(), contact.phone.trim(), dateKey);
        if (existing.length) {
          setDuplicates({ sig: dupSig, list: existing });
          setSubmitStatus('idle');
          return;
        }
      } catch (err) {
        console.error('Duplicate check failed (continuing):', err);
      }
    }
    setDuplicates(null);

    try {
      const confirmationNumber = await bookReservation({
        date: dateKey,
        time: selectedTime.time,
        tableId: selectedTime.tableId,
        partySize: Number(partySize),
        name: contact.name.trim(),
        phone: contact.phone.trim(),
        email: contact.email.trim(),
        notes: contact.notes.trim(),
      });
      setConfirmation({
        confirmationNumber,
        dateKey,
        time: selectedTime.time,
        partySize: Number(partySize),
      });
      setSubmitStatus('idle');
    } catch (err) {
      console.error('Booking failed:', err);
      setSubmitStatus('conflict');
      setSelectedTime(null);
      // Someone else may have just taken this slot — refresh the time list.
      try {
        const occupied = await fetchOccupiedKeys(dateKey);
        setTimes(computeAvailableTimes(Number(partySize), occupied));
      } catch {
        // If the refresh itself fails, the time list just stays stale; the
        // conflict banner below still tells the guest what happened.
      }
    }
  }

  function startOver() {
    setPartySize('');
    setLargeParty(false);
    setDateKey('');
    setTimes([]);
    setTimesStatus('idle');
    setSelectedTime(null);
    setContact(emptyContact());
    setFieldErrors({});
    setSubmitStatus('idle');
    setConfirmation(null);
    setUnderstood(false);
    setDuplicates(null);
    dupOkFor.current = '';
  }

  if (confirmation) {
    return (
      <div className="brand-supper-club">
        <PageHero
          eyebrow="Marge's Supper Club"
          title="You're Booked at the Supper Club"
          subtitle="Save this number — we mean it."
          image={images.supperDinnerTable}
        />
        <section className="section">
          <div className="container res-confirm-container">
            <div className="res-confirm-card">
              <p className="eyebrow">Confirmation Number</p>
              <p className="res-confirm-number">{confirmation.confirmationNumber}</p>
              <p className="res-confirm-detail">
                A table for {confirmation.partySize} at <strong>Marge&rsquo;s Supper Club</strong> at{' '}
                {formatTime12h(confirmation.time)} on {formatDateLabel(confirmation.dateKey)}.
              </p>
              {seasonOn && (
                <p className="res-confirm-rr">
                  This is a <strong>Supper Club</strong> reservation. It is <strong>not</strong> a reservation
                  for the Reindeer Room (no reservations needed there &mdash; just walk in).
                </p>
              )}
              <p className="res-confirm-warning">
                We will <strong>not</strong> be emailing you a confirmation. Please take a screenshot or
                write down your confirmation number — you&rsquo;ll need it to look up or cancel this
                reservation later.
              </p>
              <div className="res-confirm-actions">
                <Link to="/reservations/manage" className="btn btn-outline">
                  Manage My Reservation
                </Link>
                <button className="btn btn-primary" onClick={startOver}>
                  Book Another Table
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="brand-supper-club">
      <PageHero
        eyebrow="Marge's Supper Club"
        title="Reserve a Supper Club Table"
        subtitle="Reservations for Marge's Supper Club only. Thursday, Friday, and Saturday evenings, booked online."
        image={images.supperDinnerTable}
      />

      <section className="section">
        <div className="container res-container">
          <ReindeerNotice />
          <p className="res-manage-link">
            Already have a reservation? <Link to="/reservations/manage">Manage it here</Link>.
          </p>

          <ul className="res-policy">
            <li>Reservations are for Marge&rsquo;s Supper Club only{seasonOn ? ' — not the Reindeer Room' : ''}.</li>
            <li>Guests must be 21 or older.</li>
            <li>Same-day reservations must be booked by 3:00 PM.</li>
          </ul>

          <div className="res-step">
            <p className="eyebrow">Step 1</p>
            <h2>Party Size &amp; Date</h2>

            <div className="res-field-row">
              <label className="res-field">
                <span>Party size</span>
                <select
                  value={largeParty ? '11+' : partySize}
                  onChange={(e) => handlePartySizeChange(e.target.value)}
                >
                  <option value="" disabled>
                    Select&hellip;
                  </option>
                  {PARTY_SIZE_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'guest' : 'guests'}
                    </option>
                  ))}
                  <option value="11+">11+ guests</option>
                </select>
              </label>

              <label className="res-field">
                <span>Date</span>
                <select value={dateKey} onChange={(e) => setDateKey(e.target.value)} disabled={largeParty || !datesReady}>
                  <option value="" disabled>
                    {datesReady ? 'Select\u2026' : 'Loading dates\u2026'}
                  </option>
                  {datesReady &&
                    bookableDates.map((dk) => (
                      <option key={dk} value={dk}>
                        {formatDateLabel(dk)}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            {largeParty && (
              <p className="res-note res-note-call">
                For parties of 11 or more, please call the Supper Club directly — we&rsquo;ll seat a group
                that size across multiple tables and want to talk through timing with you.
              </p>
            )}
          </div>

          {readyForTimes && (
            <div className="res-step">
              <p className="eyebrow">Step 2</p>
              <h2>Pick a Time</h2>

              {timesStatus === 'loading' && <p className="res-note">Checking availability&hellip;</p>}
              {timesStatus === 'error' && (
                <p className="res-note res-note-error">
                  We couldn&rsquo;t load availability just now. Please try again in a moment.
                </p>
              )}
              {timesStatus === 'ready' && times.length === 0 && (
                <p className="res-note">
                  No tables are available for that party size on {formatDateLabel(dateKey)}. Try another
                  date above.
                </p>
              )}
              {timesStatus === 'ready' && times.length > 0 && (
                <div className="res-time-grid">
                  {times.map((t) => (
                    <button
                      key={t.time}
                      type="button"
                      className={`res-option ${selectedTime?.time === t.time ? 'is-selected' : ''}`}
                      onClick={() => setSelectedTime(t)}
                    >
                      {formatTime12h(t.time)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedTime && (
            <div className="res-step">
              <p className="eyebrow">Step 3</p>
              <h2>Your Info</h2>

              {submitStatus === 'conflict' && (
                <p className="res-note res-note-error">
                  Sorry — that time was just booked by someone else. Please pick another time above.
                </p>
              )}

              <form className="res-form" onSubmit={handleSubmit} noValidate>
                <label className="res-field">
                  <span>Name</span>
                  <input
                    type="text"
                    value={contact.name}
                    maxLength={80}
                    onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))}
                  />
                  {fieldErrors.name && <span className="res-field-error">{fieldErrors.name}</span>}
                </label>

                <label className="res-field">
                  <span>Phone</span>
                  <input
                    type="tel"
                    value={contact.phone}
                    maxLength={30}
                    onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
                  />
                  {fieldErrors.phone && <span className="res-field-error">{fieldErrors.phone}</span>}
                </label>

                <label className="res-field">
                  <span>Email (optional)</span>
                  <input
                    type="email"
                    value={contact.email}
                    maxLength={120}
                    onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
                  />
                  {fieldErrors.email && <span className="res-field-error">{fieldErrors.email}</span>}
                </label>

                <label className="res-field res-field-wide">
                  <span>Notes (optional)</span>
                  <textarea
                    value={contact.notes}
                    maxLength={500}
                    rows={3}
                    onChange={(e) => setContact((c) => ({ ...c, notes: e.target.value }))}
                  />
                  {fieldErrors.notes && <span className="res-field-error">{fieldErrors.notes}</span>}
                </label>

                {seasonOn && (
                  <div className={`res-understand${fieldErrors.understood ? ' has-error' : ''}`}>
                    <label>
                      <input
                        type="checkbox"
                        checked={understood}
                        onChange={(e) => setUnderstood(e.target.checked)}
                        aria-describedby={fieldErrors.understood ? 'res-understand-error' : undefined}
                        aria-invalid={fieldErrors.understood ? 'true' : undefined}
                      />
                      <span>
                        I understand this reservation is for <strong>Marge&rsquo;s Supper Club</strong>, not the
                        Reindeer Room. (The Reindeer Room doesn&rsquo;t take reservations.)
                      </span>
                    </label>
                    {fieldErrors.understood && (
                      <span id="res-understand-error" className="res-field-error">{fieldErrors.understood}</span>
                    )}
                  </div>
                )}

                {duplicates && (
                  <div className="res-dup" role="alert" ref={dupRef} tabIndex={-1}>
                    <p className="res-dup-title">Looks like you already have a reservation that day</p>
                    <ul>
                      {duplicates.list.map((r) => (
                        <li key={r.confirmationNumber}>
                          <strong>{formatDateLabel(r.date)} at {formatTime12h(r.time)}</strong>, party of {r.partySize}
                          {' '}&middot; Confirmation #{r.confirmationNumber}
                        </li>
                      ))}
                    </ul>
                    <p>
                      Did you mean to book <strong>another</strong> table? If you&rsquo;re trying to change your
                      reservation, please manage or cancel the existing one instead so we don&rsquo;t hold two tables.
                    </p>
                    <div className="res-dup-actions">
                      <Link to="/reservations/manage" className="btn btn-outline">Manage my existing reservation</Link>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        onClick={() => { dupOkFor.current = duplicates.sig; }}
                        disabled={submitStatus === 'submitting'}
                      >
                        Yes, book an additional table
                      </button>
                    </div>
                  </div>
                )}

                {!duplicates && (
                <button className="btn btn-primary" type="submit" disabled={submitStatus === 'submitting'}>
                  {submitStatus === 'submitting' ? 'Booking…' : 'Confirm Supper Club Reservation'}
                </button>
                )}
              </form>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
