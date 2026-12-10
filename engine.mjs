// Drives a real Chrome window as one fake person at a time.
// Each persona gets its own empty Chrome profile under ./profiles, so your
// own Chrome profile is never opened, read or copied.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = import.meta.dirname;
// Where statistics and profiles are kept. The Mac app can't write inside itself.
export const HOME = process.env.FURPHY_HOME || ROOT;
// Chromium is used if it's installed, otherwise Google Chrome.
const BROWSERS = [
  ['Chromium', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
  ['Google Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
];
export const browser = () => BROWSERS.find(([, file]) => fs.existsSync(file)) ?? BROWSERS[1];
const DATA = path.join(HOME, 'data');
export const VISITS_FILE = path.join(DATA, 'visits.jsonl');
export const COOKIES_FILE = path.join(DATA, 'cookies.json');
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const WINDOW = { width: 500, height: 400 }; // about as small as Chromium allows

export const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
// The built-in people, plus any you've made yourself.
const MINE_FILE = path.join(DATA, 'my-personas.json');
export const personas = [...readJson(path.join(ROOT, 'personas.json'), []), ...readJson(MINE_FILE, [])];
let selected = []; // who is taking turns in the current run

const saveMine = () => {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(MINE_FILE, JSON.stringify(personas.filter((p) => p.custom), null, 2));
};

// "bunnings.com.au" is fine; so is a full address. Only real, public websites.
function website(line) {
  try {
    const url = new URL(/^https?:\/\//i.test(line) ? line : `https://${line}`);
    if (!/\.[a-z]{2,}$/i.test(url.hostname) || /\.(local|localhost|internal)$/i.test(url.hostname)) throw new Error();
    url.protocol = 'https:';
    url.username = url.password = '';
    return url.href;
  } catch {
    throw new Error(`“${line}” doesn’t look like a website. Try something like bunnings.com.au`);
  }
}

// Adds one of your own people, or changes one. Error messages are shown to the user.
export function savePersona({ id, name, emoji, bio, sites }) {
  const clean = (text, max) => String(text ?? '').trim().slice(0, max);
  const lines = String(sites ?? '').split(/\s+/).filter(Boolean).slice(0, 50);
  if (!clean(name, 30)) throw new Error('Give them a name.');
  if (!lines.length) throw new Error('Add at least one website they’d visit.');
  const details = { name: clean(name, 30), emoji: clean(emoji, 8) || '🙂', bio: clean(bio, 120), sites: lines.map(website) };
  if (id) {
    const existing = personas.find((p) => p.id === id && p.custom);
    if (!existing) throw new Error('That person no longer exists.');
    Object.assign(existing, details);
  } else {
    id = `my-${Date.now().toString(36)}`;
    personas.push({ id, ...details, custom: true });
    selected.push(id); // joins in if Furphy is already running
  }
  saveMine();
  log(`You saved your own person: ${details.name}, who visits ${details.sites.join(', ')}`);
  return id;
}

export function removePersona(id) {
  const i = personas.findIndex((p) => p.id === id && p.custom);
  if (i < 0) return;
  if (live.persona === id) throw new Error('They’re out browsing right now. Press Stop first.');
  const [gone] = personas.splice(i, 1);
  saveMine();
  fs.rmSync(path.join(HOME, 'profiles', gone.id), { recursive: true, force: true });
  const jar = readJson(COOKIES_FILE, {});
  delete jar[gone.id];
  fs.writeFileSync(COOKIES_FILE, JSON.stringify(jar));
  log(`You removed ${gone.name}.`);
}
const trackers = Object.entries(readJson(path.join(ROOT, 'trackers.json'), {}));

// What the dashboard's console shows. Kept in memory only, newest last.
export const activity = [];
let lines = 0;
export function log(text) {
  activity.push({ n: ++lines, at: new Date().toISOString(), text });
  if (activity.length > 500) activity.shift();
}

// Which tracking company (if any) a request is going to.
export function companyFor(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  for (const [company, patterns] of trackers) {
    for (const p of patterns) {
      const slash = p.indexOf('/');
      const host = slash < 0 ? p : p.slice(0, slash);
      if (u.hostname !== host && !u.hostname.endsWith('.' + host)) continue;
      if (slash < 0 || u.pathname.startsWith(p.slice(slash))) return company;
    }
  }
  return null;
}

// Bottom-right corner of the second screen (or of the only screen).
function windowSpot() {
  try {
    const script = 'ObjC.import("AppKit"); const s = $.NSScreen.screens; JSON.stringify([...Array(Number(s.count)).keys()].map(i => ({ all: s.objectAtIndex(i).frame, usable: s.objectAtIndex(i).visibleFrame })))';
    const screens = JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', script], { encoding: 'utf8' }));
    const { usable } = screens[1] ?? screens[0];
    // macOS measures up from the bottom of the main screen; the browser measures down from its top.
    const bottom = screens[0].all.size.height - usable.origin.y;
    return { left: Math.round(usable.origin.x + usable.size.width - WINDOW.width), top: Math.round(bottom - WINDOW.height) };
  } catch {
    return { left: 0, top: 0 };
  }
}

// The app you're working in, so the keyboard can be handed straight back to it.
function frontApp() {
  try {
    const asn = execFileSync('lsappinfo', ['front'], { encoding: 'utf8' }).trim();
    return execFileSync('lsappinfo', ['info', '-only', 'bundleid', asn], { encoding: 'utf8' }).match(/="([^"]+)"/)?.[1];
  } catch {
    return null;
  }
}

// Trackers work through third-party cookies, so the fake people accept them.
function allowCookies(profileDir) {
  const file = path.join(profileDir, 'Default', 'Preferences');
  const prefs = readJson(file, {});
  prefs.profile = { ...prefs.profile, cookie_controls_mode: 0, block_third_party_cookies: false };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(prefs));
}

// Talks to Chrome over a private pipe (no network port is opened).
function launchChrome(profileDir) {
  const proc = spawn(browser()[1], [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-pipe',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-startup-window',
    // Keep working while the window is behind other things.
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--mute-audio',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  let nextId = 1;
  let buffer = '';
  const waiting = new Map();
  const listeners = [];
  let closed = false;

  const fail = () => {
    closed = true;
    for (const { reject } of waiting.values()) reject(new Error('Chrome closed'));
    waiting.clear();
  };
  proc.on('exit', fail);
  proc.on('error', fail);
  proc.stdio[3].on('error', fail);

  proc.stdio[4].setEncoding('utf8');
  proc.stdio[4].on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (msg.id && waiting.has(msg.id)) {
        const { resolve, reject } = waiting.get(msg.id);
        waiting.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) {
        listeners.forEach((fn) => fn(msg));
      }
    }
  });

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (closed) return reject(new Error('Chrome closed'));
    const id = nextId++;
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error(`${method} timed out`));
    }, 30000);
    waiting.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });

  const close = async () => {
    if (closed) return;
    const exited = new Promise((r) => proc.once('exit', r));
    send('Browser.close').catch(() => {});
    const timer = setTimeout(() => proc.kill(), 5000);
    await exited;
    clearTimeout(timer);
  };

  return { send, close, on: (fn) => listeners.push(fn), isClosed: () => closed };
}

// Live state the dashboard reads.
export const live = {
  running: false, stopping: false, persona: null, url: null, title: null,
  doing: 'Waiting for you to press Go.', pings: 0, companies: {},
  done: 0, planned: 0, shot: null, shotVersion: 0, error: null,
};

let wakeUp = null;
const sleep = (ms) => new Promise((resolve) => {
  if (live.stopping) return resolve();
  const timer = setTimeout(resolve, ms);
  wakeUp = () => { clearTimeout(timer); resolve(); };
});
const between = (a, b) => a + Math.random() * (b - a);
const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

export const BLOCK_TITLE = /access denied|access to this page has been denied|just a moment|attention required|are you a (ro)?bot|captcha|pardon our interruption|request (blocked|rejected)|403 forbidden/i;
// Links the personas never follow: anything that signs in, buys or signs up.
const OFF_LIMITS = /log-?in|sign-?in|sign-?up|log-?out|register|account|cart|basket|checkout|subscri|enquir|contact|book-?now|download|\.(pdf|zip|dmg|exe|pkg)$/i;

// Starts the browser with one tiny window, without taking over your keyboard.
export async function openWindow(profileDir) {
  allowCookies(profileDir);
  const spot = windowSpot();
  const wasUsing = frontApp();
  const chrome = launchChrome(profileDir);
  try {
    const target = await chrome.send('Target.createTarget', { url: 'about:blank', newWindow: true, background: true, ...spot, ...WINDOW });
    const { windowId } = await chrome.send('Browser.getWindowForTarget', { targetId: target.targetId });
    await chrome.send('Browser.setWindowBounds', { windowId, bounds: { ...spot, ...WINDOW } });
    await new Promise((r) => setTimeout(r, 800));
    const nowFront = frontApp();
    if (wasUsing && nowFront !== wasUsing && /chrom/i.test(nowFront ?? '')) {
      try { execFileSync('open', ['-b', wasUsing]); } catch { /* app has quit */ }
    }
    const { sessionId } = await chrome.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    await chrome.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    chrome.on((msg) => {
      if (msg.method === 'Page.javascriptDialogOpening') {
        chrome.send('Page.handleJavaScriptDialog', { accept: false }, msg.sessionId).catch(() => {});
      }
    });
    return { chrome, sessionId, tab: (method, params) => chrome.send(method, params, sessionId) };
  } catch (err) {
    await chrome.close();
    throw err;
  }
}

async function browse(persona, pageCount) {
  const profileDir = path.join(HOME, 'profiles', persona.id);
  fs.mkdirSync(profileDir, { recursive: true });
  const { chrome, tab, sessionId } = await openWindow(profileDir);
  log(`Opened a small ${browser()[0]} window for ${persona.name}, using their own folder: ${profileDir}`);

  try {
    let visit = null;
    chrome.on((msg) => {
      if (!visit || msg.sessionId !== sessionId) return;
      if (msg.method === 'Network.requestWillBeSent') {
        const { request, type, requestId } = msg.params;
        visit.requests++;
        try { if (request.url.startsWith('http')) visit.hosts.add(new URL(request.url).hostname); } catch { /* odd address */ }
        if (type === 'Document' && requestId === msg.params.loaderId) visit.documents.add(requestId);
        const company = companyFor(request.url);
        if (!company) return;
        visit.trackers[company] = (visit.trackers[company] ?? 0) + 1;
        // Rough size of what was handed over: address, headers and any body.
        visit.bytesSent += request.url.length + JSON.stringify(request.headers).length + (request.postData?.length ?? 0);
        live.pings++;
        live.companies[company] = (live.companies[company] ?? 0) + 1;
      }
      if (msg.method === 'Network.responseReceived' && visit.documents.has(msg.params.requestId)) {
        visit.status = msg.params.response.status;
      }
    });

    await tab('Page.enable');
    await tab('Network.enable', { maxPostDataSize: 65536 });

    const evaluate = async (expression) =>
      (await tab('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    const snapshot = async () => {
      try {
        const { data } = await tab('Page.captureScreenshot', { format: 'jpeg', quality: 45 });
        live.shot = Buffer.from(data, 'base64');
        live.shotVersion++;
      } catch { /* window minimised or page busy: keep the last picture */ }
    };

    const queue = shuffle(persona.sites);
    let followUp = null;
    for (let i = 0; i < pageCount && !live.stopping && !chrome.isClosed(); i++) {
      const url = followUp ?? queue.pop() ?? shuffle(persona.sites)[0];
      const wasFollowUp = Boolean(followUp);
      followUp = null;
      const started = Date.now();
      visit = { requests: 0, trackers: {}, bytesSent: 0, status: null, documents: new Set(), hosts: new Set() };
      log(`${persona.name} ${wasFollowUp ? 'follows a link to' : 'opens'} ${url}`);
      Object.assign(live, { url, title: null, doing: `${persona.name} is loading a page…` });

      let loadError = null;
      try {
        const nav = await tab('Page.navigate', { url });
        if (nav.errorText) loadError = nav.errorText;
      } catch (err) { loadError = err.message; }

      await sleep(4000);
      let title = '';
      try { title = (await evaluate('document.title')) ?? ''; } catch { /* page still moving */ }
      const blocked = !loadError && ((visit.status ?? 200) >= 400 || BLOCK_TITLE.test(title));
      live.title = title;
      await snapshot();

      if (!loadError && !blocked) {
        // Scroll like someone reading.
        log('  Scrolling down the page, like someone reading. No clicking buttons, no typing.');
        for (let s = 0; s < 4 && !live.stopping; s++) {
          live.doing = `${persona.name} is reading…`;
          await evaluate(`window.scrollBy({ top: ${Math.round(between(300, 800))}, behavior: 'smooth' })`).catch(() => {});
          await sleep(between(1500, 3500));
          await snapshot();
        }
        // Half the time, wander one link further into the same site.
        if (!wasFollowUp && Math.random() < 0.5) {
          const links = await evaluate(`[...document.querySelectorAll('a[href]')]
            .map(a => a.href)
            .filter(h => { try { const u = new URL(h); return u.protocol === 'https:' && u.host === location.host && u.pathname.length > 1 && !u.search && u.pathname !== location.pathname } catch { return false } })`).catch(() => []);
          const safe = (links ?? []).filter((h) => !OFF_LIMITS.test(new URL(h).pathname));
          if (safe.length) followUp = shuffle(safe)[0];
        }
      }

      const fed = Object.entries(visit.trackers).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(', ');
      if (loadError) log(`  The page didn’t load (${loadError}).`);
      else if (blocked) log('  The site refused. Moving on.');
      if (visit.hosts.size) log(`  The page contacted ${visit.hosts.size} addresses: ${[...visit.hosts].sort().join(', ')}`);
      log(fed ? `  Tracking companies that heard about it: ${fed}` : '  No known trackers on this page.');

      const record = {
        at: new Date().toISOString(),
        persona: persona.id,
        url,
        title: title.slice(0, 160),
        result: loadError ? 'failed' : blocked ? 'blocked' : 'ok',
        requests: visit.requests,
        trackers: visit.trackers,
        bytesSent: visit.bytesSent,
        seconds: Math.round((Date.now() - started) / 1000),
      };
      visit = null;
      if (!chrome.isClosed()) {
        fs.appendFileSync(VISITS_FILE, JSON.stringify(record) + '\n');
        live.done++;
      }
    }

    if (!chrome.isClosed()) {
      const { cookies } = await chrome.send('Storage.getCookies');
      const jar = readJson(COOKIES_FILE, {});
      jar[persona.id] = {
        total: cookies.length,
        tracking: cookies.filter((c) => companyFor(`https://${c.domain.replace(/^\./, '')}/`)).length,
      };
      fs.writeFileSync(COOKIES_FILE, JSON.stringify(jar));
    }
  } finally {
    await chrome.close();
    log(`Closed ${persona.name}’s window.`);
  }
}

// A normal window for you to shop in, starting as a copy of Scrooge. Furphy
// never browses with it, and it's thrown away and copied again next time, so
// nothing you sign in to is ever used by the fake people.
const SHOPPER = path.join(HOME, 'profiles', 'scrooge');
const SHOP = path.join(HOME, 'profiles', 'shop');

// Copies a profile, leaving behind its lock files and open tabs.
export function copyProfile(from, to) {
  fs.cpSync(from, to, { recursive: true, filter: (f) => !/^(Singleton|Sessions$)/.test(path.basename(f)) });
}

function shopIsOpen() {
  try {
    const pid = Number(fs.readlinkSync(path.join(SHOP, 'SingletonLock')).split('-').pop());
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function openShop(query = '') {
  log(`You pressed “Shop as Scrooge”${query ? ` and searched for “${query}”` : ''}. Opening a window for you.`);
  if (!shopIsOpen()) {
    fs.rmSync(SHOP, { recursive: true, force: true });
    try {
      copyProfile(SHOPPER, SHOP);
    } catch { /* Scrooge hasn't been out yet, or is mid-browse: start clean */ }
    allowCookies(SHOP); // cashback sites need them
  }
  const q = encodeURIComponent(query);
  const pages = q ? [
    `https://www.buywisely.com.au/au/product/search?q=${q}`,
    `https://www.staticice.com.au/cgi-bin/search.cgi?q=${q}`,
    `https://www.google.com.au/search?udm=28&q=${q}`,
    `https://www.ozbargain.com.au/search/node/${q}`,
  ] : ['https://www.ozbargain.com.au/deals'];
  spawn(browser()[1], [`--user-data-dir=${SHOP}`, '--no-first-run', '--no-default-browser-check', '--new-window', ...pages],
    { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

export const settings = () => readJson(SETTINGS_FILE, { continuous: false });
export function saveSettings(value) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(value));
}

// continuous: keep going, with a rest between people so no site gets hammered.
export async function run(personaIds, pagesEach, continuous = false) {
  if (live.running) return;
  selected = [...personaIds];
  const chosen = () => personas.filter((p) => selected.includes(p.id));
  if (!chosen().length) return;
  fs.mkdirSync(DATA, { recursive: true });
  Object.assign(live, {
    running: true, stopping: false, continuous, pings: 0, companies: {}, error: null,
    done: 0, planned: chosen().length * pagesEach,
  });
  try {
    do {
      for (const persona of shuffle(chosen())) {
        if (live.stopping) break;
        if (!personas.includes(persona)) continue; // removed since this round began
        Object.assign(live, { persona: persona.id, url: null, title: null, error: null, doing: `Waking up ${persona.name}…` });
        try {
          await browse(persona, pagesEach);
        } catch (err) {
          live.error = err.message;
          log(`Something went wrong: ${err.message}`);
          if (!continuous) throw err;
        }
        if (continuous && !live.stopping) {
          const minutes = Math.round(between(2, 5));
          Object.assign(live, { persona: null, url: null, title: null, doing: `Having a smoko. Next person in about ${minutes} min.` });
          log(`Resting for about ${minutes} min.`);
          await sleep(minutes * 60000);
        }
      }
    } while (continuous && !live.stopping && chosen().length);
    live.doing = live.stopping ? 'Stopped.' : 'All done. The harvesters have been fed.';
    log(live.doing);
  } catch (err) {
    live.error = err.message;
    live.doing = 'Something went wrong.';
  } finally {
    Object.assign(live, { running: false, stopping: false, persona: null, url: null, title: null });
  }
}

export function stop() {
  if (!live.running) return;
  live.stopping = true;
  live.doing = 'Stopping…';
  wakeUp?.();
}
