// Opens one product page as each fake person, and as a total stranger, and
// notes the price each of them is shown. It works on copies of their profiles,
// so it doesn't disturb their browsing or add the product to their history.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, personas, openWindow, copyProfile, readJson, BLOCK_TITLE, log } from './engine.mjs';

const DIR = path.join(HOME, 'data', 'pricetest');
const FILE = path.join(DIR, 'last.json');
const TEMP = path.join(HOME, 'profiles', 'pricetest');

export let test = readJson(FILE, null);
if (test) test.running = false;

// Runs inside the product page. Amazon and eBay are read from what's on screen;
// other shops from the price they publish for search engines.
const FIND_PRICE = `(() => {
  const number = (t) => { const n = parseFloat(String(t ?? '').replace(/[^0-9.]/g, '')); return n > 0 ? n : null; };
  const text = (s) => document.querySelector(s)?.textContent;
  if (/amazon\\./.test(location.host)) return number(text('#corePriceDisplay_desktop_feature_div .a-price .a-offscreen') ?? text('#corePrice_feature_div .a-price .a-offscreen'));
  if (/ebay\\./.test(location.host)) { const p = number(text('.x-price-primary')); if (p) return p; }
  const isType = (o, name) => [].concat(o['@type'] ?? []).some((t) => String(t).endsWith(name));
  const offerPrice = (o) => {
    for (const offer of [].concat(o ?? [])) {
      const p = number(offer.price ?? offer.lowPrice ?? offer.priceSpecification?.price ?? [].concat(offer.priceSpecification ?? [])[0]?.price) ?? (offer.offers ? offerPrice(offer.offers) : null);
      if (p) return p;
    }
    return null;
  };
  const find = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (!Array.isArray(node) && (isType(node, 'Product') || isType(node, 'ProductGroup'))) {
      const p = offerPrice(node.offers) ?? offerPrice([].concat(node.hasVariant ?? [])[0]?.offers);
      if (p) return p;
    }
    for (const child of Object.values(node)) { const p = find(child); if (p) return p; }
    return null;
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { const p = find(JSON.parse(s.textContent)); if (p) return p; } catch {}
  }
  const meta = document.querySelector('meta[property="product:price:amount"], meta[property="og:price:amount"], [itemprop="price"]');
  return meta ? number(meta.getAttribute('content') ?? meta.textContent) : null;
})()`;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function look(url, who) {
  fs.rmSync(TEMP, { recursive: true, force: true });
  if (who.profile) copyProfile(path.join(HOME, 'profiles', who.profile), TEMP);
  else fs.mkdirSync(TEMP, { recursive: true });
  const { chrome, tab } = await openWindow(TEMP);
  try {
    await tab('Page.enable');
    await tab('Network.enable');
    // Lay the page out as on a normal screen, though the window is tiny.
    await tab('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    let status = null;
    chrome.on((msg) => {
      if (msg.method === 'Network.responseReceived' && msg.params.type === 'Document' && msg.params.requestId === msg.params.loaderId) status = msg.params.response.status;
    });
    const nav = await tab('Page.navigate', { url });
    if (nav.errorText) return { result: 'failed' };
    const evaluate = async (expression) => (await tab('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    let price = null;
    // Prices often arrive a few seconds after the page does.
    for (let i = 0; i < 6 && !price; i++) {
      await pause(i ? 2000 : 6000);
      price = await evaluate(FIND_PRICE).catch(() => null);
    }
    try {
      const { data } = await tab('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
      fs.writeFileSync(path.join(DIR, `${who.key}.jpg`), Buffer.from(data, 'base64'));
    } catch { /* no picture */ }
    const title = (await evaluate('document.title').catch(() => '')) ?? '';
    if (status === 404) return { result: 'missing', title };
    if (price) return { result: 'ok', price, title };
    return { result: (status ?? 200) >= 400 || BLOCK_TITLE.test(title) ? 'blocked' : 'noprice', title };
  } finally {
    await chrome.close();
  }
}

export async function priceTest(url) {
  if (test?.running) return;
  const stranger = { name: 'A total stranger', emoji: '👤' };
  // The stranger goes first and last: if those two differ, the price is just jumping around.
  const people = [
    { ...stranger, key: 'stranger' },
    ...personas.filter((p) => fs.existsSync(path.join(HOME, 'profiles', p.id)))
      .map((p) => ({ key: p.id, profile: p.id, name: p.name, emoji: p.emoji })),
    { ...stranger, key: 'stranger-again', name: 'Another stranger' },
  ];
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  test = { url, at: new Date().toISOString(), title: '', running: true, rows: people.map(({ key, name, emoji }) => ({ key, name, emoji, result: 'waiting' })) };
  try {
    for (const [i, who] of people.entries()) {
      test.rows[i].result = 'looking';
      log(`Price test: ${who.name} opens ${url}`);
      let found;
      // One retry: copying a profile can trip over a person who is mid-browse.
      for (let attempt = 0; attempt < 2; attempt++) {
        try { found = await look(url, who); break; } catch (err) { console.error(who.key, err.message); found = { result: 'failed' }; await pause(3000); }
      }
      const { title, ...rest } = found;
      if (title && rest.result === 'ok') test.title ||= title.slice(0, 160);
      Object.assign(test.rows[i], rest);
    }
  } finally {
    test.running = false;
    fs.rmSync(TEMP, { recursive: true, force: true });
    fs.writeFileSync(FILE, JSON.stringify(test));
  }
}
