// A real image host for perf runs (the fixture's `perf-art=http://127.0.0.1:<port>`): every picture arrives after
// `ms` over HTTP/1.1 (TLS: artwork addresses must be https), so the browser's own six-connections-a-host limit, queueing and cancelling apply as with
// a real art CDN. The fixture's `perf-art` asks for perfnet.orbit.test: launch the browser with
// --host-resolver-rules="MAP perfnet.orbit.test 127.0.0.1:<port>" --ignore-certificate-errors. Pictures are made once (drawn noise, real JPEG/PNG sizes) and served under any name.
//   node tests/perf/art-server.mjs [port=18778] [ms=40] [cert.pem] [key.pem] [logoMs=ms]
// `logoMs`: logos take their own time, as a logo host that answers slowly (or redirects) holds a connection longer.
// A throwaway pair: openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 2 -subj /CN=127.0.0.1
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [port = '18778', ms = '40', cert = '/tmp/c.pem', key = '/tmp/k.pem', logoMs = ms] = process.argv.slice(2);
// Drawn by a browser canvas, so no image library is needed.
const browser = await chromium.launch({ executablePath: process.env.PERF_CHROME ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' });
const page = await browser.newPage();
const made = await page.evaluate(async () => {
  const draw = async (w, h, type, seed) => {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    if (type === 'image/png') {
      ctx.font = 'bold 150px serif';
      ctx.fillStyle = '#f4f1ea';
      ctx.fillText('ORBIT', 60, 170, 700);
    } else
      for (let i = 0; i < 400; i++) {
        ctx.fillStyle = `hsl(${rnd() * 360} 60% ${20 + rnd() * 60}%)`;
        ctx.beginPath();
        ctx.arc(rnd() * w, rnd() * h, 10 + rnd() * 80, 0, 7);
        ctx.fill();
      }
    const blob = await canvas.convertToBlob({ type, quality: 0.85 });
    return [...new Uint8Array(await blob.arrayBuffer())];
  };
  const out = {};
  for (let i = 0; i < 8; i++) {
    out[`poster${i}`] = await draw(300, 450, 'image/jpeg', i + 1);
    out[`background${i}`] = await draw(780, 439, 'image/jpeg', i + 101);
    out[`logo${i}`] = await draw(800, 240, 'image/png', i + 201);
  }
  return out;
});
await browser.close();
const pictures = Object.fromEntries(Object.entries(made).map(([k, v]) => [k, Buffer.from(v)]));
let served = 0;
let cancelled = 0;
https
  .createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (req, res) => {
    const kind = /^\/(poster|background|logo)\//.exec(req.url ?? '')?.[1];
    if (!kind) return void res.writeHead(404).end();
    const body = pictures[`${kind}${[...req.url].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8}`];
    let sent = false;
    res.on('close', () => {
      if (!sent) cancelled++;
    });
    setTimeout(() => {
      if (res.destroyed) return;
      sent = true;
      served++;
      res.writeHead(200, { 'content-type': kind === 'logo' ? 'image/png' : 'image/jpeg', 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' }).end(body);
    }, Number(kind === 'logo' ? logoMs : ms));
  })
  .listen(Number(port), '127.0.0.1', () => console.log(`art on https://127.0.0.1:${port}, ${ms} ms a picture`));
setInterval(() => process.stdout.write(`served ${served} cancelled ${cancelled}\n`), 5000).unref();
