// POST /.netlify/functions/giftcard-checkout
// Starts a Stripe Checkout for World of Marge's gift cards and returns { url }.
// Needs STRIPE_SECRET_KEY (Marge's Diner Stripe account) in Netlify env vars.
// Card details are entered on Stripe's own page; this site never sees them.
import Stripe from 'stripe';
import { validateOrder, formatPickup, pickupSummary, PICKUP_LOCATIONS, MAIL_FEE_CENTS, GIFT_CARD_NOTE } from '../../src/shared/giftCards.js';

const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!process.env.STRIPE_SECRET_KEY) return json(503, { error: 'Gift card checkout is not set up yet. Please try again soon.' });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: 'Bad request' }); }
  const check = validateOrder(body);
  if (!check.ok) return json(400, { error: check.error });
  const { amount, qty, delivery, pickupLocation, pickupDate } = check.order;
  const locLabel = pickupLocation ? PICKUP_LOCATIONS[pickupLocation].label : '';

  const site = (process.env.URL || 'https://worldofmarge.com').replace(/\/$/, '');
  const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
  const howText = delivery === 'mail'
    ? 'Mailed to the address you enter (cards are mailed every Friday).'
    : `Pick up ${pickupSummary(pickupLocation, pickupDate)}. Cards are ready 48 hours after you order.`;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{
        quantity: qty,
        price_data: {
          currency: 'usd',
          unit_amount: amount * 100,
          product_data: {
            name: `$${amount} World of Marge’s Gift Card`,
            description: `${GIFT_CARD_NOTE}. ${delivery === 'mail' ? 'Mailed.' : `Pickup at ${locLabel}, ${formatPickup(pickupDate)}.`}`,
          },
        },
      }],
      ...(delivery === 'mail'
        ? {
            shipping_address_collection: { allowed_countries: ['US'] },
            shipping_options: [{
              shipping_rate_data: {
                type: 'fixed_amount',
                display_name: 'Mailed (USPS) — cards mail every Friday',
                fixed_amount: { amount: MAIL_FEE_CENTS, currency: 'usd' },
              },
            }],
          }
        : {}),
      phone_number_collection: { enabled: true },
      custom_fields: [
        { key: 'toname', label: { type: 'custom', custom: 'Who is it for? (optional)' }, type: 'text', optional: true, text: { maximum_length: 80 } },
        { key: 'giftmessage', label: { type: 'custom', custom: 'Gift message (optional)' }, type: 'text', optional: true, text: { maximum_length: 255 } },
      ],
      custom_text: { submit: { message: howText } },
      metadata: { source: 'wom-giftcards', delivery, pickup_location: pickupLocation || '', pickup_date: pickupDate || '', amount: String(amount), qty: String(qty) },
      payment_intent_data: {
        description: `Gift cards: ${qty} x $${amount} (${delivery === 'mail' ? 'mail' : `pickup ${locLabel} ${pickupDate}`})`,
        metadata: { source: 'wom-giftcards', delivery, pickup_location: pickupLocation || '', pickup_date: pickupDate || '' },
      },
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      success_url: `${site}/gift-cards?order=success`,
      cancel_url: `${site}/gift-cards`,
    });
    return json(200, { url: session.url });
  } catch (err) {
    console.error('giftcard-checkout error:', err);
    return json(500, { error: 'Could not start checkout. Please try again.' });
  }
};
