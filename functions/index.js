// Checks a Razorpay Payment ID on the server and switches the user's plan on.
// The Razorpay secret key lives only here, as a Firebase secret. It never goes in the website.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { logger } = require('firebase-functions');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp();

const KEY_ID = defineSecret('RAZORPAY_KEY_ID');
const KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

// The plan is decided by the amount actually paid (in paise), highest first.
// Paying a little extra (fees, GST) still gets the plan. Paying less than Rs 9 gets nothing.
const TIERS = [
  { plan: 'life', paise: 99900, days: null },
  { plan: 'year', paise: 4900, days: 365 },
  { plan: 'month', paise: 900, days: 30 },
];
const LIFE = 253402300799000;
const MAX_PAYMENT_AGE_DAYS = 7;

const authHeader = () => 'Basic ' + Buffer.from(KEY_ID.value() + ':' + KEY_SECRET.value()).toString('base64');

exports.claimPayment = onCall(
  { region: 'asia-south1', secrets: [KEY_ID, KEY_SECRET], maxInstances: 10 },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Please log in first.');
    const data = req.data || {};

    // Health check used by the site's Diagnose button and the admin panel.
    if (data.ping) {
      const id = KEY_ID.value() || '';
      const mode = id.startsWith('rzp_live_') ? 'live' : id.startsWith('rzp_test_') ? 'test' : 'unknown';
      let keys = 'bad';
      try {
        const r = await fetch('https://api.razorpay.com/v1/payments?count=1', { headers: { Authorization: authHeader() } });
        keys = r.ok ? 'ok' : 'bad';
        if (!r.ok) logger.error('Razorpay key check failed', { status: r.status });
      } catch (e) {
        keys = 'unreachable';
        logger.error('Razorpay unreachable', e);
      }
      return { deployed: true, keys, mode };
    }

    const id = typeof data.payId === 'string' ? data.payId.trim() : '';
    if (!/^pay_[A-Za-z0-9]{8,30}$/.test(id)) {
      throw new HttpsError('invalid-argument', 'That does not look like a Payment ID. It starts with pay_.');
    }

    let r;
    try {
      r = await fetch('https://api.razorpay.com/v1/payments/' + id, { headers: { Authorization: authHeader() } });
    } catch (e) {
      logger.error('Razorpay unreachable', e);
      throw new HttpsError('aborted', 'Payment check is busy. Try again in a minute.');
    }
    if (r.status === 401) {
      logger.error('Razorpay rejected our API keys. Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (live vs test).');
      throw new HttpsError('failed-precondition', 'Automatic check is not set up correctly yet. Please send this for a manual check.');
    }
    if (r.status === 400 || r.status === 404) {
      logger.warn('Payment id not found at Razorpay', { id, status: r.status, keyMode: (KEY_ID.value() || '').slice(0, 9) });
      throw new HttpsError('invalid-argument', 'We could not find this Payment ID. Check it and try again.');
    }
    if (!r.ok) {
      logger.error('Razorpay error', { status: r.status });
      throw new HttpsError('aborted', 'Payment check is busy. Try again in a minute.');
    }
    const p = await r.json();

    if (p.status !== 'captured') {
      throw new HttpsError('failed-precondition', 'This payment is not completed yet (status: ' + p.status + '). Wait a minute and try again.');
    }
    if (p.currency !== 'INR') throw new HttpsError('failed-precondition', 'Only INR payments are accepted.');
    if (p.refunded || (p.amount_refunded || 0) > 0) throw new HttpsError('failed-precondition', 'This payment was refunded.');
    if (Date.now() / 1000 - p.created_at > MAX_PAYMENT_AGE_DAYS * 86400) {
      throw new HttpsError('failed-precondition', 'This payment is older than ' + MAX_PAYMENT_AGE_DAYS + ' days. Please send it for a manual check.');
    }
    const tier = TIERS.find((t) => p.amount >= t.paise);
    if (!tier) throw new HttpsError('failed-precondition', 'The amount paid (₹' + p.amount / 100 + ') is below the lowest plan (₹9).');

    const db = getFirestore();
    const claimRef = db.doc('claimed/' + id);
    const userRef = db.doc('users/' + req.auth.uid);
    const email = (req.auth.token && req.auth.token.email) || '';

    const result = await db.runTransaction(async (t) => {
      const c = await t.get(claimRef);
      if (c.exists) throw new HttpsError('already-exists', 'This Payment ID has already been used.');
      const u = await t.get(userRef);
      const have = u.exists ? u.data().paidUntil || 0 : 0;
      const next = have >= LIFE || tier.days === null ? LIFE : Math.max(Date.now(), have) + tier.days * 864e5;
      const entry = { plan: tier.plan, amount: p.amount, at: Date.now(), until: next };
      t.set(claimRef, { uid: req.auth.uid, email, plan: tier.plan, amount: p.amount, at: Date.now() });
      t.set(userRef, { paidUntil: next, plan: tier.plan, email, history: FieldValue.arrayUnion(entry) }, { merge: true });
      return { paidUntil: next, plan: tier.plan };
    });

    return result;
  }
);
