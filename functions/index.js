// Checks a Razorpay Payment ID on the server and switches the user's plan on.
// The Razorpay secret key lives only here, as a Firebase secret. It never goes in the website.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp();

const KEY_ID = defineSecret('RAZORPAY_KEY_ID');
const KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

// Prices in paise. Keep these in sync with the site (₹9, ₹49, ₹999).
const PLANS = {
  month: { paise: 900, days: 30 },
  year: { paise: 4900, days: 365 },
  life: { paise: 99900, days: null },
};
const LIFE = 253402300799000;
const MAX_PAYMENT_AGE_DAYS = 7;

exports.claimPayment = onCall(
  { region: 'asia-south1', secrets: [KEY_ID, KEY_SECRET], maxInstances: 10 },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Please log in first.');

    const { plan, payId } = req.data || {};
    const P = PLANS[plan];
    if (!P) throw new HttpsError('invalid-argument', 'Unknown plan.');
    const id = typeof payId === 'string' ? payId.trim() : '';
    if (!/^pay_[A-Za-z0-9]{8,30}$/.test(id)) {
      throw new HttpsError('invalid-argument', 'That does not look like a Payment ID. It starts with pay_.');
    }

    const auth = 'Basic ' + Buffer.from(KEY_ID.value() + ':' + KEY_SECRET.value()).toString('base64');
    let r;
    try {
      r = await fetch('https://api.razorpay.com/v1/payments/' + id, { headers: { Authorization: auth } });
    } catch (e) {
      throw new HttpsError('aborted', 'Payment check is busy. Try again in a minute.');
    }
    if (r.status === 400 || r.status === 404) {
      throw new HttpsError('invalid-argument', 'We could not find this Payment ID. Check it and try again.');
    }
    if (!r.ok) throw new HttpsError('aborted', 'Payment check is busy. Try again in a minute.');
    const p = await r.json();

    if (p.status !== 'captured') {
      throw new HttpsError('failed-precondition', 'This payment is not completed yet (status: ' + p.status + '). Wait a minute and try again.');
    }
    if (p.currency !== 'INR' || p.amount !== P.paise) {
      throw new HttpsError('failed-precondition', 'The amount paid (₹' + p.amount / 100 + ') does not match this plan (₹' + P.paise / 100 + ').');
    }
    if (p.refunded || (p.amount_refunded || 0) > 0) {
      throw new HttpsError('failed-precondition', 'This payment was refunded.');
    }
    if (Date.now() / 1000 - p.created_at > MAX_PAYMENT_AGE_DAYS * 86400) {
      throw new HttpsError('failed-precondition', 'This payment is older than ' + MAX_PAYMENT_AGE_DAYS + ' days. Please contact support.');
    }

    const db = getFirestore();
    const claimRef = db.doc('claimed/' + id);
    const userRef = db.doc('users/' + req.auth.uid);
    const email = (req.auth.token && req.auth.token.email) || '';

    const paidUntil = await db.runTransaction(async (t) => {
      const c = await t.get(claimRef);
      if (c.exists) throw new HttpsError('already-exists', 'This Payment ID has already been used.');
      const u = await t.get(userRef);
      const have = u.exists ? u.data().paidUntil || 0 : 0;
      const next = have >= LIFE || P.days === null ? LIFE : Math.max(Date.now(), have) + P.days * 864e5;
      t.set(claimRef, { uid: req.auth.uid, email, plan, amount: p.amount, at: Date.now() });
      const entry = { plan, amount: p.amount, at: Date.now(), until: next };
      t.set(userRef, { paidUntil: next, plan, email, history: FieldValue.arrayUnion(entry) }, { merge: true });
      return next;
    });

    return { paidUntil };
  }
);
