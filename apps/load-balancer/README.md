# OMINO gateway

Deploy only `apps/load-balancer` as a Node.js 20+ web service on Deplexo.
No dependencies. Build with `npm run build` and start with `npm start`.
Use the host's PORT (default 3000). Set environment variables in the hosting dashboard.

```dotenv
BACKEND_URLS=https://first.example.com,https://second.example.com
HEALTH_CHECK_INTERVAL_MS=600000
```

Replace the examples with distinct HTTPS origins of your own equivalent OMINO replicas.
Never include this gateway, paths or credentials. Replicas need shared database,
session keys and shared state. Only one service should run singleton jobs.
Terminate TLS at the host and enable WebSocket forwarding. Client forwarding
headers are stripped. Check rate limits behind the proxy before production.
Use WebSocket-only transport for stateful sockets since polling has no affinity.

Checks start after the first interval. Zero or unset disables scheduled checks.
Use 600000 for 10 minutes or 900000 for 15 minutes where hosting terms permit.
GET /health must return 200. Checks require a running gateway and cannot guarantee uptime.
Network errors and HTTP 502/503/504 put a target on cooldown for 30 seconds.
Requests are never replayed. GET /gateway-health checks the process.
GET /gateway-ready returns 503 when all targets are cooling down.
Readiness indicates routing eligibility, not a fresh health check.

Run `npm test` with OpenSSL installed. Before switching DNS, test both
health endpoints, login, and live tracking against the deployment URL.
