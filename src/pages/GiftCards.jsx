import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  PRESET_AMOUNTS,
  CUSTOM_MIN,
  CUSTOM_MAX,
  MAX_QTY,
  MAIL_FEE_CENTS,
  PICKUP_PLACE,
  pickupDates,
  formatPickup,
  validateOrder,
} from '../shared/giftCards';
import './StaticPage.css';
import './GiftCards.css';

const money = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

function Success() {
  return (
    <div className="gc-success" role="status">
      <h2>Thank you, your order is in!</h2>
      <p>
        You&rsquo;ll get a receipt and a confirmation email shortly with your pickup day or mailing details.
        Questions? Just reply to the confirmation email.
      </p>
      <Link to="/gift-cards" className="btn btn-outline">Buy another gift card</Link>
    </div>
  );
}

export default function GiftCards() {
  const [params] = useSearchParams();
  const dates = useMemo(() => pickupDates(), []);

  const [choice, setChoice] = useState('50'); // '25' | '50' | '100' | 'custom'
  const [custom, setCustom] = useState('');
  const [qty, setQty] = useState(1);
  const [delivery, setDelivery] = useState('pickup');
  const [pickupDate, setPickupDate] = useState(dates[0]);
  const [status, setStatus] = useState('idle'); // idle | sending | error
  const [error, setError] = useState('');

  const amount = choice === 'custom' ? Number(custom) : Number(choice);
  const fee = delivery === 'mail' ? MAIL_FEE_CENTS / 100 : 0;
  const amountOk = Number.isInteger(amount) && amount >= CUSTOM_MIN && amount <= CUSTOM_MAX;
  const total = amountOk ? amount * qty + fee : null;

  async function checkout(e) {
    e.preventDefault();
    const order = { amount, qty, delivery, pickupDate: delivery === 'pickup' ? pickupDate : null };
    const check = validateOrder(order);
    if (!check.ok) {
      setStatus('error');
      setError(check.error);
      return;
    }
    setStatus('sending');
    setError('');
    try {
      const res = await fetch('/.netlify/functions/giftcard-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(order),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not start checkout. Please try again.');
      window.location.assign(data.url);
    } catch (err) {
      setStatus('error');
      setError(err.message || 'Could not start checkout. Please try again.');
    }
  }

  return (
    <div className="brand-umbrella">
      <header className="static-page-header">
        <div className="container">
          <p className="eyebrow">Gift Cards</p>
          <h1>Give a Little Marge&rsquo;s</h1>
          <p className="static-page-lede">
            Good at <strong>Marge&rsquo;s Diner</strong>, <strong>Marge&rsquo;s Supper Club</strong> and{' '}
            <strong>Marge&rsquo;s Bar</strong>. Pick it up at the Diner or have it mailed.
          </p>
        </div>
      </header>

      <section className="section-tight">
        <div className="container gc-container">
          {params.get('order') === 'success' ? (
            <Success />
          ) : (
            <form className="gc-form" onSubmit={checkout} noValidate>
              <fieldset className="gc-group">
                <legend>1. Choose an amount</legend>
                <div className="gc-amounts">
                  {PRESET_AMOUNTS.map((a) => (
                    <label key={a} className={`gc-amount ${choice === String(a) ? 'is-selected' : ''}`}>
                      <input
                        type="radio"
                        name="amount"
                        value={a}
                        checked={choice === String(a)}
                        onChange={() => setChoice(String(a))}
                      />
                      <span>${a}</span>
                    </label>
                  ))}
                  <label className={`gc-amount ${choice === 'custom' ? 'is-selected' : ''}`}>
                    <input type="radio" name="amount" value="custom" checked={choice === 'custom'} onChange={() => setChoice('custom')} />
                    <span>Other</span>
                  </label>
                </div>
                {choice === 'custom' && (
                  <label className="gc-field gc-custom">
                    <span>Your amount (${CUSTOM_MIN}–${CUSTOM_MAX}, whole dollars)</span>
                    <div className="gc-dollar">
                      <span aria-hidden="true">$</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={CUSTOM_MIN}
                        max={CUSTOM_MAX}
                        step="1"
                        value={custom}
                        onChange={(e) => setCustom(e.target.value)}
                        aria-invalid={custom !== '' && !amountOk ? 'true' : undefined}
                        autoFocus
                      />
                    </div>
                  </label>
                )}
                <label className="gc-field gc-qty">
                  <span>How many cards?</span>
                  <select value={qty} onChange={(e) => setQty(Number(e.target.value))}>
                    {Array.from({ length: MAX_QTY }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
              </fieldset>

              <fieldset className="gc-group">
                <legend>2. Pick up or mail?</legend>
                <div className="gc-delivery">
                  <label className={`gc-option ${delivery === 'pickup' ? 'is-selected' : ''}`}>
                    <input type="radio" name="delivery" value="pickup" checked={delivery === 'pickup'} onChange={() => setDelivery('pickup')} />
                    <span>
                      <strong>Pick up in store</strong> &middot; free
                      <small>{PICKUP_PLACE}</small>
                    </span>
                  </label>
                  <label className={`gc-option ${delivery === 'mail' ? 'is-selected' : ''}`}>
                    <input type="radio" name="delivery" value="mail" checked={delivery === 'mail'} onChange={() => setDelivery('mail')} />
                    <span>
                      <strong>Mail it</strong> &middot; $1
                      <small>US addresses. You&rsquo;ll enter the mailing address at checkout. Cards are mailed every Friday.</small>
                    </span>
                  </label>
                </div>
                {delivery === 'pickup' && (
                  <label className="gc-field">
                    <span>Pickup day (ready from the next business day)</span>
                    <select value={pickupDate} onChange={(e) => setPickupDate(e.target.value)}>
                      {dates.map((d) => (
                        <option key={d} value={d}>{formatPickup(d)}</option>
                      ))}
                    </select>
                  </label>
                )}
              </fieldset>

              <div className="gc-summary" aria-live="polite">
                {amountOk ? (
                  <>
                    <p>
                      {qty} &times; {money(amount)} gift card{qty > 1 ? 's' : ''}
                      {fee ? ` + ${money(fee)} mailing` : ''}
                    </p>
                    <p className="gc-total">Total: {money(total)}</p>
                  </>
                ) : (
                  <p>Enter an amount from ${CUSTOM_MIN} to ${CUSTOM_MAX}.</p>
                )}
              </div>

              {status === 'error' && <p className="gc-error" role="alert">{error}</p>}

              <button type="submit" className="btn btn-primary gc-submit" disabled={status === 'sending' || !amountOk}>
                {status === 'sending' ? 'Opening secure checkout…' : 'Continue to Secure Checkout'}
              </button>
              <p className="gc-fine">
                Payment is handled securely by Stripe. You can add who it&rsquo;s for and a gift message at checkout.
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
