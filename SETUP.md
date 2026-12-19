# Surprise Box setup (30 minute ka kaam, sirf ek baar)

Aapko 3 files mili hain: `index.html`, `firestore.rules`, `SETUP.md`.

## 1. Firebase project banao (free)
1. https://console.firebase.google.com par jao, **Add project** dabao, naam do (jaise `surprise-box`).
2. Left menu: **Build → Authentication → Get started → Sign-in method → Google → Enable → Save**.
3. **Build → Firestore Database → Create database** (location: `asia-south1 Mumbai`, mode: Production).
4. **Authentication → Settings → Authorized domains → Add domain**: `tumhara-username.github.io`.

## 2. Firebase details index.html mein daalo
1. Project settings (gear icon) → **Your apps → Web (`</>`)** → app register karo.
2. Jo `firebaseConfig` dikhe usme se `apiKey`, `authDomain`, `projectId`, `appId` copy karo.
3. `index.html` ke top par `window.CFG` block mein paste karo:
   - `firebase:{apiKey:'...',authDomain:'...',projectId:'...',appId:'...'}`
   - `admin:'tumhari-gmail@gmail.com'` (isi email se Approve panel dikhega)
   - `payLink` pehle se aapka Razorpay link hai.
   (Ye web config public hota hai, isme chhupane wali cheez nahi. Razorpay ki Secret Key kabhi yahan mat daalna.)

## 3. Rules lagao (ye sabse zaroori hai)
1. Firestore → **Rules** tab.
2. `firestore.rules` ka poora text paste karo.
3. File mein `YOUR_EMAIL@gmail.com` ko apni Gmail se badlo (wahi jo `admin` mein dali).
4. **Publish** dabao.
Ye rules hi payment lock hain. Inke bina koi bhi free mein wishes bana sakta hai.

## 4. GitHub par daalo
`index.html` ko repo mein replace karo, commit karo. Pages pehle se on hai to 1–2 minute mein live.

## Payment kaise chalta hai
1. Customer login karta hai, plan chunta hai, aapka Razorpay link kholkar pay karta hai.
2. Receipt ka **Payment ID** (`pay_...`) site par daalta hai.
3. Aap site par login karo (admin email se). **Payments to approve** list dikhegi.
4. Razorpay dashboard mein wo Payment ID aur amount match karo, phir **Approve** dabao. Plan turant on ho jata hai.

Plan amounts: 1 month ₹9, 1 year ₹49, Lifetime ₹999. Approve karne se pehle amount zarur check karna, kyunki customer galat plan chun ke kam pay kar sakta hai.

## Baad mein auto-verify chahiye to
Razorpay Checkout + webhook + Firebase Cloud Function lagega (Blaze plan, card chahiye, usage chhota ho to bill lagbhag zero). Ye alag step hai, jab users badh jayein tab karna.

## Dhyan rakhne wali baatein
- Razorpay ko live karne ke liye KYC (PAN, bank) chahiye. Terms, Refund aur Contact page bhi maangte hain.
- Photos wish ke saath Firebase mein save hoti hain (har wish ~300 KB tak). Free limit: 1 GB data.

## Policy page
`policy.html` mein `const CONTACT=''` mein apni support email daalo. Razorpay live karte waqt ye page ka link (`https://abhiiiv13.github.io/surprise-box/policy.html`) Terms/Refund/Contact ke liye dena.
Payment Links ab ₹9, ₹49 aur ₹999 ke banane hain.
