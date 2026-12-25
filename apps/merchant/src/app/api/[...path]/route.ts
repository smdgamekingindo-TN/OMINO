import { browserProxy } from "@omino/shared/browser-proxy";

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return browserProxy(request, (await context.params).path, {
    role: "merchant",
    backend: process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || "https://omino-balancer.de.deplexo.com",
    proxyKey: process.env.OMINO_WEB_PROXY_KEY,
    production: process.env.NODE_ENV === "production",
  });
}

export { proxy as GET, proxy as HEAD, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
