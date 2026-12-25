import type { NextRequest } from "next/server";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function proxyRequest(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  const backendUrl = process.env.BACKEND_URL || "https://omino-balancer.de.deplexo.com";
  const { path } = await context.params;
  if (process.env.NODE_ENV === "production" && !/^https:\/\//i.test(backendUrl)) {
    return Response.json({ error: "Secure backend required" }, { status: 503 });
  }
  const backendBase = backendUrl.endsWith("/") ? backendUrl : `${backendUrl}/`;
  const upstreamUrl = new URL(path.map(encodeURIComponent).join("/"), backendBase);
  upstreamUrl.search = new URL(request.url).search;

  const headers = new Headers(request.headers);
  for (const header of [
    "cookie",
    "connection",
    "content-length",
    "host",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
  ]) {
    headers.delete(header);
  }

  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? null : request.body;
  // Stream to the API so its size limits also cover chunked uploads.
  const streamOptions = body ? { body, duplex: "half" as const } : {};

  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers,
      ...streamOptions,
      cache: "no-store",
      redirect: "manual",
    });

    const responseHeaders = new Headers(upstream.headers);
    for (const header of [
      "connection",
      "set-cookie",
      "content-encoding",
      "content-length",
      "keep-alive",
      "transfer-encoding",
      "upgrade",
    ]) {
      responseHeaders.delete(header);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      { error: "Unable to reach the OMINO backend." },
      { status: 502 },
    );
  }
}

export const GET = proxyRequest;
export const HEAD = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
export const OPTIONS = proxyRequest;
