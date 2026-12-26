import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createGateway } from './gateway.mjs';

const dir = mkdtempSync(tmpdir() + '/gateway-');
const tls = {};
try {
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
    '-keyout','key','-out','cert'], {cwd:dir,stdio:'ignore'});
  for (const file of ['key','cert']) tls[file] = readFileSync(dir + '/' + file);
} finally { rmSync(dir, {recursive:true}); }

async function listen(t, server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return '127.0.0.1:' + server.address().port;
}
async function gateway(t, urls, env = {}) {
  const server = createGateway({BACKEND_URLS:urls.join(', '), ...env}, new https.Agent({ca:tls.cert}));
  return 'http://' + await listen(t, server);
}

test('validates configuration', () => {
  for (const BACKEND_URLS of ['', 'http://example.org','https://user@example.org','https://example.org/path'])
    assert.throws(() => createGateway({BACKEND_URLS}));
  assert.throws(() => createGateway({BACKEND_URLS:'https://example.org', HEALTH_CHECK_INTERVAL_MS:'1'}));
});

test('balances distinct origins and never replays an order', async t => {
  const calls = [];
  const origins = [];
  for (const id of ['a','b']) {
    origins.push('https://' + await listen(t, https.createServer(tls, async (req,res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      calls.push([id, req.url, body, req.headers['x-forwarded-for']]);
      res.writeHead(req.method === 'POST' ? 503 : 200);
      res.end(id);
    })));
  }
  const url = await gateway(t, [...origins, origins[1] + '/']);
  for (const id of ['a','b']) assert.equal(await (await fetch(url)).text(), id);
  const post = () => fetch(url + '/order?q=1', {method:'POST',body:'one',headers:{'x-forwarded-for':'fake'}});
  assert.equal((await post()).status,503);
  assert.deepEqual(calls[2], ['a','/order?q=1','one',undefined]);
  assert.equal(await (await fetch(url)).text(),'b');
  await post();
  assert.equal((await fetch(url + '/gateway-ready')).status,503);
  assert.equal((await fetch(url + '/gateway-health')).status,200);
  assert.equal((await fetch(url)).status,503);
  assert.equal(calls.length,5);
});

test('scheduled checks remove and restore a backend', async t => {
  let tick, status = 503;
  const origin = 'https://' + await listen(t, https.createServer(tls, (req,res) => {
    assert.equal(req.url,'/health');
    res.writeHead(status).end();
  }));
  const mock = t.mock.method(globalThis,'setInterval',(fn,ms) => {
    assert.equal(ms,600000);
    tick = fn;
    return {unref() {}};
  });
  const url = await gateway(t,[origin],{HEALTH_CHECK_INTERVAL_MS:'600000'});
  mock.mock.restore();
  for (const expected of [503,200]) {
    status = expected;
    tick();
    for (let i=0; i<50; i++) {
      if ((await fetch(url + '/gateway-ready')).status === expected) break;
      await new Promise(resolve => setTimeout(resolve,10));
    }
    assert.equal((await fetch(url + '/gateway-ready')).status,expected);
  }
});

test('WebSocket upgrade tunnels bytes both ways', {timeout:5000}, async t => {
  const backend = https.createServer(tls);
  backend.on('upgrade', (_,socket) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: test\r\n\r\n');
    socket.pipe(socket);
  });
  const url = await gateway(t,['https://' + await listen(t,backend)]);
  const request = http.get(url,{headers:{connection:'Upgrade',upgrade:'websocket'}});
  const [response,socket] = await once(request,'upgrade');
  t.after(() => socket.destroy());
  assert.equal(response.headers['sec-websocket-accept'],'test');
  socket.write('hello');
  assert.equal(String((await once(socket,'data'))[0]),'hello');
});

test('a client disconnect does not eject the backend', {timeout:5000}, async t => {
  const backend = https.createServer(tls);
  const url = await gateway(t,['https://' + await listen(t,backend)]);
  const request = http.get(url);
  request.on('error', () => {});
  const [,response] = await once(backend,'request');
  const closed = once(response,'close');
  request.destroy();
  await closed;
  assert.equal((await fetch(url + '/gateway-ready')).status,200);
});

test('a truncated checkout response ejects the origin without replaying the write', {timeout:5000}, async t => {
  const calls = [];
  const broken = https.createServer(tls, (req, res) => {
    calls.push(req.method);
    req.resume();
    res.writeHead(200, {'content-length':100});
    res.write('partial', () => res.socket.end());
  });
  const url = await gateway(t, ['https://' + await listen(t, broken)]);
  await assert.rejects(async () => {
    const result = await fetch(url + '/checkout', {method:'POST', body:'order'});
    await result.text();
  });
  assert.equal((await fetch(url + '/gateway-ready')).status, 503);
  assert.equal((await fetch(url + '/checkout')).status, 503);
  assert.deepEqual(calls, ['POST']);
});

test('a pending health check cannot undo a newer failure', {timeout:5000}, async t => {
  let tick, probes = 0;
  const pending = Promise.withResolvers();
  const backend = https.createServer(tls, (req, res) => {
    if (req.url !== '/health') return res.writeHead(503).end();
    probes++;
    res.writeHead(200);
    res.write('ok');
    pending.resolve(res);
  });
  const origin = 'https://' + await listen(t, backend);
  const mock = t.mock.method(globalThis, 'setInterval', fn => {
    tick = fn;
    return {unref() {}};
  });
  const url = await gateway(t, [origin], {HEALTH_CHECK_INTERVAL_MS:'60000'});
  mock.mock.restore();
  tick();
  const probe = await pending.promise;
  tick();
  assert.equal((await fetch(url)).status, 503);
  probe.end();
  for (let i = 0; i < 5; i++) {
    assert.equal((await fetch(url + '/gateway-ready')).status, 503);
  }
  assert.equal(probes, 1);
});
