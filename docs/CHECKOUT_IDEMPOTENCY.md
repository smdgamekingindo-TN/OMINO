# Checkout retries

`POST /orders` accepts an optional UUID in the JSON field
`idempotencyKey`. Older clients can still omit it. The server saves the
successful response inside the same transaction as the order and cart
clear. Repeating the same request as the same customer returns that
confirmation without creating another order or resending notifications.
Changing the address, coupon, tip or expected total with the same key
returns HTTP 409. Failed validation or checkout does not reserve a key.

Integrate this in clients only after the API migration and endpoint are
deployed: generate and persist one UUID per checkout attempt before
submitting it; after an ambiguous timeout or disconnect, retry that same
intent with the same UUID rather than submitting a new one. Discard the key
after a confirmed outcome; rotate it for a genuinely new intent. Use the
order details endpoint for current status instead of the original receipt.

The replay record belongs to the same customer and cascades when its order
is removed. It includes the original confirmation, including address details;
treat it with the same retention and access policies as orders.
