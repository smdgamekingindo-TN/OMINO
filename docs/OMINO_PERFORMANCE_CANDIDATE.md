# OMINO performance candidate

- The public `GET /categories` endpoint can use an optional Upstash Redis REST cache. Omit `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to use Postgres directly. For a configured cache, keep the token on the API server and use a distinct `OMINO_CATALOG_CACHE_NAMESPACE` per deployment environment (for example, `omino:staging:catalog`). Do not share a cache namespace across unrelated databases.
- Only the public category tree is cached; no cart, account, checkout, stock, or private data uses this cache. Its 15-second TTL bounds stale reads. Category creation and editing invalidate it best-effort. Timeouts/errors fall back to Postgres, and the API skips Redis for 15 seconds after repeated errors.
- `GET /merchant/orders?limit=25&offset=0` adds page metadata similar to the rider and customer endpoints. Requests without query parameters retain the previous latest-100 limit and response shape. A nonempty page makes one order query plus three batched association queries, rather than three lookups per order. Always filter item rows by the signed-in merchant.
- The Razorpay payment/refund status reads have a 10-second HTTP deadline. This patch does not introduce payment write retries or claim app-wide deadlines. Use reconciliation and provider idempotency before changing write recovery behavior.

No Redis service was provisioned or enabled. Validate with a staging cache and synthetic merchant checkout data before releasing.
