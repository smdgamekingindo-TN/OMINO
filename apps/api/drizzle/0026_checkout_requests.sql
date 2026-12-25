CREATE TABLE IF NOT EXISTS checkout_requests (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  request_hash text NOT NULL,
  response jsonb NOT NULL,
  CONSTRAINT checkout_requests_user_id_idempotency_key_pk PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS checkout_requests_order_idx ON checkout_requests(order_id);
