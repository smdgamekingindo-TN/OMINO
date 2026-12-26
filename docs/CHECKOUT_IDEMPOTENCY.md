# Checkout retries

**Rollout hold:** This integration keeps the currently deployed customer web and
Expo checkout behavior until every gateway API backend has the migration and
a keyed checkout replay has been verified. To enable the clients after that,
restore the two customer provider files from the reviewed integrated candidate
(commit `5ad6f1e`, the changes were originally introduced in `4adb71f`).

`POST /orders` accepts an optional UUID in the JSON field
`idempotencyKey`. Older clients can still omit it. The server saves the
successful response inside the same transaction as the order and cart
clear. Repeating the same request as the same customer returns that
confirmation without creating another order or resending notifications.
Changing the address, coupon, tip or expected total with the same key
returns HTTP 409. Failed validation or checkout does not reserve a key.

Deploy the API and its migration **before** enabling the client changes.
The current web and Expo providers do not send checkout retry keys. Keep activation off until every Deplexo origin has been verified. The intended client behavior after activation is to retain one UUID in memory after a
lost response. A manual retry of the same checkout uses the same UUID;
there is no automatic resubmission. Different cart contents, address,
coupon, tip, or quote generate a new key. Success and logout clear it.
After a full reload or app restart, check My Orders before placing another
order; the current clients do not persist this state across restarts.
Use the order details endpoint for current status, not the original receipt.

The replay record belongs to the same customer and cascades when its order
is removed. It includes the original confirmation, including address details;
treat it with the same retention and access policies as orders.
