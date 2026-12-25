# OMINO gateway

Standalone Node.js 20+ HTTP reverse proxy with no external dependencies. Set deployment root to `apps/load-balancer`, set BACKEND_URLS to comma-separated authorized HTTPS origins and run `npm start`. `/gateway-health` checks the gateway itself. Round-robin routing and passive failure cooldown are implemented. Requests are not automatically retried to avoid duplicate orders. No scheduled keepalive, WebSocket upgrades or active health checks yet. Verify hosting terms and test before switching production DNS. Never point BACKEND_URLS at the gateway itself.
