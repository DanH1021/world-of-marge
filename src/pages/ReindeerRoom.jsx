import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  REINDEER_YEAR, REINDEER_WEEKLY, nightHours, OPEN_NIGHTS, FINAL_NIGHT, SPECIAL_EVENTS,
  location, parking, MENU_API, parseMenuFeed, formatNight, reindeerStatus, seasonWeeks,
} from '../data/reindeerRoom';
import TicketEvent from '../components/TicketEvent';
import { karaokeBrunchUpcoming } from '../data/karaokeBrunch';
import './ReindeerRoom.css';

function StatusPill() {
  const s = reindeerStatus();
  let text;
  if (s.state === 'open') text = `Open now · until ${s.hours.closeLabel}`;
  else if (s.state === 'tonight') text = `Open tonight · ${s.hours.label}`;
  else if (s.state === 'upcoming' && s.next === OPEN_NIGHTS[0]) text = `Opening night: ${formatNight(s.next, true)}`;
  else if (s.state === 'upcoming') text = `Next open night: ${formatNight(s.next, true)}`;
  else text = `That’s a wrap for ${REINDEER_YEAR}. See you next holiday season!`;
  return (
    <p className={`rr-status rr-status-${s.state}`}>
      <span className="rr-status-dot" aria-hidden="true" />
      {text}
    </p>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function DatesCalendar() {
  const weeks = seasonWeeks();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  return (
    <div className="rr-cal" role="table" aria-label={`Reindeer Room open nights, ${REINDEER_YEAR}`}>
      <div className="rr-cal-row rr-cal-head" role="row">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <span key={d} role="columnheader">{d}</span>
        ))}
      </div>
      {weeks.map((week) => (
        <div className="rr-cal-row" role="row" key={week[0]}>
          {week.map((iso) => {
            const [, m, d] = iso.split('-').map(Number);
            const open = OPEN_NIGHTS.includes(iso);
            const final = iso === FINAL_NIGHT;
            const past = iso < today;
            const showMonth = d === 1 || iso === week[0] && week === weeks[0];
            const event = SPECIAL_EVENTS.find((e) => e.date === iso);
            if (event) {
              return (
                <span role="cell" key={iso} className={`rr-cal-day is-event${past ? ' is-past' : ''}${iso === today ? ' is-today' : ''}`}>
                  <Link to={event.to} className="rr-cal-event-link" aria-label={`${formatNight(iso, true)}: ${event.name}, ticketed event`}>
                    <span className="rr-cal-num" aria-hidden="true">
                      {showMonth && <small>{MONTHS[m - 1]} </small>}{d}
                    </span>
                    <span className="rr-cal-tag" aria-hidden="true">{event.tag}</span>
                  </Link>
                </span>
              );
            }
            return (
              <span
                role="cell"
                key={iso}
                className={`rr-cal-day${open ? ' is-open' : ''}${final ? ' is-final' : ''}${past ? ' is-past' : ''}${iso === today ? ' is-today' : ''}`}
                aria-label={`${formatNight(iso, true)}: ${open ? `open ${nightHours(iso).label}` : 'closed'}`}
              >
                <span className="rr-cal-num" aria-hidden="true">
                  {showMonth && <small>{MONTHS[m - 1]} </small>}{d}
                </span>
                {open && <span className="rr-cal-tag" aria-hidden="true">{final ? `Last call ${nightHours(iso).short}` : nightHours(iso).short}</span>}
              </span>
            );
          })}
        </div>
      ))}
      <p className="rr-cal-legend">
        <span><i className="rr-key rr-key-open" aria-hidden="true" /> Open (hours on each day)</span>
        <span><i className="rr-key rr-key-event" aria-hidden="true" /> Ticketed event &mdash; tap for tickets</span>
      </p>
    </div>
  );
}

function Menu() {
  const [feed, setFeed] = useState({ state: 'loading', items: [] });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    fetch(MENU_API, { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((json) => { if (!cancelled) setFeed({ state: 'ready', items: parseMenuFeed(json) }); })
      .catch(() => { if (!cancelled) setFeed({ state: 'error', items: [] }); })
      .finally(() => clearTimeout(timer));
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, []);

  if (feed.state === 'loading') {
    return <p className="rr-menu-loading" role="status">Pouring the menu&hellip;</p>;
  }
  if (!feed.items.length) {
    return (
      <div className="rr-menu-empty">
        <p className="rr-script">Ask at the bar!</p>
        <p>We couldn&rsquo;t load the cocktail menu just now. Our full list of holiday cocktails is waiting for you at the Reindeer Room.</p>
      </div>
    );
  }
  return (
    <div className="rr-menu-card">
      <h3 className="rr-menu-card-title">Signature Cocktails</h3>
      <ul className="rr-menu-list">
        {feed.items.map((item) => (
          <li key={item.name}>
            <div className="rr-menu-line">
              <span className="rr-menu-name">{item.name}</span>
              <span className="rr-menu-dots" aria-hidden="true" />
              {item.price && <span className="rr-menu-price">{item.price}</span>}
            </div>
            {(item.description || item.naOption) && (
              <p className="rr-menu-desc">
                {item.description}
                {item.naOption && <span className="rr-menu-na">N/A available</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="rr-menu-foot">Prices before tax &middot; 21+ with valid ID &middot; Beer, wine &amp; more at the bar</p>
    </div>
  );
}

export default function ReindeerRoom() {
  return (
    <div className="reindeer-page">
      <section className="rr-hero" aria-labelledby="rr-title">
        <div className="container rr-hero-inner">
          <p className="rr-eyebrow">Holiday Pop-Up Bar &middot; Year Two</p>
          <h1 id="rr-title" className="rr-logo">
            <img src="/brand/reindeer-room-logo.png" alt="Marge's Reindeer Room" width="1600" height="585" />
          </h1>
          <p className="rr-hero-dates">
            Thursdays &amp; Fridays &middot; 4pm &ndash; 9pm
            <br />
            Saturdays &middot; 2pm &ndash; 11pm
            <br />
            Nov 27 &ndash; Dec 19
            <br />
            Plus one final night: Wednesday, Dec 23
          </p>
          <p className="rr-walkin"><strong>No reservations</strong> &mdash; just walk in!</p>
          <StatusPill />
          <div className="rr-actions">
            <a href="#dates" className="rr-btn rr-btn-red">See the Dates</a>
            <a href={location.mapsUrl} target="_blank" rel="noopener noreferrer" className="rr-btn rr-btn-pine">
              Get Directions
            </a>
          </div>
        </div>
      </section>
      <div className="rr-stripe" aria-hidden="true" />

      <section className="rr-intro" aria-labelledby="rr-intro-heading">
        <div className="container rr-intro-inner">
          <div className="rr-intro-copy">
            <h2 id="rr-intro-heading" className="rr-script">Back for round two</h2>
            <p>
              Marge&rsquo;s Reindeer Room is back. For one month only, the old Teddy&rsquo;s space at
              212 Broadway turns into Marge&rsquo;s holiday pop-up bar.
            </p>
            <p>
              Bring your people, grab a drink, and get into the spirit. When it&rsquo;s gone,
              it&rsquo;s gone until next year.
            </p>
          </div>
          <dl className="rr-facts">
            <div>
              <dt>When</dt>
              <dd>{REINDEER_WEEKLY}<br />Nov 27 &ndash; Dec 19 + Wed, Dec 23 (4pm &ndash; 9pm)</dd>
            </div>
            <div>
              <dt>Where</dt>
              <dd>{location.address}, {location.city}<br />{location.note}</dd>
            </div>
            <div>
              <dt>Reservations</dt>
              <dd>Not needed &mdash; walk-ins only<br />(Online reservations are for the Supper Club)</dd>
            </div>
            <div>
              <dt>Parking</dt>
              <dd>{parking.name}<br />{parking.note}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="rr-section rr-dates" id="dates" aria-labelledby="rr-dates-heading">
        <div className="container">
          <div className="rr-head">
            <h2 id="rr-dates-heading" className="rr-script">Open Nights</h2>
            <p>
              {OPEN_NIGHTS.length} nights: {REINDEER_WEEKLY}, and a final Wednesday 4pm &ndash; 9pm &mdash; plus the{' '}
              <Link to="/karaoke-brunch">Christmas Karaoke Brunch</Link> on Sunday, Dec 20.
            </p>
          </div>
          <DatesCalendar />
          <ul className="rr-night-list">
            {[...OPEN_NIGHTS.map((iso) => ({ iso })), ...SPECIAL_EVENTS.map((e) => ({ iso: e.date, event: e }))]
              .sort((a, b) => a.iso.localeCompare(b.iso))
              .map(({ iso, event }) =>
                event ? (
                  <li key={`${iso}-event`} className="is-event">
                    <span>{formatNight(iso)}</span>
                    <Link to={event.to}>{event.tag} &rarr;</Link>
                  </li>
                ) : (
                  <li key={iso} className={iso === FINAL_NIGHT ? 'is-final' : ''}>
                    <span>{formatNight(iso)}</span>
                    <span>{iso === FINAL_NIGHT ? `Final night · ${nightHours(iso).label}` : nightHours(iso).label}</span>
                  </li>
                )
              )}
          </ul>
        </div>
      </section>

      {karaokeBrunchUpcoming() && (
        <section className="rr-section rr-event" aria-label="Christmas Karaoke Brunch tickets">
          <div className="container">
            <TicketEvent variant="compact" />
          </div>
        </section>
      )}

      <section className="rr-section rr-menu" id="menu" aria-labelledby="rr-menu-heading">
        <div className="container">
          <div className="rr-head">
            <h2 id="rr-menu-heading" className="rr-script">The Menu</h2>
          </div>
          <Menu />
        </div>
      </section>

      <section className="rr-section rr-visit" aria-labelledby="rr-visit-heading">
        <div className="container">
          <div className="rr-head">
            <h2 id="rr-visit-heading" className="rr-script">Getting Here</h2>
          </div>
          <div className="rr-visit-grid">
            <div className="rr-card">
              <p className="rr-card-label">The Bar</p>
              <h3>{location.address}</h3>
              <p>{location.city}<br />{location.note}</p>
              <a href={location.mapsUrl} target="_blank" rel="noopener noreferrer" className="rr-btn rr-btn-red">
                Get Directions
              </a>
            </div>
            <div className="rr-card">
              <p className="rr-card-label">Parking</p>
              <h3>{parking.name}</h3>
              <p>Our recommended spot.<br /><strong>{parking.note}.</strong></p>
              <a href={parking.mapsUrl} target="_blank" rel="noopener noreferrer" className="rr-btn rr-btn-pine">
                Find the Garage
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="rr-more" aria-labelledby="rr-more-heading">
        <div className="container rr-more-inner">
          <div>
            <h2 id="rr-more-heading" className="rr-script">Make a night of it</h2>
            <p>The rest of the Marge&rsquo;s family is just a few blocks away in downtown Fargo.</p>
          </div>
          <div className="rr-actions">
            <Link to="/fargo/supper-club" className="rr-btn rr-btn-gold">Marge&rsquo;s Supper Club</Link>
            <Link to="/fargo/bar" className="rr-btn rr-btn-ghost">Marge&rsquo;s Bar</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
