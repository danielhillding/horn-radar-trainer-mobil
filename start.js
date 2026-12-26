// Startsidan: samma val som startmenyn i datorversionen.

import {$, app, el, store} from './core.js';

const AIRPORTS = [['ESHH', 'Horn', ['09', '27']], ['ESHL', 'Malma', ['03', '21']]];
const RATES = [
  ['Horn', [['arrivals_per_hour', 'Arrivals', 40], ['departures_per_hour', 'Departures', 40]]],
  ['Malma', [['malma_arrivals_per_hour', 'Arrivals', 20], ['malma_departures_per_hour', 'Departures', 20]]],
  ['Virum', [['virum_arrivals_per_hour', 'Arrivals', 20], ['virum_departures_per_hour', 'Departures', 20]]],
  ['VFR', [['vfr_departures_per_hour', 'Departures', 20], ['vfr_arrivals_per_hour', 'Arrivals', 20], ['vfr_overflights_per_hour', 'Overflights', 20]]],
  ['En-route', [['overflights_per_hour', 'Overflights', 20]]],
];
const MODES = [['approach', 'Approach'], ['director', 'Director'], ['acc', 'ACC']];
const NAMES = Object.fromEntries(MODES);

const preview = Boolean(document.querySelector('meta[name=provsida]'));
let choice = null, props = null, offline = null, update = null;

function defaults() {
  const {rates, runways, accRates} = app.setup;
  return {mode: 'approach', rates, runways, runway: '09', perHour: 40, sectors: ['3', '9'], accRunway: '09', accRates, exercise: ''};
}

function remember() { store.set('choice', choice); }
function set(change) { Object.assign(choice, change); remember(); render(); }

/** Valen som simmen vill ha dem. */
function forSim() {
  const textSize = [11, 12, 13, 15].includes(app.settings.label) ? app.settings.label : 13;
  if (choice.mode === 'acc') return {mode: 'acc', sectors: choice.sectors, runway: choice.accRunway, rates: choice.accRates, textSize, name: choice.exercise};
  if (choice.mode === 'director') return {mode: 'director', runway: choice.runway, perHour: choice.perHour, textSize};
  return {mode: 'approach', rates: choice.rates, runways: choice.runways, textSize};
}

const seg = (options, value, pick) => el('div', {cls: 'seg'}, options.map(([id, text]) =>
  el('button', {type: 'button', cls: id === value ? 'on' : '', tap: () => pick(id)}, text)));

function rate(text, value, top, change, disabled, bottom = 0) {
  const output = el('output', {}, String(value));
  const at = number => `--fill:#5fb4ec;--at:${100 * (number - bottom) / (top - bottom)}%`;
  const slider = el('input', {type: 'range', min: bottom, max: top, value, ariaLabel: text, disabled, style: at(value), oninput: event => {
    output.textContent = event.target.value;
    event.target.style.cssText = at(event.target.value);
    change(Number(event.target.value));
    remember();
  }});
  return el('div', {cls: 'rate' + (disabled ? ' off' : '')}, el('span', {}, text), output, slider);
}

const block = (title, ...kids) => el('section', {}, title && el('h2', {}, title), ...kids);

function approach() {
  return [
    block('Runways', el('div', {cls: 'card'}, AIRPORTS.map(([code, name, runways]) => el('div', {style: 'display:flex;align-items:center;gap:14px;margin:4px 0'},
      el('span', {style: 'flex:1'}, name), el('div', {style: 'width:170px'}, seg(runways.map(runway => [runway, runway]), choice.runways[code],
        runway => set({runways: {...choice.runways, [code]: runway}}))))))),
    block('Traffic, flights per hour', el('div', {cls: 'card'}, RATES.map(([title, rows]) => [el('h2', {style: 'margin:12px 0 0'}, title),
      rows.map(([id, text, top]) => rate(text, choice.rates[id], Math.max(top, choice.rates[id]), value => { choice.rates = {...choice.rates, [id]: value}; }))]))),
  ];
}

function director() {
  return [
    block('Runway', seg([['09', '09'], ['27', '27']], choice.runway, runway => set({runway}))),
    block('Traffic, flights per hour', el('div', {cls: 'card'}, rate('Arrivals', choice.perHour, 60, value => { choice.perHour = value; }, false, 1))),
  ];
}

function acc() {
  const {accSectors, accRows, accTexts, accExercises} = app.setup;
  const own = change => set({exercise: '', ...change});
  const order = accSectors.map(([id]) => id), texts = accTexts[order.filter(id => choice.sectors.includes(id)).join(' ')];
  return [
    block('Sectors', el('canvas', {cls: 'preview', tap: tapPreview}),
      el('div', {cls: 'chips', style: 'margin-top:12px'}, accSectors.map(([id, limits]) => el('button', {type: 'button', cls: 'chip' + (choice.sectors.includes(id) ? ' on' : ''),
        ariaLabel: `Sector ${id}, ${limits}`, tap: () => own({sectors: order.filter(entry => (entry === id) !== choice.sectors.includes(entry))})}, `${id}  ·  ${limits}`)))),
    ...accExercises.map(([title, exercises]) => block(title, el('div', {cls: 'chips'}, exercises.map(entry => el('button', {type: 'button',
      cls: 'chip' + (choice.exercise === entry.name ? ' on' : ''),
      tap: () => set({exercise: entry.name, sectors: entry.sectors, accRunway: entry.runways.ESHH || choice.accRunway, accRates: entry.rates})}, entry.name))))),
    block('Runway Horn', seg([['09', '09'], ['27', '27']], choice.accRunway, accRunway => own({accRunway}))),
    block('Traffic, flights per hour', el('div', {cls: 'card'}, accRows.map(id => {
      const [text, active] = texts?.[id] || [id, true];
      return rate(text, choice.accRates[id] ?? 0, Math.max(30, choice.accRates[id] ?? 0), value => { choice.accRates = {...choice.accRates, [id]: value}; choice.exercise = ''; }, !active);
    }))),
  ];
}

// --- Kartan över ACC-sektorerna ---
let place = null;

function drawPreview() {
  const canvas = $('#start .preview');
  if (!canvas) return;
  const {border, lines, tma, sectors} = app.setup.acc, dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight, ctx = canvas.getContext('2d');
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  const xs = border.filter((_, i) => i % 2 === 0), ys = border.filter((_, i) => i % 2);
  const left = Math.min(...xs), top = Math.min(...ys), k = Math.min((w - 24) / (Math.max(...xs) - left), (h - 24) / (Math.max(...ys) - top));
  const ox = (w - (Math.max(...xs) - left) * k) / 2 - left * k, oy = (h - (Math.max(...ys) - top) * k) / 2 - top * k;
  place = {k, ox, oy};
  const trace = (points, closed) => {
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i] * k + ox, points[i + 1] * k + oy);
    if (closed) ctx.closePath();
  };
  ctx.fillStyle = '#32383c';
  for (const id of choice.sectors) { trace(sectors[id], true); ctx.fill(); }
  ctx.strokeStyle = '#1b5976';
  ctx.lineWidth = 1.5;
  for (const area of [border, ...tma]) { trace(area, true); ctx.stroke(); }
  for (const line of lines) { trace(line); ctx.stroke(); }
  ctx.font = 'bold 15px HP15';
  ctx.textAlign = 'center';
  // 3 och 9 (och 2 och 2X) ligger ovanpå varandra: ett gemensamt namn per yta.
  const names = new Map();
  for (const id of Object.keys(sectors)) {
    const points = sectors[id], n = points.length / 2;
    const x = points.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b) / n, y = points.filter((_, i) => i % 2).reduce((a, b) => a + b) / n;
    const spot = [...names.values()].find(entry => Math.hypot(entry.x - x, entry.y - y) * k < 26);
    if (spot) spot.ids.push(id); else names.set(id, {x, y, ids: [id]});
  }
  for (const {x, y, ids} of names.values()) {
    ctx.fillStyle = ids.some(id => choice.sectors.includes(id)) ? '#dde1e1' : '#8d979c';
    ctx.fillText(ids.join(' / '), x * k + ox, y * k + oy + 5);
  }
}

function inside(points, x, y) {
  let found = false;
  for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [points[i], points[i + 1], points[j], points[j + 1]];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) found = !found;
  }
  return found;
}

/** Ett tryck på kartan tänder eller släcker alla sektorer på den punkten. */
function tapPreview(event) {
  const box = event.target.getBoundingClientRect(), {sectors} = app.setup.acc;
  const x = (event.clientX - box.left - place.ox) / place.k, y = (event.clientY - box.top - place.oy) / place.k;
  const hit = app.setup.accSectors.map(([id]) => id).filter(id => inside(sectors[id], x, y));
  if (!hit.length) return;
  const on = hit.some(id => !choice.sectors.includes(id));
  set({exercise: '', sectors: app.setup.accSectors.map(([id]) => id).filter(id => hit.includes(id) ? on : choice.sectors.includes(id))});
}

// --- Sidan ---
function savedCard({entry, resume, forget}) {
  if (!entry) return null;
  const minutes = Math.round((Date.now() - entry.at) / 60000);
  const when = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : new Date(entry.at).toLocaleDateString('en-GB');
  const name = entry.choice?.name || (entry.choice?.mode === 'acc' ? 'ACC ' + entry.choice.sectors.join('/') : NAMES[entry.choice?.mode] || 'Exercise');
  return el('div', {cls: 'card saved'}, el('b', {}, name), el('span', {}, `${entry.clock}, ${entry.count} aircraft. Saved ${when}.`),
    el('div', {cls: 'seg-row'}, el('button', {type: 'button', cls: 'primary', tap: () => resume(entry)}, 'Resume'),
      el('button', {type: 'button', cls: 'plain danger', tap: event => {
        if (event.target.dataset.sure) return forget();
        event.target.dataset.sure = 1;
        event.target.textContent = 'Tap again to delete';
      }}, 'Delete')));
}

function status() {
  if (preview) return el('div', {cls: 'offline'}, 'Preview. Needs internet to open.');
  if (update) return el('button', {type: 'button', cls: 'plain', style: 'margin-top:12px', tap: () => { update.postMessage('update'); }}, 'New version ready. Tap to update');
  if (offline === true) return el('div', {cls: 'offline ok'}, 'Saved on this device. Works offline.');
  if (typeof offline === 'number') return el('div', {cls: 'offline'}, `Downloading for offline use: ${Math.round(offline * 100)} %`);
  return el('div', {cls: 'offline'}, 'serviceWorker' in navigator ? 'Not saved for offline use yet.' : 'Offline use needs a secure address (https).');
}

const phone = /iPhone|iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

function render() {
  const page = $('#start'), top = page.scrollTop;
  const ready = choice.mode !== 'acc' || choice.sectors.length;
  page.replaceChildren(
    el('div', {cls: 'page'},
      el('header', {}, el('h1', {}, 'Horn Radar Trainer'), el('div', {id: 'status'}, status())),
      props.problem && el('div', {cls: 'card'}, props.problem),
      phone && !installed && !preview && el('div', {cls: 'card'}, el('p', {cls: 'muted'}, 'To use Horn Radar Trainer without internet: tap Share, then Add to Home Screen, and open it once from there while you are online.')),
      savedCard(props),
      el('div', {cls: 'modes'}, seg(MODES, choice.mode, mode => set({mode}))),
      choice.mode === 'acc' ? acc() : choice.mode === 'director' ? director() : approach(),
      el('div', {}, el('button', {type: 'button', cls: 'plain', tap: () => { const {mode} = choice; choice = {...defaults(), mode}; remember(); render(); }}, 'Reset to standard'))),
    el('div', {cls: 'go-bar'}, el('button', {type: 'button', cls: 'primary', disabled: !ready, tap: event => {
      if (props.entry && !event.target.dataset.sure) {
        event.target.dataset.sure = 1;
        event.target.textContent = 'Replaces the saved exercise. Tap again to start';
        return;
      }
      props.begin(forSim());
    }}, ready ? 'Start exercise' : 'Choose a sector')));
  page.scrollTop = top;
  drawPreview();
}

export function showStart(options) {
  props = options;
  choice = {...defaults(), ...store.get('choice', {})};
  render();
  $('#start').scrollTop = 0;
}

// --- Sparad för att fungera utan internet ---
function changed() {
  const node = $('#status');
  if (node) node.replaceChildren(status());
}

if ('serviceWorker' in navigator) {
  const had = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data.offline && offline !== true) { offline = event.data.offline; changed(); }
  });
  navigator.serviceWorker.ready.then(registration => {
    offline = true;
    const check = () => { if (registration.waiting && navigator.serviceWorker.controller) { update = registration.waiting; changed(); } };
    // Hämtningen kan ha börjat redan innan sidan kom hit.
    const follow = () => registration.installing?.addEventListener('statechange', check);
    registration.addEventListener('updatefound', follow);
    follow();
    check();
    // Fråga efter en ny version vid start och när appen tas fram igen. Utan internet händer inget.
    const ask = () => { if (!document.hidden) registration.update().catch(() => {}); };
    document.addEventListener('visibilitychange', ask);
    ask();
    changed();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && update) location.reload(); });
}
window.addEventListener('resize', () => { if (!$('#start').hidden) drawPreview(); });
