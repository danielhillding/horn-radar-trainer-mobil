// Radarbilden: kartan, flygplanen med sina labels och fingrarna på den.
// Bilden flyttas bara av fingrarna (och av Whole sector), aldrig av sig själv.
// Världen är simmens scen (10 enheter per NM, y nedåt). Labels har fasta mått på skärmen.

import {app, cmd, cmds, query} from './core.js';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d', {alpha: false});
const camera = {x: 0, y: 0, k: 0.3};
const TAP = 9;          // Så långt får fingret röra sig (px) och ändå räknas som ett tryck
const HOLD = 420;       // Så länge (ms) håller man för ett högerklick
const REACH = 30;       // Så nära (px) måste man trycka för att träffa ett flygplan
let width = 0, height = 0, dpr = 1, dirty = false, trail = null, course = null;
let fitted = false;     // Visar hela sektorn; blir falskt när man själv drar eller zoomar

// --- Texten: datorversionens pixelfont ---
const FONTS = {11: [6, 9], 12: [7, 10], 13: [8, 11], 15: [9, 13]};  // Teckenbredd och höjd över baslinjen

export function font(size) {
  const drawn = FONTS[size] ? size : 15;
  return {family: 'HP' + drawn, size, advance: FONTS[drawn][0] * size / drawn, ascent: FONTS[drawn][1] * size / drawn};
}

const labelScale = () => app.settings.label / app.map.textSize;

function setFont(face, scale, bold) {
  ctx.font = `${bold ? 'bold ' : ''}${face.size * scale}px ${face.family}`;
}

// --- Kameran ---
export const toScreen = (x, y) => [(x - camera.x) * camera.k + width / 2, (y - camera.y) * camera.k + height / 2];
const toWorld = (x, y) => [(x - width / 2) / camera.k + camera.x, (y - height / 2) / camera.k + camera.y];

export function redraw() {
  if (!dirty) { dirty = true; requestAnimationFrame(draw); }
}

/** Kartan ritas alltid i ytans verkliga mått. iPhone säger till om en vridning innan de nya måtten gäller. */
export function resize() {
  if (!canvas.clientWidth) return;
  dpr = Math.min(3, window.devicePixelRatio || 1);
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  if (fitted) home();
  draw();   // Genast: ytan är tom när måtten har ändrats
}

/** Ytan mellan statusraden och nederraden: [vänster, topp, höger, botten]. */
function free() {
  const dock = document.getElementById('dock').getBoundingClientRect();
  return [0, parseFloat(getComputedStyle(document.getElementById('top')).paddingTop) || 0, width, dock.height ? dock.top : height];
}

/** Visar hela sektorn (eller TMA:t). */
export function home() {
  const points = app.map.shapes.filter(shape => shape.fill).flatMap(shape => shape.polygon);
  const xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2);
  const pad = app.map.acc ? 60 : 40;
  const box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  const [left, top, right, bottom] = free();
  camera.k = Math.min((right - left) / (box[2] - box[0]), (bottom - top) / (box[3] - box[1]));
  camera.x = (box[0] + box[2]) / 2 - ((left + right) / 2 - width / 2) / camera.k;
  camera.y = (box[1] + box[3]) / 2 - ((top + bottom) / 2 - height / 2) / camera.k;
  fitted = true;
  redraw();
}

// --- Ritningen ---
function stroke(color, line, dash) {
  ctx.strokeStyle = color;
  ctx.lineWidth = line;
  ctx.setLineDash(dash || []);
}

function drawMap() {
  const {x, y, k} = camera, ox = width / 2 - x * k, oy = height / 2 - y * k;
  for (const shape of app.map.shapes) {
    ctx.beginPath();
    if (shape.lines) {
      const line = shape.lines;
      for (let i = 0; i < line.length; i += 4) {
        ctx.moveTo(line[i] * k + ox, line[i + 1] * k + oy);
        ctx.lineTo(line[i + 2] * k + ox, line[i + 3] * k + oy);
      }
    } else if (shape.polygon) {
      const points = shape.polygon;
      for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i] * k + ox, points[i + 1] * k + oy);
      ctx.closePath();
    } else {
      ctx.arc(shape.circle[0] * k + ox, shape.circle[1] * k + oy, shape.circle[2] * k, 0, 7);
    }
    if (shape.fill) { ctx.fillStyle = shape.fill; ctx.fill(); }
    if (shape.stroke) { stroke(...shape.stroke); ctx.stroke(); }
  }
  ctx.setLineDash([]);
  const face = font(app.map.textSize), scale = labelScale();
  setFont(face, scale);
  for (const [px, py, color, filled, name] of app.map.points) {
    const sx = px * k + ox, sy = py * k + oy;
    if (sx < -60 || sy < -20 || sx > width + 20 || sy > height + 20) continue;
    triangle(sx, sy, color, filled);
    if (name) { ctx.fillStyle = color; ctx.fillText(name, sx + 8, sy + 6.5); }
  }
}

function triangle(x, y, color, filled) {
  ctx.beginPath();
  ctx.moveTo(x, y - 3.25);
  ctx.lineTo(x + 3.25, y + 3.25);
  ctx.lineTo(x - 3.25, y + 3.25);
  ctx.closePath();
  if (filled) { ctx.fillStyle = color; ctx.fill(); }
  stroke(color, 1);
  ctx.stroke();
}

/** En kvadrat på skärmens egna pixlar, som datorversionens history dots. */
function square(x, y, size, color) {
  const half = size / 2;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round((x - half) * dpr) / dpr, Math.round((y - half) * dpr) / dpr, size, size);
}

function drawTrail() {
  const count = app.F.replay?.trail || 0;
  if (!count) { trail = null; return; }
  if (!trail || trail.length < count * 2) trail = query('trail_points');
  for (let i = 0; i < count * 2; i += 2) square(...toScreen(trail[i], trail[i + 1]), 2, '#7d878d');
}

function drawShapes(face, scale) {
  for (const shape of app.F.shapes) {
    const kind = shape[0];
    if (kind === 'd') square(...toScreen(shape[1], shape[2]), 3, shape[3]);
    else if (kind === 'l') {
      stroke(shape[1], shape[2]);
      ctx.beginPath();
      ctx.moveTo(...toScreen(shape[3], shape[4]));
      ctx.lineTo(...toScreen(shape[5], shape[6]));
      ctx.stroke();
    } else if (kind === 'm') {
      const [x, y] = toScreen(shape[3], shape[4]);
      stroke(shape[1], shape[2]);
      ctx.beginPath();
      ctx.moveTo(x + shape[5], y + shape[6]);
      ctx.lineTo(x + shape[7], y + shape[8]);
      ctx.stroke();
    } else if (kind === 'p') {
      stroke(shape[1], shape[2]);
      ctx.beginPath();
      for (const part of shape[3]) part.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](...toScreen(x, y)));
      ctx.stroke();
    } else if (kind === 'o') {
      stroke(shape[1], 1);
      ctx.beginPath();
      ctx.arc(...toScreen(shape[2], shape[3]), shape[4], 0, 7);
      ctx.stroke();
    } else if (kind === 't') triangle(...toScreen(shape[2], shape[3]), shape[1], shape[4]);
    else if (kind === 'x') {
      const [x, y] = toScreen(shape[1], shape[2]);
      setFont(face, scale, shape[7]);
      ctx.fillStyle = shape[6];
      ctx.fillText(shape[5], x + shape[3] * scale, y + (shape[4] + face.ascent) * scale);
    }
  }
}

function vfrSymbol(x, y, color) {
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [points, line] of app.map.vfr) {
    stroke(color, line);
    ctx.beginPath();
    for (const [step, px, py] of points) ctx[step === 'M' ? 'moveTo' : 'lineTo'](x + px, y + py);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

/** Climb- och descendpilen finns inte i pixelfonten: ritas lika stor som en bokstav. */
function arrow(x, y, face, up, color) {
  const mid = x + face.advance / 2, tall = face.ascent - 1, top = y + 1, bottom = top + tall;
  stroke(color, 1);
  ctx.beginPath();
  ctx.moveTo(mid, top);
  ctx.lineTo(mid, bottom);
  const tip = up ? top : bottom, wing = up ? 3 : -3;
  ctx.moveTo(mid - 3, tip + wing);
  ctx.lineTo(mid, tip);
  ctx.lineTo(mid + 3, tip + wing);
  ctx.stroke();
}

export const MENU_FIELDS = {cfl: 'cfl', hdg: 'heading', rfl: 'rfl', xfl: 'xfl', asp: 'speed', arc: 'sel_arc', wp: 'next_wp',
  hold: 'next_wp', route: 'next_wp', cs: 'callsign', man: 'callsign', op: 'op_text'};

function drawAircraft(plane, face, scale) {
  const [x, y] = toScreen(plane.x, plane.y);
  if (x < -250 || y < -150 || x > width + 250 || y > height + 150) return;
  if (plane.v) vfrSymbol(x, y, plane.c);
  else square(x, y, 6 * Math.max(1, scale), plane.c);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  stroke(plane.lc, Math.max(0.7, 1 / dpr) / scale);
  ctx.beginPath();
  ctx.moveTo(plane.l[0], plane.l[1]);
  ctx.lineTo(plane.l[2], plane.l[3]);
  ctx.stroke();
  ctx.translate(plane.lx, plane.ly);
  if (plane.bg) { ctx.fillStyle = plane.bg; ctx.fillRect(...plane.r); }
  if (plane.o) { stroke(plane.o, 1 / scale); ctx.strokeRect(...plane.r); }
  const open = app.F.panel?.id === plane.id && app.F.menu ? MENU_FIELDS[app.F.menu.kind] : null;
  for (const [name, fx, fy, text, color, suffix, sx] of plane.f) {
    if (name === open) {   // Rutan bakom fältet vars meny är öppen
      ctx.fillStyle = '#373e41';
      ctx.fillRect(fx - 2, fy - 1, text.length * face.advance + 4, face.size + 5);
    }
    if (name === 'v_trend') { arrow(fx, fy, face, text === '↑', color || '#aaa5a5'); continue; }
    ctx.fillStyle = color || '#aaa5a5';
    setFont(face, 1);
    ctx.fillText(text, fx, fy + face.ascent);
    if (suffix) ctx.fillText(suffix, sx, fy + face.ascent);
  }
  if (plane.arrow) {
    ctx.beginPath();
    for (const point of plane.arrow) ctx.lineTo(...point);
    ctx.closePath();
    ctx.fillStyle = plane.ac || '#aaa5a5';
    ctx.fill();
  }
  ctx.restore();
}

function draw() {
  dirty = false;
  if (!app.map || !app.F || !width) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = app.map.background;
  ctx.fillRect(0, 0, width, height);
  drawMap();
  drawTrail();
  const face = font(app.map.textSize), scale = labelScale(), chosen = app.F.panel?.id;
  drawShapes(face, scale);
  for (const plane of app.F.aircraft) if (plane.id !== chosen) drawAircraft(plane, face, scale);
  for (const plane of app.F.aircraft) if (plane.id === chosen) drawAircraft(plane, face, scale);
  drawCourse();
  drawMeasure();
}

/** Kursen man drar ut från det valda flygplanet. */
function drawCourse() {
  if (!course) return;
  const {x, y, tx, ty, heading} = course;
  stroke('#8ed66b', 2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  if (heading) above('H' + heading, tx, ty, '#8ed66b');
}

/** Medan man drar en QDM: måttet ovanför fingret, som annars täcker texten vid änden. */
function drawMeasure() {
  if (gesture?.kind !== 'tool' || app.F.tool !== 'qdm2' || !gesture.at) return;
  const text = app.F.shapes.findLast(shape => shape[0] === 'x' && shape[8]?.[0] === 'q');
  if (text) above(text[5], ...gesture.at, text[6]);
}

function above(text, x, y, color) {
  const wide = text.length * 12 + 16, left = Math.max(6, Math.min(width - wide - 6, x - wide / 2)), top = Math.max(60, y - 78);
  ctx.fillStyle = '#1f2528';
  ctx.fillRect(left, top, wide, 32);
  ctx.font = 'bold 20px HP15';
  ctx.fillStyle = color;
  ctx.fillText(text, left + 8, top + 23);
}

// --- Vad finns under fingret ---
const outside = (x, y, [left, top, w, h]) =>
  Math.hypot(Math.max(left - x, 0, x - left - w), Math.max(top - y, 0, y - top - h));

function labelBox(plane) {
  const [x, y] = toScreen(plane.x, plane.y), scale = labelScale(), box = plane.r;
  return [x + (plane.lx + box[0]) * scale, y + (plane.ly + box[1]) * scale, box[2] * scale, box[3] * scale];
}

const onLabel = (x, y) => app.F.aircraft.some(plane => !outside(x, y, labelBox(plane)));

/** Labeln under fingret: den som har mitten närmast, och hellre den än flygplanet bredvid. */
function labelAt(x, y) {
  let best = null, nearest = Infinity;
  for (const plane of app.F.aircraft) {
    const box = labelBox(plane);
    if (outside(x, y, box) > 5) continue;
    const distance = Math.hypot(box[0] + box[2] / 2 - x, box[1] + box[3] / 2 - y) - (plane.id === app.F.panel?.id ? 1000 : 0);
    if (distance < nearest) { nearest = distance; best = plane; }
  }
  return best;
}

function planeAt(x, y, reach = REACH) {
  let best = null, nearest = reach;
  for (const plane of app.F.aircraft) {
    const [px, py] = toScreen(plane.x, plane.y), box = labelBox(plane);
    const label = outside(x, y, box) * 1.6 + (outside(x, y, box) ? 6 : 3);
    const chosen = plane.id === app.F.panel?.id ? -3 : 0;
    const distance = Math.min(Math.hypot(px - x, py - y), label) + chosen;
    if (distance < nearest) { nearest = distance; best = plane; }
  }
  return best;
}

const FIELDS = new Set(['callsign', 'sector', 'cfl', 'xfl', 'rfl', 'heading', 'speed', 'sel_arc', 'next_wp',
  'c_indicator', 'op_text', 'op_top', 'gs']);

function fieldAt(plane, x, y) {
  const scale = labelScale(), face = font(app.map.textSize), [px, py] = toScreen(plane.x, plane.y);
  const lx = (x - px) / scale - plane.lx, ly = (y - py) / scale - plane.ly;
  if (outside(lx, ly, plane.r) > 8) return null;
  let best = null, nearest = 14;
  for (const [name, fx, fy, text] of plane.f) {
    const distance = outside(lx, ly, [fx, fy, text.length * face.advance, face.size]);
    if (distance < nearest) { nearest = distance; best = name; }
  }
  return FIELDS.has(best) ? best : null;
}

/** QDM-änden under fingret: {id, end, distance}. */
function endAt(x, y) {
  let best = null, nearest = 26;
  for (const shape of app.F.shapes) {
    if (shape[0] !== 'l' || shape[7]?.[0] !== 'q') continue;
    for (const end of [2, 1]) {
      const [ex, ey] = toScreen(shape[end * 2 + 1], shape[end * 2 + 2]), distance = Math.hypot(ex - x, ey - y);
      if (distance < nearest) { nearest = distance; best = {id: Number(shape[7].slice(1)), end, distance}; }
    }
  }
  return best;
}

/** QDM:en eller SEP-paret under fingret, på linjen eller texten: {kind, id}. */
function lineAt(x, y) {
  let best = null, nearest = 16;
  const face = font(app.map.textSize), scale = labelScale();
  for (const shape of app.F.shapes) {
    const text = shape[0] === 'x', name = text ? shape[8] : shape[0] === 'l' ? shape[7] : null;
    if (!name) continue;
    let distance;
    if (text) {
      const [px, py] = toScreen(shape[1], shape[2]);
      distance = outside(x, y, [px + shape[3] * scale, py + shape[4] * scale, shape[5].length * face.advance * scale, face.size * scale]);
    } else {
      const [ax, ay] = toScreen(shape[3], shape[4]), [bx, by] = toScreen(shape[5], shape[6]);
      const long = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long));
      distance = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y);
    }
    if (distance < nearest) { nearest = distance; best = {kind: name[0], id: Number(name.slice(1))}; }
  }
  return best;
}

// --- Fingrarna ---
const fingers = new Map();
let gesture = null, pinch = null, waiting = null, hold = 0;

/** Skickar bara det senaste läget per bild, hur fort fingret än rör sig. */
function follow(name, ...args) {
  const first = !waiting;
  waiting = [name, ...args];
  if (first) {
    requestAnimationFrame(() => {
      const next = waiting;
      waiting = null;
      if (next?.[0] === 'drag_label') moveLabel(...next.slice(1));
      else if (next) cmd(...next);
    });
  }
}

/** Labeln följer fingret; simmen räknar ut strecket, precis som i datorn. */
function moveLabel(...to) {
  const plane = query('drag_label', ...to), planes = app.F.aircraft;
  const index = planes.findIndex(entry => entry.id === plane?.id);
  if (index >= 0) planes[index] = plane;
  redraw();
}

function toolPoint(x, y) {
  const plane = planeAt(x, y, 24);
  return plane ? [plane.x, plane.y, plane.id] : [...toWorld(x, y), null];
}

/** Kursen från flygplanet till fingret, i hela 5 grader. */
function courseTo(x, y, tx, ty) {
  if (Math.hypot(tx - x, ty - y) < 34) return '';
  const angle = (Math.atan2(tx - x, y - ty) * 180 / Math.PI + 360) % 360;
  return String((Math.round(angle / 5) * 5 + 359) % 360 + 1).padStart(3, '0');
}

// Appar som visar sidan i en ruta får inte ta över draget.
canvas.addEventListener('touchstart', event => event.preventDefault(), {passive: false});

canvas.addEventListener('pointerdown', event => {
  if (!app.F) return;
  event.preventDefault();
  document.activeElement?.blur?.();
  canvas.setPointerCapture(event.pointerId);
  const x = event.clientX, y = event.clientY;
  fingers.set(event.pointerId, [x, y]);
  clearTimeout(hold);
  if (fingers.size === 2) {
    if (gesture?.kind === 'fleg') cmd('fleg_end');
    course = null;
    gesture = {kind: 'none'};
    const [a, b] = [...fingers.values()];
    pinch = {gap: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2};
    return;
  }
  if (fingers.size > 1) return;
  gesture = {kind: 'press', x, y};
  if (app.ui.editFleg) {
    const [wx, wy] = toWorld(x, y);
    cmd('fleg_press', wx, wy, 18 / camera.k, app.ui.editFleg === 'remove');
    gesture = app.F.flegDrag ? {kind: 'fleg'} : {kind: 'press', x, y};
    return;
  }
  // Håll kvar på callsign eller nästa punkt i den valda labeln: extended eller FLEG, som mittenknappen i datorn.
  const plane = app.F.tool || app.F.replay ? null : planeAt(x, y);
  const middle = plane && plane.id === app.F.panel?.id ? {callsign: 'extended', next_wp: 'fleg'}[fieldAt(plane, x, y)] : null;
  if (middle) {
    hold = setTimeout(() => {
      if (gesture?.kind !== 'press') return;
      gesture = {kind: 'none'};
      cmds(['menu_close'], [middle]);
    }, HOLD);
    return;
  }
  // Håll kvar på en QDM eller SEP: den försvinner, som med högerklick i datorn.
  const line = app.F.tool || app.F.replay || onLabel(x, y) ? null : lineAt(x, y);
  if (line) {
    hold = setTimeout(() => {
      if (gesture?.kind !== 'press') return;
      gesture = {kind: 'none'};
      cmd(line.kind === 'q' ? 'qdm_remove' : 'sep_remove', line.id);
    }, HOLD);
  }
});

canvas.addEventListener('pointermove', event => {
  const before = fingers.get(event.pointerId);
  if (!before || !gesture) return;
  const x = event.clientX, y = event.clientY;
  fingers.set(event.pointerId, [x, y]);
  if (pinch && fingers.size >= 2) {
    const [a, b] = [...fingers.values()];
    const gap = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    zoomAt(mx, my, gap / Math.max(1, pinch.gap));
    camera.x -= (mx - pinch.x) / camera.k;
    camera.y -= (my - pinch.y) / camera.k;
    pinch = {gap, x: mx, y: my};
    return redraw();
  }
  if (gesture.kind === 'press' && Math.hypot(x - gesture.x, y - gesture.y) > TAP) {
    clearTimeout(hold);
    const sx = gesture.x, sy = gesture.y, label = labelAt(sx, sy);
    const plane = app.F.aircraft.find(entry => entry.id === app.F.panel?.id);
    const own = plane && app.F.panel.live && app.F.panel.status === 'assumed' ? toScreen(plane.x, plane.y) : null;
    const end = endAt(sx, sy), hit = label && !outside(sx, sy, labelBox(label)), ownGap = own ? Math.hypot(own[0] - sx, own[1] - sy) : Infinity;
    if (app.F.tool) {
      // Dra från ett flygplan till ett annat gör samma sak som två tryck.
      if (app.F.tool.endsWith('1')) cmd('tool_tap', ...toolPoint(gesture.x, gesture.y));
      gesture = {kind: 'tool'};
    } else if (app.ui.editFleg) gesture = {kind: 'pan'};
    else if (end && end.distance < ownGap - 4 && (!hit || end.distance < 12)) {
      // Som i datorn: ta i en ände av en QDM och flytta den.
      cmds(['menu_close'], ['qdm_grab', end.id, end.end]);
      gesture = {kind: 'tool'};
    } else if (ownGap < 22) gesture = {kind: 'course'};
    else if (label) gesture = {kind: 'label', id: label.id, x: sx, y: sy, lx: label.lx, ly: label.ly};
    else gesture = {kind: 'pan'};
  }
  if (gesture.kind === 'pan') {
    fitted = false;
    camera.x -= (x - before[0]) / camera.k;
    camera.y -= (y - before[1]) / camera.k;
    redraw();
  } else if (gesture.kind === 'label') {
    const scale = labelScale();
    gesture.to = [gesture.lx + (x - gesture.x) / scale, gesture.ly + (y - gesture.y) / scale];
    follow('drag_label', gesture.id, ...gesture.to);
  } else if (gesture.kind === 'course') {
    const plane = app.F.aircraft.find(entry => entry.id === app.F.panel?.id);
    if (!plane) return;
    const [px, py] = toScreen(plane.x, plane.y);
    course = {x: px, y: py, tx: x, ty: y, heading: courseTo(px, py, x, y)};
    redraw();
  } else if (gesture.kind === 'tool' && app.F.tool === 'qdm2') {
    gesture.at = [x, y];
    follow('tool_move', ...toolPoint(x, y).slice(0, 2));
  }
  else if (gesture.kind === 'fleg') follow('fleg_move', ...toWorld(x, y));
});

function lift(event) {
  if (!fingers.delete(event.pointerId)) return;
  clearTimeout(hold);
  if (fingers.size) { pinch = null; gesture = {kind: 'none'}; return; }
  const done = gesture, x = event.clientX, y = event.clientY, heading = course?.heading;
  gesture = pinch = course = null;
  if (done?.kind === 'label') {
    waiting = null;
    return cmd('move_label', done.id, ...done.to);
  }
  redraw();
  if (waiting) { const last = waiting; waiting = null; cmd(...last); }
  if (!done || event.type === 'pointercancel') {
    if (done?.kind === 'fleg') cmd('fleg_end');
    return;
  }
  if (done.kind === 'press') tap(x, y);
  else if (done.kind === 'fleg') cmd('fleg_end');
  else if (done.kind === 'course' && heading) cmds(['menu_close'], ['field', 'heading'], ['menu_type', heading]);
  else if (done.kind === 'tool' && app.F.tool?.endsWith('2')) cmd('tool_tap', ...toolPoint(x, y));
}
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);

function tap(x, y) {
  const {F, ui} = app;
  if (ui.editFleg) return;
  if (F.tool) return cmd('tool_tap', ...toolPoint(x, y));
  ui.more = false;
  const plane = planeAt(x, y), chosen = F.panel?.id, line = lineAt(x, y);
  // Ett kort tryck på en QDM flyttar texten till nästa sida om änden (mittenknappen i datorn).
  if (line && (!plane || !planeAt(x, y, 14))) return line.kind === 'q' ? cmd('qdm_turn', line.id) : undefined;
  if (!plane) {
    ui.sheet = ui.dep = null;
    return cmds(['menu_close'], ['show_list'], ['show_chat', false], ['select']);
  }
  ui.sheet = ui.dep = null;
  if (plane.id !== chosen) {
    return cmds(['menu_close'], ['show_list'], ['show_chat', false], ['select', plane.id]);
  }
  const name = F.replay ? null : fieldAt(plane, x, y);
  if (name) cmds(['menu_close'], ['field', name]);
  else if (F.menu) cmd('menu_close');
}

function zoomAt(x, y, factor) {
  fitted = false;
  const [wx, wy] = toWorld(x, y);
  camera.k = Math.max(0.03, Math.min(12, camera.k * factor));
  camera.x = wx - (x - width / 2) / camera.k;
  camera.y = wy - (y - height / 2) / camera.k;
}

canvas.addEventListener('wheel', event => {
  event.preventDefault();
  zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0015));
  redraw();
}, {passive: false});
// Safaris egen zoomning av hela sidan.
for (const name of ['gesturestart', 'dblclick']) document.addEventListener(name, event => event.preventDefault());
