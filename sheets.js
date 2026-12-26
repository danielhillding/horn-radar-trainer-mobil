// Panelen längst ner: det valda flygplanet, simmens menyer med stora knappar, listorna, tornet
// och verktygen. Varje vy är {key, name, head, body}: den ritas om bara när key har ändrats.

import {app, cmd, cmds, el, key, query, store} from './core.js';
import {onHold} from './menu.js';
import {home, MENU_FIELDS, redraw} from './screen.js';

const host = document.getElementById('sheet');
let shown = {key: '', name: ''}, pressing = false, stale = false;

// Ett tryck får inte tappas för att panelen ritas om under fingret.
host.addEventListener('pointerdown', () => { pressing = true; });
for (const name of ['pointerup', 'pointercancel']) {
  window.addEventListener(name, () => {
    if (pressing) setTimeout(() => { pressing = false; if (stale) renderSheet(); }, 30);
  });
}

export function close() {
  app.ui.sheet = app.ui.dep = null;
  app.ui.more = false;
  cmds(['menu_close'], ['show_list'], ['show_chat', false], ['select']);
}

const cross = tap => key('×', tap || close, '', {ariaLabel: 'Close'});
const back = tap => key('‹', tap, 'back', {ariaLabel: 'Back'});

function head(left, title, info, right) {
  return el('div', {cls: 'sheet-head'}, left, title && el('span', {cls: 'name'}, title), el('span', {cls: 'grow'}, info), right || cross());
}

// --- Det valda flygplanet ---------------------------------------------------------------------

const TREND = {'↑': 'M4.5 1v11M1.5 4l3-3 3 3', '↓': 'M4.5 1v11M1.5 9l3 3 3-3'};

/** Ett fält i den stora labeln. Håll kvar är mittenknappen: hela färdplanen, eller FLEG. */
function labelField([name, text, color, suffix], open) {
  if (name === 'v_trend') {
    const node = el('span', {cls: 'trend', style: 'color:' + color});
    node.innerHTML = `<svg viewBox="0 0 9 13"><path d="${TREND[text] || ''}" fill="none" stroke="currentColor"/></svg>`;
    return node;
  }
  const node = el('button', {type: 'button', cls: name === open ? 'open' : '', style: 'color:' + color}, text + (suffix ? ' ' + suffix : ''));
  if (name === 'callsign') onHold(node, () => cmd('extended'));
  if (name === 'next_wp') onHold(node, () => cmd('fleg'));
  node.addEventListener('click', () => cmd('field', name));
  return node;
}

/** Tre prickar: fler knappar för flygplanet. De sitter under krysset, eller i nederraden utan den stora labeln. */
export function dots(tap, open) {
  const node = key(null, tap, 'more' + (open ? ' open' : ''), {ariaLabel: open ? 'Less' : 'More'});
  node.innerHTML = '<svg viewBox="0 0 21 5"><path d="M0 1h3v3H0zM9 1h3v3H9zM18 1h3v3h-3z"/></svg>';
  return node;
}

function planeTools(panel) {
  const {ui, settings} = app;
  // Utan den stora labeln är knapparna en meny: den stängs när man har valt.
  const tool = (text, act, on) => key(text, () => { if (!settings.big) ui.more = false; act(); }, 'word' + (on ? ' on' : ''));
  return el('div', {cls: 'grid c4'},
    tool('QDM', () => cmd('qdm', true)),
    tool('SEP', () => cmd('sep', true)),
    tool('FLEG', () => cmd('fleg'), panel.fleg),
    tool('OP-TEXT', () => cmd('field', 'op_text')),
    tool('Extended', () => cmd('extended'), panel.ext),
    tool('Minimize', () => cmd('minimized'), panel.min),
    panel.vfr && tool('Edit FLEG', () => { ui.editFleg = 'move'; app.changed(app.F); }),
    ui.confirm === panel.id
      ? tool(el('span', {style: 'color:#ff8f8f'}, 'Sure?'), () => { ui.confirm = null; cmd('delete'); })
      : key('Delete', () => { ui.confirm = panel.id; renderSheet(); }, 'word'));
}

const LONGEST = 25;   // Tecken på labelns längsta rad

function planeView(panel) {
  const {ui, F} = app, more = () => { ui.more = !ui.more; renderSheet(); };
  const open = F.menu ? MENU_FIELDS[F.menu.kind] : null, rows = panel.rows.filter(row => row.length);
  const signs = Math.max(LONGEST, ...rows.map(row => row.reduce((sum, [, text, , suffix]) => sum + text.length + 1 + (suffix ? suffix.length + 1 : 0), -1)));
  return {
    name: 'plane' + panel.id, cls: 'plane',
    key: JSON.stringify([panel, open, ui.more, ui.confirm]),
    head: el('div', {cls: 'label', style: `--signs:${signs}`},
      el('div', {cls: 'label-rows'},
        rows.map(row => el('div', {cls: 'label-row' + (/_indicator|op_top/.test(row[0][0]) ? ' top' : '')}, row.map(field => labelField(field, open))))),
      el('div', {cls: 'label-side'}, cross(), dots(more, ui.more))),
    body: [
      ui.more && planeTools(panel),
    ],
  };
}

// --- Listorna ---------------------------------------------------------------------------------

// Rutor som gör något eget när man trycker; resten av raden väljer flygplanet eller avgången.
const LIGHTER = {'#547b5f': '#7fae8e'};   // datorversionens mörkgröna går knappt att läsa på en telefon
const CELLS = {departure: ['CFL', 'AHDG', 'OP-TEXT'], sector: [], uncontrolled: [], sep: [], hold: ['CFL', 'RT']};

/** Alla listor bakom en knapp: flikar i stället för namnet. */
function listTabs(open) {
  const {counts, mode, holds, seps} = app.F;
  const tabs = [['sector', 'Sector', counts[0]], mode !== 'director' && ['departure', 'Dep', counts[1]],
    mode === 'approach' && ['uncontrolled', 'Uncontr', counts[2]], ...holds.map(fix => [fix, fix, '']),
    (seps > 0 || open === 'sep') && ['sep', 'SEP', seps]].filter(Boolean);
  return el('div', {cls: 'sheet-head tabs'}, el('div', {cls: 'tab-row'}, tabs.map(([kind, name, count]) =>
    key([name, count !== '' && el('small', {}, String(count))], () => app.openList(kind), 'word' + (kind === open ? ' on' : '')))), cross());
}

function listView(list) {
  const kind = list.kind in CELLS ? list.kind : 'hold';
  const used = list.columns.map(([name], i) => name === 'C' || CELLS[kind].includes(name) || list.rows.some(([, , cells]) => cells[i]?.[0]));
  const row = ([id, , cells]) => el('tr', {tap: () => {
    if (kind === 'departure') return openDeparture(id);
    if (id === null) return;
    app.ui.sheet = null;
    cmds(['show_list'], ['select', id]);
  }}, cells.map(([text, color], i) => {
    if (!used[i]) return null;
    const name = list.columns[i]?.[0], own = name === 'C' || CELLS[kind].includes(name);
    return el('td', {cls: name === 'C' ? 'box' : own ? 'tap' : '', style: `color:${LIGHTER[color] || color}`,
      tap: own ? event => { event.stopPropagation(); cmd('list_cell', id, name); } : null}, text || (own ? '–' : ''));
  }));
  const nothing = {sector: 'No aircraft in the list.', departure: 'No departures waiting.', uncontrolled: 'No aircraft in the list.',
    sep: 'No pairs. Use SEP to measure two aircraft.'}[kind] || 'The hold is empty.';
  return {
    name: 'list ' + list.kind, key: JSON.stringify([list, app.F.counts, app.F.holds, app.F.seps]), wide: true, cls: 'list', head: listTabs(list.kind),
    body: [list.rows.length ? el('div', {cls: 'scroll'}, el('table', {cls: 'table'},
      list.columns.length && kind !== 'sep' ? el('tr', {}, list.columns.map(([name], i) => used[i] && el('th', {}, name))) : null,
      list.rows.map(row))) : el('div', {cls: 'nothing'}, nothing)],
  };
}

// --- Tornet -----------------------------------------------------------------------------------

export function openDeparture(id) {
  const dep = app.F.tower?.deps.find(entry => entry.id === id);
  if (!dep) return;
  app.ui.dep = {id, etd: dep.asked || dep.etd, assr: dep.assr, error: ''};
  cmds(['menu_close'], ['select']);
}

function shift(etd, minutes) {
  const total = (Number(etd.slice(0, 2)) * 60 + Number(etd.slice(2)) + minutes + 1440) % 1440;
  return String(Math.floor(total / 60)).padStart(2, '0') + String(total % 60).padStart(2, '0');
}

function departureView(dep) {
  const own = app.ui.dep, message = app.F.tower.deps.find(entry => entry.id === dep.id);
  const step = minutes => () => { own.etd = shift(own.etd, minutes); own.error = ''; renderSheet(); };
  const squawk = el('input', {value: own.assr, inputMode: 'numeric', maxLength: 4, autocomplete: 'off',
    oninput: event => { own.assr = event.target.value; }});
  const confirm = () => {
    own.error = query('dep_confirm', dep.id, own.etd, own.assr, dep.cfl) || '';
    if (!own.error) app.ui.dep = null;
    cmd('menu_close');
  };
  const flight = [dep.type, `${dep.adep} – ${dep.dest}`, dep.sid, 'RFL ' + dep.rfl].filter(Boolean).join('   ');
  return {
    name: 'dep' + dep.id, key: JSON.stringify([dep, own.etd, own.error]),
    head: head(back(() => { app.ui.dep = null; app.changed(app.F); }), dep.cs, dep.done ? 'Coordinated' : 'D-Coord'),
    body: [
      el('div', {cls: 'facts'}, flight),
      message?.asked && el('div', {cls: 'quote'}, el('i', {}, 'Tower asks for ETD '), dep.asked),
      dep.prop && el('div', {cls: 'quote'}, el('i', {}, 'Tower proposes heading '), dep.prop),
      own.error && el('div', {cls: 'bad'}, own.error),
      el('div', {cls: 'rows scroll'},
        el('div', {cls: 'row'}, el('label', {}, 'ETD'), key('−', step(-1), 'step'), el('output', {}, own.etd), key('+', step(1), 'step')),
        el('div', {cls: 'row'}, el('label', {}, 'CFL'), key(dep.cfl, () => cmd('dep_cell', dep.id, 'CFL'))),
        el('div', {cls: 'row'}, el('label', {}, 'AHDG'), key(dep.hdg || '–', () => cmd('dep_cell', dep.id, 'AHDG'))),
        el('div', {cls: 'row'}, el('label', {}, 'ASSR'), squawk),
        el('div', {cls: 'row'}, el('label', {}, 'OP-TEXT'), key(dep.op || '–', () => cmd('dep_cell', dep.id, 'OP-TEXT')))),
      el('div', {cls: 'main'}, key('Ok', confirm, 'go act')),
    ],
  };
}

function towerView(tower) {
  const waiting = tower.deps.filter(dep => dep.waits), log = tower.log || [];
  let sender = null;
  return {
    name: 'tower', key: JSON.stringify([log, waiting]), end: true,
    head: head(null, null, 'Tower Coordination' + (waiting.length ? `  ● ${waiting.length} pending` : '')),
    body: [
      el('div', {cls: 'scroll chat', style: 'min-height:120px'}, log.length ? log.flatMap(line => {
        const first = line.who !== sender;
        sender = line.who;
        const mine = line.tw ? '' : 'mine';
        return [first && el('div', {cls: 'from ' + mine}, `${line.who} · ${line.time}`), el('p', {cls: mine}, line.text)];
      }) : el('div', {cls: 'nothing'}, 'No messages yet.')),
      el('div', {cls: 'scroll', style: 'flex:none;max-height:236px'}, waiting.map(dep => el('button', {cls: 'wait-row', tap: () => openDeparture(dep.id)},
        el('b', {}, dep.cs), el('span', {}, `ETD ${dep.asked || dep.etd}  ${dep.adep} – ${dep.dest}`), el('span', {cls: 'key', style: 'flex:none'}, 'D-Coord')))),
    ],
  };
}

// --- MET, PRL och inställningarna -------------------------------------------------------------

function metView() {
  const texts = query('met');
  return {name: 'met', key: 'met' + JSON.stringify(texts), 
    head: head(app.F.replay ? null : back(() => { app.ui.sheet = 'settings'; app.changed(app.F); }), null, 'MET Report'),
    body: [el('div', {cls: 'scroll'}, texts.length ? el('div', {cls: 'met'}, texts.map(lines => el('pre', {}, lines.join('\n'))))
      : el('div', {cls: 'nothing'}, 'No MET report.'))]};
}

// Samma tolv knappar i två rader som i datorns Control Panel. De ligger kvar så att man kan jämföra.
const PRL = [0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function prlView(F) {
  return {name: 'prl', key: 'prl' + F.prl, head: el('div', {cls: 'grid c6'},
    PRL.map(minutes => key(String(minutes), () => cmd('prl', minutes), minutes === F.prl ? 'now' : ''))), body: []};
}

const LABEL_SIZES = [10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24];

/** Allt om hur kartan ser ut, och banor och väder. Övningen (fart, repris, startsidan) sköts vid pausknappen. */
function settingsView(F) {
  const word = (text, tap, on) => key(text, tap, 'word' + (on ? ' on' : ''));
  const onOff = (text, on, tap) => word(`${text}: ${on ? 'on' : 'off'}`, tap, on);
  const line = (name, ...keys) => el('div', {cls: 'set'}, el('label', {}, name), keys);
  const setting = (name, value) => {
    app.settings[name] = value;
    store.set('settings', app.settings);
    app.changed(app.F);
  };
  const place = LABEL_SIZES.indexOf(app.settings.label);
  const size = change => key(change < 0 ? '−' : '+', () => setting('label', LABEL_SIZES[place + change]), 'step',
    {disabled: !LABEL_SIZES[place + change], ariaLabel: change < 0 ? 'Smaller labels' : 'Larger labels'});
  const set = (runways, switches) => {
    cmd('runways', runways, switches || F.mapSwitches || {});
    if (F.mode === 'acc') { app.map = query('radar_map'); redraw(); }
  };
  const layer = (name, text) => onOff(text, F.mapSwitches[name], () => set({}, {...F.mapSwitches, [name]: !F.mapSwitches[name]}));
  const airports = [['ESHH', ['09', '27']], ...(F.mode === 'approach' ? [['ESHL', ['03', '21']]] : [])];
  const [letter, trl, wind, qnh] = F.atis;
  return {
    name: 'settings', cls: 'settings', key: JSON.stringify([F.atis, F.vectors, F.runways, F.mode, F.mapSwitches, app.settings]), head: head(null, null,
      [el('b', {cls: 'clock'}, F.clock), el('b', {}, letter), wind.replace(/\s/g, ''), qnh, trl].map(part => el('span', {}, part))),
    body: [el('div', {cls: 'scroll'},
      line('Map', onOff('Vector', F.vectors, () => cmd('vectors', !app.F.vectors)),
        word('Whole sector', () => { app.ui.sheet = null; app.changed(app.F); home(); })),
      F.mapSwitches && line('', layer('names', 'Point names'), layer('airways', 'Airways')),
      line('Labels', el('div', {cls: 'size'}, size(-1), el('output', {}, String(app.settings.label)), size(1)),
        onOff('Big label', app.settings.big, () => setting('big', !app.settings.big))),
      airports.map(([name, choices]) => line(name, choices.map(runway =>
        key(runway, () => set({[name]: runway}), F.runways[name] === runway ? 'now' : '')))),
      line('Weather', word('MET Report', () => { app.ui.sheet = 'met'; app.changed(app.F); })))],
  };
}

// --- Debriefilatorn ---------------------------------------------------------------------------

function replayView(replay) {
  const act = (...args) => () => cmd('replay', ...args);
  const slider = el('input', {type: 'range', min: 0, max: replay.last, value: replay.at, ariaLabel: 'Time',
    style: `--at:${replay.last ? 100 * replay.at / replay.last : 100}%`,
    oninput: event => {
      event.target.style.setProperty('--at', `${100 * event.target.value / Math.max(1, replay.last)}%`);
      cmd('replay', 'seek', Number(event.target.value));
    }});
  return {
    name: 'replay', key: JSON.stringify(replay), head: head(null, null, 'Debriefilator', cross(() => cmd('replay', 'close'))),
    update: node => {
      // Reglaget får inte bytas ut medan man drar i det.
      const old = node.querySelector('input');
      if (document.activeElement !== old || !pressing) { old.value = replay.at; old.style.setProperty('--at', `${replay.last ? 100 * replay.at / replay.last : 100}%`); }
      node.querySelector('.time').replaceChildren(...times());
      node.querySelector('.play').textContent = replay.playing ? '❚❚' : '▶';
      node.querySelector('.speed').textContent = `${replay.speed}×`;
      node.querySelector('.trails').classList.toggle('on', replay.trails);
    },
    body: [
      el('div', {cls: 'replay'}, el('div', {cls: 'time'}, times()), slider),
      el('div', {cls: 'grid c5'}, key('−10', act('step', -10)), key('−1', act('step', -1)),
        key(replay.playing ? '❚❚' : '▶', act('play'), 'play'), key('+1', act('step', 1)), key('+10', act('step', 10))),
      el('div', {cls: 'bar'}, key(`${replay.speed}×`, act('speed'), 'speed'), key('History dots', act('trails'), 'word trails' + (replay.trails ? ' on' : '')),
        key('MET', () => { app.ui.sheet = 'met'; app.changed(app.F); }, 'word')),
    ],
  };
  function times() { return [el('b', {}, replay.time), el('span', {}, replay.caption)]; }
}

// --- Vilken vy som visas ----------------------------------------------------------------------

const TOOLS = {prl: prlView, settings: settingsView, met: metView};

function current() {
  const {F, ui} = app;
  if (ui.editFleg || F.tool) return null;            // Hela skärmen till radarn medan man ritar
  if (ui.dep) {
    const dep = F.tower?.deps.find(entry => entry.id === ui.dep.id);
    if (dep) return departureView(dep);
    ui.dep = null;
  }
  if (ui.sheet && ui.sheet !== 'tower') return TOOLS[ui.sheet](F);
  if (F.replay) return replayView(F.replay);
  if (F.panel && app.settings.big) return planeView(F.panel);
  if (F.panel && ui.more) {
    return {name: 'planetools' + F.panel.id, key: JSON.stringify([F.panel, ui.confirm]), head: planeTools(F.panel), body: []};
  }
  if (ui.sheet === 'tower' && F.tower) return towerView(F.tower);
  if (F.list) return listView(F.list);
  return null;
}

export function renderSheet() {
  if (!app.F) return;
  const view = current();
  if (!view) {
    shown = {key: '', name: ''};
    host.replaceChildren();
    host.className = '';
    return;
  }
  if (view.key === shown.key && view.name === shown.name) { stale = false; return; }
  const same = view.name === shown.name;
  if (same && view.update) { view.update(host); shown = view; return; }
  if (same && pressing) { stale = true; return; }
  if (same && host.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  stale = false;
  const places = same ? [...host.querySelectorAll('.scroll')].map(node => [node.scrollTop, node.scrollLeft]) : [];
  host.className = [view.wide && 'wide', view.cls].filter(Boolean).join(' ');
  host.replaceChildren(view.head, ...view.body.flat().filter(Boolean));
  const areas = [...host.querySelectorAll('.scroll')];
  places.forEach(([top, left], i) => { if (areas[i]) { areas[i].scrollTop = top; areas[i].scrollLeft = left; } });
  if (!same && view.centre) {
    const now = host.querySelector('.now'), area = now?.closest('.scroll');
    if (area) area.scrollTop = now.offsetTop - area.offsetTop - (area.clientHeight - now.offsetHeight) / 2;
  }
  if (view.end && !same && areas[0]) areas[0].scrollTop = areas[0].scrollHeight;
  shown = view;
}
