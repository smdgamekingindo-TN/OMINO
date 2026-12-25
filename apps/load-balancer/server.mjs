import http from 'node:http';
import https from 'node:https';
const targets = (process.env.BACKEND_URLS || '').split(',').filter(s=>s.trim()).map(s=>{
 const u=new URL(s.trim());
 if(u.protocol!=='https:' || u.username || u.password || u.pathname!=='/' || u.search || u.hash) throw Error('Use HTTPS backend origins only');
 return {url:u, retryAt:0};
});
if(!targets.length) throw Error('BACKEND_URLS is required');
let cursor=0;
const agent=new https.Agent({keepAlive:true,maxSockets:32,maxFreeSockets:4});
const hop=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
function clean(headers){
 const excluded=new Set([...hop,...String(headers.connection||'').toLowerCase().split(',').map(x=>x.trim())]);
 return Object.fromEntries(Object.entries(headers).filter(([k])=>!excluded.has(k)));
}
const server=http.createServer((req,res)=>{
 if(req.url==='/gateway-health'){res.writeHead(200,{'content-type':'application/json'});return res.end('{"ok":true}');}
 if(!req.url?.startsWith('/') || req.url.startsWith('//')){res.writeHead(400);return res.end();}
 const available=targets.filter(t=>t.retryAt<=Date.now());
 if(!available.length){res.writeHead(503,{'retry-after':'30'});return res.end('All backends temporarily unavailable');}
 const pool=available;
 const target=pool[cursor++%pool.length];
 const headers=clean(req.headers);
 for(const key of Object.keys(headers)) if(key.startsWith('x-forwarded-')||key==='forwarded') delete headers[key];
 headers.host=target.url.host;
 headers['x-forwarded-proto']='https';
 const upstream=https.request({hostname:target.url.hostname,port:target.url.port||443,path:req.url,method:req.method,headers,agent,timeout:90000},response=>{
 target.retryAt=[502,503,504].includes(response.statusCode)?Date.now()+30000:0;
 res.writeHead(response.statusCode||502,clean(response.headers));
 response.pipe(res);
 response.on('error',()=>res.destroy());
 });
 upstream.on('timeout',()=>upstream.destroy(new Error('timeout')));
 upstream.on('error',()=>{target.retryAt=Date.now()+30000;if(!res.headersSent){res.writeHead(502);res.end('Backend unavailable');}else res.destroy();});
 req.on('aborted',()=>upstream.destroy());
 res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});
 req.pipe(upstream);
});
server.listen(Number(process.env.PORT||3000),'0.0.0.0');
