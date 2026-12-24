# OMINO company website

Use a separate Vercel project with root directory `apps/company`. The storefront stays in `apps/web`. The build runs `node build.mjs` and outputs `dist`. The project needs no dependencies, customer account, database credentials or app session.

Edit [links.json](links.json) and rebuild after adding the domains. Each role has a web address and an Android download URL. A blank web address displays “Web app coming soon”. Download links initially use the existing OMINO download service and depend on release availability. An HTTPS APK or store link can replace each one.

Vercel settings override this file. Use `OMINO_CUSTOMER_WEB_URL`, `OMINO_RIDER_WEB_URL`, `OMINO_MERCHANT_WEB_URL` and their corresponding `_ANDROID_URL` settings. Use public HTTPS addresses only.

The PIN code form uses a same-origin rewrite to the OMINO serviceability API. Update the destination in vercel.json if the API moves. Static file servers without that rewrite cannot check delivery areas. For local development, `node build.mjs --local` uses ports 3000, 3002 and 3003. Run `node --test company.test.mjs` to test links and serviceability states.
