// Simmens menyer (CFL, AHDG, Waypoint, Callsign ...) som de ser ut i datorn, i en storlek för fingret.
// Delarna och deras höjder kommer från simmen; de öppnas till höger om stället man tryckte på.

import {app, cmd, el} from './core.js';
import {font} from './screen.js';

const layer = document.getElementById('popup');
const NEAR = 6;            // Så nära skärmkanten får menyn komma
const HOLD = 420;          // Så länge (ms) håller man för ett högerklick
let shown = '', name = '', spot = [0, 0], touched = [0, 0], covered = 0;

window.addEventListener('pointerdown', event => { touched = [event.clientX, event.clientY]; }, true);
// Ett tryck bredvid stänger menyn, som i datorn. Först när fingret lyfts: annars träffar trycket knappen under.
layer.addEventListener('click', event => { if (event.target === layer) cmd('menu_close'); });

/** Håll kvar fingret: samma sak som höger- eller mittenknappen i datorn. */
export function onHold(node, act) {
  let timer = 0, x = 0, y = 0;
  const stop = () => { clearTimeout(timer); timer = 0; };
  node.addEventListener('pointerdown', event => {
    [x, y] = [event.clientX, event.clientY];
    node.held = false;
    timer = setTimeout(() => { node.held = true; act(); }, HOLD);
  });
  node.addEventListener('pointermove', event => { if (Math.hypot(event.clientX - x, event.clientY - y) > 9) stop(); });
  for (const end of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(end, stop);
  node.addEventListener('click', event => { if (node.held) event.stopImmediatePropagation(); }, true);
  return node;
}

function row(menu, [text, state, color], index) {
  const cls = 'm-row' + (state === 1 ? ' now' : state === 2 ? ' own' : ''), pick = side => () => cmd('menu_pick', index, side);
  if (menu.kind === 'asp' || menu.kind === 'arc') {
    return el('div', {cls: cls + ' three'}, el('button', {type: 'button', tap: pick('-'), ariaLabel: text + ' or less'}, '-'),
      el('button', {type: 'button', tap: pick('')}, text), el('button', {type: 'button', tap: pick('+'), ariaLabel: text + ' or greater'}, '+'));
  }
  const node = el('button', {type: 'button', cls, style: color ? 'color:' + color : null});
  if (menu.whenReady) onHold(node, pick('wr'));
  node.addEventListener('click', pick(''));
  node.append(text);
  return node;
}

/** Listan med datorversionens egen rullningslist (iPhone visar annars ingen). */
function list(menu, height) {
  const rows = el('div', {cls: 'm-rows'}, menu.items.map((item, index) => row(menu, item, index)));
  const thumb = el('i'), track = el('div', {cls: 'm-track'}, thumb);
  const step = way => () => rows.scrollBy({top: way * rows.clientHeight * 0.8, behavior: 'smooth'});
  const bar = el('div', {cls: 'm-bar'}, el('button', {type: 'button', cls: 'up', tap: step(-1), ariaLabel: 'Up'}), track,
    el('button', {type: 'button', cls: 'down', tap: step(1), ariaLabel: 'Down'}));
  const place = () => {
    const part = Math.min(1, rows.clientHeight / Math.max(1, rows.scrollHeight)), room = rows.scrollHeight - rows.clientHeight;
    const size = Math.max(0.12, part);
    thumb.style.height = size * 100 + '%';
    thumb.style.top = (room > 0 ? rows.scrollTop / room : 0) * (1 - size) * 100 + '%';
  };
  const drag = event => {
    if (!track.hasPointerCapture(event.pointerId)) return;
    const box = track.getBoundingClientRect(), half = thumb.offsetHeight / 2;
    rows.scrollTop = (event.clientY - box.top - half) / Math.max(1, box.height - 2 * half) * (rows.scrollHeight - rows.clientHeight);
  };
  track.addEventListener('pointerdown', event => { track.setPointerCapture(event.pointerId); drag(event); });
  track.addEventListener('pointermove', drag);
  rows.addEventListener('scroll', place, {passive: true});
  const node = el('div', {cls: 'm-list', style: `--h:${height};--row:${(height - 4) / 10}`}, rows, bar);
  node.ready = top => {
    const first = rows.children[menu.at];
    rows.scrollTop = top ?? (first ? first.offsetTop - (rows.clientHeight - first.offsetHeight) / 2 : 0);
    place();
  };
  return node;
}

function input(menu, height) {
  const field = el('input', {cls: 'm-input', style: `--h:${height}`, value: menu.kind === 'op' ? menu.input.text : '', maxLength: menu.input.max,
    inputMode: menu.kind === 'asp' && !menu.mach ? 'numeric' : 'text', autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off',
    spellcheck: false, enterKeyHint: 'done', ariaLabel: 'Type'});
  if (menu.kind === 'op') field.style.textAlign = 'left';
  field.addEventListener('keydown', event => {
    if (event.key === 'Escape') cmd('menu_close');
    if (event.key === 'Enter') cmd('menu_type', menu.kind === 'op' ? field.value : field.value.trim());
  });
  return field;
}

const DIAMONDS = '<svg viewBox="0 0 130 38" preserveAspectRatio="none"><path d="M11 4l5.4 5.4-5.4 5.4-5.4-5.4z" fill="#8ed66b"/>'
  + '<path d="M5.6 27.4l5.4-5.4 5.4 5.4" fill="none" stroke="#aaa5a5" stroke-width="1.5"/>'
  + '<path d="M5.6 27.4l5.4 5.4 5.4-5.4" fill="none" stroke="#33393c" stroke-width="1.5"/></svg>';

function part(menu, [kind, height, text, index]) {
  const style = `--h:${height}`;
  if (kind === 'head') return el('div', {cls: 'm-head', style}, text);
  if (kind === 'button') return el('button', {type: 'button', cls: 'm-button', style, tap: () => cmd('menu_press', index)}, text);
  if (kind === 'grey') return el('div', {cls: 'm-button grey', style}, text);
  if (kind === 'list') return list(menu, height);
  if (kind === 'input') return input(menu, height);
  const box = el('div', {cls: 'm-radio', style}, el('span', {}, 'R/T'), el('span', {cls: 'grey'}, 'CPDLC'));
  box.insertAdjacentHTML('afterbegin', DIAMONDS);
  return box;
}

function routeBox(menu) {
  const text = el('textarea', {value: menu.route, autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, ariaLabel: 'Route'});
  return el('div', {cls: 'm-box route'}, el('div', {cls: 'm-title'}, menu.head[0]), text,
    el('div', {cls: 'm-pair'}, el('button', {type: 'button', cls: 'm-button', tap: () => cmd('menu_route', text.value.toUpperCase())}, 'Apply'),
      el('button', {type: 'button', cls: 'm-button', tap: () => cmd('menu_close')}, 'Cancel')));
}

/** Största storleken där hela menyn får plats, i hela skärmpixlar per pixel i datorversionens font. */
function size(menu) {
  const {width, height} = layer.getBoundingClientRect(), dots = window.devicePixelRatio || 1;
  const tall = menu.kind === 'route' ? 150 : menu.parts.reduce((sum, entry) => sum + entry[1], 4), wide = menu.width || 370;
  // Samma storlek mot labelsen på kartan som i datorn: menyn följer Label size.
  // Lite större när den öppnas från den stora labeln.
  const text = Math.min(22, (app.settings.big ? 1.3 : 1.1) * app.settings.label);
  const most = Math.min(text / app.map.textSize, (width - 2 * NEAR) / wide, (height - 2 * NEAR) / tall);
  return Math.max(1, Math.floor(most * dots * 2 + 0.01) / dots / 2);
}

function place(box) {
  const area = layer.getBoundingClientRect(), bottom = area.height - covered;
  const x = Math.min(spot[0] - area.left + 10, area.width - box.offsetWidth - NEAR);
  const y = Math.min(spot[1] - area.top, bottom - box.offsetHeight - NEAR);
  box.style.left = Math.max(NEAR, x) + 'px';
  // Med tangentbordet uppe är det fältet längst ner som ska synas.
  box.style.top = (covered ? y : Math.max(NEAR, y)) + 'px';
}

/** Tangentbordet täcker så här mycket av skärmen. */
export function keyboard(height) {
  covered = height;
  if (layer.firstChild) place(layer.firstChild);
}

/** Skärmen har fått nya mått: menyn får sin storlek och plats på nytt. */
export function refitMenu() {
  if (!shown) return;
  shown = 'ny';
  renderMenu();
}

export function renderMenu() {
  const menu = app.F?.menu, state = menu ? JSON.stringify(menu) : '';
  if (state === shown) return;
  const open = Boolean(shown), before = name;
  shown = state;
  layer.hidden = !menu;
  if (!menu) { name = ''; layer.replaceChildren(); return; }
  name = menu.kind + menu.head[0];
  // Hold och Man Trf öppnas där menyn före var.
  if (!open) spot = touched;
  const same = name === before, old = same ? layer.querySelector('.m-rows') : null, top = old && old.children.length === menu.items?.length ? old.scrollTop : undefined;
  if (same && layer.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const box = menu.kind === 'route' ? routeBox(menu)
    : el('div', {cls: 'm-box', style: `--w:${menu.width}`}, menu.parts.map(entry => part(menu, entry)));
  const face = font(app.map.textSize);
  box.style.setProperty('--u', size(menu) + 'px');
  box.style.setProperty('--em', face.size);
  box.style.fontFamily = face.family + ', ui-monospace, Menlo, monospace';
  layer.replaceChildren(box);
  place(box);
  box.querySelector('.m-list')?.ready(top);
  if (menu.kind === 'op') { const field = box.querySelector('input'); field.focus(); field.select(); }
}
