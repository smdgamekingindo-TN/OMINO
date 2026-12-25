# Checkout retries

`POST /orders` accepts an optional UUID in the JSON field
`idempotencyKey`. Older clients can still omit it. The server saves the
successful response inside the same transaction as the order and cart
clear. Repeating the same request as the same customer returns that
confirmation without creating another order or resending notifications.
Changing the address, coupon, tip or expected total with the same key
returns HTTP 409. Failed validation or checkout does not reserve a key.

Deploy the API and its migration **before** enabling the client changes.
The customer web and Expo providers retain one UUID in memory after a
lost response. A manual retry of the same checkout uses the same UUID;
there is no automatic resubmission. Different cart contents, address,
coupon, tip, or quote generate a new key. Success and logout clear it.
After a full reload or app restart, check My Orders before placing another
order; the current clients do not persist this state across restarts.
Use the order details endpoint for current status, not the original receipt.

The replay record belongs to the same customer and cascades when its order
is removed. It includes the original confirmation, including address details;
treat it with the same retention and access policies as orders.
