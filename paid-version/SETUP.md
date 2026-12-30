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

## Auto-activate (Cloud Function) - ek baar ka setup
Is ke baad customer ka plan Payment ID dalte hi turant on ho jata hai. Approve button ki zaroorat nahi padti.

1. **Blaze plan:** Firebase console → neeche left "Upgrade" / Usage and billing → **Blaze (pay as you go)**. Card chahiye. Chhote use mein bill lagbhag ₹0 rehta hai. Billing alert (jaise ₹100) laga lo.
2. **Razorpay API keys:** Razorpay Dashboard → Account & Settings → **API Keys → Generate Key** (Live mode). **Key Id** (`rzp_live_...`) aur **Key Secret** milega. Secret sirf ek baar dikhta hai. Ye kisi ko mat bhejna, chat mein bhi nahi, aur GitHub mein bhi nahi.
3. **Deploy (browser se, laptop zaroori nahi):** https://shell.cloud.google.com kholo (Google Cloud Shell) aur ye chalao:
```
git clone https://github.com/abhiiiv13/surprise-box && cd surprise-box
npm i -g firebase-tools
firebase login --no-localhost
firebase functions:secrets:set RAZORPAY_KEY_ID
firebase functions:secrets:set RAZORPAY_KEY_SECRET
(cd functions && npm install)
firebase deploy --only functions
```
   Key Id aur Key Secret poochne par yahin paste karo.
4. Deploy ke baad site par ek ₹9 ka test payment karke Payment ID dalo. "Your plan is on" aana chahiye.

Agar function deploy nahi hai, site purane manual approve tareeke par chalti rehti hai.

## Function update karne ke baad (redeploy)
Jab bhi `functions/index.js` badle (jaise abhi), Cloud Shell mein ye chalao:
```
cd surprise-box && git pull
(cd functions && npm install)
firebase deploy --only functions
```
(Cloud Shell naya khule to pehle `npm i -g firebase-tools` aur `firebase login --no-localhost` dobara karna pad sakta hai.)

## Kuch kaam na kare to
1. Site par neeche **Having trouble? Check my account** dabao. Har line ✓ ya ✗ dikhegi, ✗ wali line mein kaaran likha hoga.
2. Admin account se login karo. **Payments to approve** ke upar "Automatic payment check" ka status dikhta hai (ON / OFF / keys galat).
3. Razorpay keys **Live mode** ki honi chahiye (`rzp_live_...`). `rzp_test_...` se asli payments nahi milte.
4. Firebase console → Functions → Logs mein function ke asli error dikhte hain.

## Payment links (naya tareeka, purana single-use link band)
Pehle ke `rzp.io/rzp/...` links Razorpay ke "Payment Links" the, jo sirf EK payment ke liye chalte hain. Ek payment ke baad wo "Already paid" dikhane lagte hain aur dusre log pay nahi kar paate. Ab ye link site khud har khareed ke liye naya banati hai:

1. Customer plan chunke **Pay now** dabata hai. Function Razorpay se uske login (uid) se jooda ek naya link banata hai.
2. Customer pay karta hai aur Razorpay use apne aap site par wapas bhej deta hai.
3. Site function se payment verify karwati hai aur plan turant on ho jata hai. Payment ID likhne ki zaroorat nahi.
4. Link usi Google account se jooda hota hai jisse pay kiya gaya. Dusra account us payment ko claim nahi kar sakta.

Is ke liye function **dobara deploy** karna padega (upar "Function update karne ke baad" dekho). Site `index.html` mein `RETURN_URL` ki jagah function mein `functions/index.js` ke upar `RETURN_URL` hai. Site ka address badle to wahan badalna.

Razorpay account mein **Payment Links** ka feature on hona chahiye (Dashboard → Payment Links dikhna chahiye). Live mode ki keys zaroori hain.

## Pehle se kiye hue payment ko on karna
Jis Google account se pay kiya tha usse login karo, plan chuno, dialog mein **Already paid? Enter your Payment ID** kholo aur Razorpay Dashboard → Payments se `pay_...` ID paste karo. (7 din se purani payment manual check se on hogi.)
