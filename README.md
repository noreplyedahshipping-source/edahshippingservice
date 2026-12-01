# EDAH Core Server

Local development stores collections as JSON files under `data/`. In production (`NODE_ENV=production`), the service loads and persists collections in Cloud Firestore; see the repository's `FIREBASE_HOSTING.md` for migration and deployment. Authentication uses the app's phone/password flow. Paystack handles source-account lookup and verified wallet checkout; EDAH does not initiate outgoing transfers.

## Run

1. Install dependencies with `npm install`.
2. Set `JWT_SECRET` in `.env` to a unique random value.
3. Configure Resend using the instructions below before enabling sign-up or password reset.
4. Configure Paystack mode and keys in the backend `.env`. For testing, set `PAYSTACK_MODE=test`, then set `PAYSTACK_TEST_SECRET_KEY` and optionally `PAYSTACK_GHANA_TEST_SECRET_KEY` (Ghana falls back to the shared test key). For live payments, set `PAYSTACK_MODE=live` and use `PAYSTACK_SECRET_KEY` plus optional `PAYSTACK_GHANA_SECRET_KEY`. Set matching webhook secrets for the selected mode (`PAYSTACK_TEST_WEBHOOK_SECRET` / `PAYSTACK_GHANA_TEST_WEBHOOK_SECRET`, or the live webhook secret variables). Set `PAYSTACK_CALLBACK_URL` to your public HTTPS app URL. Configure the webhook URL as `https://your-domain/api/paystack/webhook` in the corresponding Paystack dashboard. Test mode never falls back to live keys. Never put secret keys in frontend code or a public repository.
5. Start with `npm start`; the API listens on port `3000` by default. `npm run dev` watches backend source files only; JSON data changes do not restart the server.
6. Open `http://localhost:3000/` to use the app and API from the same origin. Opening `app.html` through a separate static server can send `/api` requests to the wrong server.
7. Run tests with `npm test`.

The local `.env` file is ignored by Git. Local development creates a default admin account when needed (`admin@edahshipping.com`, initial password `Osioba12$$`); change it before exposing a local server. Production does not use this default credential: configure `ADMIN_BOOTSTRAP_EMAIL` and a strong `ADMIN_BOOTSTRAP_PASSWORD` in Cloud Run. Production startup refuses to promote an existing customer account.

## Auth API

- `POST /api/auth/signup` â€” `{ "name": "...", "email": "...", "phone": "...", "password": "..." }`. Sends a six-digit email code and stores only a password hash until the code is verified.
- `POST /api/auth/signup/verify` â€” `{ "email": "...", "code": "123456" }`. Creates the customer account and returns `{ "user": { ... }, "token": "..." }` after successful verification.
- `POST /api/auth/signup/resend` â€” `{ "email": "..." }`. Resends a code for a pending sign-up, subject to rate limits.
- `POST /api/auth/login` â€” `{ "phone": "...", "password": "..." }`.
- `GET /api/auth/me` â€” requires `Authorization: Bearer <token>`.
- `GET /api/auth/password-reset/lookup?email=...` â€” checks for a recoverable account and returns a masked registered phone hint.
- `POST /api/auth/password-reset/request-code` â€” `{ "email": "..." }`. Sends a reset code after the email is submitted; unknown addresses receive the same generic response.
- `POST /api/auth/password-reset/verify` â€” `{ "email": "...", "code": "123456" }`. Returns a short-lived reset token after the email code is verified.
- `POST /api/auth/password-reset/resend` â€” `{ "email": "..." }`. Resends a pending reset code, subject to rate limits.
- `POST /api/auth/password-reset` â€” `{ "resetToken": "...", "newPassword": "..." }`.

Email codes expire after 10 minutes, allow at most five attempts, and are limited to three sends per email and purpose per hour with a one-minute resend cooldown. Signup and login return `{ "user": { ... }, "token": "..." }` only after successful signup verification; password hashes and codes are never returned by the API.
Password recovery verifies the email code without requiring a phone number.
Transaction PINs are stored as bcrypt hashes and never returned. Wallet-debit requests require the PIN to be verified by the backend.

## Resend email setup

1. Create a Resend account and verify the sending domain you plan to use.
2. In `edah-core-server/.env` (the ignored server-side environment file), set:

   ```env
   RESEND_API_KEY=re_your_resend_api_key
   RESEND_ONBOARDING_FROM_EMAIL=onboarding@edahshipping.name.ng
   RESEND_RECEIPTS_FROM_EMAIL=receipts@edahshipping.name.ng
   RESEND_SERVICE_FROM_EMAIL=service@edahshipping.name.ng
   RESEND_INFO_FROM_EMAIL=info@edahshipping.name.ng
   ```

3. Verify `edahshipping.name.ng` with Resend and authorize these sender addresses, then restart the backend. Welcome messages use `onboarding@`, receipts and PDF attachments use `receipts@`, order confirmations use `service@`, and verification/account messages use `info@`. The API key and sender addresses stay on the server and must never be added to `app.html` or browser storage.

Keep real credentials out of `.env.example`. If any real credentials were previously stored in or shared from that example file, revoke/rotate those credentials and update the ignored `.env` file.

## Pay4Me and Pay4Friend

The authenticated `/api/wallet` routes handle transaction PIN setup, order tokens, and wallet-transfer codes. Pay4Friend order tokens are priced from current backend inventory, include the existing 1% fee, and expire after 15 minutes. A wallet transfer code is bound to the intended recipient, expires after 15 minutes, and can be redeemed once. Creating either token does not debit a wallet; the paying sender is debited only when the intended recipient or order payer redeems it. Balances, transaction records, orders, and redemption status are updated together under a server-side wallet lock.

- `GET /api/wallet/pin` â€” returns whether a transaction PIN is set.
- `PUT /api/wallet/pin` â€” `{ "pin": "1234" }` to set or change the PIN.
- `POST /api/wallet/pay4me/order-token` â€” `{ "items": [{ "id": "...", "quantity": 1 }], "delivery": { "name": "...", "phone": "...", "address": "...", "region": "...", "area": "..." }, "pin": "1234" }`.
- `POST /api/wallet/pay4me/order-preview` â€” `{ "token": "..." }`; validates the token and returns the authoritative order amount and fee.
- `POST /api/wallet/pay4me/order-redeem` â€” `{ "token": "...", "pin": "1234" }`; charges the payer and marks the order paid.
- `POST /api/wallet/pay4me/transfer-recipient` â€” `{ "walletId": "#EDH123456" }`.
- `POST /api/wallet/pay4me/transfer-token` â€” `{ "recipientWalletId": "#EDH123456", "amount": 10, "pin": "1234" }`; returns the one-time 9-digit code.
- `POST /api/wallet/pay4me/transfer-redeem` â€” `{ "code": "123456789" }`; the recipient wallet is identified from the authenticated session.

## Admin panel

Open `/admin.html` on the backend origin and sign in with an administrator account. The panel verifies the account role with the auth API and provides navigation for parcels, users, inventory, chats, notifications, payments and wallet, shipping, and settings. Inventory supports creating country-specific categories and assigning products to them. Admins can publish up to five products at once; each creates independent Ghana and Nigeria listings that can be edited separately. Customers see categories for their selected country. The admin token is kept in the current browser tab's session storage.

The Payments & Wallet view counts confirmed inventory purchases and parcel amounts actually paid as sales income; wallet top-ups are shown separately. Recorded product costs use the inventory cost snapshot saved with each sale, and recorded expenses are admin-only. Expenses require a positive amount, a valid date, a Ghana or Nigeria country, and an optional linked parcel from the same country. Profit is provisional when historical sales do not have saved product costs.

Promoting or demoting an administrator, suspending an account, and reactivating an account require the six-digit `ADMIN_ACTION_CODE` configured in the backend's ignored `.env` file. The server rate-limits incorrect code attempts; do not commit the code or place it in frontend files.

## Browser notifications

Web Push uses VAPID keys configured on the backend, not a third-party notification SDK. Add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` to `.env`; keep the private key secret and stable across server restarts. The app can register subscriptions on `localhost` for development, but production must be served over HTTPS. On iOS, customers need to install the web app before enabling system push.

Customers enable browser push from app Settings. Admins can enable push from the Notifications section, which also has a title/content composer that records an in-app announcement and sends a browser push to every subscribed account when VAPID is configured. The in-app announcement remains available to signed-in customers even if browser push is not configured or they have not opted in. Parcel status changes, payment confirmations and request changes, new support messages, and suspension/reactivation events send generic, non-personalized push messages. Push subscriptions are stored in the ignored `data/push_subscriptions.json` file.

## Withdrawal bank verification

The withdrawal and bank-payment forms request bank options and account-name verification through the authenticated `/api/paystack` backend routes. Ghana uses `PAYSTACK_GHANA_SECRET_KEY` when present and otherwise uses `PAYSTACK_SECRET_KEY`. The Payments & wallet screen offers Paystack checkout for automatic wallet top-ups. Credits are issued only after the server verifies the successful transaction's reference, currency, and amount; the signed webhook also supports crediting if the customer closes the page before returning. The separate manual bank-transfer flow remains pending until an admin confirms the incoming transfer.

## Parcel API

- `POST /api/parcels` â€” requires a bearer token. The request includes `routeId`, `quantity`, `items`, `deliveryAddress`, `deliveryRegion`, `deliveryArea`, and a `paymentPlan` (`pay_on_arrival`, `down_payment`, or `full_payment`). The route must exist in `data/shipping_routes.json` and have a positive `price` or `rate`. The server calculates the amount from that route and applies the 10% handling surcharge to hazardous and special goods. Wallet plans also require `paymentMethod: "wallet"` and `transactionPin`; the wallet debit, transaction record, and parcel are written by the backend. Pay-on-arrival bookings are not charged.
- `GET /api/parcels` â€” requires a bearer token; customers receive only their own parcels, admins receive all parcels.
- `GET /api/parcels/my` â€” returns the signed-in customer's parcels (admins receive all).
- `GET /api/parcels/tracking/:trackingCode` â€” requires a bearer token and only returns the user's own parcel unless the caller is an admin.
- `POST /api/parcels/:id/approve-payment` â€” admin only.

Parcels are stored in `data/parcels.json`; users and their bcrypt password hashes are stored in `data/users.json`.
