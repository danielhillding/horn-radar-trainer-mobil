// Det gemensamma: simmens senaste radarbild (app.F), kommandon till simmen och små hjälpare.

export const app = {
  F: null,          // Senaste bilden från simmen (mobil.frame)
  map: null,        // Kartan (mobil.radar_map)
  choice: null,     // Startsidans val för övningen som körs
  settings: null,   // Etiketternas storlek
  ui: {},           // Det som bara sidan vet: öppen panel, QDM-linje man tryckt på ...
  module: null,     // mobil i Python
  changed: () => {},
};

export function query(name, ...args) {
  return JSON.parse(app.module.run(name, JSON.stringify(args)));
}

export function cmd(name, ...args) {
  app.changed(query(name, ...args), true);
}

/** Flera kommandon i rad; bara den sista bilden visas. */
export function cmds(...list) {
  let frame = null;
  for (const [name, ...args] of list) frame = query(name, ...args);
  app.changed(frame, true);
}

export const $ = selector => document.querySelector(selector);

export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'cls') node.className = value;
    else if (key === 'tap') node.addEventListener('click', value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'style') node.style.cssText = value;
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...kids.flat(Infinity).filter(kid => kid !== null && kid !== undefined && kid !== false));
  return node;
}

/** En knapp som i datorversionen. */
export const key = (kids, tap, cls = '', props = {}) =>
  el('button', {cls: 'key ' + cls, tap, type: 'button', ...props}, kids);

// Det som sparades under appens förra namn följer med.
const OWN = 'horn.';
for (const name of Object.keys(localStorage)) {
  const [, old, rest] = name.match(/^([a-z]+\.)(save|settings|choice|password|resuming)$/) || [];
  if (!old || old === OWN) continue;
  const value = localStorage.getItem(name);
  localStorage.removeItem(name);   // Först: två stora övningar får inte plats samtidigt
  if (localStorage.getItem(OWN + rest) === null) localStorage.setItem(OWN + rest, value);
}

export const store = {
  get(name, fallback = null) {
    try { return JSON.parse(localStorage.getItem(OWN + name)) ?? fallback; } catch { return fallback; }
  },
  set(name, value) {
    try { localStorage.setItem(OWN + name, JSON.stringify(value)); return true; } catch { return false; }
  },
  drop(name) { try { localStorage.removeItem(OWN + name); } catch { /* inget att ta bort */ } },
};
