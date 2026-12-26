// Sparar övningen hela tiden, så att den finns kvar om appen stängs: hela läget efter varje
// radarvarv och kommando (localStorage, som är klart direkt, och en kopia i IndexedDB) och
// Debriefilatorns bilder en i taget (IndexedDB).

import {app, query, store} from './core.js';

const EVERY = 2000;   // Millisekunder mellan två sparningar, som tätast
let base = null, timer = 0, last = 0;

const NAME = 'horn';

function database(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('frames'); request.result.createObjectStore('state'); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Det som sparades under appens förra namn följer med. */
async function moved(fresh) {
  for (const {name} of await indexedDB.databases?.() ?? []) {
    if (name === NAME) continue;
    const old = await database(name), stores = ['frames', 'state'];
    const ours = stores.every(store => old.objectStoreNames.contains(store));
    if (ours) {
      const from = old.transaction(stores);
      const all = await Promise.all(stores.flatMap(store => [done(from.objectStore(store).getAllKeys()), done(from.objectStore(store).getAll())]));
      await new Promise((resolve, reject) => {
        const to = fresh.transaction(stores, 'readwrite');
        to.oncomplete = resolve;
        to.onerror = to.onabort = () => reject(to.error);
        stores.forEach((store, i) => all[2 * i].forEach((key, j) => to.objectStore(store).put(all[2 * i + 1][j], key)));
      });
    }
    old.close();
    if (ours) indexedDB.deleteDatabase(name);
  }
  return fresh;
}

function open() {
  base ??= database(NAME).then(fresh => moved(fresh).catch(() => fresh));
  return base;
}

async function work(name, mode, action) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const change = database.transaction(name, mode);
    const request = action(change.objectStore(name));
    change.oncomplete = () => resolve(request?.result);
    change.onerror = change.onabort = () => reject(change.error);
  });
}

export function saveNow() {
  clearTimeout(timer);
  timer = 0;
  if (!app.F || app.F.replay) return;
  last = Date.now();
  const text = query('save');
  if (!text) return;
  const entry = {text, at: last, clock: app.F.clock, count: app.F.aircraft.length, choice: app.choice};
  if (!store.set('save', entry)) store.drop('save');  // Får inte plats: kopian nedan gäller
  const frames = query('new_frames');
  work('state', 'readwrite', state => state.put(entry, 'save')).catch(() => {});
  if (frames.length) {
    work('frames', 'readwrite', place => { for (const [index, frame] of frames) place.put(frame, index); }).catch(() => {});
  }
}

export function saveSoon() {
  if (!timer) timer = setTimeout(saveNow, Math.max(30, last + EVERY - Date.now()));
}

export async function saved() {
  const near = store.get('save');
  const copy = await work('state', 'readonly', state => state.get('save')).catch(() => null);
  return !near ? copy ?? null : copy && copy.at > near.at ? copy : near;
}

export const savedFrames = () => work('frames', 'readonly', place => place.getAll()).catch(() => []);

export async function forget() {
  clearTimeout(timer);
  timer = 0;
  store.drop('save');
  await work('state', 'readwrite', state => state.delete('save')).catch(() => {});
  await work('frames', 'readwrite', place => place.clear()).catch(() => {});
}
