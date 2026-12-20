// Razorpay helper functions for Surprise Box.
//  - createPayLink: makes a fresh one-time Razorpay payment link for the logged-in user and plan.
//  - claimPayment:  checks the payment with Razorpay and switches the plan on.
// The Razorpay secret key lives only here, as a Firebase secret. It never goes in the website.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { logger } = require('firebase-functions');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp();

const KEY_ID = defineSecret('RAZORPAY_KEY_ID');
const KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

// Where Razorpay sends the customer back after paying. Change this if the site moves.
const RETURN_URL = 'https://abhiiiv13.github.io/surprise-box/';

const PLANS = {
  month: { paise: 900, label: '1 month' },
  year: { paise: 4900, label: '1 year' },
  life: { paise: 99900, label: 'Lifetime' },
};
// The plan given is decided by the amount actually paid (in paise), highest first.
const TIERS = [
  { plan: 'life', paise: 99900, days: null },
  { plan: 'year', paise: 4900, days: 365 },
  { plan: 'month', paise: 900, days: 30 },
];
const LIFE = 253402300799000;
const MAX_PAYMENT_AGE_DAYS = 7;
const OPTS = { region: 'asia-south1', secrets: [KEY_ID, KEY_SECRET], maxInstances: 10 };

const authHeader = () => 'Basic ' + Buffer.from(KEY_ID.value() + ':' + KEY_SECRET.value()).toString('base64');
const rz = (path, init = {}) =>
  fetch('https://api.razorpay.com/v1' + path, {
    ...init,
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
const SETUP_ERR = 'Automatic check is not set up correctly yet. Please send this for a manual check.';
const BUSY = 'Payment check is busy. Try again in a minute.';

// ---------- start a payment ----------
exports.createPayLink = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please log in first.');
  const plan = (req.data || {}).plan;
  const P = PLANS[plan];
  if (!P) throw new HttpsError('invalid-argument', 'Unknown plan.');
  const email = (req.auth.token && req.auth.token.email) || '';
  let r;
  try {
    r = await rz('/payment_links', {
      method: 'POST',
      body: JSON.stringify({
        amount: P.paise,
        currency: 'INR',
        accept_partial: false,
        reference_id: 'sb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        description: 'Surprise Box ' + P.label,
        notify: { sms: false, email: false },
        reminder_enable: false,
        expire_by: Math.floor(Date.now() / 1000) + 24 * 3600,
        notes: { uid: req.auth.uid, plan, email },
        callback_url: RETURN_URL,
        callback_method: 'get',
      }),
    });
  } catch (e) {
    logger.error('Razorpay unreachable', e);
    throw new HttpsError('aborted', BUSY);
  }
  if (!r.ok) {
    let body = '';
    try { body = await r.text(); } catch (e) {}
    logger.error('Razorpay refused to create a payment link', { status: r.status, body });
    throw new HttpsError('failed-precondition', 'Could not start the payment. Please try again in a minute.');
  }
  const j = await r.json();
  return { url: j.short_url, linkId: j.id };
});

// ---------- verify a payment and switch the plan on ----------
async function activate(req, payId, amount) {
  const tier = TIERS.find((t) => amount >= t.paise);
  if (!tier) throw new HttpsError('failed-precondition', 'The amount paid (₹' + amount / 100 + ') is below the lowest plan (₹9).');
  const db = getFirestore();
  const claimRef = db.doc('claimed/' + payId);
  const userRef = db.doc('users/' + req.auth.uid);
  const email = (req.auth.token && req.auth.token.email) || '';
  return db.runTransaction(async (t) => {
    const c = await t.get(claimRef);
    if (c.exists) throw new HttpsError('already-exists', 'This Payment ID has already been used.');
    const u = await t.get(userRef);
    const have = u.exists ? u.data().paidUntil || 0 : 0;
    const next = have >= LIFE || tier.days === null ? LIFE : Math.max(Date.now(), have) + tier.days * 864e5;
    const entry = { plan: tier.plan, amount, at: Date.now(), until: next };
    t.set(claimRef, { uid: req.auth.uid, email, plan: tier.plan, amount, at: Date.now() });
    t.set(userRef, { paidUntil: next, plan: tier.plan, email, history: FieldValue.arrayUnion(entry) }, { merge: true });
    return { paidUntil: next, plan: tier.plan };
  });
}

exports.claimPayment = onCall(OPTS, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please log in first.');
  const data = req.data || {};

  // Health check used by the site's Diagnose button and the admin panel.
  if (data.ping) {
    const id = KEY_ID.value() || '';
    const mode = id.startsWith('rzp_live_') ? 'live' : id.startsWith('rzp_test_') ? 'test' : 'unknown';
    let keys = 'bad';
    try {
      const r = await rz('/payments?count=1');
      keys = r.ok ? 'ok' : 'bad';
      if (!r.ok) logger.error('Razorpay key check failed', { status: r.status });
    } catch (e) {
      keys = 'unreachable';
      logger.error('Razorpay unreachable', e);
    }
    return { deployed: true, keys, mode, payLinks: true };
  }

  // A) The customer came back from a payment link made by createPayLink. It is tied to their account.
  if (data.linkId) {
    const lid = String(data.linkId);
    if (!/^plink_[A-Za-z0-9]{8,30}$/.test(lid)) throw new HttpsError('invalid-argument', 'This payment link is not valid.');
    let r;
    try { r = await rz('/payment_links/' + lid); } catch (e) { logger.error('Razorpay unreachable', e); throw new HttpsError('aborted', BUSY); }
    if (r.status === 401) { logger.error('Razorpay rejected our API keys'); throw new HttpsError('failed-precondition', SETUP_ERR); }
    if (r.status === 400 || r.status === 404) throw new HttpsError('invalid-argument', 'We could not find this payment. Please send it for a manual check.');
    if (!r.ok) { logger.error('Razorpay error', { status: r.status }); throw new HttpsError('aborted', BUSY); }
    const L = await r.json();
    if ((L.notes || {}).uid !== req.auth.uid) {
      throw new HttpsError('permission-denied', 'This payment was started from a different login. Log in with the same Google account you used to pay.');
    }
    const pay = (L.payments || []).find((x) => x.status === 'captured');
    if (L.status !== 'paid' || !pay) {
      throw new HttpsError('failed-precondition', 'This payment is not completed yet (status: ' + L.status + '). Wait a minute and try again.');
    }
    return activate(req, pay.payment_id, L.amount_paid || pay.amount);
  }

  // B) Manual: the customer typed a Payment ID. Kept as a backup for payments made outside the site.
  const id = typeof data.payId === 'string' ? data.payId.trim() : '';
  if (!/^pay_[A-Za-z0-9]{8,30}$/.test(id)) {
    throw new HttpsError('invalid-argument', 'That does not look like a Payment ID. It starts with pay_.');
  }
  let r;
  try { r = await rz('/payments/' + id); } catch (e) { logger.error('Razorpay unreachable', e); throw new HttpsError('aborted', BUSY); }
  if (r.status === 401) { logger.error('Razorpay rejected our API keys. Check live vs test keys.'); throw new HttpsError('failed-precondition', SETUP_ERR); }
  if (r.status === 400 || r.status === 404) {
    logger.warn('Payment id not found at Razorpay', { id, status: r.status, keyMode: (KEY_ID.value() || '').slice(0, 9) });
    throw new HttpsError('invalid-argument', 'We could not find this Payment ID. Check it and try again.');
  }
  if (!r.ok) { logger.error('Razorpay error', { status: r.status }); throw new HttpsError('aborted', BUSY); }
  const p = await r.json();
  if (p.status !== 'captured') {
    throw new HttpsError('failed-precondition', 'This payment is not completed yet (status: ' + p.status + '). Wait a minute and try again.');
  }
  if (p.currency !== 'INR') throw new HttpsError('failed-precondition', 'Only INR payments are accepted.');
  if (p.refunded || (p.amount_refunded || 0) > 0) throw new HttpsError('failed-precondition', 'This payment was refunded.');
  if (Date.now() / 1000 - p.created_at > MAX_PAYMENT_AGE_DAYS * 86400) {
    throw new HttpsError('failed-precondition', 'This payment is older than ' + MAX_PAYMENT_AGE_DAYS + ' days. Please send it for a manual check.');
  }
  return activate(req, id, p.amount);
});
