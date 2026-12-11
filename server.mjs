// The dashboard. Only reachable from this Mac.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { personas, browser, live, run, stop, settings, saveSettings, readJson, openShop, activity, savePersona, removePersona, HOME, VISITS_FILE, COOKIES_FILE } from './engine.mjs';

import * as prices from './pricetest.mjs';
import { twins, changeTwins } from './twins.mjs';

const PORT = 4817;

// Running totals. Only lines added since last time are read, so months of
// continuous browsing don't slow the dashboard down.
let tally;
const reset = () => {
  tally = {
    offset: 0,
    totals: { pages: 0, blocked: 0, failed: 0, pings: 0, bytesSent: 0, requests: 0, seconds: 0 },
    companies: {},
    byPersona: {},
    byDay: {},
    recent: [],
  };
};
reset();

function add(v) {
  const { totals, companies, byPersona, byDay, recent } = tally;
  const pings = Object.values(v.trackers).reduce((a, b) => a + b, 0);
  if (v.result === 'ok') totals.pages++; else totals[v.result]++;
  totals.pings += pings;
  totals.bytesSent += v.bytesSent;
  totals.requests += v.requests;
  totals.seconds += v.seconds;
  for (const [name, n] of Object.entries(v.trackers)) companies[name] = (companies[name] ?? 0) + n;
  byPersona[v.persona] ??= { pages: 0, pings: 0 };
  byPersona[v.persona].pings += pings;
  if (v.result === 'ok') byPersona[v.persona].pages++;
  const day = new Date(v.at).toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
  byDay[day] = (byDay[day] ?? 0) + pings;
  recent.unshift(v);
  recent.length = Math.min(recent.length, 25);
}

function stats() {
  let size = 0;
  try { size = fs.statSync(VISITS_FILE).size; } catch { /* no visits yet */ }
  if (size < tally.offset) reset(); // history was deleted
  if (size > tally.offset) {
    const chunk = Buffer.alloc(size - tally.offset);
    const fd = fs.openSync(VISITS_FILE, 'r');
    fs.readSync(fd, chunk, 0, chunk.length, tally.offset);
    fs.closeSync(fd);
    const end = chunk.lastIndexOf(10) + 1; // whole lines only
    tally.offset += end;
    for (const line of chunk.subarray(0, end).toString('utf8').split('\n')) {
      if (!line) continue;
      try { add(JSON.parse(line)); } catch { /* damaged line */ }
    }
  }

  const jar = readJson(COOKIES_FILE, {});
  const cookies = Object.values(jar).reduce((a, c) => ({ total: a.total + c.total, tracking: a.tracking + c.tracking }), { total: 0, tracking: 0 });

  return {
    totals: tally.totals, cookies, byPersona: tally.byPersona,
    companies: Object.entries(tally.companies).sort((a, b) => b[1] - a[1]),
    byDay: Object.entries(tally.byDay).sort().slice(-14),
    recent: tally.recent,
  };
}

// Nothing has ever been started or browsed: show the setup screen.
const firstRun = () => !fs.existsSync(VISITS_FILE) && !fs.existsSync(path.join(HOME, 'data', 'settings.json'));

const send = (res, code, type, body) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
};

const server = http.createServer((req, res) => {
  // Refuse requests that arrive under any other host name.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(res, 403, 'text/plain', 'No');
  const { pathname } = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && pathname === '/') {
    return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(path.join(import.meta.dirname, 'dashboard.html')));
  }
  if (req.method === 'GET' && pathname === '/api/state') {
    const { shot, ...now } = live;
    return send(res, 200, 'application/json', JSON.stringify({ personas, browser: browser()[0], browserFound: fs.existsSync(browser()[1]), firstRun: firstRun(), live: now, stats: stats(), priceTest: prices.test }));
  }
  if (req.method === 'GET' && pathname === '/api/twins') return send(res, 200, 'application/json', JSON.stringify(twins()));
  if (req.method === 'GET' && pathname === '/api/log') return send(res, 200, 'application/json', JSON.stringify(activity));
  if (req.method === 'GET' && pathname === '/shot.jpg' && live.shot) return send(res, 200, 'image/jpeg', live.shot);

  const picture = pathname.match(/^\/price\/([a-z0-9-]+)\.jpg$/);
  if (req.method === 'GET' && picture) {
    const file = path.join(HOME, 'data', 'pricetest', `${picture[1]}.jpg`);
    return fs.existsSync(file) ? send(res, 200, 'image/jpeg', fs.readFileSync(file)) : send(res, 404, 'text/plain', 'Not found');
  }

  // The custom header stops other websites from pressing these buttons.
  if (req.method === 'POST' && req.headers['x-furphy'] === '1') {
    if (pathname === '/api/stop') {
      saveSettings({ ...settings(), continuous: false });
      stop();
      return send(res, 200, 'application/json', '{}');
    }
    if (pathname === '/api/persona' || pathname === '/api/persona/remove') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        try {
          const input = JSON.parse(body);
          if (pathname.endsWith('/remove')) removePersona(input.id);
          else savePersona(input);
          send(res, 200, 'application/json', '{}');
        } catch (err) { send(res, 400, 'text/plain; charset=utf-8', err.message); }
      });
      return;
    }
    if (pathname === '/api/twins') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        try {
          changeTwins(JSON.parse(body));
          send(res, 200, 'application/json', JSON.stringify(twins()));
        } catch (err) { send(res, 400, 'text/plain; charset=utf-8', err.message); }
      });
      return;
    }
    if (pathname === '/api/shop') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        try {
          openShop(String(JSON.parse(body).query ?? '').trim().slice(0, 200));
          send(res, 200, 'application/json', '{}');
        } catch (err) { send(res, 500, 'text/plain', err.message); }
      });
      return;
    }
    if (pathname === '/api/pricetest') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        try {
          const url = new URL(String(JSON.parse(body).url).trim());
          if (url.protocol !== 'https:') throw new Error();
          prices.priceTest(url.href).catch((err) => console.error(err));
          send(res, 200, 'application/json', '{}');
        } catch { send(res, 400, 'text/plain', 'That doesn’t look like a web address.'); }
      });
      return;
    }
    if (pathname === '/api/start') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        try {
          const { ids, pages, continuous } = JSON.parse(body);
          const each = Math.min(Math.max(Math.trunc(pages) || 1, 1), 30);
          saveSettings({ ids, pages: each, continuous: continuous === true });
          run(ids, each, continuous === true);
          send(res, 200, 'application/json', '{}');
        } catch { send(res, 400, 'text/plain', 'Bad request'); }
      });
      return;
    }
  }
  send(res, 404, 'text/plain', 'Not found');
});

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log(`Furphy is already running. Open http://localhost:${PORT}`);
  process.exit(0);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Furphy is running. Open http://localhost:${PORT}\nClose this window to quit.`);
  // Pick up where it left off if it was set to keep going.
  const saved = settings();
  if (saved.continuous) run(saved.ids, saved.pages, true);
});

// If the Mac app that started this disappears, don't carry on without it.
if (process.env.FURPHY_APP) setInterval(() => { if (process.ppid === 1) process.kill(process.pid, 'SIGTERM'); }, 5000);

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => { stop(); setTimeout(() => process.exit(0), live.running ? 3000 : 0); });
}
