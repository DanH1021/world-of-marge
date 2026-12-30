// POST /.netlify/functions/giftcard-webhook  (Stripe webhook endpoint)
// When a gift card checkout is paid, emails the order to Jenny so she can
// fulfill it, and emails the buyer a confirmation with pickup / mailing info.
// Needs in Netlify env vars:
//   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (from this endpoint in Stripe),
//   SMTP_USER, SMTP_PASS (Gmail address + app password, same as Chef's Table)
// Optional: GIFTCARD_ALERT_TO (default jenny@boilerroomfargo.com, comma-separated)
import Stripe from 'stripe';
import nodemailer from 'nodemailer';
import { formatPickup, pickupSummary, PICKUP_LOCATIONS, GIFT_CARD_NOTE } from '../../src/shared/giftCards.js';

const DEFAULT_ALERT_TO = 'jenny@boilerroomfargo.com';
const money = (cents) => `$${(cents / 100).toFixed(2).replace(/\.00$/, '')}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function field(session, key) {
  const f = (session.custom_fields || []).find((x) => x.key === key);
  return f?.text?.value || '';
}

function orderDetails(session, lineItems) {
  const md = session.metadata || {};
  const ship = session.shipping_details || session.collected_information?.shipping_details || null;
  const cust = session.customer_details || {};
  const items = lineItems.map((li) => `${li.quantity} × ${li.description} (${money(li.amount_total)})`);
  const addr = ship?.address
    ? [ship.name, ship.address.line1, ship.address.line2, `${ship.address.city}, ${ship.address.state} ${ship.address.postal_code}`].filter(Boolean)
    : [];
  return {
    delivery: md.delivery,
    pickupDate: md.pickup_date,
    pickupLocation: PICKUP_LOCATIONS[md.pickup_location] ? md.pickup_location : 'diner',
    items,
    total: money(session.amount_total || 0),
    buyerName: cust.name || '',
    buyerEmail: cust.email || '',
    buyerPhone: cust.phone || '',
    toName: field(session, 'toname'),
    message: field(session, 'giftmessage'),
    address: addr,
    id: session.payment_intent || session.id,
  };
}

function staffEmail(o) {
  const locLabel = PICKUP_LOCATIONS[o.pickupLocation].label;
  const how = o.delivery === 'mail' ? 'MAIL' : `PICKUP at ${locLabel} ${formatPickup(o.pickupDate)}`;
  const rows = [
    ['Delivery', o.delivery === 'mail' ? 'Mail it ($1 fee paid)' : `Pick up at ${locLabel} on ${formatPickup(o.pickupDate)} (${PICKUP_LOCATIONS[o.pickupLocation].hours})`],
    ['Cards', o.items.join('<br>')],
    ['Total paid', o.total],
    ['Buyer', `${o.buyerName}<br>${o.buyerEmail}<br>${o.buyerPhone}`],
    ['For', o.toName || '—'],
    ['Gift message', o.message || '—'],
    ...(o.delivery === 'mail' ? [['Mail to', o.address.join('<br>')]] : []),
    ['Stripe payment', o.id],
  ];
  const html = `<h2 style="font-family:sans-serif">New gift card order: ${esc(how)}</h2>
<table cellpadding="6" style="font-family:sans-serif;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="vertical-align:top;font-weight:bold;border-bottom:1px solid #ddd">${esc(k)}</td><td style="border-bottom:1px solid #ddd">${k === 'Cards' || k === 'Buyer' || k === 'Mail to' ? v.split('<br>').map(esc).join('<br>') : esc(v)}</td></tr>`)
    .join('')}</table>`;
  const text = rows.map(([k, v]) => `${k}: ${String(v).replace(/<br>/g, '\n  ')}`).join('\n');
  return { subject: `Gift card order: ${o.items.join(', ')} (${how})`, html, text };
}

function buyerEmail(o) {
  const how = o.delivery === 'mail'
    ? `We'll mail your gift card order to:\n${o.address.join('\n')}\nCards are mailed every Friday.`
    : `Pick up on ${pickupSummary(o.pickupLocation, o.pickupDate)}, or any pickup day after that.`;
  const text = `Thanks for your order!\n\n${o.items.join('\n')}\nTotal: ${o.total}\n\n${how}\n\n${GIFT_CARD_NOTE}.\n\nQuestions? Just reply to this email.\n\nWorld of Marge's`;
  const html = `<div style="font-family:sans-serif;line-height:1.5"><h2>Thanks for your order!</h2><p>${o.items.map(esc).join('<br>')}<br><strong>Total: ${esc(o.total)}</strong></p><p>${esc(how).replace(/\n/g, '<br>')}</p><p>${esc(GIFT_CARD_NOTE)}.</p><p>Questions? Just reply to this email.</p><p>World of Marge&rsquo;s</p></div>`;
  return { subject: "Your World of Marge's gift card order", html, text };
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY) {
    console.error('Gift card webhook: STRIPE_WEBHOOK_SECRET / STRIPE_SECRET_KEY not set');
    return new Response('Webhook not configured', { status: 500 });
  }
  const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
  const raw = await req.text();
  let evt;
  try {
    evt = stripe.webhooks.constructEvent(raw, req.headers.get('stripe-signature'), secret);
  } catch (err) {
    console.error('Gift card webhook signature check failed:', err.message);
    return new Response('Invalid signature', { status: 400 });
  }

  if (evt.type !== 'checkout.session.completed' && evt.type !== 'checkout.session.async_payment_succeeded') {
    return new Response('ignored', { status: 200 });
  }

  try {
    // Re-read so the shape matches this code's API version.
    const session = await stripe.checkout.sessions.retrieve(evt.data.object.id);
    if (session.metadata?.source !== 'wom-giftcards') return new Response('not a gift card order', { status: 200 });
    if (session.payment_status !== 'paid') return new Response('not paid yet', { status: 200 });

    // Send each order's emails once, even if Stripe retries the webhook.
    const pi = session.payment_intent ? await stripe.paymentIntents.retrieve(session.payment_intent) : null;
    if (pi?.metadata?.giftcard_emailed === 'yes') return new Response('already sent', { status: 200 });

    const lineItems = (await stripe.checkout.sessions.listLineItems(session.id, { limit: 20 })).data;
    const order = orderDetails(session, lineItems);

    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      console.error('Gift card order paid but SMTP_USER / SMTP_PASS not set — no email sent', order.id);
      return new Response('email not configured', { status: 500 }); // Stripe retries once email is set up
    }
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: process.env.SMTP_USER, pass: String(process.env.SMTP_PASS).replace(/\s+/g, '') },
    });
    const from = `"World of Marge's Gift Cards" <${process.env.SMTP_USER}>`;
    const alertTo = (process.env.GIFTCARD_ALERT_TO || DEFAULT_ALERT_TO).split(',').map((s) => s.trim()).filter(Boolean);

    const staff = staffEmail(order);
    await transport.sendMail({ from, to: alertTo, replyTo: order.buyerEmail || undefined, ...staff });

    if (order.buyerEmail) {
      try {
        await transport.sendMail({ from, to: order.buyerEmail, replyTo: alertTo[0], ...buyerEmail(order) });
      } catch (err) {
        console.error('Buyer confirmation email failed (staff email was sent):', err.message);
      }
    }
    if (pi) await stripe.paymentIntents.update(pi.id, { metadata: { ...pi.metadata, giftcard_emailed: 'yes' } });
    console.log('Gift card order emailed', order.id);
    return new Response('ok', { status: 200 });
  } catch (err) {
    console.error('Gift card webhook error:', err);
    return new Response('error', { status: 500 }); // Stripe will retry
  }
};
