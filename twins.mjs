// Twin Maker: made-up versions of you, with your name and nothing else true.
// You type them into forms yourself; Furphy never sends them anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, readJson } from './engine.mjs';

const FILE = path.join(HOME, 'data', 'twins.json');

// Mobile numbers the ACMA sets aside for films and TV, so they ring nobody.
// https://www.acma.gov.au/phone-numbers-use-tv-shows-films-and-creative-works
const PHONES = ['0491 570 006', '0491 570 156', '0491 570 157', '0491 570 158', '0491 570 159', '0491 570 110', '0491 570 313', '0491 570 737'];
// Real towns, so forms accept the postcode. The streets are invented.
const TOWNS = [['Broken Hill', 'NSW', '2880'], ['Dubbo', 'NSW', '2830'], ['Wagga Wagga', 'NSW', '2650'], ['Bendigo', 'VIC', '3550'], ['Ballarat', 'VIC', '3350'], ['Toowoomba', 'QLD', '4350'], ['Mackay', 'QLD', '4740'], ['Cairns', 'QLD', '4870'], ['Mount Gambier', 'SA', '5290'], ['Port Augusta', 'SA', '5700'], ['Geraldton', 'WA', '6530'], ['Kalgoorlie', 'WA', '6430'], ['Launceston', 'TAS', '7250'], ['Alice Springs', 'NT', '0870']];
const STARTS = ['Quandle', 'Brimmow', 'Tazzle', 'Wombleby', 'Snagglet', 'Drongan', 'Cobblewick', 'Muddlecombe', 'Fossicker', 'Jumbuckle'];
const ENDS = ['dale', 'worth', 'mere', 'brook', 'field', 'stead'];
const TYPES = ['Street', 'Road', 'Court', 'Crescent', 'Drive', 'Place'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const whole = (from, to) => from + Math.floor(Math.random() * (to - from + 1));
const clean = (text, max) => String(text ?? '').trim().slice(0, max);

export const twins = () => readJson(FILE, []);
const save = (list) => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2));
};

function makeTwin(name) {
  const list = twins();
  const unused = PHONES.filter((p) => !list.some((t) => t.phone === p));
  const [town, state, postcode] = pick(TOWNS);
  const born = new Date(Date.UTC(new Date().getFullYear() - whole(25, 75), whole(0, 11), whole(1, 28)));
  list.unshift({
    id: Date.now().toString(36),
    name,
    street: `${whole(2, 189)} ${pick(STARTS)}${pick(ENDS)} ${pick(TYPES)}`,
    town, state, postcode,
    born: born.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
    phone: pick(unused.length ? unused : PHONES),
    email: '',
    givenTo: '',
  });
  save(list);
}

export function changeTwins({ action, id, name, email, givenTo }) {
  if (action === 'new') {
    if (!clean(name, 60)) throw new Error('Type your name first.');
    return makeTwin(clean(name, 60));
  }
  if (action === 'save') return save(twins().map((t) => (t.id === id ? { ...t, email: clean(email, 120), givenTo: clean(givenTo, 300) } : t)));
  if (action === 'remove') return save(twins().filter((t) => t.id !== id));
  throw new Error('Unknown request.');
}
