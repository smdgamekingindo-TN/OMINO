# OMINO

Blinkit-like quick-commerce customer app: Expo mobile, Next.js web, Hono API, PostgreSQL.

## Run locally

```bash
export PATH="$HOME/.local/bin:$PATH"
pnpm install
pnpm dev:db
pnpm db:push
pnpm db:seed
pnpm dev:api
pnpm dev:web
pnpm dev:mobile
pnpm dev:rider
pnpm dev:merchant
```

- API: http://127.0.0.1:4000
- Web: http://127.0.0.1:3000
- Rider portal: http://127.0.0.1:3002
- Merchant portal: http://127.0.0.1:3003
- Demo pincodes: `560034`, `560038`, `560095`, `560102`
- Unserviceable example: `110001`
- OTP is printed in the API logs and returned as `devOtp` in development.

## Workspace

- `apps/api` Hono + Drizzle
- `apps/web` Next.js
- `apps/mobile` Expo
- `packages/shared` schemas, pricing, API client

## Product image storage (Google Drive)

Product photos uploaded from the admin dashboard and custom-request chat photos/voice notes are stored in a dedicated Google Drive folder. The API keeps the Drive file ID in PostgreSQL and streams image bytes through `/products/:id/image`; Google credentials never reach the browser or mobile app. Existing legacy data-URL images continue to work.

### Google Cloud / Drive setup

1. In [Google Cloud Console](https://console.cloud.google.com/), create/select a project and enable **Google Drive API**.
2. Configure the OAuth consent screen. For a single-owner OMINO deployment, use your own Google account as the Drive owner and add it as a test user while the app is in testing.
3. Create an **OAuth client ID** (Web application) and copy its client ID and client secret.
4. Create a folder in the same Google Drive account for OMINO product images and copy the folder ID from its URL.
5. Generate an OAuth refresh token for that same Google account using Google's OAuth 2.0 Playground with your own OAuth client credentials and the `https://www.googleapis.com/auth/drive` scope. Exchange the authorization code for tokens and keep the refresh token private.
6. Add these secrets to the API hosting environment (never to web/mobile environment variables):

```env
GOOGLE_DRIVE_CLIENT_ID=your-oauth-client-id
GOOGLE_DRIVE_CLIENT_SECRET=your-oauth-client-secret
GOOGLE_DRIVE_REFRESH_TOKEN=your-refresh-token
GOOGLE_DRIVE_FOLDER_ID=your-drive-folder-id
```

The Google account that authorized the refresh token must have access to the target folder. Keep the folder private: the API authenticates to Drive and proxies images, so public file sharing is not required. Do not commit OAuth credentials or refresh tokens to GitHub.

Initialize an empty database once using `pnpm --filter @omino/api db:push`. For existing installations, API startup runs the explicit SQL migrations without interactive schema reconciliation. Category and banner images are stored in PostgreSQL. New and replacement product photos must upload to Google Drive before the product is saved. If Drive is unavailable, the API returns HTTP 424 (Failed Dependency) instead of storing it in PostgreSQL. Products can still be created without photos. The CSV importer already sends photo-bearing rows through the single-product endpoint; direct bulk requests reject inline photos rather than ignoring them. Existing PostgreSQL images remain readable and removable; existing Drive photos still require working Drive credentials. Catalog images are public. Use JPEG, PNG or WebP with an encoded size up to 1,500,000 characters.

## Production checkout and application security

OMINO currently accepts **Cash on Delivery only** for new orders. Online gateway order creation and verification return HTTP `410` while online payments are paused. The payment configuration endpoint advertises only `cod`, and the order API rejects wallet or gateway payment methods even if a modified client attempts to submit them. Existing payment records, Razorpay webhooks, refund history, and reconciliation remain in place for historical transactions.

Customer checkout explains the trust-first launch policy: customers place the order and pay when it reaches their doorstep. COD orders remain unpaid until delivery is completed.

### Separate application surfaces

- **Customer:** `apps/web` (storefront) and `apps/mobile` (Expo). Customer access uses customer sessions.
- **Admin:** `apps/admin`. Admin login creates an individual admin session; production API access requires that session. The shared `X-Admin-Key` development fallback is disabled in production.
- **Rider:** `apps/rider`. Riders sign in with an approved email and password. The API checks that the rider and session are active.
- **API:** `apps/api` is the shared backend. Keep its database credentials, Google Drive OAuth credentials, and other secrets only in the API hosting environment.

Deploy the customer web, admin web, and rider web as separate applications with separate hostnames. Keep admin access separate from public app downloads. The API still enforces authorization independently; hiding a page is not an access-control boundary.

### Required production environment

Set `ALLOWED_ORIGINS` on the API to a comma-separated allowlist of the exact HTTPS origins used by the customer web, admin web, and rider web deployments. Example (replace these hostnames with the real deployed domains):

```env
ALLOWED_ORIGINS=https://shop.example.com,https://admin.example.com,https://rider.example.com,https://merchant.example.com
```

In production, the API denies browser CORS access when this allowlist is missing or an origin is not listed. Native mobile requests do not rely on browser CORS. Use HTTPS for all three web apps and the API, keep admin/rider credentials out of client bundles, and use individual accounts rather than sharing login credentials. Configure production OTP delivery before allowing real customer or rider sign-in; development OTP fallbacks are not production authentication.



### Rider and Merchant background push notifications

Rider and Merchant portals support Web Push notifications when the browser tab is closed. Each signed-in user enables this from the app's **Account** tab. The browser asks for notification permission, registers the app service worker, and saves the push subscription against that rider or merchant account. New merchant orders, rider delivery assignments, and customer messages in rider custom-request chat trigger server-side push delivery.

Configure these variables on the **API service only**. Generate a VAPID key pair once and use the same pair for all portal deployments:

```bash
node -e "const c=require('node:crypto').createECDH('prime256v1'); c.generateKeys(); console.log('VAPID_PUBLIC_KEY='+c.getPublicKey().toString('base64url')); console.log('VAPID_PRIVATE_KEY='+c.getPrivateKey().toString('base64url'));"
```

Copy the output into the API hosting environment and set a contact address for the VAPID subject:

```env
VAPID_PUBLIC_KEY=your-base64url-public-key
VAPID_PRIVATE_KEY=your-base64url-private-key
VAPID_SUBJECT=mailto:your-real-support-email@example.com
```

Keep the private key secret and never expose it to either frontend. The installed API startup migrations create the web push and FCM device tables. Deploy the Rider and Merchant apps over HTTPS, then sign in and enable push notifications in each app. The API's `ALLOWED_ORIGINS` must include both portal HTTPS origins.

Push notifications use the operating system/browser notification presentation and default notification sound; sound and vibration are controlled by the device's notification settings. Custom in-app audio cannot play after a browser has been closed. Android Chrome supports background web push; on iPhone/iPad, users generally need to add the web app to the Home Screen and use a supported iOS version. Delivery still depends on browser/device support, permission, network access, and battery/background restrictions.

### Rider portal GPS behaviour

The Rider portal uses the browser Geolocation API and sends location updates only while an active delivery is in progress and the portal is open. Browsers and mobile operating systems may suspend location updates when the tab is backgrounded or the device is locked; continuous background tracking is not guaranteed by this web portal. Keep the Rider screen open during a delivery. If uninterrupted background tracking is required, a native rider app with the platform's background-location permission and a real-device validation pass is required.

### WhatsApp OTP delivery

For legacy phone verification, WhatsApp is the primary OTP channel. The API attempts Meta WhatsApp Cloud API first, then Twilio WhatsApp. SMS is used only as a fallback if WhatsApp delivery is unavailable. The API response reports the channel actually used so the client can show an accurate message.

For Meta WhatsApp Cloud API, configure an approved WhatsApp Business sender, an access token, and an approved authentication/OTP template (the default template name is `omino_otp`, language `en`, with the OTP as the first body parameter). Set these variables on the API service only:

```env
WHATSAPP_PHONE_NUMBER_ID=your_meta_phone_number_id
WHATSAPP_ACCESS_TOKEN=your_meta_access_token
WHATSAPP_OTP_TEMPLATE=omino_otp
```

Alternatively configure Twilio WhatsApp:

```env
TWILIO_ACCOUNT_SID=your_twilio_account_sid
TWILIO_AUTH_TOKEN=your_twilio_auth_token
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
```

The sender must be approved and able to message the target users. Complete Meta business verification/template approval and comply with WhatsApp opt-in and messaging rules before production launch. Never expose these credentials in customer, admin, rider or mobile builds. Test delivery to real opted-in numbers before opening registration.

OTP requests are throttled by IP and phone number. The current rate limiter is in-memory per API process; use a shared Redis-backed limiter before running multiple API instances so limits are consistent across replicas.

## App directory and partner registration

The [standalone company website](apps/company/README.md) is a separate deployment. The customer homepage always opens the storefront. The legacy customer route `/apps` remains available for existing links. This public page opens the customer, rider and merchant Android apps through their Expo schemes. It also offers partner application forms. The admin app is excluded.

The web server reads these optional settings.

| Setting | Purpose |
| --- | --- |
| `OMINO_CUSTOMER_ANDROID_URL` | HTTPS download or store listing for the customer app |
| `OMINO_RIDER_ANDROID_URL` | HTTPS download or store listing for riders |
| `OMINO_MERCHANT_ANDROID_URL` | HTTPS download or store listing for merchants |
| `OMINO_RIDER_WEB_URL` | Rider portal web address |
| `OMINO_MERCHANT_WEB_URL` | Merchant portal web address |

For public distribution, configure the three Android URLs with signed releases. Without those settings the download routes use unexpired GitHub Actions ZIP artifacts from the repository's main branch. GitHub requires sign-in. An expired build or unavailable API leads to a fallback page.

Run the API database migrations before deploying the clients. The new table is defined in `apps/api/drizzle/0020_partner_applications.sql`. Rebuild the Expo variants to ship the forms and review controls. Include each web origin in the API's `ALLOWED_ORIGINS`.

Riders and merchants choose a password when applying. The API stores a salted hash and creates no account until approval. Admins review up to 100 pending applications at a time, oldest first, under **Applications** on the web or **Overview** in Expo. Verify contact details independently before approving. Approval creates a partner account. Rejection deletes the pending application and allows reapplication. Communicate the decision directly to the applicant. This flow does not send email or SMS.

### Release settings

- The hosted storefront uses its same-origin API proxy. Set `BACKEND_URL` to the Render API origin on Vercel. Without it, the proxy uses the OMINO production Render hostname. For local integration tests, set it to the local API URL.
- For optional Google routing, set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` to a browser key restricted to the intended origins and Maps APIs. Otherwise the tracker uses OpenStreetMap with a Google Maps directions link. Keep server-only credentials separate.
- The manual Expo build workflow is `.github/workflows/expo-android.yml`. The Capacitor beta workflow remains in `.github/workflows/android-release.yml`. The static Android storefront uses `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_DIRECTORY` for hosted endpoints.
- Release the API with the migration before enabling applications on the hosted clients. Check `/health`, the customer catalog and the admin application list after release.

### Native Android releases

Run **OMINO Native Android Builds** manually on main. Leave **build_apks** off for validation only. Enabling it consumes EAS builds and publishes the signed Customer, Rider and Merchant APKs to GitHub Releases after the builds pass. Configure the EXPO_TOKEN Actions secret and Android signing credentials in EAS first. Keep the existing signing keys for in-place upgrades.

Use a long, random, single-line ADMIN_APK_PASSWORD Actions secret to include Admin. Without it, Admin is skipped. Public repository artifacts are readable by signed-in users, so only an encrypted Admin artifact is uploaded for 14 days. Extract the workflow ZIP and run `gpg --output omino-admin.apk --decrypt omino-admin.apk.gpg` locally. Restrict access to the original EAS build in Expo project settings too. This workflow does not change historical uploads.

Install the first updater-enabled APK manually. Later builds use increasing Android version codes. Customer, Rider and Merchant check the latest stable release manifest on both OMINO repositories when opened and on returning to the foreground after six hours. Users can defer a build for a day or download the matching APK and confirm installation in Android. Keep the latest stable release reserved for these builds. The web apps page also uses this manifest unless an HTTPS download override is configured.
