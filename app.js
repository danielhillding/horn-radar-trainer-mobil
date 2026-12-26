// Appen: laddar Python och simmen, kör klockan och ritar allt runt radarn.

import {$, app, cmd, cmds, el, key, query, store} from './core.js';
import {home, redraw, resize, toScreen} from './screen.js';
import {unlock} from './lock.js';
import {keyboard, refitMenu, renderMenu} from './menu.js';
import {close, dots, openDeparture, renderSheet} from './sheets.js';
import {forget, saved, savedFrames, saveNow, saveSoon} from './save.js';
import {showStart} from './start.js';

const TICK = 100;     // Millisekunder mellan två titt på simmens klocka
const PAUSE = 'M7 4.5v11M13 4.5v11', PLAY = 'M7 4.6v10.8l8.6-5.4z',
  DOWN = 'M5 7.5l5 5 5-5', UP = 'M5 12.5l5-5 5 5',
  GEAR = 'M8.4 4.2L8.5 1.5L11.5 1.5L11.6 4.2L13.0 4.8L14.9 3.0L17.0 5.1L15.2 7.0L15.8 8.4L18.5 8.5L18.5 11.5L15.8 11.6L15.2 13.0L17.0 14.9L14.9 17.0L13.0 15.2L11.6 15.8L11.5 18.5L8.5 18.5L8.4 15.8L7.0 15.2L5.1 17.0L3.0 14.9L4.8 13.0L4.2 11.6L1.5 11.5L1.5 8.5L4.2 8.4L4.8 7.0L3.0 5.1L5.1 3.0L7.0 4.8zM12.6 10a2.6 2.6 0 1 1-5.2 0a2.6 2.6 0 1 1 5.2 0z';
window.sim = {app, query, toScreen};   // För testerna
let ticking = 0, heard = 0, awake = null;

const tablet = Math.min(screen.width, screen.height) >= 700;
app.settings = {label: tablet ? 13 : 12, big: true, dock: true, ...store.get('settings', {})};
// Pixelfonten blir skarpast när varje ruta i bokstaven är ett helt antal skärmpixlar.
const step = Math.max(1, Math.round((window.devicePixelRatio || 1) * 1.33));
document.documentElement.style.setProperty('--big', `${15 * step / (window.devicePixelRatio || 1)}px`);

function loading(text, over) {
  $('#loading').hidden = !text;
  $('#loading').classList.toggle('over', Boolean(over));
  $('#loading-text').textContent = text || '';
  // Texten ska hinna synas innan Python tar över tråden.
  return new Promise(done => requestAnimationFrame(() => setTimeout(done, 20)));
}

// --- Runt radarn ------------------------------------------------------------------------------

const icon = path => { const box = el('span', {style: 'display:flex'}); box.innerHTML = `<svg viewBox="0 0 20 20"><path d="${path}"/></svg>`; return box; };
const last = {};

/** Ritar om en del bara när det den visar har ändrats. */
function part(id, state, build) {
  const text = JSON.stringify(state);
  if (last[id] === text) return;
  last[id] = text;
  $('#' + id).replaceChildren(...build().flat().filter(Boolean));
}

function clock(text) {
  const node = $('#sheet .clock');   // Överst i inställningarna
  if (node && node.textContent !== text) node.textContent = text;
}

function renderTop(F) {
  const paused = F.frozen && !F.replay;
  $('#radar').classList.toggle('paused', paused);
  // Pausat: allt som rör själva övningen ligger bredvid playknappen.
  part('top', [F.frozen, F.fast, Boolean(F.replay)], () => [
    paused && el('div', {cls: 'exercise'},
      key('Start page', () => app.leave()),
      key('Debriefilator', () => { app.ui.sheet = null; cmd('replay', 'open'); }),
      key('Fast mode', () => cmds(['fast'], ['freeze', false]), F.fast ? 'on' : '')),
    !F.replay && el('button', {type: 'button', cls: F.frozen ? 'round run' : 'round', tap: () => cmd('freeze'), ariaLabel: F.frozen ? 'Unfreeze' : 'Freeze'},
      icon(F.frozen ? PLAY : PAUSE)),
  ]);
  clock(F.clock);
  part('flags', [F.frozen, F.fast, Boolean(F.replay)], () => [
    F.replay ? el('span', {}, 'REPLAY') : F.frozen && el('span', {}, 'FREEZE'), F.fast && !F.replay && el('span', {}, 'FAST MODE')]);
}

function toggle(name) {
  const {ui} = app, same = ui.sheet === name;
  ui.dep = null;
  ui.more = false;
  ui.sheet = same ? null : name;
  cmds(['menu_close'], ['show_list'], ['show_chat', name === 'tower' && !same], ['select']);
}

function openList(kind) {
  app.ui.sheet = app.ui.dep = null;
  app.ui.more = false;
  app.ui.list = kind || app.ui.list;
  cmds(['menu_close'], ['show_chat', false], ['select'], ['show_list', kind]);
}

function renderDock(F) {
  const {ui} = app, busy = !F.tool && Boolean(F.panel && app.settings.big || ui.dep || F.replay || ui.editFleg);
  const wide = matchMedia('(min-width: 700px)').matches, covered = busy && !wide || Boolean(F.replay);
  $('#dock').hidden = covered || !app.settings.dock;
  // Baren är dold: en rund knapp i hörnet tar fram den, om inte en panel ligger där.
  $('#undock').hidden = covered || app.settings.dock || !wide && Boolean(ui.sheet || F.list);
  $('#radar').classList.toggle('docked', !$('#dock').hidden);
  const chosen = Boolean(F.panel) && !app.settings.big;
  part('undock', [F.tower?.pending], () => [el('button', {type: 'button', cls: 'round', tap: () => dock(true), ariaLabel: 'Show the bar'},
    icon(UP), F.tower?.pending ? el('b', {cls: 'badge'}, String(F.tower.pending)) : null)]);
  part('dock', [F.list?.kind, ui.sheet, F.tower?.pending, F.mode, F.tool, F.prl, chosen, chosen && ui.more], () => {
    const waits = F.tower?.pending;
    const tool = (name, kind) => key(name, () => {
      ui.sheet = ui.dep = null;
      cmds(['menu_close'], ['show_list'], ['show_chat', false], ['select'], [F.tool?.startsWith(kind) ? 'tool_cancel' : kind]);
    }, F.tool?.startsWith(kind) ? 'on' : '');
    return [
      key('Lists', () => openList(app.F.list ? null : ui.list || 'sector'), F.list ? 'on' : ''),
      F.tower && key(['Tower', waits ? el('b', {cls: 'badge'}, String(waits)) : null], () => toggle('tower'), ui.sheet === 'tower' ? 'on' : ''),
      tool('QDM', 'qdm'), tool('SEP', 'sep'),
      key('PRL ' + (F.prl === 0.5 ? '½' : F.prl), () => toggle('prl'), ui.sheet === 'prl' ? 'on' : ''),
      key(icon(GEAR), () => toggle('settings'), 'gear' + (['settings', 'met'].includes(ui.sheet) ? ' on' : ''), {ariaLabel: 'Settings'}),
      chosen && dots(() => { ui.more = !ui.more; ui.sheet = null; app.changed(app.F); }, ui.more),
      key(icon(DOWN), () => dock(false), 'hide', {ariaLabel: 'Hide the bar'}),
    ];
  });
}

function dock(on) {
  app.settings.dock = on;
  store.set('settings', app.settings);
  app.ui.sheet = app.ui.dep = null;
  app.ui.more = false;
  cmds(['menu_close'], ['show_list'], ['show_chat', false]);
}

function renderHint(F) {
  const {ui} = app;
  if (ui.editFleg && !F.panel?.vfr) ui.editFleg = null;
  const redo = change => () => { change(); app.changed(app.F); };
  $('#hint').hidden = !ui.editFleg;
  $('#radar').classList.toggle('hinted', !$('#hint').hidden);
  part('hint', [ui.editFleg], () => {
    if (!ui.editFleg) return [];
    const remove = ui.editFleg === 'remove';
    return [el('span', {}, 'FLEG'), key('Move', redo(() => { ui.editFleg = 'move'; }), remove ? '' : 'on'),
      key('Remove', redo(() => { ui.editFleg = 'remove'; }), remove ? 'on' : ''), key('Done', redo(() => { ui.editFleg = null; }))];
  });
}

function note(node, time = 6000) {
  const box = $('#notes');
  while (box.children.length > 2) box.firstChild.remove();
  box.append(node);
  setTimeout(() => node.remove(), time);
}

function renderNotes(F) {
  for (const text of F.notices || []) note(el('div', {}, text));
  const tower = F.tower;
  if (tower && tower.count > heard && tower.last?.tw && app.ui.sheet !== 'tower' && !F.replay) {
    const dep = tower.deps.find(entry => tower.last.text.startsWith(entry.cs + ','));
    const node = el('button', {type: 'button', tap: () => { node.remove(); if (dep) openDeparture(dep.id); else toggle('tower'); }},
      el('b', {}, tower.last.who), tower.last.text);
    note(node, 9000);
  }
  heard = tower?.count || 0;
}

app.openList = openList;
app.changed = (frame, own) => {
  app.F = frame;
  renderTop(frame);
  renderHint(frame);
  renderDock(frame);
  renderSheet();
  renderMenu();
  renderNotes(frame);
  redraw();
  if (own || !frame.replay) saveSoon();
};

// --- Klockan ----------------------------------------------------------------------------------

function tick() {
  if (document.hidden) return;
  const answer = app.module.tick();
  if (answer.length > 20) app.changed(JSON.parse(answer));
  else clock(answer);
}

function run(on) {
  clearInterval(ticking);
  ticking = on ? setInterval(tick, TICK) : 0;
  if (on) stayAwake();
  else { awake?.release?.(); awake = null; }
}

async function stayAwake() {
  if (awake || !ticking || document.hidden) return;
  try {
    awake = await navigator.wakeLock.request('screen');
    awake.addEventListener('release', () => { awake = null; });
  } catch { awake = null; }
}

document.addEventListener('visibilitychange', () => {
  if (!ticking) return;
  if (document.hidden) saveNow(); else stayAwake();
});
window.addEventListener('pagehide', () => { if (ticking) saveNow(); });

// --- Starta, fortsätta, lämna -----------------------------------------------------------------

function enter(map, choice) {
  app.map = map;
  app.choice = choice;
  app.ui = {};
  for (const id in last) delete last[id];
  $('#start').hidden = true;
  $('#radar').hidden = false;
  const frame = query('frame');
  heard = frame.tower?.count || 0;
  app.changed(frame);
  resize();
  home();
  run(true);
}

async function begin(choice) {
  await loading(choice.mode === 'acc' ? 'Building the traffic' : 'Starting');
  try {
    await forget();
    enter(query('start', choice), choice);
  } catch (error) { console.error(error); app.F = null; await start(String(error.message || error).split('\n').slice(-3).join('\n')); }
  loading('');
}

async function resume(entry) {
  await loading('Resuming');
  store.set('resuming', 1);
  try {
    const frames = await savedFrames();
    enter(query('load', entry.text, frames), entry.choice);
    store.drop('resuming');
  } catch (error) {
    console.error(error);
    query('stop');
    app.F = null;
    store.drop('resuming');
    await start('The saved exercise could not be opened.');
  }
  loading('');
}

app.leave = async () => {
  if (!app.F.frozen) cmd('freeze', true);
  close();
  saveNow();
  run(false);
  await start();
};

async function start(problem) {
  run(false);
  $('#radar').hidden = true;
  $('#start').hidden = false;
  showStart({entry: await saved(), problem, begin, resume, forget: async () => { query('stop'); app.F = null; await forget(); start(); }});
}

// --- Tangentbordet på skärmen och storleken ---------------------------------------------------

new ResizeObserver(() => {
  if (!app.F) return;
  resize();
  app.changed(app.F);
  refitMenu();
}).observe($('#screen'));
window.visualViewport?.addEventListener('resize', () => {
  // Bara när man skriver: medan telefonen vrids stämmer måtten inte med varandra.
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
  const covered = typing ? window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop : 0;
  keyboard(covered > 60 ? covered : 0);
  $('#sheet').style.transform = covered > 60 ? `translateY(${-covered}px)` : '';
  if (covered <= 60) window.scrollTo(0, 0);
});

// --- Igång ------------------------------------------------------------------------------------

const preview = Boolean($('meta[name=provsida]'));

function writeFiles(FS, folder, files) {
  for (const [name, text] of Object.entries(files)) {
    const path = `${folder}/${name}`;
    FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    FS.writeFile(path, text);
  }
}

/** Provsidan tar inte emot zip-filer: Pythons bibliotek ligger där som vanlig text i stället. */
async function plainLibrary() {
  const files = await (await fetch('stdlib.json')).json();
  return {stdLibURL: new URL('empty.json', location.href).href,
    env: {HOME: '/home/pyodide', PYTHONPATH: '/lib/python3.14'}, fsInit: async FS => writeFiles(FS, '/lib/python3.14', files)};
}

async function unpacked(real, address) {
  const answer = await real(address + '.bin');
  return new Response(answer.body.pipeThrough(new DecompressionStream('gzip')), {headers: {'Content-Type': 'application/wasm'}});
}

async function boot() {
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && !preview) navigator.serviceWorker.register('sw.js').catch(error => console.warn(error));
  loading('Starting');
  const {loadPyodide} = await import('./pyodide/pyodide.mjs');
  const options = {indexURL: new URL('pyodide/', location.href).href};
  if (preview) Object.assign(options, await plainLibrary());
  const real = window.fetch;
  // Python-motorn ligger packad (hälften så stor, och gratis webbhotell tar inte emot så stora filer).
  if (!preview) window.fetch = (address, ...rest) => String(address).endsWith('pyodide.asm.wasm') ? unpacked(real, address) : real(address, ...rest);
  const [python, sim] = await Promise.all([loadPyodide(options), preview ? null : fetch('sim.zip').then(answer => answer.arrayBuffer()).then(unlock),
    ...[11, 12, 13, 15].flatMap(size => [document.fonts.load(`${size}px HP${size}`), document.fonts.load(`bold ${size}px HP${size}`)])]);
  if (sim) python.unpackArchive(sim, 'zip', {extractDir: '/sim'});
  else writeFiles(python.FS, '/sim', await (await fetch('sim.json')).json());
  python.runPython("import sys; sys.path.insert(0, '/sim')");
  app.module = python.pyimport('mobil');
  app.setup = query('setup');
  const entry = await saved();
  // Fortsätter direkt där man var; har det misslyckats en gång får man välja själv på startsidan.
  if (entry && !store.get('resuming')) return resume(entry);
  store.drop('resuming');
  await start();
  loading('');
}

boot().catch(error => {
  console.error(error);
  loading('Horn Radar Trainer could not start.\n' + (error.message || error));
});
