import http from 'node:http';
import https from 'node:https';

const hop = ['connection','keep-alive','proxy-authenticate','proxy-authorization',
  'proxy-connection','te','trailer','transfer-encoding','upgrade'];
function clean(headers) {
  const excluded = new Set([...hop, ...String(headers.connection || '').toLowerCase().split(',').map(x => x.trim())]);
  return Object.fromEntries(Object.entries(headers).filter(([k]) => !excluded.has(k)));
}

export function createGateway(env, agent = new https.Agent({keepAlive:true, maxSockets:32, maxFreeSockets:4})) {
  const origins = (env.BACKEND_URLS || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.username || u.password || u.pathname !== '/' || u.search || u.hash)
      throw Error('Use HTTPS backend origins only');
    return u.origin;
  });
  const targets = [...new Set(origins)].map(origin => ({origin, retryAt:0, failures:0, probing:false}));
  if (!targets.length) throw Error('BACKEND_URLS is required');
  const interval = Number(env.HEALTH_CHECK_INTERVAL_MS || 0);
  if (!Number.isInteger(interval) || (interval !== 0 && (interval < 60000 || interval > 2147483647)))
    throw Error('Invalid HEALTH_CHECK_INTERVAL_MS');
  let cursor = 0;
  const available = () => targets.filter(t => t.retryAt <= Date.now());
  function fail(t) { t.failures++; t.retryAt = Date.now() + 30000; }

  function probe(t) {
    if (t.probing) return;
    t.probing = true;
    const failures = t.failures;
    const check = https.get(t.origin + '/health', {agent, signal:AbortSignal.timeout(90000)}, response => {
      response.resume();
      response.on('error', () => fail(t));
      response.once('end', () => {
        if (!response.complete || response.statusCode !== 200) return fail(t);
        // A slow probe must not clear a more recent request failure.
        if (failures === t.failures) t.retryAt = 0;
      });
    });
    check.once('close', () => { t.probing = false; });
    check.on('error', () => fail(t));
  }

  function route(req, res, head) {
    const ws = head !== undefined;
    const reject = code => {
      if (ws) return res.end('HTTP/1.1 ' + code + ' ' + http.STATUS_CODES[code] + '\r\nConnection: close\r\n\r\n');
      res.writeHead(code, code === 503 ? {'retry-after':'30'} : {});
      res.end(http.STATUS_CODES[code]);
    };
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) return reject(400);
    if (ws && (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket' ||
        req.headers['transfer-encoding'] || req.headers['content-length'])) return reject(400);
    const pool = available();
    if (!ws && ['/gateway-health','/gateway-ready'].includes(req.url)) {
      const ok = req.url === '/gateway-health' || pool.length > 0;
      res.writeHead(ok ? 200 : 503, {'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({ok}));
    }
    if (!pool.length) return reject(503);
    const target = pool[cursor++ % pool.length];
    const headers = clean(req.headers);
    for (const key of Object.keys(headers))
      if (key.startsWith('x-forwarded-') || key === 'forwarded' || key === 'host') delete headers[key];
    headers['x-forwarded-proto'] = 'https';
    if (ws) Object.assign(headers, {connection:'Upgrade', upgrade:'websocket'});
    const upstream = https.request(target.origin, {path:req.url, method:req.method, headers, agent});
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      upstream.destroy();
    };
    req.on('aborted', cancel);
    res.on('close', () => { if (!res.writableEnded) cancel(); });
    if (ws) res.on('error', cancel);
    upstream.setTimeout(90000, () => upstream.destroy(new Error('timeout')));
    upstream.on('error', () => {
      if (cancelled || res.destroyed) return;
      fail(target);
      if (res.headersSent || res.writableEnded) res.destroy();
      else reject(502);
    });
    upstream.on('response', response => {
      response.on('error', () => {
        if (!cancelled && !res.destroyed) fail(target);
        res.destroy();
      });
      if ([502,503,504].includes(response.statusCode)) fail(target);
      if (ws) {
        response.resume();
        return reject(response.statusCode >= 400 ? response.statusCode : 502);
      }
      res.writeHead(response.statusCode, clean(response.headers));
      response.pipe(res);
    });
    if (!ws) return req.pipe(upstream);
    upstream.on('upgrade', (response, peer, extra) => {
      if (cancelled || response.headers.upgrade?.toLowerCase() !== 'websocket') {
        peer.destroy();
        if (!cancelled) reject(502);
        return;
      }
      peer.setTimeout(0);
      res.setTimeout(0);
      const close = () => { peer.destroy(); res.destroy(); };
      for (const socket of [res,peer]) {
        socket.on('error', close);
        socket.on('close', close);
      }
      res.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n');
      for (const [key,value] of Object.entries(clean(response.headersDistinct)))
        for (const item of value) res.write(key + ': ' + item + '\r\n', 'latin1');
      res.write('\r\n');
      if (extra.length) res.write(extra);
      if (head.length) peer.write(head);
      res.pipe(peer).pipe(res);
    });
    upstream.end();
  }
  const server = http.createServer(route);
  server.on('upgrade', route);
  let timer;
  if (interval) server.once('listening', () => {
    timer = setInterval(() => targets.forEach(probe), interval).unref();
  });
  server.on('close', () => { clearInterval(timer); agent.destroy(); });
  return server;
}
