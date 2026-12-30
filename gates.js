// Folder containing gates.js; only readable while this script is first running.
const GATES_DIR = document.currentScript.src;

const Gates = {};

function defineGate(name, def) {
  Gates[name] = def;
}

function createGate(name, variant = false) {
  const def = Gates[name];
  if (!def) {
    throw new Error(
      `Gate "${name}" has not loaded. Check that the matching JavaScript file is published beside index.html and that its filename uses the correct capitalisation.`
    );
  }
  const isKeyButton = def.partKind === "key-button";
  return {
    id: crypto.randomUUID(),
    kind: "gate",
    name: variant && def.variantName ? def.variantName : name,
    def,
    state: isKeyButton
      ? { pressed: false, toggled: false, hold: !!variant }
      : {},
    values: {},
    // KEY BUTTON variants represent different input behaviour, not output inversion.
    invert: isKeyButton ? false : (variant ? !def.invert : !!def.invert),
    key: isKeyButton ? "f" : undefined,
    x: 0,
    y: 0
  };
}

function runGate(gate, inputs) {
  const out = Object.fromEntries(
    Object.entries(gate.def.logic(inputs, gate.state)).map(([pin, v]) => [
      pin,
      !!v !== gate.invert
    ])
  );
  gate.values = { ...inputs, ...out };
  return out;
}

function drawGate(ctx, gate, x, y, size) {
  const { def, values } = gate;
  const s = size / 16;
  const active = Object.keys(def.outputs).some(pin => !!values[pin]);

  if (def.draw) {
    const fit = size < SIZE ? size / Math.max(def.width, def.height) : 1; // shrink for menu icons
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(fit, fit);
    ctx.translate(def.width / 2, def.height / 2);
    ctx.rotate(((gate.rotation || 0) * Math.PI) / 2);
    if (gate.flip && !def.upright) { ctx.scale(-1, 1); keepTextReadable(ctx); }
    ctx.translate(-def.width / 2, -def.height / 2);
    def.draw(ctx, values, gate.state);
    delete ctx.fillText; delete ctx.strokeText;
    for (const [pin, [px, py]] of Object.entries({ ...def.inputs, ...def.outputs })) {
      if (def.tile && window.hideTilePins) continue; // no dots on tiles while playing
      ctx.fillStyle = ctx.shadowColor = values[pin] ? "#fff" : "#555";
      ctx.shadowBlur = values[pin] ? 8 : 0;
      ctx.beginPath();
      ctx.arc(px * 4, py * 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (gate.rotation || gate.flip) {
    ctx.translate(8, 8);
    ctx.rotate(((gate.rotation || 0) * Math.PI) / 2);
    if (gate.flip) ctx.scale(-1, 1);
    ctx.translate(-8, -8);
  }
  ctx.lineCap = ctx.lineJoin = "round";

  for (const l of def.shape) {
    const p = new Path2D(l.path);
    ctx.shadowBlur = active ? (l.glow || 0) * s : 0;
    ctx.shadowColor = l.glowColor || l.fill || l.stroke;
    if (l.fill) {
      ctx.fillStyle = l.fill;
      ctx.fill(p);
    }
    if (l.stroke) {
      ctx.strokeStyle = l.stroke;
      ctx.lineWidth = l.width || 1;
      ctx.stroke(p);
    }
  }

  if (gate.invert) {
    const body = def.shape.findLast(l => l.fill);
    for (const [px, py] of Object.values(def.outputs)) {
      ctx.beginPath();
      ctx.arc(px - 1.9, py, 0.85, 0, Math.PI * 2);
      ctx.shadowBlur = active && body ? (body.glow || 0) * s : 0;
      ctx.shadowColor = body?.glowColor || body?.stroke || "#fff";
      ctx.fillStyle = body?.fill || "#111";
      ctx.strokeStyle = body?.stroke || "#fff";
      ctx.lineWidth = body?.width || 1;
      ctx.fill();
      ctx.stroke();
    }
  }

  for (const [pin, [px, py]] of Object.entries({ ...def.inputs, ...def.outputs })) {
    const on = !!values[pin];
    ctx.fillStyle = ctx.shadowColor = on ? "#fff" : "#555";
    ctx.shadowBlur = on ? 2 * s : 0;
    ctx.beginPath();
    ctx.arc(px, py, 1.35, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Inside a mirrored drawing, mirror each piece of text back so it reads normally.
// ctx.restore() in drawGate does not undo these overrides, so they are removed by hand.
function keepTextReadable(ctx) {
  for (const name of ["fillText", "strokeText"]) {
    const original = Object.getPrototypeOf(ctx)[name];
    ctx[name] = (text, x, y, ...rest) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(-1, 1);
      const swap = { left: "right", right: "left", start: "end", end: "start" };
      ctx.textAlign = swap[ctx.textAlign] || ctx.textAlign;
      original.call(ctx, text, 0, 0, ...rest);
      ctx.restore();
    };
  }
}

const SIZE = 64;
const UNIT = 32;

function snapPoint(x, y) {
  return [Math.round(x / UNIT) * UNIT, Math.round(y / UNIT) * UNIT];
}

function rotatePoint(cx, cy, px, py, turns) {
  const dx = px - cx, dy = py - cy;
  if (turns % 4 === 1) return [cx - dy, cy + dx];
  if (turns % 4 === 2) return [cx - dx, cy - dy];
  if (turns % 4 === 3) return [cx + dy, cy - dx];
  return [px, py];
}

// Where a point on a part ends up after its flip and rotation.
function placePoint(part, cx, cy, px, py) {
  if (part.flip && !part.def?.upright) px = 2 * cx - px;
  return rotatePoint(cx, cy, px, py, part.rotation || 0);
}

const BAR_HALF = 30;

function gateCentre(part) {
  return [part.x + (part.def.width || SIZE) / 2, part.y + (part.def.height || SIZE) / 2];
}

// Long lights rotate in 45 degree steps; returns the two ends of the bar.
function barEnds(part) {
  const angle = ((part.rotation || 0) * Math.PI) / 4;
  const dx = Math.cos(angle) * BAR_HALF, dy = Math.sin(angle) * BAR_HALF;
  return [{ x: part.x - dx, y: part.y - dy }, { x: part.x + dx, y: part.y + dy }];
}

// The editor and simulator. Load this after gates.js.
window.addEventListener("load", () => {
  const canvas = document.getElementById("game");
  let ctx = canvas.getContext("2d"); // swapped while painting the drag layer
  const menu = document.getElementById("gate-list");
  const status = document.getElementById("status");
  const placed = [];
  const wires = [];

  const camera = { x: 0, y: 0, zoom: 1 };
  let isPanning = false;
  let panStartScreen = [0, 0];
  let panStartCam = [0, 0];

  let held = null;
  let dragOffset = [0, 0];
  let pendingOutput = null;
  let lastWireClick = null;
  let hoverPoint = null;
  let hoverPart = null;
  let hoveredPart = null;
  let selectedPart = null;
  let selectedParts = [];
  let boxSelect = null; // { startX, startY, curX, curY }
  let playMode = false;
  let clipboard = null;
  let history = [];
  let dragHistorySnapshot = null;
  let dragStarts = new Map();
  let dragParts = [];   // the parts being dragged, looked up once
  let dragScene = null; // cached picture of everything that is not moving
  let dragWires = []; // hand-moved wires travelling with the dragged parts
  let draggedWire = null;
  let selectedWires = [];
  let wirePress = null; // wire clicked but not yet dragged
  let dragMoved = false;
  const DRAG_STEP = UNIT / 2;

  // Boxes and text labels live in `placed` so select, move, copy and undo work
  // on them, but they never collide, block wires or carry signals.
  const NOTE_FONT = "14px monospace";
  let tool = null; // { type: "box" | "text", first: [x, y] | null }

  function isNote(part) {
    return part.kind === "box" || part.kind === "text";
  }

  function startTool(type) {
    if (playMode) return;
    tool = { type, first: null };
    canvas.style.cursor = "crosshair";
    status.textContent = type === "box" ? "Box: click the first corner (Esc cancels)" : "Text: click where it goes (Esc cancels)";
    render();
  }

  function endTool() {
    tool = null;
    canvas.style.cursor = "default";
  }

  function addNote(note) {
    pushHistory();
    placed.push(note);
    selectedPart = note; selectedParts = [note]; selectedWires = [];
    status.textContent = note.kind === "box" ? "Box added" : "Text added";
  }

  function toolClick(x, y) {
    if (tool.type === "text") {
      endTool();
      askText("", text => addNote({ id: crypto.randomUUID(), kind: "text", text, x: Math.round(x), y: Math.round(y) }));
      return;
    }
    const corner = [Math.round(x / 8) * 8, Math.round(y / 8) * 8];
    if (!tool.first) {
      tool.first = corner;
      status.textContent = "Box: click the opposite corner";
      return;
    }
    const [ax, ay] = tool.first, [bx, by] = corner;
    if (ax === bx || ay === by) return;
    endTool();
    addNote({ id: crypto.randomUUID(), kind: "box", x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) });
  }

  function drawBox(x, y, w, h) {
    ctx.save();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.shadowBlur = 0;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function drawText(part) {
    ctx.save();
    ctx.fillStyle = "#fff"; ctx.shadowBlur = 0;
    ctx.font = NOTE_FONT; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(part.text, part.x, part.y);
    ctx.restore();
  }

  function screenToWorld(sx, sy) {
    return [(sx - camera.x) / camera.zoom, (sy - camera.y) / camera.zoom];
  }

  function getPosition(e) {
    const r = canvas.getBoundingClientRect();
    return screenToWorld(e.clientX - r.left, e.clientY - r.top);
  }

  function drawGrid(lineWidth = 1) {
    const { width, height } = ctx.canvas;
    ctx.fillStyle = "#090909";
    ctx.fillRect(0, 0, width, height);

    const step = UNIT * camera.zoom;
    if (step < 6) return;
    const offsetX = ((camera.x % step) + step) % step;
    const offsetY = ((camera.y % step) + step) % step;

    ctx.strokeStyle = "#171717";
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let x = offsetX; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = offsetY; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  }

  function isSequentialGate(part) {
    return part.kind === "gate" && (
      !!part.def.sequential ||
      typeof part.def.updateState === "function" ||
      part.name === "D FLIP-FLOP" ||
      part.name === "SR LATCH"
    );
  }

  function clonePart(part, offsetX = 0, offsetY = 0) {
    if (isNote(part)) return { ...part, id: crypto.randomUUID(), x: part.x + offsetX, y: part.y + offsetY };
    if (part.kind === "gate") {
      return {
        id: crypto.randomUUID(), kind: "gate", name: part.name, def: part.def,
        state: { ...part.state }, values: { ...part.values },
        invert: part.invert, key: part.key, rotation: part.rotation || 0, flip: !!part.flip,
        x: part.x + offsetX, y: part.y + offsetY
      };
    }
    if (part.kind === "clock") {
      return {
        id: crypto.randomUUID(), kind: "clock", on: false, hz: part.hz,
        rotation: part.rotation || 0, flip: !!part.flip, lastToggle: performance.now(),
        x: part.x + offsetX, y: part.y + offsetY, values: { q: false }
      };
    }
    if (part.kind === "button") {
      return {
        id: crypto.randomUUID(), kind: "button", on: false,
        rotation: part.rotation || 0, flip: !!part.flip, x: part.x + offsetX, y: part.y + offsetY,
        values: { q: false }
      };
    }
    return {
      id: crypto.randomUUID(), kind: part.kind, rotation: part.rotation || 0, flip: !!part.flip,
      x: part.x + offsetX, y: part.y + offsetY, values: { a: false }
    };
  }

  function snapshotBoard() {
    return {
      parts: placed.map(part => ({
        id: part.id, kind: part.kind, name: part.name, def: part.def,
        state: { ...part.state }, values: { ...part.values },
        invert: !!part.invert, key: part.key, on: !!part.on, hz: part.hz,
        rotation: part.rotation || 0, flip: !!part.flip, lastToggle: part.lastToggle,
        x: part.x, y: part.y, w: part.w, h: part.h, text: part.text
      })),
      wires: wires.map(wire => ({
        fromId: wire.from.part.id, fromPin: wire.from.pin,
        toId: wire.to.part.id, toPin: wire.to.pin,
        path: wire.path
      }))
    };
  }

  function restoreBoard(snapshot) {
    for (const existing of placed) {
      if (existing.def?.partKind === "key-button") window.KeyButton?.unregister(existing);
    }
    placed.splice(0, placed.length);
    wires.splice(0, wires.length);
    for (const part of snapshot.parts) {
      if (isNote(part)) placed.push({ id: part.id, kind: part.kind, x: part.x, y: part.y, w: part.w, h: part.h, text: part.text });
      if (part.kind === "gate") placed.push({
        id: part.id, kind: "gate", name: part.name, def: part.def,
        state: { ...part.state }, values: { ...part.values },
        invert: part.invert, key: part.key, rotation: part.rotation || 0, flip: !!part.flip, x: part.x, y: part.y
      });
      if (part.kind === "gate" && part.def.screen) {
        const screen = placed.at(-1);
        screen.def = window.makeScreenDef(screen.state.cols || screen.def.cols, screen.state.rows || screen.def.rows);
      }
      if (part.kind === "clock") placed.push({
        id: part.id, kind: "clock", on: !!part.on, hz: part.hz,
        rotation: part.rotation || 0, flip: !!part.flip, lastToggle: part.lastToggle,
        x: part.x, y: part.y, values: { ...part.values }
      });
      if (part.kind === "button") placed.push({
        id: part.id, kind: "button", on: !!part.on,
        rotation: part.rotation || 0, flip: !!part.flip, x: part.x, y: part.y,
        values: { ...part.values }
      });
      if (part.kind === "light" || part.kind === "longlight") placed.push({
        id: part.id, kind: part.kind, rotation: part.rotation || 0, flip: !!part.flip,
        x: part.x, y: part.y, values: { ...part.values }
      });
    }
    placed.forEach(part => {
      if (part.def?.partKind === "key-button") window.KeyButton?.register(part);
    });
    const idMap = new Map(snapshot.parts.map((oldPart, i) => [oldPart.id, placed[i]]));
    for (const ref of snapshot.wires) {
      const fromPart = idMap.get(ref.fromId);
      const toPart = idMap.get(ref.toId);
      if (!fromPart || !toPart) continue;
      const from = { part: fromPart, pin: ref.fromPin, ...getPinPoint(fromPart, ref.fromPin, "output") };
      const to = { part: toPart, pin: ref.toPin, ...getPinPoint(toPart, ref.toPin, "input") };
      wires.push({ from, to, path: ref.path });
    }
  }

  function pushHistory() {
    history.push(snapshotBoard());
    if (history.length > 100) history.shift();
  }

  function resize() {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    render();
  }

  function bounds(part) {
    if (part.kind === "box") return { x: part.x, y: part.y, w: part.w, h: part.h };
    if (part.kind === "text") {
      ctx.save();
      ctx.font = NOTE_FONT;
      const w = ctx.measureText(part.text).width;
      ctx.restore();
      return { x: part.x, y: part.y - 10, w, h: 20 };
    }
    if (part.kind === "gate") {
      let w = part.def.width || SIZE, h = part.def.height || SIZE;
      const [cx, cy] = gateCentre(part);
      if ((part.rotation || 0) % 2) [w, h] = [h, w];
      return { x: cx - w / 2, y: cy - h / 2, w, h };
    }
    if (part.kind === "longlight") {
      const [a, b] = barEnds(part);
      const w = Math.max(16, Math.abs(b.x - a.x)), h = Math.max(16, Math.abs(b.y - a.y));
      return { x: part.x - w / 2, y: part.y - h / 2, w, h };
    }
    return { x: part.x - 24, y: part.y - 24, w: 48, h: 48 };
  }

  function contains(part, x, y) {
    if (isNote(part)) {
      const b = bounds(part);
      const near = x >= b.x - 5 && x <= b.x + b.w + 5 && y >= b.y - 5 && y <= b.y + b.h + 5;
      if (part.kind === "text") return near;
      // A box is only grabbed by its line, so parts inside stay clickable.
      return near && !(x > b.x + 5 && x < b.x + b.w - 5 && y > b.y + 5 && y < b.y + b.h - 5);
    }
    if (part.kind === "longlight") {
      const [a, b] = barEnds(part);
      return pointToSegmentDistance({ x, y }, a, b) <= 10;
    }
    return solidAt(part, x, y, 3);
  }

  function rectIntersectsBounds(rect, b) {
    const rx = Math.min(rect.startX, rect.curX);
    const ry = Math.min(rect.startY, rect.curY);
    const rw = Math.abs(rect.curX - rect.startX);
    const rh = Math.abs(rect.curY - rect.startY);
    return rx < b.x + b.w && rx + rw > b.x && ry < b.y + b.h && ry + rh > b.y;
  }

  function deleteParts(targets, extraWires = []) {
    if (!targets.length && !extraWires.length) return;
    pushHistory();
    const removeIds = new Set(targets.map(p => p.id));
    const removeWires = new Set(extraWires);
    const removed = [];
    for (let i = wires.length - 1; i >= 0; i--) {
      if (removeWires.has(wires[i]) || removeIds.has(wires[i].from.part.id) || removeIds.has(wires[i].to.part.id)) {
        removed.push(...wires.splice(i, 1));
      }
    }
    for (let i = placed.length - 1; i >= 0; i--) {
      if (removeIds.has(placed[i].id)) {
        if (placed[i].def?.partKind === "key-button") window.KeyButton?.unregister(placed[i]);
        placed.splice(i, 1);
      }
    }
    hoverPart = null;
    hoveredPart = null;
    selectedPart = null;
    selectedParts = [];
    pendingOutput = null;
    selectedWires = [];
    const gone = netsOf(removed).length;
    status.textContent = `Deleted ${targets.length} part${targets.length === 1 ? "" : "s"} and ${gone} wire${gone === 1 ? "" : "s"}`;
    render();
  }

  // Collision uses each part's drawn silhouette, not its bounding box.
  const MASK_PAD = 8;
  const maskCache = new WeakMap(); // gate def -> Map(rotation/invert -> mask)
  const simpleMasks = new Map();

  function buildMask(part) {
    const b = bounds(part);
    const left = Math.round(b.x) - MASK_PAD, top = Math.round(b.y) - MASK_PAD;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(b.w) + MASK_PAD * 2;
    canvas.height = Math.ceil(b.h) + MASK_PAD * 2;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.translate(-left, -top);
    g.fillStyle = "#f00";
    if (part.kind === "gate") {
      drawGate(g, { def: part.def, values: {}, rotation: part.rotation, flip: part.flip, invert: part.invert }, part.x, part.y, SIZE);
    } else if (part.kind === "longlight") {
      g.translate(part.x, part.y);
      g.rotate(((part.rotation || 0) * Math.PI) / 4);
      g.beginPath();
      for (const [x, y] of [[-BAR_HALF, 0], [-BAR_HALF + 6, -6], [BAR_HALF - 6, -6], [BAR_HALF, 0], [BAR_HALF - 6, 6], [-BAR_HALF + 6, 6]]) g.lineTo(x, y);
      g.fill();
    } else {
      g.beginPath(); g.arc(part.x, part.y, 23, 0, Math.PI * 2); g.fill();
    }
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const solid = new Uint8Array(canvas.width * canvas.height);
    // Recolour to translucent red so the same canvas can highlight collisions.
    const tint = g.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < solid.length; i++) {
      if (data[i * 4 + 3] > 128) {
        solid[i] = 1;
        tint.data.set([255, 40, 40, 150], i * 4);
      }
    }
    g.putImageData(tint, 0, 0);
    return { canvas, solid, w: canvas.width, h: canvas.height, dx: left - part.x, dy: top - part.y };
  }

  function maskFor(part) {
    let cache = simpleMasks;
    if (part.kind === "gate") {
      if (!maskCache.has(part.def)) maskCache.set(part.def, new Map());
      cache = maskCache.get(part.def);
    }
    const key = `${part.kind}:${part.rotation || 0}:${!!part.flip}:${!!part.invert}`;
    if (!cache.has(key)) cache.set(key, buildMask(part));
    return cache.get(key);
  }

  function solidAt(part, x, y, reach) {
    const m = maskFor(part);
    const mx = Math.round(x - part.x - m.dx), my = Math.round(y - part.y - m.dy);
    for (let j = Math.max(0, my - reach); j <= Math.min(m.h - 1, my + reach); j++) {
      for (let i = Math.max(0, mx - reach); i <= Math.min(m.w - 1, mx + reach); i++) {
        if (m.solid[j * m.w + i]) return true;
      }
    }
    return false;
  }

  const overlapCache = new WeakMap(); // mask -> mask -> offset -> bool

  function overlap(a, b) {
    if (isNote(a) || isNote(b)) return false;
    // LED tiles are meant to touch, so they only collide when they really overlap.
    if (a.def?.tile && b.def?.tile) return a.x < b.x + b.def.width && b.x < a.x + a.def.width &&
      a.y < b.y + b.def.height && b.y < a.y + a.def.height;
    // Long lights may touch and cross so they can form digits and shapes.
    if (a.kind === "longlight" && b.kind === "longlight") {
      return a.x === b.x && a.y === b.y && (a.rotation || 0) % 4 === (b.rotation || 0) % 4;
    }
    const p = bounds(a), q = bounds(b);
    if (p.x > q.x + q.w + MASK_PAD * 2 || q.x > p.x + p.w + MASK_PAD * 2 ||
        p.y > q.y + q.h + MASK_PAD * 2 || q.y > p.y + p.h + MASK_PAD * 2) return false;
    const m = maskFor(a), n = maskFor(b);
    const ax = Math.round(a.x + m.dx), ay = Math.round(a.y + m.dy);
    const bx = Math.round(b.x + n.dx), by = Math.round(b.y + n.dy);
    if (!overlapCache.has(m)) overlapCache.set(m, new WeakMap());
    if (!overlapCache.get(m).has(n)) overlapCache.get(m).set(n, new Map());
    const known = overlapCache.get(m).get(n);
    const offset = `${bx - ax},${by - ay}`;
    if (!known.has(offset)) known.set(offset, masksTouch(m, n, bx - ax, by - ay));
    return known.get(offset);
  }

  function masksTouch(m, n, dx, dy) {
    for (let y = Math.max(0, dy); y < Math.min(m.h, dy + n.h); y++) {
      for (let x = Math.max(0, dx); x < Math.min(m.w, dx + n.w); x++) {
        if (m.solid[y * m.w + x] && n.solid[(y - dy) * n.w + x - dx]) return true;
      }
    }
    return false;
  }

  let collisionKey = "", collisions = new Set();

  function collidingParts() {
    const key = placed.map(p => `${p.id},${p.x},${p.y},${p.rotation || 0},${!!p.flip},${p.def?.bits || 0},${!!p.invert}`).join(";");
    if (key === collisionKey) return collisions;
    collisionKey = key;
    collisions = new Set();
    const grid = buildGrid(placed.filter(part => !isNote(part)));
    for (const list of grid.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (overlap(list[i], list[j])) collisions.add(list[i]).add(list[j]);
        }
      }
    }
    return collisions;
  }

  // ---- group rotate (R): turn the whole selection 90 degrees as one piece ----
  // Remembers the pivot so that four turns land exactly where they started.
  let lastTurn = null;

  const layoutKey = parts => JSON.stringify(parts.map(p => [p.id, p.x, p.y, p.rotation || 0, !!p.flip]));

  function groupPivot(parts) {
    if (lastTurn?.key === layoutKey(parts)) return lastTurn.pivot;
    const boxes = parts.map(bounds);
    const middle = (low, high) => Math.round((low + high) / 2 / DRAG_STEP) * DRAG_STEP;
    return {
      x: middle(Math.min(...boxes.map(b => b.x)), Math.max(...boxes.map(b => b.x + b.w))),
      y: middle(Math.min(...boxes.map(b => b.y)), Math.max(...boxes.map(b => b.y + b.h)))
    };
  }

  function rotateGroup(targets) {
    const parts = targets.filter(part => placed.includes(part));
    if (!parts.length) return;
    const pivot = groupPivot(parts);
    const turn = p => ({ x: pivot.x - (p.y - pivot.y), y: pivot.y + (p.x - pivot.x) });
    pushHistory();
    const drawn = new Map(wires.filter(w => w.path).map(w => [w, currentPath(w)]));

    for (const part of parts) {
      if (part.kind === "box") {
        const c = turn({ x: part.x + part.w / 2, y: part.y + part.h / 2 });
        [part.w, part.h] = [part.h, part.w];
        part.x = c.x - part.w / 2;
        part.y = c.y - part.h / 2;
      } else if (part.kind === "text") {
        // Moves round the pivot but stays readable.
        const half = bounds(part).w / 2;
        const c = turn({ x: part.x + half, y: part.y });
        part.x = c.x - half;
        part.y = c.y;
      } else if (part.kind === "gate") {
        const [cx, cy] = gateCentre(part);
        const c = turn({ x: cx, y: cy });
        part.x = c.x - (part.def.width || SIZE) / 2;
        part.y = c.y - (part.def.height || SIZE) / 2;
        // Displays move with the group but stay upright.
        if (!part.def.upright) part.rotation = ((part.rotation || 0) + 1) % 4;
      } else {
        Object.assign(part, turn(part));
        // Long lights count in 45 degree steps, so a quarter turn is two.
        const long = part.kind === "longlight";
        part.rotation = ((part.rotation || 0) + (long ? 2 : 1)) % (long ? 8 : 4);
      }
    }

    // Hand-moved wires turn with the group. If a pin did not turn with it
    // (a display, or a part outside the selection) the wire is re-routed.
    const ids = new Set(parts.map(p => p.id));
    const same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.5;
    for (const wire of wires) {
      const from = ids.has(wire.from.part.id), to = ids.has(wire.to.part.id);
      if (!wire.path || (!from && !to)) continue;
      const old = drawn.get(wire);
      const path = { points: old.points.map(turn), start: turn(old.start), end: turn(old.end) };
      const fits = from && to &&
        same(path.start, getPinPoint(wire.from.part, wire.from.pin, "output")) &&
        same(path.end, getPinPoint(wire.to.part, wire.to.pin, "input"));
      wire.path = fits ? path : null;
    }

    lastTurn = { key: layoutKey(parts), pivot };
    pendingOutput = null;
    hoverPart = null;
    const hit = collidingParts();
    render();
    status.textContent = parts.some(p => hit.has(p))
      ? "Rotated - red parts now overlap, move them or press R again"
      : `Rotated ${parts.length} part${parts.length === 1 ? "" : "s"}`;
  }

  // ---- flip (H or V): mirror the selection as one piece, text stays readable ----
  // axis "x" flips left to right, axis "y" flips top to bottom.
  function flipGroup(targets, axis) {
    const parts = targets.filter(part => placed.includes(part));
    if (!parts.length) return;
    const pivot = groupPivot(parts);
    const mirror = p => axis === "x" ? { x: 2 * pivot.x - p.x, y: p.y } : { x: p.x, y: 2 * pivot.y - p.y };
    pushHistory();
    const drawn = new Map(wires.filter(w => w.path).map(w => [w, currentPath(w)]));

    for (const part of parts) {
      if (part.kind === "box") {
        const c = mirror({ x: part.x + part.w / 2, y: part.y + part.h / 2 });
        part.x = c.x - part.w / 2;
        part.y = c.y - part.h / 2;
        continue;
      }
      if (part.kind === "text") {
        const half = bounds(part).w / 2;
        const c = mirror({ x: part.x + half, y: part.y });
        part.x = c.x - half;
        part.y = c.y;
        continue;
      }
      if (part.kind === "gate") {
        const [cx, cy] = gateCentre(part);
        const c = mirror({ x: cx, y: cy });
        part.x += c.x - cx;
        part.y += c.y - cy;
        if (part.def.upright) continue; // displays move but are not mirrored
      } else {
        Object.assign(part, mirror(part));
      }
      // Mirroring reverses the rotation; top-to-bottom adds a half turn.
      // Long lights (8 steps of 45 degrees) are symmetrical bars.
      const r = part.rotation || 0;
      if (part.kind === "longlight") part.rotation = (8 - r) % 8;
      else part.rotation = ((axis === "x" ? 4 : 6) - r) % 4;
      if (part.kind !== "longlight") part.flip = !part.flip;
    }

    const ids = new Set(parts.map(p => p.id));
    const same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.5;
    for (const wire of wires) {
      const from = ids.has(wire.from.part.id), to = ids.has(wire.to.part.id);
      if (!wire.path || (!from && !to)) continue;
      const old = drawn.get(wire);
      const path = { points: old.points.map(mirror), start: mirror(old.start), end: mirror(old.end) };
      const fits = from && to &&
        same(path.start, getPinPoint(wire.from.part, wire.from.pin, "output")) &&
        same(path.end, getPinPoint(wire.to.part, wire.to.pin, "input"));
      wire.path = fits ? path : null;
    }

    lastTurn = { key: layoutKey(parts), pivot };
    pendingOutput = null;
    hoverPart = null;
    const hit = collidingParts();
    render();
    status.textContent = parts.some(p => hit.has(p))
      ? "Flipped - red parts now overlap, move them or flip again"
      : `Flipped ${parts.length} part${parts.length === 1 ? "" : "s"}`;
  }

  function getPinPoint(part, pin, kind) {
    if (part.kind === "gate") {
      const rel = kind === "output" ? part.def.outputs[pin] : part.def.inputs[pin];
      if (!rel) return { x: part.x, y: part.y };
      let px = part.x + (rel[0] * SIZE) / 16;
      let py = part.y + (rel[1] * SIZE) / 16;
      [px, py] = placePoint(part, ...gateCentre(part), px, py);
      return { x: px, y: py };
    }
    if (part.kind === "button" || part.kind === "clock") {
      let px = part.x + 24, py = part.y;
      [px, py] = placePoint(part, part.x, part.y, px, py);
      return { x: px, y: py };
    }
    if (part.kind === "light") {
      let px = part.x - 24, py = part.y;
      [px, py] = placePoint(part, part.x, part.y, px, py);
      return { x: px, y: py };
    }
    return { x: part.x, y: part.y };
  }

  function findPartPoint(x, y) {
    for (let i = placed.length - 1; i >= 0; i--) {
      const part = placed[i];
      if (part.kind === "longlight") {
        if (Math.hypot(x - part.x, y - part.y) < 10) return { part, pin: "a", kind: "input", x: part.x, y: part.y };
      } else if (part.kind === "gate") {
        const radius = part.def.pinRadius || 12;
        for (const [pin, rel] of Object.entries(part.def.outputs)) {
          let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
          [px, py] = placePoint(part, ...gateCentre(part), px, py);
          if (Math.hypot(x - px, y - py) < radius) return { part, pin, kind: "output", x: px, y: py };
        }
        for (const [pin, rel] of Object.entries(part.def.inputs)) {
          let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
          [px, py] = placePoint(part, ...gateCentre(part), px, py);
          if (Math.hypot(x - px, y - py) < radius) return { part, pin, kind: "input", x: px, y: py };
        }
      } else if (part.kind === "button" || part.kind === "clock") {
        let px = part.x + 24, py = part.y;
        [px, py] = placePoint(part, part.x, part.y, px, py);
        if (Math.hypot(x - px, y - py) < 12) return { part, pin: "q", kind: "output", x: px, y: py };
      } else if (part.kind === "light") {
        let px = part.x - 24, py = part.y;
        [px, py] = placePoint(part, part.x, part.y, px, py);
        if (Math.hypot(x - px, y - py) < 12) return { part, pin: "a", kind: "input", x: px, y: py };
      }
    }
    return null;
  }

  // ---- wire routing ----
  // Auto wires are routed one after another on a 16px grid, paying extra to run
  // along an earlier wire or through a part. Hand-moved wires keep wire.path.
  const CELL = 16;
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const COST = { turn: 2, stacked: 25, cross: 2, part: 60, squeeze: 1.5, alone: 0.25 };
  const MARGIN = 24;  // grid cells searched beyond the two pins, so outer lanes are seen
  const SQUEEZE = 4;  // parts this close on both sides make a gap "tight"
  const routeCache = new Map(); // wire -> { points, key, path, rough, box }
  let partState = new Map();    // part -> { key, box } at the last refresh
  let routeVersion = 0;
  let partGrid = null;          // spatial hash of parts, only built when routing
  let blockedCache = new Map();
  let loose = []; // moving parts a route must still avoid
  const BUCKET = 128;

  // Calls fn with every bucket key that a rectangle touches.
  function eachBucket(r, pad, fn) {
    for (let i = Math.floor((r.x - pad) / BUCKET); i <= Math.floor((r.x + r.w + pad) / BUCKET); i++) {
      for (let j = Math.floor((r.y - pad) / BUCKET); j <= Math.floor((r.y + r.h + pad) / BUCKET); j++) fn(`${i},${j}`);
    }
  }

  function buildGrid(parts) {
    const grid = new Map();
    for (const part of parts) {
      eachBucket(bounds(part), 8, key => {
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(part);
      });
    }
    return grid;
  }

  // Is this grid point inside a part's silhouette?
  function blockedAt(px, py) {
    const key = `${px},${py}`;
    let hit = blockedCache.get(key);
    if (hit === undefined) {
      const near = partGrid.get(`${Math.floor(px / BUCKET)},${Math.floor(py / BUCKET)}`);
      hit = !!near && near.some(part => {
        const r = bounds(part);
        return px >= r.x - 8 && px <= r.x + r.w + 8 && py >= r.y - 8 && py <= r.y + r.h + 8 && solidAt(part, px, py, 5);
      });
      blockedCache.set(key, hit);
    }
    return hit;
  }

  // Is there a part close on BOTH sides of a wire running this way?
  const squeezeCache = new WeakMap(); // dropped whenever blockedCache is replaced
  function squeezedAt(px, py, vertical) {
    let known = squeezeCache.get(blockedCache);
    if (!known) squeezeCache.set(blockedCache, known = new Map());
    const key = `${px},${py},${vertical}`;
    if (known.has(key)) return known.get(key);
    const near = side => {
      for (let i = 1; i <= SQUEEZE; i++) {
        const off = side * i * CELL;
        if (blockedAt(vertical ? px + off : px, vertical ? py : py + off)) return true;
      }
      return false;
    };
    const result = near(-1) && near(1);
    known.set(key, result);
    return result;
  }

  // Direction a wire leaves a pin, as an index into DIRS (null = any).
  function pinDir(part, pin, kind) {
    if (part.kind === "longlight") return null;
    const base = part.def?.pinDirs?.[pin] ?? (kind === "output" ? 0 : 2);
    const mirrored = part.flip && !part.def?.upright ? (6 - base) % 4 : base; // swaps left and right
    return (mirrored + (part.rotation || 0)) % 4;
  }

  function stubPoint(pin, dir) {
    const out = { x: Math.round(pin.x / CELL), y: Math.round(pin.y / CELL) };
    if (dir === null) return out;
    const [dx, dy] = DIRS[dir];
    if (dx) out.x = dx > 0 ? Math.ceil((pin.x + 8) / CELL) : Math.floor((pin.x - 8) / CELL);
    if (dy) out.y = dy > 0 ? Math.ceil((pin.y + 8) / CELL) : Math.floor((pin.y - 8) / CELL);
    return out;
  }

  // Drops repeated points and points in the middle of a straight run.
  function simplify(points) {
    const out = [];
    for (const p of points) {
      const last = out.at(-1);
      if (last && last.x === p.x && last.y === p.y) continue;
      const before = out.at(-2);
      if (before && ((before.x === last.x && last.x === p.x) || (before.y === last.y && last.y === p.y))) out.pop();
      out.push({ x: p.x, y: p.y });
    }
    return out;
  }

  // Calls fn with the grid key and orientation of every unit edge of a polyline.
  function eachEdge(points, fn) {
    for (let i = 0; i < points.length - 1; i++) {
      const ax = Math.round(points[i].x / CELL), ay = Math.round(points[i].y / CELL);
      const bx = Math.round(points[i + 1].x / CELL), by = Math.round(points[i + 1].y / CELL);
      for (let x = Math.min(ax, bx); x < Math.max(ax, bx); x++) fn(`h${x},${ay}`, `h`, x, ay);
      for (let y = Math.min(ay, by); y < Math.max(ay, by); y++) fn(`v${ax},${y}`, `v`, ax, y);
    }
  }

  function occupy(used, points, net) {
    eachEdge(points, (key, axis, x, y) => {
      const nodes = [key, `${axis}n${x},${y}`, `${axis}n${x + (axis === "h")},${y + (axis === "v")}`];
      for (const k of nodes) {
        if (!used.has(k)) used.set(k, new Set());
        used.get(k).add(net);
      }
    });
  }

  // Wires from the same output carry the same signal, so sharing is free.
  function usedByOther(used, key, net) {
    const nets = used.get(key);
    return !!nets && (nets.size > 1 || !nets.has(net));
  }

  function heapPush(heap, item) {
    let i = heap.push(item) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up].f <= item.f) break;
      heap[i] = heap[up]; i = up;
    }
    heap[i] = item;
  }

  function heapPop(heap) {
    const top = heap[0], item = heap.pop();
    if (!heap.length) return top;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1].f < heap[child].f) child++;
      if (heap[child].f >= item.f) break;
      heap[i] = heap[child]; i = child;
    }
    heap[i] = item;
    return top;
  }

  // Grid cells already covered by routes from one output. A new wire can leave
  // from any of them, so only the part after it splits off is searched.
  function addToTrunk(trunk, points) {
    // The last segment is skipped so wires do not branch right at another pin.
    for (let i = 0; i < points.length - 2; i++) {
      const p = points[i], q = points[i + 1];
      const flat = p.y === q.y;
      if (!flat && p.x !== q.x) continue;
      const fixed = flat ? p.y : p.x;
      if (fixed % CELL) continue;
      const from = flat ? p.x : p.y, to = flat ? q.x : q.y;
      const sign = Math.sign(to - from);
      if (!sign) continue;
      const d = flat ? (sign > 0 ? 0 : 2) : (sign > 0 ? 1 : 3);
      for (let v = (sign > 0 ? Math.ceil : Math.floor)(from / CELL) * CELL; (to - v) * sign >= 0; v += sign * CELL) {
        const x = flat ? v : fixed, y = flat ? fixed : v;
        const key = `${x},${y}`;
        if (!trunk.has(key)) trunk.set(key, { x: x / CELL, y: y / CELL, d, points, index: i });
      }
    }
  }

  // Quick search first. Only a route that squeezes between parts for a long way
  // gets the slower, wider search that looks for an outer lane.
  const LONG_SQUEEZE = 12; // grid cells
  function findRoute(...args) {
    const quick = searchRoute(false, ...args);
    if (args[6]) return quick; // rough elbow while dragging
    let tight = 0;
    for (let i = 1; i < quick.length && tight <= LONG_SQUEEZE; i++) {
      const p = quick[i - 1], q = quick[i];
      const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
      for (let t = CELL; t < length; t += CELL) {
        const k = t / length;
        if (squeezedAt(p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k, p.x === q.x)) tight++;
      }
    }
    return tight > LONG_SQUEEZE ? searchRoute(true, ...args) : quick;
  }

  function searchRoute(careful, start, end, startDir, endDir, used, net, rough, trunk) {
    const margin = careful ? MARGIN : 10, weight = careful ? 1.1 : 1;
    const a = stubPoint(start, startDir), b = stubPoint(end, endDir);
    const x0 = Math.min(a.x, b.x) - margin, y0 = Math.min(a.y, b.y) - margin;
    const cols = Math.abs(a.x - b.x) + 2 * margin + 1, rows = Math.abs(a.y - b.y) + 2 * margin + 1;
    const finish = (cells, seed) => {
      if (seed) {
        // Reuse the shared wire up to the split, then add the new branch.
        const last = cells.at(-1) || { x: seed.x, y: seed.y };
        const x = last.x * CELL, y = last.y * CELL;
        const tail = endDir !== null && endDir % 2 ? { x: end.x, y } : { x, y: end.y };
        const branch = cells.map(c => ({ x: c.x * CELL, y: c.y * CELL }));
        return simplify([...seed.points.slice(0, seed.index + 1), { x: seed.x * CELL, y: seed.y * CELL }, ...branch, tail, end]);
      }
      const points = cells.map(c => ({ x: c.x * CELL, y: c.y * CELL }));
      const first = points[0], last = points.at(-1);
      // Short jogs join off-grid pins to the grid.
      const head = startDir !== null && startDir % 2 ? { x: start.x, y: first.y } : { x: first.x, y: start.y };
      const tail = endDir !== null && endDir % 2 ? { x: end.x, y: last.y } : { x: last.x, y: end.y };
      return simplify([start, head, ...points, tail, end]);
    };
    // A plain elbow is used while dragging; the real route follows on release.
    if (rough || cols * rows > 400000) return finish([a, { x: a.x, y: b.y }, b]);

    const blocked = (x, y) => {
      const px = (x0 + x) * CELL, py = (y0 + y) * CELL;
      return blockedAt(px, py) || loose.some(part => solidAt(part, px, py, 5));
    };

    const gx = b.x - x0, gy = b.y - y0;
    // Arriving direction is the opposite of the way the wire leaves the end pin.
    const arrive = endDir === null ? null : (endDir + 2) % 4;
    const best = new Map();
    const heap = [];
    for (let d = 0; d < 4; d++) {
      if (startDir !== null && d !== startDir) continue;
      const node = { x: a.x - x0, y: a.y - y0, d, g: 0, f: 0, prev: null };
      best.set((node.y * cols + node.x) * 4 + d, 0);
      heapPush(heap, node);
    }
    for (const seed of trunk?.values() || []) {
      const x = seed.x - x0, y = seed.y - y0;
      if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
      const key = (y * cols + x) * 4 + seed.d;
      if (best.has(key)) continue;
      best.set(key, 0);
      heapPush(heap, { x, y, d: seed.d, g: 0, f: weight * (Math.abs(gx - x) + Math.abs(gy - y)), prev: null, seed });
    }
    while (heap.length) {
      const node = heapPop(heap);
      if (node.done) {
        const cells = [];
        let root = node.prev;
        for (let n = node.prev; n; n = n.prev) {
          cells.push({ x: n.x + x0, y: n.y + y0 });
          root = n;
        }
        cells.reverse();
        if (root.seed) cells.shift(); // the seed cell is added by finish
        return finish(cells, root.seed);
      }
      if (node.g > best.get((node.y * cols + node.x) * 4 + node.d)) continue;
      if (node.x === gx && node.y === gy && (arrive === null || node.d !== endDir)) {
        const turn = arrive === null || node.d === arrive ? 0 : COST.turn;
        heapPush(heap, { done: true, prev: node, f: node.g + turn });
      }
      for (let d = 0; d < 4; d++) {
        if (d === (node.d + 2) % 4) continue;
        const x = node.x + DIRS[d][0], y = node.y + DIRS[d][1];
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const wx = x + x0, wy = y + y0;
        const axis = d % 2 ? "v" : "h", other = d % 2 ? "h" : "v";
        const edge = `${axis}${wx - (d === 2 ? 0 : d === 0 ? 1 : 0)},${wy - (d === 1 ? 1 : 0)}`;
        let g = node.g + 1 + (d === node.d ? 0 : COST.turn);
        if (usedByOther(used, edge, net)) g += COST.stacked;
        if (usedByOther(used, `${other}n${wx},${wy}`, net)) g += COST.cross;
        if (!(x === gx && y === gy) && blocked(x, y)) g += COST.part;
        // Stay out of tight gaps between parts, and prefer running beside other wires.
        else if (careful && squeezedAt(wx * CELL, wy * CELL, d % 2 === 1)) g += COST.squeeze;
        const sx = d % 2, sy = 1 - sx; // one cell to either side
        if (careful && !used.has(`${axis}n${wx - sx},${wy - sy}`) && !used.has(`${axis}n${wx + sx},${wy + sy}`)) g += COST.alone;
        const key = (y * cols + x) * 4 + d;
        if (best.has(key) && best.get(key) <= g) continue;
        best.set(key, g);
        heapPush(heap, { x, y, d, g, f: g + weight * (Math.abs(gx - x) + Math.abs(gy - y)), prev: node });
      }
    }
    return finish([a, { x: b.x, y: a.y }, b]);
  }

  // Fits a hand-moved path to where the pins are now; null means re-route.
  function manualRoute(path, start, end) {
    const points = path.points.map(p => ({ ...p }));
    const sx = start.x - path.start.x, sy = start.y - path.start.y;
    const ex = end.x - path.end.x, ey = end.y - path.end.y;
    if (Math.abs(sx - ex) < 0.01 && Math.abs(sy - ey) < 0.01) {
      for (const p of points) { p.x += sx; p.y += sy; }
    } else {
      if (points.length < 2) return null;
      if (Math.abs(path.points[0].y - path.start.y) < 0.01) points[0].y = start.y;
      else points[0].x = start.x;
      if (Math.abs(path.points.at(-1).y - path.end.y) < 0.01) points.at(-1).y = end.y;
      else points.at(-1).x = end.x;
    }
    return [start, ...points, end];
  }

  function boxOf(points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  const touches = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

  // True if any segment of a route runs through the rectangle.
  const crosses = (points, r) => points.some((p, i) => i && touches(boxOf([points[i - 1], p]), r));

  function refreshRoutes() {
    const rough = !!held && dragMoved;

    // Where parts have appeared or moved to since last time.
    const nextState = new Map();
    const changed = [];
    let removed = false;
    for (const part of placed) {
      if (part.kind === "longlight" || isNote(part)) continue;
      const key = `${part.x},${part.y},${part.rotation || 0},${!!part.flip},${part.def?.bits || 0}`;
      const before = partState.get(part);
      if (before?.key === key) nextState.set(part, before);
      else {
        const box = bounds(part);
        nextState.set(part, { key, box });
        changed.push(box);
      }
    }
    for (const part of partState.keys()) if (!nextState.has(part)) removed = true;
    partState = nextState;
    if (changed.length || removed) { partGrid = null; blockedCache = new Map(); }

    const live = new Set(wires);
    for (const wire of routeCache.keys()) if (!live.has(wire)) { routeCache.delete(wire); routeVersion++; }

    const dirty = [];
    for (const wire of wires) {
      const start = getPinPoint(wire.from.part, wire.from.pin, "output");
      const end = getPinPoint(wire.to.part, wire.to.pin, "input");
      const startDir = pinDir(wire.from.part, wire.from.pin, "output");
      const endDir = pinDir(wire.to.part, wire.to.pin, "input");
      const key = `${start.x},${start.y},${end.x},${end.y},${startDir},${endDir}`;
      const old = routeCache.get(wire);
      if (old && old.key === key && old.path === wire.path && (rough || !old.rough) &&
          // While dragging, untouched wires stay put until the parts are dropped.
          (rough || wire.path || !changed.some(r => touches(old.box, r) && crosses(old.points, r)))) continue;
      dirty.push({ wire, start, end, startDir, endDir, key });
    }
    if (!dirty.length) return;
    routeVersion++;

    const netOf = wire => `${wire.from.part.id}:${wire.from.pin}`;
    const used = new Map();
    const keep = (job, points, isRough = false) => {
      routeCache.set(job.wire, { points, key: job.key, path: job.wire.path, rough: isRough, box: boxOf(points) });
    };
    const automatic = [];
    for (const job of dirty) {
      const points = job.wire.path && manualRoute(job.wire.path, job.start, job.end);
      if (points) keep(job, points);
      else automatic.push(job);
    }
    if (!automatic.length) return;
    if (!rough) {
      partGrid ||= buildGrid(placed.filter(part => part.kind !== "longlight" && !isNote(part)));
      const redo = new Set(automatic.map(job => job.wire));
      for (const [wire, route] of routeCache) if (!redo.has(wire)) occupy(used, route.points, netOf(wire));
    }
    const trunks = new Map(); // output -> trunk cells
    if (!rough) {
      const wanted = new Set(automatic.map(job => netOf(job.wire)));
      const redo = new Set(automatic.map(job => job.wire));
      for (const net of wanted) trunks.set(net, new Map());
      for (const [wire, route] of routeCache) {
        const net = netOf(wire);
        if (wanted.has(net) && !redo.has(wire) && !route.rough) addToTrunk(trunks.get(net), route.points);
      }
    }
    for (const job of automatic) {
      const trunk = trunks.get(netOf(job.wire));
      const points = findRoute(job.start, job.end, job.startDir, job.endDir, used, netOf(job.wire), rough, trunk);
      if (trunk) addToTrunk(trunk, points);
      keep(job, points, rough);
      if (!rough) occupy(used, points, netOf(job.wire));
    }
  }

  function routeWire(wire) {
    if (!routeCache.has(wire)) refreshRoutes();
    return routeCache.get(wire).points;
  }

  function toPath(points) {
    return { points: points.slice(1, -1), start: points[0], end: points.at(-1) };
  }

  // The path as it is drawn now; a stored path can lag behind its parts.
  function currentPath(wire) {
    return toPath(simplify(routeWire(wire)));
  }

  function shiftPath(path, dx, dy) {
    const shift = p => ({ x: p.x + dx, y: p.y + dy });
    return { points: path.points.map(shift), start: shift(path.start), end: shift(path.end) };
  }

  // Prepares a segment for dragging, keeping a short stub on each pin.
  function startWireDrag(wire, index) {
    const points = routeWire(wire).map(p => ({ x: p.x, y: p.y }));
    if (!points[index + 1]) return null;
    const horizontal = Math.abs(points[index].y - points[index + 1].y) <= 2;
    const stub = (from, to) => {
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const t = Math.min(CELL, length / 2) / length;
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    };
    if (index === 0) {
      const p = stub(points[0], points[1]);
      points.splice(1, 0, p, { ...p });
      index = 2;
    }
    if (index + 1 === points.length - 1) {
      const p = stub(points[index + 1], points[index]);
      points.splice(index + 1, 0, p, { ...p });
    }
    return { wire, index, horizontal, points };
  }

  function moveWireDrag(drag, x, y) {
    const points = drag.points.map(p => ({ ...p }));
    const axis = drag.horizontal ? "y" : "x";
    const value = drag.horizontal ? y : x;
    points[drag.index][axis] = points[drag.index + 1][axis] = value;
    drag.wire.path = toPath(points);
  }

  // Each selected wire moves its nearest segment that runs the same way as the
  // one grabbed, so stacked wires stay stacked and side by side ones keep apart.
  function startWiresDrag(press) {
    const axis = press.axis === "horizontal" ? "y" : "x";
    const main = startWireDrag(press.wire, press.segmentIndex);
    if (!main) return null;
    const items = [main];
    const net = new Set(netWith(press.wire));
    const others = selectedWires.filter(wire => !net.has(wire));
    for (const wire of [...press.stack, ...others]) {
      if (wire === press.wire || !wires.includes(wire)) continue;
      const points = routeWire(wire);
      let best = null;
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        if (Math.abs(a[axis] - b[axis]) > 2 || Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
        const distance = pointToSegmentDistance(press, a, b);
        if (!best || distance < best.distance) best = { index: i, distance };
      }
      const drag = best && startWireDrag(wire, best.index);
      if (drag) items.push(drag);
    }
    return { items, axis, origin: main.points[main.index][axis] };
  }

  function moveWiresDrag(drag, x, y) {
    const target = Math.round((drag.axis === "y" ? y : x) / (CELL / 2)) * (CELL / 2);
    const delta = target - drag.origin;
    for (const item of drag.items) {
      const value = item.points[item.index][drag.axis] + delta;
      moveWireDrag(item, value, value);
    }
  }

  function pointToSegmentDistance(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    if (dx === 0 && dy === 0) return Math.hypot(p.x - a.x, p.y - a.y);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  function findWireSegment(x, y) {
    let best = null;
    for (const wire of wires) {
      const points = routeWire(wire);
      const box = routeCache.get(wire).box;
      if (x < box.x - 8 || x > box.x + box.w + 8 || y < box.y - 8 || y > box.y + box.h + 8) continue;
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const straight = Math.abs(a.x - b.x) <= 2 || Math.abs(a.y - b.y) <= 2;
        const distance = pointToSegmentDistance({ x, y }, a, b);
        if (distance <= 8 && (!best || distance < best.distance)) {
          best = { wire, segmentIndex: i, axis: !straight ? null : Math.abs(a.y - b.y) <= 2 ? "horizontal" : "vertical", distance };
        }
      }
    }
    return best;
  }

  // ---- buses: link pins to an existing wire ----
  const samePin = (a, b) => a.part.id === b.part.id && a.pin === b.pin;
  const sinksOf = source => wires.filter(w => samePin(w.from, source)).map(w => w.to);
  const linked = (from, to) => wires.some(w => samePin(w.from, from) && samePin(w.to, to));

  // Click an output, then a wire: the output drives everything that wire's source drives.
  function joinWire(output, segment, x, y) {
    const target = segment.wire;
    const sinks = sinksOf(target.from).filter(to => to.part.id !== output.part.id && !linked(output, to));
    if (!sinks.length) return false;
    const points = simplify(routeWire(target)).map(p => ({ x: p.x, y: p.y }));
    const tap = closestOnPath(points, x, y);
    pushHistory();
    for (const to of new Set(sinks)) {
      let path = null;
      if (samePin(to, target.to)) {
        const start = getPinPoint(output.part, output.pin, "output");
        path = toPath([start, { x: tap.point.x, y: start.y }, tap.point, ...points.slice(tap.index + 1)]);
      }
      wires.push({ from: { ...output }, to: { ...to }, path });
    }
    return true;
  }

  // Click a wire, then an input: the input taps into the selected wire.
  function tapWire(input, target, at) {
    // Everything that drives all of this wire's inputs is part of the same bus.
    const sinks = sinksOf(target.from);
    const sources = wires.map(w => w.from).filter((from, i, all) =>
      all.findIndex(other => samePin(other, from)) === i && sinks.every(to => linked(from, to)));
    const added = sources.filter(from => from.part.id !== input.part.id && !linked(from, input));
    if (!added.length) return false;
    const points = simplify(routeWire(target)).map(p => ({ x: p.x, y: p.y }));
    const tap = closestOnPath(points, at.x, at.y);
    const end = getPinPoint(input.part, input.pin, "input");
    pushHistory();
    for (const from of added) {
      const path = samePin(from, target.from)
        ? toPath([...points.slice(0, tap.index + 1), tap.point, { x: tap.point.x, y: end.y }, end])
        : null;
      wires.push({ from: { ...from }, to: { ...input }, path });
    }
    return true;
  }

  function closestOnPath(points, x, y) {
    let best = null;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const point = { x: a.x + dx * t, y: a.y + dy * t };
      const distance = Math.hypot(x - point.x, y - point.y);
      if (!best || distance < best.distance) best = { index: i, point, distance };
    }
    return best;
  }

  // Splits wires into connected groups: wires sharing a pin, directly or
  // through other wires, are one wire as far as the user is concerned.
  function netsOf(list) {
    const parent = new Map();
    const find = key => {
      if (!parent.has(key)) parent.set(key, key);
      while (parent.get(key) !== key) {
        parent.set(key, parent.get(parent.get(key)));
        key = parent.get(key);
      }
      return key;
    };
    const fromKey = w => `o${w.from.part.id}:${w.from.pin}`;
    for (const w of list) parent.set(find(fromKey(w)), find(`i${w.to.part.id}:${w.to.pin}`));
    const nets = new Map();
    for (const w of list) {
      const root = find(fromKey(w));
      if (!nets.has(root)) nets.set(root, []);
      nets.get(root).push(w);
    }
    return [...nets.values()];
  }

  const netWith = wire => netsOf(wires).find(net => net.includes(wire)) || [wire];

  // Every wire lying under the pointer along the same line as the one hit.
  function stackAt(x, y, hit) {
    return wires.filter(wire => {
      if (wire === hit.wire) return true;
      const points = routeWire(wire);
      return points.some((b, i) => {
        if (!i) return false;
        const a = points[i - 1];
        const axis = Math.abs(a.y - b.y) <= 2 ? "horizontal" : Math.abs(a.x - b.x) <= 2 ? "vertical" : null;
        return axis === hit.axis && pointToSegmentDistance({ x, y }, a, b) <= hit.distance + 1;
      });
    });
  }

  // Built once per evaluate, so reading a pin never scans every wire.
  let inputWires = new Map(); // part id -> pin -> wires into it
  let combOrder = [];         // gates sorted so sources come before targets
  let combFanout = new Map(); // gate -> combinational gates it feeds

  function indexWires() {
    inputWires = new Map();
    for (const wire of wires) {
      const id = wire.to.part.id;
      if (!inputWires.has(id)) inputWires.set(id, new Map());
      const pins = inputWires.get(id);
      if (!pins.has(wire.to.pin)) pins.set(wire.to.pin, []);
      pins.get(wire.to.pin).push(wire);
    }

    const virtual = shareLinks();

    const gates = placed.filter(part => part.kind === "gate" && !isSequentialGate(part));
    combFanout = new Map(gates.map(part => [part, []]));
    for (const { from, to } of [...wires, ...virtual]) {
      if (combFanout.has(from.part) && combFanout.has(to.part)) combFanout.get(from.part).push(to.part);
    }
    combOrder = groupLoops(gates);
  }

  // Splits the gates into groups (a feedback loop is one group, any other gate is
  // alone), ordered so that each group comes after everything that feeds it.
  function groupLoops(gates) {
    const number = new Map(), low = new Map(), stack = [], open = new Set(), groups = [];
    const visit = part => {
      number.set(part, number.size);
      low.set(part, number.get(part));
      stack.push(part);
      open.add(part);
      for (const next of combFanout.get(part)) {
        if (!number.has(next)) {
          visit(next);
          low.set(part, Math.min(low.get(part), low.get(next)));
        } else if (open.has(next)) {
          low.set(part, Math.min(low.get(part), number.get(next)));
        }
      }
      if (low.get(part) !== number.get(part)) return;
      const group = stack.splice(stack.lastIndexOf(part));
      for (const member of group) open.delete(member);
      groups.push(group);
    };
    for (const part of gates) if (!number.has(part)) visit(part);
    return groups.reverse();
  }

  // A SEND connector feeds a RECEIVE connector when their joining faces touch.
  function shareLinks() {
    const senders = new Map();
    for (const part of placed) if (part.def === Gates["LINK SEND"]) senders.set(`${part.x},${part.y}`, part);
    const virtual = [];
    for (const part of placed) {
      if (!part.def?.linkReceive) continue;
      // Directions: 0 right, 1 down, 2 left, 3 up. SEND's joining face starts on
      // the right and RECEIVE's on the left; flipping and turning move them.
      const face = (end, start) => ((end.flip ? (6 - start) % 4 : start) + (end.rotation || 0)) % 4;
      const toSender = face(part, 2);
      const [dx, dy] = [[32, 0], [0, 32], [-32, 0], [0, -32]][toSender];
      const found = senders.get(`${part.x + dx},${part.y + dy}`);
      const sender = found && face(found, 0) === (toSender + 2) % 4 ? found : null;
      const shared = sender && inputWires.get(sender.id)?.get("a");
      if (!shared) continue;
      inputWires.set(part.id, new Map([["a", shared]]));
      for (const wire of shared) virtual.push({ from: wire.from, to: { part, pin: "a" } });
    }
    return virtual;
  }

  function readInput(part, pin) {
    const list = inputWires.get(part.id)?.get(pin);
    return !!list && list.some(w => !!w.from.part.values?.[w.from.pin]);
  }

  // Each group is finished before anything it feeds is looked at, so a gate never
  // sees one input updated and the other still old (which made false pulses).
  function settleCombinational() {
    for (const group of combOrder) {
      const members = new Set(group);
      const queue = group.slice();
      const queued = new Set(queue);
      const limit = group.length * 12 + 100; // stops oscillating loops
      for (let i = 0; i < queue.length && i < limit; i++) {
        const part = queue[i];
        queued.delete(part);
        const inputs = {};
        for (const pin in part.def.inputs) inputs[pin] = readInput(part, pin);
        if (part.def.linkReceive) inputs.a = readInput(part, "a");
        const previous = part.values;
        runGate(part, inputs);
        let changed = false;
        for (const pin in part.def.outputs) if (!!previous[pin] !== !!part.values[pin]) changed = true;
        if (!changed) continue;
        // Gates outside this group run later anyway.
        for (const next of combFanout.get(part)) {
          if (members.has(next) && !queued.has(next)) { queued.add(next); queue.push(next); }
        }
      }
    }
  }

  // SET/CLR style inputs: apply at once, repeating until the circuit settles.
  function applyOverrides() {
    const overridable = placed.filter(part => part.def?.applyOverride);
    for (let pass = 0; pass <= overridable.length * 2; pass++) {
      let changed = false;
      for (const part of overridable) {
        const inputs = Object.fromEntries(Object.keys(part.def.inputs).map(pin => [pin, readInput(part, pin)]));
        const q = !!part.state.q, clk = !!part.state.prevClk;
        part.def.applyOverride(inputs, part.state);
        part.values.q = !!part.state.q;
        if (q !== !!part.state.q || clk !== !!part.state.prevClk) changed = true;
      }
      if (!changed) break;
      settleCombinational();
    }
  }

  // Returns true if any output changed, so whatever it feeds can be updated.
  function stepSequentialGates() {
    // Read every input before changing any part, so placement order doesn't matter.
    const sampled = placed
      .filter(part => part.kind === "gate" && isSequentialGate(part))
      .map(part => [part, Object.fromEntries(
        Object.keys(part.def.inputs).map(pin => [pin, readInput(part, pin)])
      )]);
    let changed = false;
    for (const [part, inputs] of sampled) {
      if (part.state.q === undefined) part.state.q = false;
      const before = Object.keys(part.def.outputs).map(pin => !!part.values[pin]).join();

      if (part.name === "D FLIP-FLOP") {
        const clk = !!inputs.clk;
        const prevClk = !!part.state.prevClk;
        if (clk && !prevClk) part.state.q = !!inputs.d;
        part.state.prevClk = clk;
        part.values = { ...inputs, q: !!part.state.q };
      } else if (typeof part.def.updateState === "function") {
        part.def.updateState(inputs, part.state);
        for (const pin of Object.keys(part.def.outputs)) part.values[pin] = !!part.state[pin];
      } else if (typeof part.def.logic === "function") {
        const out = part.def.logic(inputs, part.state);
        part.values = { ...inputs, ...out };
        if ("q" in out) part.state.q = !!out.q;
      }
      if (before !== Object.keys(part.def.outputs).map(pin => !!part.values[pin]).join()) changed = true;
    }
    return changed;
  }

  // Join touching LED tiles of the same colour and share their signal.
  function linkTiles() {
    const tiles = new Map();
    for (const part of placed) if (part.def?.tile) tiles.set(`${part.x},${part.y}`, part);
    const sides = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
    const seen = new Set();
    for (const start of tiles.values()) {
      if (seen.has(start)) continue;
      seen.add(start);
      const group = [start];
      for (let i = 0; i < group.length; i++) {
        const part = group[i];
        let joined = 0;
        for (const [dx, dy, bit] of sides) {
          const next = tiles.get(`${part.x + dx * part.def.width},${part.y + dy * part.def.height}`);
          if (!next || next.def !== part.def) continue;
          joined |= bit;
          if (!seen.has(next)) { seen.add(next); group.push(next); }
        }
        part.values.joined = joined;
      }
      const lit = group.some(part => !!part.values.a !== !!part.invert);
      for (const part of group) part.values.lit = lit;
    }
  }

  function evaluate() {
    indexWires();
    for (const part of placed) {
      if (part.kind === "button" || part.kind === "clock") part.values = { q: !!part.on };
      else if (part.kind === "light" || part.kind === "longlight") part.values = { a: false };
      else if (part.kind === "gate" && isSequentialGate(part)) {
        if (part.state.q === undefined) part.state.q = false;
        part.values = { ...part.values, q: !!part.state.q };
      }
    }

    for (const wire of wires) {
      Object.assign(wire.from, getPinPoint(wire.from.part, wire.from.pin, "output"));
      Object.assign(wire.to, getPinPoint(wire.to.part, wire.to.pin, "input"));
    }

    // Flip-flops and latches check their inputs too, so wire and button changes
    // take effect at once. Repeat while one part's output is still changing another.
    const limit = placed.length + 2;
    for (let pass = 0; pass < limit; pass++) {
      settleCombinational();
      applyOverrides();
      if (!stepSequentialGates()) break;
    }

    for (const part of placed) {
      if (part.kind === "light" || part.kind === "longlight") {
        part.values = { a: readInput(part, "a") };
        continue;
      }
      if (part.kind !== "gate") continue;
      for (const pin of Object.keys(part.def.inputs)) part.values[pin] = readInput(part, pin);
      if (isSequentialGate(part)) {
        for (const pin of Object.keys(part.def.outputs)) part.values[pin] = !!part.state[pin];
      }
    }
    linkTiles();
  }

  // Simulates every clock edge that is due, several per tick for fast clocks.
  // If the computer can't keep up, the clock runs slower; no edge is skipped.
  // Fast clocks use the compiled engine (fastsim.js); it is rebuilt only when
  // the circuit changes.
  let engine = null, engineKey = "", compileMs = 0;
  const numbers = new WeakMap(); // part or def -> number, for the circuit key
  let lastNumber = 0;
  const numberOf = thing => {
    if (!numbers.has(thing)) numbers.set(thing, ++lastNumber);
    return numbers.get(thing);
  };

  function fastEngine(clocks) {
    let key = "";
    for (const part of placed) key += `${numberOf(part)}.${part.def ? numberOf(part.def) : part.kind}${part.invert ? "i" : ""};`;
    for (const [id, pins] of inputWires) {
      for (const [pin, list] of pins) key += `${id}${pin}<${list.map(w => numberOf(w.from.part) + w.from.pin)};`;
    }
    if (key !== engineKey) {
      engineKey = key;
      const started = performance.now();
      try {
        engine = window.FastSim.compile({
          groups: combOrder,
          sequential: placed.filter(part => part.kind === "gate" && isSequentialGate(part)),
          clocks,
          sources: (part, pin) => (inputWires.get(part.id)?.get(pin) || []).map(w => w.from)
        });
      } catch (error) { // fall back to the normal simulator
        console.error(error);
        engine = null;
      }
      compileMs = performance.now() - started;
    }
    return engine;
  }

  const stats = { edges: 0, simMs: 0, frames: 0, since: performance.now(), shown: null };
  const debugBox = document.createElement("pre");
  debugBox.hidden = true;
  debugBox.style.cssText = "position:fixed;z-index:6;right:12px;top:60px;margin:0;padding:10px 12px;border:1px solid #444;border-radius:8px;background:rgba(10,10,10,.9);color:#9fe6a8;font:12px/1.5 monospace;pointer-events:none;";
  document.body.appendChild(debugBox);

  window.addEventListener("keydown", e => {
    if (e.key !== "F3") return;
    e.preventDefault(); // the browser would open its search box
    debugBox.hidden = !debugBox.hidden;
    updateDebug();
  });

  const formatHz = hz => hz >= 1e6 ? `${+(hz / 1e6).toFixed(3)} MHz` : hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz * 10) / 10} Hz`;
  const formatTime = s => s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`
    : s >= 60 ? `${Math.floor(s / 60)} min ${Math.floor(s % 60)} s` : `${Math.ceil(s)} s`;

  function updateDebug() {
    if (debugBox.hidden) return;
    const clocks = placed.filter(part => part.kind === "clock");
    const last = stats.shown || { seconds: 1, fps: 0, edges: 0, load: 0 };
    const target = Math.max(0, ...clocks.map(clock => clock.hz));
    const real = playMode ? Math.min(target, last.edges / last.seconds / 2) : 0;
    const lines = [
      `FPS          ${Math.round(last.fps)}`,
      `Mode         ${playMode ? "play" : "edit"}`,
      `Clock target ${target ? formatHz(target) : "-"}`,
      `Clock real   ${playMode && target ? formatHz(real) : "-"}`,
      `Edges/sec    ${Math.round(last.edges / last.seconds).toLocaleString()}`,
      `Sim load     ${Math.round(last.load * 100)}%`,
      `Engine       ${engine && target > 25 ? "compiled" : "normal"}`,
      `Compile      ${compileMs.toFixed(1)} ms`,
      `Parts        ${placed.length} (${placed.filter(part => part.kind === "gate").length} gates)`,
      `Wires        ${netsOf(wires).length}`,
      `Zoom         ${Math.round(camera.zoom * 100)}%`
    ];
    for (const part of placed) {
      if (!part.def?.screen) continue;
      const total = part.def.cols * part.def.rows, drawn = part.state.drawn || 0;
      lines.push(`Screen       ${part.def.cols} x ${part.def.rows}`,
        `Drawn        ${drawn.toLocaleString()} (${(drawn / total * 100).toFixed(2)}%)`);
      if (real > 0 && drawn < total) lines.push(`Time left    ${formatTime((total - drawn) / real)}`);
    }
    debugBox.textContent = lines.join("\n");
  }

  const countFrame = () => { stats.frames++; requestAnimationFrame(countFrame); };
  requestAnimationFrame(countFrame);
  window.setInterval(() => {
    const now = performance.now(), seconds = (now - stats.since) / 1000;
    stats.shown = { seconds, fps: stats.frames / seconds, edges: stats.edges, load: stats.simMs / 1000 / seconds };
    stats.edges = stats.frames = stats.simMs = 0;
    stats.since = now;
    updateDebug();
  }, 1000);

  function runClocks(clocks, now) {
    const half = clock => 500 / Math.max(0.1, clock.hz);
    for (const clock of clocks) {
      // Don't try to catch up after a pause.
      if (now - clock.lastToggle > half(clock) + 100) clock.lastToggle = now - half(clock);
    }
    const started = performance.now();
    let edges = 0, fast = null;
    // One fast clock: hand the engine thousands of edges at a time.
    if (clocks.length === 1 && clocks[0].hz > 25 && window.FastSim) {
      const clock = clocks[0], step = half(clock);
      const due = Math.floor((now - clock.lastToggle) / step);
      if (due < 1) return 0;
      indexWires();
      const single = fastEngine(clocks);
      if (single) {
        single.load();
        const limit = 7 + Math.random() * 2;
        while (edges < due) {
          // An uneven batch size stops fast counters seeming to stand still.
          const batch = Math.min(due - edges, 200 + Math.floor(Math.random() * 200));
          single.run(batch);
          edges += batch;
          if (performance.now() - started > limit) break;
        }
        single.store();
        clock.lastToggle = edges < due ? now : clock.lastToggle + edges * step;
        stats.edges += edges;
        stats.simMs += performance.now() - started;
        return edges;
      }
    }
    for (;;) {
      let due = Infinity;
      for (const clock of clocks) due = Math.min(due, clock.lastToggle + half(clock));
      if (due > now) break;
      if (!edges) {
        indexWires();
        fast = window.FastSim && clocks.some(clock => clock.hz > 25) ? fastEngine(clocks) : null;
        fast?.load();
      }
      clocks.forEach((clock, i) => {
        if (clock.lastToggle + half(clock) - due > 1e-6) return;
        clock.lastToggle = due;
        if (fast) return fast.toggle(i);
        clock.on = !clock.on;
        clock.values = { q: clock.on };
      });
      if (fast) fast.settle();
      else for (let pass = 0; pass < placed.length + 2; pass++) {
        settleCombinational();
        applyOverrides();
        if (!stepSequentialGates()) break;
      }
      edges++;
      // An uneven stopping point stops fast counters seeming to stand still.
      if ((!fast || edges % 32 === 0) && performance.now() - started > 7 + Math.random() * 2) {
        for (const clock of clocks) clock.lastToggle = Math.max(clock.lastToggle, now - half(clock));
        break;
      }
    }
    fast?.store();
    stats.edges += edges;
    stats.simMs += performance.now() - started;
    return edges;
  }

  let lastShown = 0, unshown = false;
  window.setInterval(() => {
    if (!playMode) return;
    const now = performance.now();
    for (const part of placed) {
      if (part.def?.tick && part.def.tick(!!part.values.a, part.state, now)) unshown = true;
    }
    const clocks = placed.filter(part => part.kind === "clock");
    if (clocks.length && runClocks(clocks, now)) unshown = true;
    // The screen is updated at most once per frame.
    // Not while the camera moves: redrawing would cost the frame rate.
    if (unshown && now - lastShown >= 15 && !(cameraMoving && !placed.some(part => part.def?.tick))) {
      unshown = false;
      lastShown = now;
      evaluate();
      render();
    }
  }, 10);

  function roundedPath(points, path) {
    if (points.length < 2) return;
    const clean = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const prev = clean[clean.length - 1], p = points[i], next = points[i + 1];
      if ((prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y)) continue;
      clean.push(p);
    }
    clean.push(points.at(-1));
    if (clean.length === 2) {
      path.moveTo(clean[0].x, clean[0].y);
      path.lineTo(clean[1].x, clean[1].y);
      return;
    }
    path.moveTo(clean[0].x, clean[0].y);
    for (let i = 1; i < clean.length - 1; i++) {
      const prev = clean[i - 1], p = clean[i], next = clean[i + 1];
      const radius = Math.min(
        UNIT * 0.35,
        Math.hypot(p.x - prev.x, p.y - prev.y) * 0.35,
        Math.hypot(next.x - p.x, next.y - p.y) * 0.35
      );
      const before = {
        x: p.x + ((prev.x - p.x) * radius) / Math.max(1, Math.hypot(prev.x - p.x, prev.y - p.y)),
        y: p.y + ((prev.y - p.y) * radius) / Math.max(1, Math.hypot(prev.x - p.x, prev.y - p.y))
      };
      const after = {
        x: p.x + ((next.x - p.x) * radius) / Math.max(1, Math.hypot(next.x - p.x, next.y - p.y)),
        y: p.y + ((next.y - p.y) * radius) / Math.max(1, Math.hypot(next.x - p.x, next.y - p.y))
      };
      path.lineTo(before.x, before.y);
      path.quadraticCurveTo(p.x, p.y, after.x, after.y);
    }
    path.lineTo(clean.at(-1).x, clean.at(-1).y);
  }

  const wireShapes = new WeakMap(); // route points -> Path2D

  function wireShape(points) {
    let shape = wireShapes.get(points);
    if (!shape) {
      shape = new Path2D();
      roundedPath(points, shape);
      wireShapes.set(points, shape);
    }
    return shape;
  }

  // How far along the segment p -> q is already covered by drawn wire.
  function coveredLength(lines, p, q) {
    const flat = p.y === q.y;
    const list = lines.get(flat ? `h${p.y}` : `v${p.x}`);
    const from = flat ? p.x : p.y, to = flat ? q.x : q.y;
    const sign = Math.sign(to - from);
    let at = from;
    for (let moved = true; moved && list;) {
      moved = false;
      for (const [low, high] of list) {
        const far = sign > 0 ? Math.min(high, to) : Math.max(low, to);
        if (low <= at && at <= high && (far - at) * sign > 0) { at = far; moved = true; }
      }
    }
    return Math.abs(at - from);
  }

  // Distance from p to where drawn wire next begins on the segment p -> q.
  function freeLength(lines, p, q) {
    const flat = p.y === q.y;
    const list = lines.get(flat ? `h${p.y}` : `v${p.x}`) || [];
    const from = flat ? p.x : p.y, to = flat ? q.x : q.y;
    const sign = Math.sign(to - from);
    let free = Math.abs(to - from);
    for (const [low, high] of list) {
      const gap = ((sign > 0 ? low : high) - from) * sign;
      if (gap > 0.01 && gap < free) free = gap;
    }
    return free;
  }

  // The stretches of a route that are not underneath wire already drawn.
  // Each overlaps its neighbour by 12px so corners still join up.
  function uncoveredPieces(lines, points) {
    const at = [0]; // distance along the route of each point
    for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    const ranges = [];
    for (let i = 0; i < points.length - 1; i++) {
      const p = points[i], q = points[i + 1], length = at[i + 1] - at[i];
      const straight = p.x === q.x || p.y === q.y;
      for (let done = 0; done < length - 0.01;) {
        const here = { x: p.x + (q.x - p.x) * done / length, y: p.y + (q.y - p.y) * done / length };
        const covered = straight ? coveredLength(lines, here, q) : 0;
        if (covered > 0.01) { done += covered; continue; }
        const free = straight ? freeLength(lines, here, q) : length - done;
        const start = at[i] + done, last = ranges.at(-1);
        if (last && start - last[1] < 0.02) last[1] = start + free;
        else ranges.push([start, start + free]);
        done += free;
      }
    }
    const pointAt = (i, d) => {
      const t = (d - at[i]) / (at[i + 1] - at[i] || 1);
      return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
    };
    return ranges.map(([from, to]) => {
      from = Math.max(0, from - 12);
      to = Math.min(at.at(-1), to + 12);
      const piece = [];
      for (let i = 0; i < points.length - 1; i++) {
        if (at[i + 1] <= from || at[i] >= to) continue;
        if (!piece.length) piece.push(pointAt(i, Math.max(from, at[i])));
        piece.push(pointAt(i, Math.min(to, at[i + 1])));
      }
      return piece;
    });
  }

  function addLines(lines, points) {
    for (let i = 0; i < points.length - 1; i++) {
      const p = points[i], q = points[i + 1];
      const flat = p.y === q.y;
      if (!flat && p.x !== q.x) continue;
      const key = flat ? `h${p.y}` : `v${p.x}`;
      const a = flat ? p.x : p.y, b = flat ? q.x : q.y;
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push([Math.min(a, b), Math.max(a, b)]);
    }
  }

  // Wires from one output are treated as one: each only contributes the stretch
  // after it splits off. Worked out again only when a route changes.
  const stemCache = new WeakMap(); // wire list -> { version, stems }

  function stemsOf(list) {
    const cached = stemCache.get(list);
    if (cached && cached.version === routeVersion && cached.count === list.length) return cached.stems;
    const nets = new Map();
    const stems = [];
    for (const wire of list) {
      const points = routeWire(wire);
      const net = `${wire.from.part.id}:${wire.from.pin}`;
      if (!nets.has(net)) nets.set(net, new Map());
      for (const piece of uncoveredPieces(nets.get(net), points)) {
        const shape = new Path2D();
        roundedPath(piece, shape);
        stems.push({ wire, shape, box: boxOf(piece) });
      }
      addLines(nets.get(net), points);
    }
    stemCache.set(list, { version: routeVersion, count: list.length, stems });
    return stems;
  }

  // All wires of one state are stroked together. The glow is a wide faint
  // stroke, which is far cheaper than a shadow blur.
  function drawWires(list, view) {
    const off = new Path2D(), on = new Path2D();
    for (const { wire, shape, box } of stemsOf(list)) {
      if (!touches(box, view)) continue;
      (wire.from.part.values?.[wire.from.pin] ? on : off).addPath(shape);
    }
    strokeWires(off, on);
  }

  // Each look of a gate is drawn once, glow included, then copied.
  const sprites = new Map(); // def -> Map(look -> canvas)
  let spriteCount = 0, spriteZoom = 0;
  const PAD = 24;

  function drawCachedGate(part) {
    if (part.def.live) {
      drawGate(ctx, part, part.x, part.y, SIZE);
      return;
    }
    if (camera.zoom !== spriteZoom || spriteCount > 600) {
      sprites.clear();
      spriteCount = 0;
      spriteZoom = camera.zoom;
    }
    const { def } = part;
    let look = `${part.rotation || 0}${part.flip ? "f" : ""}${part.invert ? "i" : ""}:`;
    for (const pin in def.inputs) look += part.values[pin] ? 1 : 0;
    for (const pin in def.outputs) look += part.values[pin] ? 1 : 0;
    window.hideTilePins = playMode;
    if (def.tile) look += `:${playMode}:${!!part.values.lit}:${part.values.joined || 0}`;
    if (def.delay) look += `:${part.state.delay ?? ""}`;
    if (!sprites.has(def)) sprites.set(def, new Map());
    const size = Math.max(def.width || SIZE, def.height || SIZE) + PAD * 2;
    let sprite = sprites.get(def).get(look);
    if (!sprite) {
      sprite = document.createElement("canvas");
      sprite.width = sprite.height = Math.ceil(size * camera.zoom);
      const g = sprite.getContext("2d");
      g.scale(camera.zoom, camera.zoom);
      drawGate(g, part, (size - (def.width || SIZE)) / 2, (size - (def.height || SIZE)) / 2, SIZE);
      sprites.get(def).set(look, sprite);
      spriteCount++;
    }
    const [cx, cy] = gateCentre(part);
    ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
  }

  function drawButton(part) {
    ctx.fillStyle = "#111"; ctx.strokeStyle = "#777"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(part.x, part.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = part.on ? "#fff" : "#555";
    ctx.shadowBlur = part.on ? 14 : 0; ctx.shadowColor = "#fff";
    ctx.beginPath(); ctx.arc(part.x, part.y, 12, 0, Math.PI * 2); ctx.fill();
    let px = part.x + 24, py = part.y;
    [px, py] = placePoint(part, part.x, part.y, px, py);
    ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
  }

  function drawLight(part) {
    const on = !!part.values?.a;
    ctx.fillStyle = "#111"; ctx.strokeStyle = "#777"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(part.x, part.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = on ? "#ffe100" : "#554b00";
    ctx.shadowBlur = on ? 16 : 0; ctx.shadowColor = "#ffe100";
    ctx.beginPath(); ctx.arc(part.x, part.y, 12, 0, Math.PI * 2); ctx.fill();
    let px = part.x - 24, py = part.y;
    [px, py] = placePoint(part, part.x, part.y, px, py);
    ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
  }

  function drawLongLight(part) {
    const on = !!part.values?.a;
    ctx.save();
    ctx.translate(part.x, part.y);
    ctx.rotate(((part.rotation || 0) * Math.PI) / 4);
    ctx.fillStyle = on ? "#ffe100" : "#554b00";
    ctx.shadowBlur = on ? 16 : 0; ctx.shadowColor = "#ffe100";
    ctx.beginPath();
    ctx.moveTo(-BAR_HALF, 0);
    ctx.lineTo(-BAR_HALF + 6, -6);
    ctx.lineTo(BAR_HALF - 6, -6);
    ctx.lineTo(BAR_HALF, 0);
    ctx.lineTo(BAR_HALF - 6, 6);
    ctx.lineTo(-BAR_HALF + 6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    if (!playMode) {
      ctx.fillStyle = "#111"; ctx.strokeStyle = "#aaa"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  function drawClock(part) {
    ctx.fillStyle = "#111"; ctx.strokeStyle = "#777"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(part.x, part.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = part.on ? "#62b7ff" : "#35566f";
    ctx.shadowBlur = part.on ? 10 : 0; ctx.shadowColor = "#62b7ff";
    ctx.beginPath(); ctx.moveTo(part.x, part.y);
    ctx.arc(part.x, part.y, 10, -Math.PI / 2, -Math.PI / 2 + (part.on ? Math.PI : 0), false);
    ctx.stroke(); ctx.shadowBlur = 0;
    let px = part.x + 24, py = part.y;
    [px, py] = placePoint(part, part.x, part.y, px, py);
    ctx.fillStyle = part.on ? "#62b7ff" : "#35566f";
    ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#b8dfff"; ctx.font = "9px monospace"; ctx.textAlign = "center";
    ctx.fillText(formatHz(part.hz), part.x, part.y + 32);
  }

  function drawHoverControls(part) {
    if (isNote(part)) return;
    const b = bounds(part);
    ctx.save();
    if (part.kind === "gate" && !part.def.draw) {
      const labelNames = {};
      if (part.name === "SR LATCH") Object.assign(labelNames, { set: "SET", reset: "RESET", q: "READ" });
      if (part.name === "D FLIP-FLOP") Object.assign(labelNames, { d: "D", clk: "CLK", q: "READ" });
      for (const [pin, rel] of Object.entries(part.def.inputs)) {
        let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
        [px, py] = placePoint(part, ...gateCentre(part), px, py);
        ctx.font = "bold 10px monospace"; const right = pinDir(part, pin, "input") === 0;
        ctx.textAlign = right ? "left" : "right"; ctx.fillStyle = "#ddd";
        ctx.fillText(labelNames[pin] || pin.toUpperCase(), px + (right ? 8 : -8), py + 4);
      }
      for (const [pin, rel] of Object.entries(part.def.outputs)) {
        let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
        [px, py] = placePoint(part, ...gateCentre(part), px, py);
        ctx.font = "bold 10px monospace"; const right = pinDir(part, pin, "output") === 0;
        ctx.textAlign = right ? "left" : "right"; ctx.fillStyle = "#ddd";
        ctx.fillText(labelNames[pin] || pin.toUpperCase(), px + (right ? 8 : -8), py + 4);
      }
    }
    if (part.kind === "clock") {
      ctx.fillStyle = "rgba(17,17,17,.96)"; ctx.strokeStyle = "#777"; ctx.lineWidth = 1;
      ctx.fillRect(b.x + b.w - 96, b.y - 34, 100, 28); ctx.strokeRect(b.x + b.w - 96, b.y - 34, 100, 28);
      ctx.fillStyle = "#ddd"; ctx.font = "bold 12px monospace"; ctx.textAlign = "center";
      ctx.fillText("−", b.x + b.w - 84, b.y - 15);
      ctx.fillText("R", b.x + b.w - 58, b.y - 15);
      ctx.fillText("▯", b.x + b.w - 33, b.y - 15);
      ctx.fillText("+", b.x + b.w - 8, b.y - 15);
      ctx.restore();
      return;
    }
    ctx.fillStyle = "rgba(17,17,17,.96)"; ctx.strokeStyle = "#777"; ctx.lineWidth = 1;
    ctx.fillRect(b.x + b.w - 54, b.y - 34, 58, 28); ctx.strokeRect(b.x + b.w - 54, b.y - 34, 58, 28);
    ctx.fillStyle = "#ddd"; ctx.font = "bold 13px monospace"; ctx.textAlign = "center";
    ctx.fillText("R", b.x + b.w - 39, b.y - 15);
    ctx.strokeRect(b.x + b.w - 19, b.y - 27, 13, 14);
    ctx.beginPath();
    ctx.moveTo(b.x + b.w - 17, b.y - 24); ctx.lineTo(b.x + b.w - 8, b.y - 24);
    ctx.moveTo(b.x + b.w - 15, b.y - 21); ctx.lineTo(b.x + b.w - 10, b.y - 21);
    ctx.moveTo(b.x + b.w - 14, b.y - 20); ctx.lineTo(b.x + b.w - 14, b.y - 15);
    ctx.moveTo(b.x + b.w - 11, b.y - 20); ctx.lineTo(b.x + b.w - 11, b.y - 15);
    ctx.stroke();
    ctx.restore();
  }

  // Many events can arrive per screen refresh; draw only once for all of them.
  let framePending = false;
  function render() {
    tilesStale = true;
    if (cameraMoving) return; // drawn when the camera settles
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(() => { framePending = false; drawFrame(); });
  }

  // The visible part of the board, with room for glows.
  function viewRect() {
    return {
      x: -camera.x / camera.zoom - 40, y: -camera.y / camera.zoom - 40,
      w: canvas.width / camera.zoom + 80, h: canvas.height / camera.zoom + 80
    };
  }

  function drawPart(part) {
    if (part.kind === "gate") {
      drawCachedGate(part);
      if (part.def?.partKind === "key-button") window.KeyButton?.drawOverlay(ctx, part, SIZE);
    }
    if (part.kind === "button") drawButton(part);
    if (part.kind === "light") drawLight(part);
    if (part.kind === "longlight") drawLongLight(part);
    if (part.kind === "clock") drawClock(part);
    if (part.kind === "text") drawText(part);
  }

  function drawParts(parts, view) {
    for (const part of parts) if (part.kind === "box") drawBox(part.x, part.y, part.w, part.h);
    for (const part of parts) {
      if (part.kind === "box" || (part.kind !== "text" && !touches(bounds(part), view))) continue;
      drawPart(part);
    }
  }

  function drawOverlaps(parts) {
    for (const part of parts) {
      const m = maskFor(part);
      ctx.drawImage(m.canvas, part.x + m.dx, part.y + m.dy);
    }
  }

  function drawSelection() {
    ctx.save();
    ctx.strokeStyle = "#ffd84a"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    for (const part of selectedParts) {
      const b = bounds(part);
      ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
    }
    ctx.restore();
  }

  // ---- dragging: paint the still parts once, then only redraw what moves ----
  const LIVE_ROUTE_LIMIT = 24; // more connections than this are stretched instead

  function startScene() {
    const moving = new Set(dragParts.map(d => d.part));
    const still = placed.filter(part => !moving.has(part));
    const [lead, leadX, leadY] = [dragParts[0].part, dragParts[0].x, dragParts[0].y];
    const scene = {
      moving, still, lead, leadX, leadY,
      size: `${placed.length},${wires.length}`,
      inner: [], outer: [], stillWires: [], lines: new Map(), used: new Map(), blocked: new Map(),
      layer: document.createElement("canvas"), view: ""
    };
    for (const wire of wires) {
      const points = routeWire(wire);
      const from = moving.has(wire.from.part), to = moving.has(wire.to.part);
      if (from && to) scene.inner.push(wire);
      else if (from || to) scene.outer.push({ wire, path: toPath(simplify(points)) });
      else {
        scene.stillWires.push(wire);
        occupy(scene.used, points, `${wire.from.part.id}:${wire.from.pin}`);
      }
    }
    const solid = still.filter(part => !isNote(part));
    scene.grid = buildGrid(solid);
    scene.routeGrid = buildGrid(solid.filter(part => part.kind !== "longlight"));
    // Where the still layer already has wire, so live wires do not paint over it.
    for (const wire of scene.stillWires) {
      const net = `${wire.from.part.id}:${wire.from.pin}`;
      if (!scene.lines.has(net)) scene.lines.set(net, new Map());
      addLines(scene.lines.get(net), routeWire(wire));
    }
    scene.innerStems = stemsOf(scene.inner);
    const hit = collidingParts();
    scene.overlaps = still.filter(part => hit.has(part) && !isNote(part));
    return scene;
  }

  function paintLayer(scene) {
    const screen = ctx;
    scene.layer.width = canvas.width;
    scene.layer.height = canvas.height;
    ctx = scene.layer.getContext("2d");
    drawGrid();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);
    const view = viewRect();
    for (const part of scene.still) if (part.kind === "box") drawBox(part.x, part.y, part.w, part.h);
    drawWires(scene.stillWires, view);
    drawParts(scene.still.filter(part => part.kind !== "box"), view);
    drawOverlaps(scene.overlaps);
    ctx = screen;
  }

  function strokeWires(off, on) {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#555"; ctx.lineWidth = 2; ctx.stroke(off);
    ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.lineWidth = 8; ctx.stroke(on);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke(on);
  }

  // A wire with one end moving: routed properly while there are only a few.
  function liveRoute(scene, { wire, path }, trunk) {
    const start = getPinPoint(wire.from.part, wire.from.pin, "output");
    const end = getPinPoint(wire.to.part, wire.to.pin, "input");
    const fitted = (wire.path || scene.outer.length > LIVE_ROUTE_LIMIT) && manualRoute(wire.path || path, start, end);
    if (fitted) return fitted;
    loose = [wire.from.part, wire.to.part].filter(part => scene.moving.has(part));
    const points = findRoute(
      start, end,
      pinDir(wire.from.part, wire.from.pin, "output"), pinDir(wire.to.part, wire.to.pin, "input"),
      scene.used, `${wire.from.part.id}:${wire.from.pin}`, scene.outer.length > LIVE_ROUTE_LIMIT, trunk
    );
    loose = [];
    return points;
  }

  function drawDragFrame() {
    if (!dragScene || dragScene.size !== `${placed.length},${wires.length}`) dragScene = startScene();
    const scene = dragScene;
    const viewKey = `${camera.x},${camera.y},${camera.zoom},${canvas.width},${canvas.height}`;
    if (scene.view !== viewKey) { scene.view = viewKey; paintLayer(scene); }
    ctx.drawImage(scene.layer, 0, 0);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);
    const view = viewRect();

    const off = new Path2D(), on = new Path2D();
    const pathFor = wire => wire.from.part.values?.[wire.from.pin] ? on : off;

    // Wires between two moving parts keep their shape and simply slide.
    const slide = new DOMMatrix().translate(scene.lead.x - scene.leadX, scene.lead.y - scene.leadY);
    for (const { wire, shape } of scene.innerStems) pathFor(wire).addPath(shape, slide);

    const gridNow = [partGrid, blockedCache];
    [partGrid, blockedCache] = [scene.routeGrid, scene.blocked];
    const trunks = new Map(), drawn = new Map();
    for (const job of scene.outer) {
      const net = `${job.wire.from.part.id}:${job.wire.from.pin}`;
      if (!trunks.has(net)) {
        trunks.set(net, new Map());
        drawn.set(net, new Map([...(scene.lines.get(net) || [])].map(([key, list]) => [key, list.slice()])));
      }
      const points = liveRoute(scene, job, trunks.get(net));
      addToTrunk(trunks.get(net), points);
      for (const piece of uncoveredPieces(drawn.get(net), points)) roundedPath(piece, pathFor(job.wire));
      addLines(drawn.get(net), points);
    }
    strokeWires(off, on);
    [partGrid, blockedCache] = gridNow;

    drawParts(scene.moving, view);

    const red = new Set();
    for (const part of scene.moving) {
      if (isNote(part)) continue;
      eachBucket(bounds(part), 8, key => {
        for (const other of scene.grid.get(key) || []) {
          if (overlap(part, other)) red.add(part).add(other);
        }
      });
    }
    drawOverlaps(red);
    drawSelection();
    ctx.restore();
  }

  function drawFrame() {
    if (held && dragMoved) return drawDragFrame();
    dragScene = null;
    drawGrid();
    evaluate();

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    refreshRoutes();
    const view = viewRect();
    for (const part of placed) if (part.kind === "box") drawBox(part.x, part.y, part.w, part.h);
    drawWires(wires, view);
    drawParts(placed.filter(part => part.kind !== "box"), view);
    if (tool?.first && hoverPoint) {
      const [ax, ay] = tool.first;
      drawBox(ax, ay, Math.round(hoverPoint[0] / 8) * 8 - ax, Math.round(hoverPoint[1] / 8) * 8 - ay);
    }
    if (!playMode) {
      for (const part of collidingParts()) {
        const m = maskFor(part);
        ctx.drawImage(m.canvas, part.x + m.dx, part.y + m.dy);
      }
      if (selectedWires.length) {
        ctx.save();
        ctx.strokeStyle = "#ffd84a"; ctx.lineWidth = 4; ctx.setLineDash([8, 5]);
        const marked = new Path2D();
        const live = new Set(wires);
        for (const wire of selectedWires) if (live.has(wire)) marked.addPath(wireShape(routeWire(wire)));
        ctx.stroke(marked);
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = "#ffd84a"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.shadowBlur = 8; ctx.shadowColor = "#ffd84a";
      for (const part of selectedParts) {
        const b = bounds(part);
        ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
      }
      ctx.restore();

      const marked = bulk ? { part: bulk.part, pin: bulk.pins[bulk.index] } : bulkFirst;
      if (marked && placed.includes(marked.part) && marked.pin in marked.part.def.outputs) {
        const p = getPinPoint(marked.part, marked.pin, "output");
        ctx.save();
        ctx.strokeStyle = "#ffd84a"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }

      if (boxSelect) {
        const rx = Math.min(boxSelect.startX, boxSelect.curX);
        const ry = Math.min(boxSelect.startY, boxSelect.curY);
        const rw = Math.abs(boxSelect.curX - boxSelect.startX);
        const rh = Math.abs(boxSelect.curY - boxSelect.startY);
        ctx.save();
        ctx.fillStyle = "rgba(98, 183, 255, 0.14)";
        ctx.strokeStyle = "#62b7ff";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
      }
    }
    if (!playMode && (hoverPart || selectedPart)) drawHoverControls(hoverPart || selectedPart);
    ctx.restore();
  }

  // ---- image export ----
  const EXPORT_PRESETS = [
    ["720p", 1280, 720], ["1080p", 1920, 1080], ["1440p", 2560, 1440],
    ["4K", 3840, 2160], ["5K", 5120, 2880], ["8K", 7680, 4320],
    ["Square", 4096, 4096], ["Phone", 1080, 1920]
  ];
  const MAX_SIDE = 16384;
  let exportSize = [1920, 1080]; // remembered between exports

  // Redraws the board at the new size (not a stretched screenshot). Everything on
  // screen is kept; a different shape shows a bit more board around it.
  function exportImage(width, height) {
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const g = output.getContext("2d");
    if (!g) return void (status.textContent = "That size is too big for this browser");

    const screen = ctx, saved = { ...camera };
    const scale = Math.min(width / canvas.width, height / canvas.height);
    try {
      refreshRoutes();
      ctx = g;
      camera.zoom = saved.zoom * scale;
      camera.x = saved.x * scale + (width - canvas.width * scale) / 2;
      camera.y = saved.y * scale + (height - canvas.height * scale) / 2;
      drawGrid(Math.max(1, scale));
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);
      const view = {
        x: -camera.x / camera.zoom - 40, y: -camera.y / camera.zoom - 40,
        w: width / camera.zoom + 80, h: height / camera.zoom + 80
      };
      for (const part of placed) if (part.kind === "box") drawBox(part.x, part.y, part.w, part.h);
      drawWires(wires, view);
      drawParts(placed.filter(part => part.kind !== "box"), view);
    } finally {
      ctx = screen;
      Object.assign(camera, saved);
      render();
    }

    output.toBlob(blob => {
      if (!blob) return void (status.textContent = "Export failed: try a smaller size");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `circuit-${width}x${height}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      status.textContent = `Exported ${width} × ${height} PNG`;
    }, "image/png");
  }

  function askExport() {
    closeValueBox();
    const form = document.createElement("form");
    form.style.cssText = "position:fixed;z-index:6;left:50%;top:70px;transform:translateX(-50%);display:flex;gap:8px;align-items:center;padding:10px 12px;border:1px solid #777;border-radius:8px;background:#111;color:#ddd;font:12px monospace;";
    const field = "background:#000;color:#fff;border:1px solid #555;font:inherit;padding:3px";
    const options = EXPORT_PRESETS.map(([name, w, h], i) => `<option value="${i}">${name} (${w}×${h})</option>`).join("");
    form.innerHTML = `<select style="${field}">${options}<option value="screen">Screen size</option><option value="custom">Custom</option></select>` +
      `<input name="w" type="number" min="16" max="${MAX_SIDE}" required style="width:72px;${field}"> × ` +
      `<input name="h" type="number" min="16" max="${MAX_SIDE}" required style="width:72px;${field}"> <button>Export PNG</button>`;
    const select = form.querySelector("select"), [w, h] = form.querySelectorAll("input");
    [w.value, h.value] = exportSize;
    const match = EXPORT_PRESETS.findIndex(p => p[1] === exportSize[0] && p[2] === exportSize[1]);
    select.value = match < 0 ? "custom" : String(match);
    select.addEventListener("change", () => {
      if (select.value === "screen") [w.value, h.value] = [canvas.width, canvas.height];
      else if (select.value !== "custom") [w.value, h.value] = EXPORT_PRESETS[select.value].slice(1);
    });
    form.addEventListener("input", e => { if (e.target !== select) select.value = "custom"; });
    // Keep typing here from triggering board shortcuts.
    form.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Escape") closeValueBox();
    });
    form.addEventListener("submit", e => {
      e.preventDefault();
      exportSize = [Math.round(+w.value), Math.round(+h.value)];
      closeValueBox();
      exportImage(...exportSize);
    });
    document.body.appendChild(form);
    valueBox = form;
    select.focus();
  }

  // ---- camera movement: blit cached tiles instead of redrawing the board ----
  const TILE = 256, TILE_LIMIT = 320, TILE_BUCKET = 512, TILE_BUDGET = 6, SETTLE = 180;
  const tiles = new Map();
  const snapshot = document.createElement("canvas");
  let snapshotView = null, tileZoom = 1, index = null, tilesStale = true;
  let cameraMoving = false, lastMove = 0, lastZoomAt = 0, lastZoom = 1;

  // Call BEFORE changing the camera.
  function moveCamera() {
    lastMove = performance.now();
    if (cameraMoving) return;
    cameraMoving = true;
    lastZoom = camera.zoom;
    // What is on screen now, shown wherever tiles are not ready yet.
    snapshot.width = canvas.width;
    snapshot.height = canvas.height;
    snapshot.getContext("2d").drawImage(canvas, 0, 0);
    snapshotView = { ...camera };
    if (tilesStale) { tiles.clear(); index = null; tilesStale = false; tileZoom = camera.zoom; }
    requestAnimationFrame(cameraFrame);
  }

  // Which parts and wire pieces are in which area of the board.
  function buildIndex() {
    const map = new Map();
    const add = (box, list, item) => {
      for (let x = Math.floor((box.x - 40) / TILE_BUCKET); x <= Math.floor((box.x + box.w + 40) / TILE_BUCKET); x++) {
        for (let y = Math.floor((box.y - 40) / TILE_BUCKET); y <= Math.floor((box.y + box.h + 40) / TILE_BUCKET); y++) {
          const key = `${x},${y}`;
          if (!map.has(key)) map.set(key, { parts: [], stems: [] });
          map.get(key)[list].push(item);
        }
      }
    };
    const boxes = [];
    for (const part of placed) {
      if (part.kind === "box") boxes.push(part);
      else add(bounds(part), "parts", part);
    }
    for (const stem of stemsOf(wires)) add(stem.box, "stems", stem);
    return { map, boxes };
  }

  function paintTile(tx, ty) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = TILE;
    const screen = ctx, saved = { ...camera };
    const size = TILE / tileZoom, view = { x: tx * size, y: ty * size, w: size, h: size };
    const parts = new Set(), stems = new Set();
    for (let x = Math.floor(view.x / TILE_BUCKET); x <= Math.floor((view.x + size) / TILE_BUCKET); x++) {
      for (let y = Math.floor(view.y / TILE_BUCKET); y <= Math.floor((view.y + size) / TILE_BUCKET); y++) {
        const found = index.map.get(`${x},${y}`);
        if (!found) continue;
        for (const part of found.parts) parts.add(part);
        for (const stem of found.stems) stems.add(stem);
      }
    }
    try {
      ctx = tile.getContext("2d");
      Object.assign(camera, { x: -tx * TILE, y: -ty * TILE, zoom: tileZoom });
      drawGrid();
      ctx.translate(camera.x, camera.y);
      ctx.scale(tileZoom, tileZoom);
      for (const part of index.boxes) drawBox(part.x, part.y, part.w, part.h);
      const off = new Path2D(), on = new Path2D();
      for (const { wire, shape } of stems) (wire.from.part.values?.[wire.from.pin] ? on : off).addPath(shape);
      strokeWires(off, on);
      const glow = { x: view.x - 40, y: view.y - 40, w: size + 80, h: size + 80 };
      for (const part of parts) if (touches(bounds(part), glow)) drawPart(part);
    } finally {
      ctx = screen;
      Object.assign(camera, saved);
    }
    return tile;
  }

  function cameraFrame() {
    const now = performance.now();
    if (!isPanning && now - lastMove > SETTLE) {
      cameraMoving = false;
      const changed = tilesStale;
      if (changed) { tiles.clear(); index = null; snapshot.width = snapshot.height = 0; }
      drawFrame(); // the normal, full picture
      tilesStale = changed;
      return;
    }
    requestAnimationFrame(cameraFrame);
    if (camera.zoom !== lastZoom) { lastZoom = camera.zoom; lastZoomAt = now; }
    // While the wheel is turning, stretch what we have; sharpen once it pauses.
    const zooming = now - lastZoomAt < 100;
    if (!zooming && tileZoom !== camera.zoom) { tiles.clear(); tileZoom = camera.zoom; }

    ctx.fillStyle = "#090909";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const k = camera.zoom / snapshotView.zoom;
    ctx.drawImage(snapshot, camera.x - snapshotView.x * k, camera.y - snapshotView.y * k,
      snapshot.width * k, snapshot.height * k);

    const step = TILE * camera.zoom / tileZoom;
    const missing = [];
    for (let tx = Math.floor(-camera.x / step); tx * step + camera.x < canvas.width; tx++) {
      for (let ty = Math.floor(-camera.y / step); ty * step + camera.y < canvas.height; ty++) {
        const key = `${tx},${ty}`, tile = tiles.get(key);
        if (tile) ctx.drawImage(tile, camera.x + tx * step, camera.y + ty * step, step, step);
        else missing.push([tx, ty, key]);
      }
    }
    if (zooming || !missing.length) return;
    // Paint a few new tiles each frame, so movement never waits for all of them.
    index ||= buildIndex();
    const started = performance.now();
    for (const [tx, ty, key] of missing) {
      const tile = paintTile(tx, ty);
      tiles.set(key, tile);
      ctx.drawImage(tile, camera.x + tx * step, camera.y + ty * step, step, step);
      if (performance.now() - started > TILE_BUDGET) break;
    }
    while (tiles.size > TILE_LIMIT) tiles.delete(tiles.keys().next().value);
  }

  // Small in-page number box (window.prompt is unavailable in some app shells).
  let valueBox = null;

  function closeValueBox() {
    valueBox?.remove();
    valueBox = null;
  }

  function askNumber(label, current, min, max, apply) {
    closeValueBox();
    const form = document.createElement("form");
    form.style.cssText = "position:fixed;z-index:6;left:50%;top:70px;transform:translateX(-50%);padding:10px 12px;border:1px solid #777;border-radius:8px;background:#111;color:#ddd;font:12px monospace;";
    form.noValidate = true;
    form.innerHTML = `<label>${label} (${min}-${max}) <input inputmode="decimal" style="width:64px;background:#000;color:#fff;border:1px solid #555;font:inherit;padding:3px"></label> <button>OK</button>`;
    const input = form.querySelector("input");
    input.value = current;
    form.addEventListener("submit", e => {
      e.preventDefault();
      const value = Number(input.value);
      if (input.value.trim() === "" || !Number.isFinite(value) || value < min || value > max) {
        status.textContent = `Enter a number from ${min} to ${max}`;
        input.select();
        return;
      }
      closeValueBox();
      apply(value);
    });
    // Keep typing away from the game's keyboard shortcuts.
    form.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Escape") closeValueBox();
    });
    document.body.appendChild(form);
    valueBox = form;
    input.focus();
    input.select();
  }

  // Number box with a Hz / kHz / MHz list.
  function askClock(current, apply) {
    closeValueBox();
    const form = document.createElement("form");
    form.style.cssText = "position:fixed;z-index:6;left:50%;top:70px;transform:translateX(-50%);padding:10px 12px;border:1px solid #777;border-radius:8px;background:#111;color:#ddd;font:12px monospace;";
    form.noValidate = true;
    const field = "background:#000;color:#fff;border:1px solid #555;font:inherit;padding:3px";
    form.innerHTML = `<label>Clock speed <input inputmode="decimal" style="width:72px;${field}"></label> <select style="${field}"><option value="1">Hz</option><option value="1000">kHz</option><option value="1000000">MHz</option></select> <button>OK</button>`;
    const input = form.querySelector("input"), unit = form.querySelector("select");
    const scale = current >= 1e6 ? 1e6 : current >= 1000 ? 1000 : 1;
    unit.value = String(scale);
    input.value = +(current / scale).toFixed(4);
    form.addEventListener("submit", e => {
      e.preventDefault();
      const hz = Number(input.value) * Number(unit.value);
      if (input.value.trim() === "" || !Number.isFinite(hz) || hz < 0.1 || hz > 1e6) {
        status.textContent = "Enter a speed from 0.1 Hz to 1 MHz";
        input.select();
        return;
      }
      closeValueBox();
      apply(hz);
    });
    form.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Escape") closeValueBox();
    });
    document.body.appendChild(form);
    valueBox = form;
    input.focus();
    input.select();
  }

  function askText(current, apply) {
    closeValueBox();
    const form = document.createElement("form");
    form.style.cssText = "position:fixed;z-index:6;left:50%;top:70px;transform:translateX(-50%);padding:10px 12px;border:1px solid #777;border-radius:8px;background:#111;color:#ddd;font:12px monospace;";
    form.innerHTML = `<label>Text <input style="width:220px;background:#000;color:#fff;border:1px solid #555;font:inherit;padding:3px"></label> <button>OK</button>`;
    const input = form.querySelector("input");
    input.value = current;
    form.addEventListener("submit", e => {
      e.preventDefault();
      const text = input.value.trim();
      closeValueBox();
      if (text) apply(text);
      render();
    });
    form.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Escape") closeValueBox();
    });
    document.body.appendChild(form);
    valueBox = form;
    input.focus();
    input.select();
  }

  function setBits(part, bits) {
    if (!placed.includes(part) || bits === part.def.bits) return;
    pushHistory();
    part.def = window.makeCoderDef(part.def.coder, bits);
    part.values = {};
    for (let i = wires.length - 1; i >= 0; i--) {
      const { from, to } = wires[i];
      if ((from.part === part && !(from.pin in part.def.outputs)) ||
          (to.part === part && !(to.pin in part.def.inputs))) wires.splice(i, 1);
    }
    status.textContent = `${part.name}: ${bits} bit${bits === 1 ? "" : "s"}`;
    render();
  }

  function setScreen(part, cols, rows) {
    if (!placed.includes(part) || (cols === part.def.cols && rows === part.def.rows)) return;
    pushHistory();
    part.def = window.makeScreenDef(cols, rows);
    part.state = { cols, rows };
    part.values = {};
    for (let i = wires.length - 1; i >= 0; i--) {
      if (wires[i].to.part === part && !(wires[i].to.pin in part.def.inputs)) wires.splice(i, 1);
    }
    status.textContent = `${part.name}: ${cols} x ${rows} pixels`;
    render();
  }

  // ---- bulk wiring: Alt+click the first and last output, then click inputs ----
  let bulkFirst = null; // first output picked
  let bulk = null; // { part, pins, index, per, done }

  function endBulk(message) {
    bulkFirst = bulk = null;
    if (message) status.textContent = message;
    render();
  }

  function bulkStatus() {
    status.textContent = `${bulk.pins[bulk.index].toUpperCase()}: click input ${bulk.done + 1} of ${bulk.per} (Esc stops)`;
  }

  function pickBulk(hit) {
    if (!bulkFirst || bulkFirst.part !== hit.part) {
      bulkFirst = hit; bulk = null;
      status.textContent = "Alt+click the last output";
      return render();
    }
    const all = Object.keys(hit.part.def.outputs);
    const a = all.indexOf(bulkFirst.pin), b = all.indexOf(hit.pin);
    const pins = all.slice(Math.min(a, b), Math.max(a, b) + 1);
    if (b < a) pins.reverse();
    const part = hit.part;
    askNumber("Inputs per output", 1, 1, 256, per => {
      if (!placed.includes(part) || !pins.every(pin => pin in part.def.outputs)) return endBulk("Cancelled");
      bulk = { part, pins, index: 0, per: Math.round(per), done: 0 };
      bulkFirst = null;
      bulkStatus();
      render();
    });
    render();
  }

  function bulkClick(hit) {
    const pin = bulk.pins[bulk.index];
    if (!placed.includes(bulk.part) || !(pin in bulk.part.def.outputs)) return endBulk("Cancelled");
    if (hit?.kind !== "input" || hit.part === bulk.part) return bulkStatus();
    const from = findOutput(bulk.part, pin);
    if (linked(from, hit)) { status.textContent = "Already connected"; return; }
    pushHistory();
    wires.push({ from, to: hit, path: null });
    if (++bulk.done === bulk.per) {
      bulk.done = 0;
      if (++bulk.index === bulk.pins.length) return endBulk("All outputs connected");
    }
    bulkStatus();
    render();
  }

  // An output pin as findPartPoint would return it.
  function findOutput(part, pin) {
    return { part, pin, kind: "output", ...getPinPoint(part, pin, "output") };
  }

  function editValue(part) {
    if (part.def?.screen) {
      askNumber("Width in pixels", part.def.cols, 1, 4096, cols => {
        askNumber("Height in pixels", part.def.rows, 1, 4096, rows => setScreen(part, Math.round(cols), Math.round(rows)));
      });
      return;
    }
    if (part.kind === "text") {
      askText(part.text, text => {
        if (!placed.includes(part)) return;
        pushHistory();
        part.text = text;
      });
      return;
    }
    if (part.kind === "clock") {
      askClock(part.hz, hz => {
        if (!placed.includes(part)) return;
        pushHistory();
        part.hz = hz;
        part.lastToggle = performance.now();
        status.textContent = `Clock: ${formatHz(hz)}`;
        render();
      });
    } else if (part.def?.delay) {
      const { min, max } = part.def.delay;
      askNumber("Delay (seconds)", part.state.delay ?? 0.5, min, max, seconds => {
        if (!placed.includes(part)) return;
        pushHistory();
        part.state.delay = seconds;
        status.textContent = `Delay: ${seconds} s`;
        render();
      });
    } else if (part.def?.coder) {
      askNumber("Bits", part.def.bits, 1, 10, bits => setBits(part, Math.round(bits)));
    }
  }

  canvas.addEventListener("dblclick", e => {
    if (playMode) return;
    const [x, y] = getPosition(e);
    const part = placed.findLast(p => contains(p, x, y));
    if (part) return editValue(part);
    const segment = findWireSegment(x, y);
    if (segment?.wire.path) {
      pushHistory();
      segment.wire.path = null;
      status.textContent = "Wire auto-routed";
      render();
    }
  });
  canvas.addEventListener("mousedown", closeValueBox);

  function adjustClock(part, amount) {
    if (part.kind !== "clock") return;
    // The buttons move in bigger steps as the clock gets faster.
    const scale = 10 ** Math.max(-1, Math.floor(Math.log10(amount < 0 ? part.hz * 0.999 : part.hz)) - 1);
    part.hz = Math.round(Math.min(1000000, Math.max(0.1, part.hz + Math.sign(amount) * scale)) * 10) / 10;
    part.lastToggle = performance.now();
    status.textContent = `Clock: ${formatHz(part.hz)}`;
    render();
  }

  // ---- replace (I): swap the selected parts for one picked from the menu ----
  let replacing = null; // parts waiting to be swapped

  function startReplace() {
    const targets = (selectedParts.length ? selectedParts : [hoverPart || selectedPart])
      .filter(part => part && !isNote(part));
    if (!targets.length) { status.textContent = "Select a part first"; return; }
    endTool();
    replacing = targets;
    status.textContent = `Replace ${targets.length} part${targets.length === 1 ? "" : "s"}: click one in the menu (Esc cancels)`;
  }

  function pinNames(part, side) {
    if (part.kind === "gate") return Object.keys(part.def[side]);
    if (side === "outputs") return part.kind === "button" || part.kind === "clock" ? ["q"] : [];
    return part.kind === "light" || part.kind === "longlight" ? ["a"] : [];
  }

  // Old pin -> new pin: same name first, then same position, then any spare.
  function mapPins(oldPins, newPins, connected) {
    const map = new Map();
    const free = new Set(newPins);
    for (const pin of connected) {
      if (free.delete(pin)) map.set(pin, pin);
    }
    for (const pin of connected) {
      if (map.has(pin)) continue;
      const samePlace = newPins[oldPins.indexOf(pin)];
      const target = free.has(samePlace) ? samePlace : free.values().next().value;
      if (target === undefined) continue;
      free.delete(target);
      map.set(pin, target);
    }
    return map;
  }

  function buildReplacement(old, kind, name, variant) {
    let part;
    if (kind === "gate") {
      part = createGate(name, variant);
      if (part.def.coder && old.def?.coder) part.def = window.makeCoderDef(part.def.coder, old.def.bits);
      if (old.kind === "gate") {
        // Flip-flops and latches keep what they were storing.
        for (const key of ["q", "prevClk"]) if (old.state[key] !== undefined) part.state[key] = old.state[key];
        if (old.key && part.key) part.key = old.key;
      }
    } else {
      part = { id: crypto.randomUUID(), kind, values: {} };
      if (kind === "button" || kind === "clock") {
        part.on = false;
        part.values = { q: false };
      }
      if (kind === "clock") {
        part.hz = old.hz || 1;
        part.lastToggle = performance.now();
      }
    }
    // Long lights turn in 45 degree steps, everything else in 90.
    const steps = old.kind === "longlight" ? 8 : 4;
    const turn = (old.rotation || 0) / steps;
    part.rotation = Math.round(turn * (kind === "longlight" ? 8 : 4)) % (kind === "longlight" ? 8 : 4);
    part.flip = !!old.flip;
    // Keep the same centre.
    const before = bounds(old);
    const cx = before.x + before.w / 2, cy = before.y + before.h / 2;
    part.x = 0; part.y = 0;
    const after = bounds(part);
    const offsetX = after.x + after.w / 2, offsetY = after.y + after.h / 2;
    part.x = Math.round((cx - offsetX) / DRAG_STEP) * DRAG_STEP;
    part.y = Math.round((cy - offsetY) / DRAG_STEP) * DRAG_STEP;
    return part;
  }

  function replaceParts(kind, name, variant) {
    const targets = replacing.filter(part => placed.includes(part));
    replacing = null;
    if (!targets.length) return;
    pushHistory();
    let dropped = 0;
    const added = targets.map(old => {
      const part = buildReplacement(old, kind, name, variant);
      const maps = {};
      for (const [side, end] of [["outputs", "from"], ["inputs", "to"]]) {
        const connected = [...new Set(wires.filter(w => w[end].part === old).map(w => w[end].pin))];
        maps[end] = mapPins(pinNames(old, side), pinNames(part, side), connected);
      }
      for (let i = wires.length - 1; i >= 0; i--) {
        const wire = wires[i];
        let keep = true;
        for (const end of ["from", "to"]) {
          if (wire[end].part !== old) continue;
          const pin = maps[end].get(wire[end].pin);
          if (pin === undefined) keep = false;
          else wire[end] = { ...wire[end], part, pin };
        }
        if (!keep) { wires.splice(i, 1); dropped++; }
      }
      if (old.def?.partKind === "key-button") window.KeyButton?.unregister(old);
      placed[placed.indexOf(old)] = part;
      if (part.def?.partKind === "key-button") window.KeyButton?.register(part);
      return part;
    });
    selectedParts = added; selectedPart = added.at(-1);
    hoverPart = null; hoveredPart = null; pendingOutput = null; selectedWires = [];
    render();
    status.textContent = `Replaced ${added.length} part${added.length === 1 ? "" : "s"}` +
      (dropped ? ` (${dropped} wire${dropped === 1 ? "" : "s"} had no matching pin)` : "");
    if (added.length === 1 && added[0].def?.coder && !targets[0].def?.coder) editValue(added[0]);
  }

  function addPart(kind, name, x, y, variant = false) {
    if (kind === "box" || kind === "text") { replacing = null; startTool(kind); return null; }
    if (replacing) { replaceParts(kind, name, variant); return null; }
    let part;
    if (kind === "gate") {
      part = createGate(name, variant);
      part.rotation = 0;
      part.values = Object.fromEntries(Object.keys(part.def.inputs).map(p => [p, false]));
      part.x = x; part.y = y;
    } else if (kind === "button") {
      part = { id: crypto.randomUUID(), kind: "button", on: false, rotation: 0, x, y, values: { q: false } };
    } else if (kind === "clock") {
      part = { id: crypto.randomUUID(), kind: "clock", on: false, hz: 1, rotation: 0, lastToggle: performance.now(), x, y, values: { q: false } };
    } else {
      part = { id: crypto.randomUUID(), kind, rotation: 0, x, y, values: { a: false } };
    }
    const [sx, sy] = snapPoint(part.x, part.y);
    part.x = sx; part.y = sy;
    let collision = placed.some(other => overlap(part, other));
    let ring = 1;
    while (collision && ring < 12) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        part.x = sx + dx * ring * UNIT;
        part.y = sy + dy * ring * UNIT;
        collision = placed.some(other => overlap(part, other));
        if (!collision) break;
      }
      ring++;
    }
    if (collision) {
      status.textContent = "Blocked: no open grid area";
      return null;
    }
    pushHistory();
    placed.push(part);
    if (part.def?.partKind === "key-button") window.KeyButton?.register(part);
    selectedPart = part;
    selectedParts = [part];
    held = null;
    hoverPart = null;
    status.textContent = "Part selected";
    render();
    if (part.def?.coder || part.def?.screen) editValue(part);
    return part;
  }

  canvas.addEventListener("dragover", e => e.preventDefault());
  canvas.addEventListener("drop", e => {
    e.preventDefault();
    if (playMode) return;
    const data = e.dataTransfer.getData("application/x-logic-part");
    if (!data) return;
    const [x, y] = getPosition(e);
    const { kind, name, variant } = JSON.parse(data);
    addPart(kind, name, x, y, !!variant);
  });

  canvas.addEventListener("auxclick", e => {
    if (e.button === 1) e.preventDefault();
  });

  canvas.addEventListener("mousedown", e => {
    if (e.button === 1) {
      e.preventDefault();
      isPanning = true;
      panStartScreen = [e.clientX, e.clientY];
      panStartCam = [camera.x, camera.y];
      canvas.style.cursor = "grabbing";
      return;
    }
    if (e.button !== 0) return;

    const [x, y] = getPosition(e);
    replacing = null;
    if (tool && !playMode) {
      e.preventDefault(); // keeps focus in the text box that may open
      toolClick(x, y);
      render();
      return;
    }
    if (!playMode) {
      const hit = findPartPoint(x, y);
      // preventDefault keeps focus in the number box that may open.
      if (e.altKey && hit?.kind === "output") { e.preventDefault(); pendingOutput = null; pickBulk(hit); return; }
      if (bulk) { bulkClick(hit); return; }
      bulkFirst = null;
    }
    let activeControlPart = hoverPart || (!playMode ? selectedPart : null);
    if (activeControlPart && isNote(activeControlPart)) activeControlPart = null;
    if (playMode) {
      const part = placed.findLast(p => contains(p, x, y));
      if (part?.kind === "button") {
        part.on = !part.on;
        status.textContent = `Button: ${part.on ? "ON" : "OFF"}`;
        render();
      }
      return;
    }
    if (activeControlPart) {
      const b = bounds(activeControlPart);
      if (activeControlPart.kind === "clock") {
        const left = b.x + b.w - 96;
        if (x >= left && x <= left + 100 && y >= b.y - 34 && y <= b.y - 6) {
          if (x < left + 25) { adjustClock(activeControlPart, -0.1); return; }
          if (x > left + 86) { adjustClock(activeControlPart, 0.1); return; }
        }
      }
      if (x >= b.x + b.w - 54 && x <= b.x + b.w + 4 && y >= b.y - 34 && y <= b.y - 6) {
        if (x >= b.x + b.w - 25) {
          deleteParts([activeControlPart]);
          return;
        }
        if (selectedParts.length > 1 && selectedParts.includes(activeControlPart)) {
          rotateGroup(selectedParts);
          return;
        }
        if (["gate", "button", "light", "longlight", "clock"].includes(activeControlPart.kind)) {
          pushHistory();
          activeControlPart.rotation = ((activeControlPart.rotation || 0) + 1) % (activeControlPart.kind === "longlight" ? 8 : 4);
          selectedPart = activeControlPart; hoverPart = activeControlPart;
          status.textContent = `${activeControlPart.name || activeControlPart.kind} rotated`;
          render();
        }
        return;
      }
    }
    const hit = findPartPoint(x, y);
    if (hit) {
      if (hit.kind === "output") {
        // Encoders and decoders: a second output on the same part takes over the first one's wires.
        const first = pendingOutput;
        if (first && first.part.id === hit.part.id && first.pin !== hit.pin && hit.part.def?.coder
            && wires.some(w => samePin(w.from, first))) {
          pushHistory();
          const moving = wires.filter(w => samePin(w.from, first));
          for (const wire of moving) {
            if (linked(hit, wire.to)) wires.splice(wires.indexOf(wire), 1);
            else { wire.from = { ...hit }; wire.path = null; }
          }
          selectedWires = [];
          pendingOutput = null;
          status.textContent = `Moved ${moving.length} wire${moving.length === 1 ? "" : "s"}`;
          render(); return;
        }
        pendingOutput = hit; status.textContent = "Select an input"; return;
      }
      if (hit.kind === "input" && pendingOutput) {
        if (pendingOutput.part.id !== hit.part.id) {
          pushHistory();
          wires.push({ from: pendingOutput, to: hit, path: null });
          status.textContent = "Wire connected";
        }
        pendingOutput = null; render(); return;
      }
      if (hit.kind === "input" && selectedWires.length && lastWireClick && selectedWires.includes(lastWireClick.wire)) {
        status.textContent = tapWire(hit, lastWireClick.wire, lastWireClick) ? "Tapped into wire" : "Already connected";
        render(); return;
      }
    }
    const clickedPart = placed.findLast(p => contains(p, x, y));
    const previousWires = selectedWires;
    if (!e.shiftKey) selectedWires = [];
    if (!clickedPart) {
      const wireSegment = findWireSegment(x, y);
      if (wireSegment && pendingOutput) {
        status.textContent = joinWire(pendingOutput, wireSegment, x, y) ? "Joined to wire" : "Already connected";
        pendingOutput = null; render(); return;
      }
      if (wireSegment) {
        lastWireClick = { wire: wireSegment.wire, x, y };
        const stack = stackAt(x, y, wireSegment);
        // Alt picks out just the branch under the pointer.
        const whole = e.altKey ? stack : netWith(wireSegment.wire);
        const keep = !e.altKey && previousWires.includes(wireSegment.wire);
        selectedWires = keep || e.shiftKey ? [...new Set([...previousWires, ...whole])] : whole;
        selectedPart = null; selectedParts = []; hoverPart = null; pendingOutput = null;
        wirePress = { ...wireSegment, x, y, stack, whole };
        const picked = netsOf(selectedWires).length;
        status.textContent = `${picked === 1 ? "Wire" : `${picked} wires`} selected - drag to move, Delete to remove`;
        render();
        return;
      }
    }
    if (clickedPart) {
      if (e.shiftKey) {
        if (selectedParts.includes(clickedPart)) {
          selectedParts.splice(selectedParts.indexOf(clickedPart), 1);
          selectedPart = selectedParts.at(-1) || null; held = null;
          status.textContent = "Selection changed"; render(); return;
        }
        selectedParts.push(clickedPart); selectedPart = clickedPart;
      } else if (!selectedParts.includes(clickedPart)) {
        selectedPart = clickedPart; selectedParts = [clickedPart];
      } else {
        selectedPart = clickedPart;
      }
      held = clickedPart;
      dragMoved = false;
      dragHistorySnapshot = snapshotBoard();
      dragOffset = [x - clickedPart.x, y - clickedPart.y];
      dragStarts = new Map((selectedParts.includes(clickedPart) ? selectedParts : [clickedPart]).map(p => [p.id, [p.x, p.y]]));
      dragWires = wires
        .filter(w => w.path && dragStarts.has(w.from.part.id) && dragStarts.has(w.to.part.id))
        .map(wire => ({ wire, path: currentPath(wire) }));
      dragParts = [...dragStarts].map(([id, [startX, startY]]) => ({ part: placed.find(p => p.id === id), x: startX, y: startY }));
      status.textContent = "Part selected";
      render();
    } else {
      pendingOutput = null;
      if (!e.shiftKey) {
        selectedPart = null;
        selectedParts = [];
      }
      hoverPart = null;
      hoveredPart = null;
      boxSelect = { startX: x, startY: y, curX: x, curY: y, wires: selectedWires.slice() };
      status.textContent = "Selecting...";
      render();
    }
  });

  canvas.addEventListener("mousemove", e => {
    if (isPanning) {
      moveCamera();
      camera.x = panStartCam[0] + (e.clientX - panStartScreen[0]);
      camera.y = panStartCam[1] + (e.clientY - panStartScreen[1]);
      return;
    }

    const [x, y] = getPosition(e);
    hoverPoint = [x, y];
    if (tool) { if (tool.first) render(); return; }

    if (wirePress?.axis && Math.hypot(x - wirePress.x, y - wirePress.y) > 6) {
      const press = wirePress;
      wirePress = null;
      pushHistory();
      draggedWire = startWiresDrag(press);
      const count = draggedWire?.items.length || 0;
      status.textContent = count > 1 ? `Moving ${count} wires` : "Moving wire";
    }

    if (boxSelect) {
      boxSelect.curX = x;
      boxSelect.curY = y;
      const matched = placed.filter(part => part.kind === "box"
        // A box is only drag-selected when the selection covers all of it.
        ? Math.min(boxSelect.startX, boxSelect.curX) <= part.x && Math.max(boxSelect.startX, boxSelect.curX) >= part.x + part.w &&
          Math.min(boxSelect.startY, boxSelect.curY) <= part.y && Math.max(boxSelect.startY, boxSelect.curY) >= part.y + part.h
        : rectIntersectsBounds(boxSelect, bounds(part)));
      if (e.shiftKey) {
        const set = new Set(selectedParts);
        for (const p of matched) set.add(p);
        selectedParts = [...set];
      } else {
        selectedParts = matched;
      }
      selectedPart = selectedParts.at(-1) || null;
      // Any wire passing through the box is selected too.
      const area = {
        x: Math.min(boxSelect.startX, x), y: Math.min(boxSelect.startY, y),
        w: Math.abs(x - boxSelect.startX), h: Math.abs(y - boxSelect.startY)
      };
      const caught = wires.filter(wire => crosses(routeWire(wire), area));
      selectedWires = e.shiftKey ? [...new Set([...boxSelect.wires, ...caught])] : caught;
      render();
      return;
    }

    const previousHoverPart = hoverPart;
    hoveredPart = playMode || held
      ? null
      : (placed.findLast(part => contains(part, x, y)) || null);
    hoverPart = null;
    if (hoveredPart) {
      const b = bounds(hoveredPart);
      if (x >= b.x + b.w - 12 && x <= b.x + b.w + 24 && y >= b.y - 40 && y <= b.y + b.h + 8) {
        hoverPart = hoveredPart;
      }
    }
    if (!playMode && !held && !draggedWire) {
      canvas.style.cursor = findWireSegment(x, y) ? "grab" : "default";
    }
    if (draggedWire) {
      moveWiresDrag(draggedWire, x, y);
      render();
    } else if (held) {
      const [originX, originY] = dragStarts.get(held.id) || [held.x, held.y];
      // Text on its own can sit anywhere; everything else snaps.
      const step = dragParts.every(d => d.part.kind === "text") ? 1
        : dragParts.some(d => d.part.def?.tile) ? UNIT : DRAG_STEP; // tiles stay on the grid so they join
      const dx = Math.round((x - dragOffset[0] - originX) / step) * step;
      const dy = Math.round((y - dragOffset[1] - originY) / step) * step;
      // Nothing to redraw until the next grid position.
      if (dx === held.x - originX && dy === held.y - originY) return;
      dragMoved = true;
      moveDragged(dx, dy);
      render();
    } else if (previousHoverPart !== hoverPart) {
      render();
      status.textContent = "Ready";
    }
  });

  function moveDragged(dx, dy) {
    for (const d of dragParts) { d.part.x = d.x + dx; d.part.y = d.y + dy; }
    for (const { wire, path } of dragWires) wire.path = shiftPath(path, dx, dy);
  }

  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const [wx, wy] = screenToWorld(sx, sy);

    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.min(3, Math.max(0.05, camera.zoom * factor));
    moveCamera();
    camera.x = sx - wx * nextZoom;
    camera.y = sy - wy * nextZoom;
    camera.zoom = nextZoom;
    status.textContent = `Zoom: ${Math.round(camera.zoom * 100)}%`;
  }, { passive: false });

  window.addEventListener("mouseup", e => {
    if (isPanning && e.button === 1) {
      isPanning = false;
      canvas.style.cursor = "default";
    }
    if (boxSelect) {
      boxSelect = null;
      const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
      status.textContent = selectedParts.length || selectedWires.length
        ? `Selected ${count(selectedParts.length, "part")} and ${count(netsOf(selectedWires).length, "wire")}` : "Ready";
      render();
    }
    const dropped = held && dragMoved;
    // Dropped back where it started: nothing to undo.
    if (dropped && held.x === dragStarts.get(held.id)?.[0] && held.y === dragStarts.get(held.id)?.[1]) dragMoved = false;
    if (held && dragMoved && dragHistorySnapshot) history.push(dragHistorySnapshot);
    if (wirePress && !e.shiftKey && selectedWires.length > wirePress.whole.length) {
      selectedWires = wirePress.whole;
      render();
    }
    wirePress = null;
    if (draggedWire) {
      for (const { wire } of draggedWire.items) {
        if (!wire.path) continue;
        refreshRoutes();
        const points = simplify(routeWire(wire));
        wire.path = points.length > 2 ? toPath(points) : null;
      }
      status.textContent = "Wires moved - double-click one to auto-route it again";
      render();
    }
    held = null; dragHistorySnapshot = null; dragStarts.clear(); dragWires = []; draggedWire = null;
    if (dropped) render();
  });

  window.addEventListener("resize", resize);

  canvas.addEventListener("contextmenu", e => {
    e.preventDefault();
    if (playMode) return;
    const [x, y] = getPosition(e);
    const part = placed.findLast(p => contains(p, x, y));
    if (!part) {
      const segment = findWireSegment(x, y);
      if (segment && selectedWires.includes(segment.wire)) deleteParts(selectedParts, selectedWires);
      else if (segment) deleteParts([], e.altKey ? stackAt(x, y, segment) : netWith(segment.wire));
      return;
    }
    const targets = selectedParts.includes(part) && selectedParts.length > 1 ? selectedParts : [part];
    deleteParts(targets, selectedParts.includes(part) ? selectedWires : []);
  });

  async function saveBoard() {
    try {
      const blob = await window.SaveLoad.encode(snapshotBoard(), camera);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "circuit.lgate";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      status.textContent = "Saved circuit.lgate";
    } catch (error) {
      console.error(error);
      status.textContent = `Save failed: ${error.message}`;
    }
  }

  async function loadBoard(file) {
    try {
      const loaded = await window.SaveLoad.decode(file);
      closeValueBox();
      endTool();
      bulkFirst = bulk = null;
      pushHistory(); // Ctrl+Z brings the old board back
      restoreBoard(loaded.board);
      Object.assign(camera, loaded.camera);
      selectedPart = null; selectedParts = []; selectedWires = [];
      hoverPart = null; pendingOutput = null; held = null;
      render();
      status.textContent = `Loaded ${file.name}`;
    } catch (error) {
      console.error(error);
      status.textContent = `Could not load ${file.name}: ${error.message}`;
    }
  }

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".lgate,.json";
  fileInput.hidden = true;
  fileInput.addEventListener("change", () => {
    if (fileInput.files[0]) loadBoard(fileInput.files[0]);
    fileInput.value = ""; // lets the same file be picked again
  });
  document.body.appendChild(fileInput);

  function addTopButton(label, title, right, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.style.cssText = `position:fixed;z-index:4;right:${right}px;top:12px;min-width:82px;height:38px;border:1px solid #4a4a4a;border-radius:8px;background:#151515;color:#ddd;font:700 12px system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;`;
    button.addEventListener("click", () => { button.blur(); action(); });
    document.body.appendChild(button);
  }

  addTopButton("SAVE", "Download the circuit (Ctrl+S)", 288, saveBoard);
  addTopButton("LOAD", "Open a saved circuit (Ctrl+O)", 196, () => fileInput.click());
  addTopButton("EXPORT", "Save the current view as a PNG", 380, askExport);

  window.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && ["s", "o"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === "s") saveBoard();
      else fileInput.click();
      return;
    }
    if (!playMode && (e.key === "Delete" || e.key === "Backspace")) {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const targets = selectedParts.length ? selectedParts : (hoverPart || selectedPart ? [hoverPart || selectedPart] : []);
      // With wires selected, only delete parts that are selected, not hovered.
      const parts = selectedWires.length ? selectedParts : targets;
      if (parts.length || selectedWires.length) {
        e.preventDefault();
        deleteParts(parts, selectedWires);
      }
      return;
    }
    if (!playMode && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      if (selectedWires.length && !selectedParts.length) {
        clipboard = { parts: [], wires: [], wireOnly: selectedWires.map(w => ({
          from: getPinPoint(w.from.part, w.from.pin, "output"),
          to: getPinPoint(w.to.part, w.to.pin, "input"),
          path: toPath(routeWire(w))
        })) };
        status.textContent = `Copied ${selectedWires.length} wire(s)`;
        e.preventDefault(); return;
      }
      const targets = selectedParts.length ? selectedParts : (hoverPart || selectedPart ? [hoverPart || selectedPart] : []);
      if (targets.length) {
        const selectedIds = new Set(targets.map(part => part.id));
        clipboard = {
          parts: targets.map(part => clonePart(part)),
          wires: wires
            .filter(wire => selectedIds.has(wire.from.part.id) && selectedIds.has(wire.to.part.id))
            .map(wire => ({
              fromIndex: targets.findIndex(part => part.id === wire.from.part.id),
              toIndex: targets.findIndex(part => part.id === wire.to.part.id),
              fromPin: wire.from.pin, toPin: wire.to.pin,
              path: toPath(routeWire(wire))
            }))
        };
        status.textContent = `Copied ${targets.length} part${targets.length === 1 ? "" : "s"}`;
      }
      e.preventDefault(); return;
    }
    if (!playMode && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      if (clipboard?.wireOnly) {
        const refs = clipboard.wireOnly, first = refs[0].from;
        const key = p => `${Math.round(p.x)},${Math.round(p.y)}`;
        const outs = new Map(), ins = new Map();
        for (const part of placed) {
          const add = (map, pin, kind) => {
            const p = getPinPoint(part, pin, kind);
            map.set(key(p), { part, pin, kind, x: p.x, y: p.y });
          };
          if (part.kind === "gate") {
            for (const pin in part.def.outputs) add(outs, pin, "output");
            for (const pin in part.def.inputs) add(ins, pin, "input");
          } else if (part.kind === "button" || part.kind === "clock") add(outs, "q", "output");
          else if (part.kind === "light" || part.kind === "longlight") add(ins, "a", "input");
        }
        const left = Math.min(...refs.map(r => r.from.x)), top = Math.min(...refs.map(r => r.from.y));
        let best = null;
        for (const out of outs.values()) {
          const dx = out.x - first.x, dy = out.y - first.y;
          const move = p => ({ x: p.x + dx, y: p.y + dy });
          const found = [];
          for (const r of refs) {
            const from = outs.get(key(move(r.from))), to = ins.get(key(move(r.to)));
            if (!from || !to) break;
            found.push({ from, to, ref: r });
          }
          if (found.length < refs.length || found.every(f => linked(f.from, f.to))) continue;
          const score = hoverPoint
            ? Math.hypot(left + dx - hoverPoint[0], top + dy - hoverPoint[1])
            : Math.hypot(dx, dy);
          if (!best || score < best.score) best = { score, found, move };
        }
        if (best) {
          pushHistory();
          selectedWires = [];
          for (const { from, to, ref } of best.found) {
            if (linked(from, to)) continue;
            const wire = { from, to, path: {
              points: ref.path.points.map(best.move),
              start: best.move(ref.path.start),
              end: best.move(ref.path.end)
            } };
            wires.push(wire); selectedWires.push(wire);
          }
          status.textContent = `Pasted ${selectedWires.length} wire(s)`; render();
        } else status.textContent = "No matching gates for these wires";
        e.preventDefault(); return;
      }
      if (clipboard) {
        const copies = clipboard.parts.map(part => clonePart(part));
        const boxes = copies.map(bounds);
        const left = Math.min(...boxes.map(b => b.x)), top = Math.min(...boxes.map(b => b.y));
        // Aim at the mouse, then move the whole group together until it is clear.
        const baseX = hoverPoint ? Math.round((hoverPoint[0] - left) / UNIT) * UNIT : UNIT * 2;
        const baseY = hoverPoint ? Math.round((hoverPoint[1] - top) / UNIT) * UNIT : UNIT * 2;
        const fits = (dx, dy) => copies.every(copy => {
          const moved = { ...copy, x: copy.x + dx, y: copy.y + dy };
          return placed.every(other => !overlap(moved, other));
        });
        let shiftX = baseX, shiftY = baseY;
        search: for (let ring = 0; ring < 200; ring++) {
          for (let i = -ring; i <= ring; i++) {
            for (const [rx, ry] of [[ring, i], [i, ring], [-ring, i], [i, -ring]]) {
              if (fits(baseX + rx * UNIT, baseY + ry * UNIT)) {
                shiftX = baseX + rx * UNIT; shiftY = baseY + ry * UNIT;
                break search;
              }
            }
          }
        }
        pushHistory();
        for (const copy of copies) {
          copy.x += shiftX; copy.y += shiftY;
          placed.push(copy);
          if (copy.def?.partKind === "key-button") window.KeyButton?.register(copy);
        }
        selectedWires = [];
        const shift = p => ({ x: p.x + shiftX, y: p.y + shiftY });
        for (const ref of clipboard.wires) {
          const fromPart = copies[ref.fromIndex], toPart = copies[ref.toIndex];
          if (!fromPart || !toPart) continue;
          wires.push({
            from: { part: fromPart, pin: ref.fromPin, ...getPinPoint(fromPart, ref.fromPin, "output") },
            to: { part: toPart, pin: ref.toPin, ...getPinPoint(toPart, ref.toPin, "input") },
            path: {
              points: ref.path.points.map(shift),
              start: shift(ref.path.start),
              end: shift(ref.path.end)
            }
          });
        }
        selectedParts = copies; selectedPart = copies.at(-1) || null; hoverPart = null;
        status.textContent = `Pasted ${copies.length} part${copies.length === 1 ? "" : "s"}`; render();
      }
      e.preventDefault(); return;
    }
    if (!playMode && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      if (history.length) {
        restoreBoard(history.pop());
        selectedPart = null; selectedParts = []; selectedWires = []; hoverPart = null; pendingOutput = null;
        status.textContent = "Undo"; render();
      } else status.textContent = "Nothing to undo";
      e.preventDefault(); return;
    }
    if ((bulk || bulkFirst) && (e.key === "Escape" || e.ctrlKey || e.metaKey)) {
      if (e.key === "Escape") return endBulk("Bulk wiring stopped");
      if (e.key.toLowerCase() === "z") endBulk("Bulk wiring stopped"); // then undo as usual
    }
    if (e.key === "Escape" && (tool || replacing)) {
      replacing = null;
      endTool(); status.textContent = "Cancelled"; render();
      return;
    }
    if (!playMode && !e.ctrlKey && !e.metaKey && !e.altKey && ["h", "v"].includes(e.key.toLowerCase())) {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const targets = selectedParts.length ? selectedParts : [hoverPart || selectedPart].filter(Boolean);
      if (targets.length && !held) {
        e.preventDefault();
        flipGroup(targets, e.key.toLowerCase() === "h" ? "x" : "y");
      }
      return;
    }
    if (!playMode && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      startReplace();
      return;
    }
    if (!playMode && !e.ctrlKey && !e.metaKey && !e.altKey && ["b", "t"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      startTool(e.key.toLowerCase() === "b" ? "box" : "text");
      return;
    }
    if (!playMode && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "e") {
      const part = hoverPart || selectedPart;
      if (part) { e.preventDefault(); editValue(part); }
      return;
    }
    if (playMode || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== "r") return;
    if (selectedParts.length > 1 || selectedPart?.kind === "box") {
      e.preventDefault();
      if (!held) rotateGroup(selectedParts);
      return;
    }
    const target = hoverPart || selectedPart;
    if (!target || !["gate", "button", "light", "longlight", "clock"].includes(target.kind)) { status.textContent = "Select a part first"; return; }
    e.preventDefault();
    pushHistory();
    target.rotation = ((target.rotation || 0) + 1) % (target.kind === "longlight" ? 8 : 4);
    status.textContent = `${target.name || (target.kind === "button" ? "Button" : "Light")} rotated`;
    render();
  });

  const collapseButton = document.getElementById("collapse-menu");
  collapseButton.addEventListener("click", () => {
    const menuElement = document.getElementById("menu");
    const collapsed = menuElement.classList.toggle("collapsed");
    collapseButton.textContent = collapsed ? "›" : "‹";
    collapseButton.title = collapsed ? "Expand menu" : "Collapse menu";
  });

  const playButton = document.getElementById("play-button");
  const stepButton = document.getElementById("step-button");
  playButton.addEventListener("click", () => {
    closeValueBox();
    endTool();
    replacing = null;
    bulkFirst = bulk = null;
    playMode = !playMode;
    selectedWires = []; wirePress = null;
    held = null; pendingOutput = null; hoverPart = null; selectedPart = null; boxSelect = null;
    playButton.classList.toggle("playing", playMode);
    playButton.textContent = playMode ? "EDIT" : "PLAY";
    playButton.title = playMode ? "Return to edit mode" : "Enter play mode";
    stepButton.disabled = !playMode;
    status.textContent = playMode ? "Playing" : "Editing";
    render();
  });

  stepButton.addEventListener("click", () => {
    if (!playMode) return;
    const clocks = placed.filter(part => part.kind === "clock");
    if (!clocks.length) { status.textContent = "No clocks to step"; return; }
    for (const clock of clocks) { clock.on = true; clock.lastToggle = performance.now(); }
    evaluate();
    stepSequentialGates();
    evaluate();
    status.textContent = "Stepping clock"; render();
    window.setTimeout(() => {
      for (const clock of clocks) { clock.on = false; clock.lastToggle = performance.now(); }
      evaluate();
      stepSequentialGates();
      evaluate();
      status.textContent = "Clock stepped"; render();
    }, 80);
  });

  async function loadGateFiles() {
    // GitHub Pages does not expose directory listings. Load gate scripts by
    // their explicit filenames, relative to this script's folder.
    const filenames = [
      "and.js",
      "not.js",
      "or.js",
      "xor.js",
      "latch.js",
      "d-flipflop.js",
      "key-button.js",
      "display.js",
      "coder.js",
      "d-flipflop-sc.js",
      "delay.js",
      "led.js",
      "link.js",
      "rgb-display.js",
      "fastsim.js",
      "save-load.js"
    ];

    const failedGateFiles = [];

    for (const filename of filenames) {
      await new Promise(resolve => {
        const script = document.createElement("script");
        script.src = new URL(filename, GATES_DIR).href;
        script.onload = resolve;
        script.onerror = () => {
          failedGateFiles.push(filename);
          console.error("Failed to load gate file:", script.src);
          resolve();
        };
        document.head.appendChild(script);
      });
    }

    if (failedGateFiles.length) {
      console.error("Could not load gate files:", failedGateFiles);
      status.textContent = `Could not load: ${failedGateFiles.join(", ")}. Check filenames, capitalisation, and GitHub Pages paths.`;
    }

    if (window.KeyButton) {
      window.KeyButton.configure({
        isPlayMode: () => playMode,
        getSelectedPart: () => selectedPart,
        onBeforeMutate: () => pushHistory(),
        onStatus: message => { status.textContent = message; },
        onRender: () => { evaluate(); render(); }
      });
      placed.forEach(part => {
        if (part.def?.partKind === "key-button") window.KeyButton.register(part);
      });
    }

    const PART_DESCRIPTIONS = {
      "button:null": "Manual toggle switch. Click it in PLAY mode to send ON/OFF.",
      "light:null": "Output indicator. Glows yellow when its input is ON.",
      "clock:null": "Oscillator that alternates ON/OFF at its Hz rate in PLAY mode. Double-click or press E to type the rate.",
      "gate:RGB DISPLAY": "Pixel screen. X and Y pick the pixel, a 24-bit RGB code picks the colour, DRAW paints it, CLR wipes. Double-click or press E to set the size.",
      "gate:DECODER": "Turns on the one output matching the binary input. Double-click or press E to set bits (1-10).",
      "gate:ENCODER": "Outputs the number of the highest active input in binary. Double-click or press E to set bits (1-10).",
      "gate:AND": "Outputs ON only when all inputs are ON.",
      "gate:AND:var": "NAND gate: outputs ON unless all inputs are ON.",
      "gate:OR": "Outputs ON when at least one input is ON.",
      "gate:OR:var": "NOR gate: outputs ON only when all inputs are OFF.",
      "gate:XOR": "Outputs ON when inputs differ (odd count ON).",
      "gate:XOR:var": "XNOR gate: outputs ON when inputs match.",
      "gate:NOT": "Inverter: outputs the opposite of its input.",
      "gate:NOT:var": "Buffer: passes the input signal through unchanged.",
      "gate:SR LATCH": "Memory latch with SET, RESET, and READ outputs.",
      "box:null": "White outline. Press B, then click two opposite corners.",
      "text:null": "Label. Press T, then click where it goes. Double-click to edit.",
      "longlight:null": "Bar light. Rotates in 45 degree steps (R); wire to its centre dot. Combine them to make displays.",
      "gate:HEX DISPLAY": "Shows 0-F from a 4-bit input (top pin 8, bottom pin 1).",
      "gate:7-SEG DISPLAY": "Seven-segment display with one input per segment, a to g.",
      "gate:D FF SET/CLR": "D flip-flop with SET (top, forces Q on) and CLR (bottom, forces Q off). Both act instantly; CLR wins.",
      "gate:D FLIP-FLOP": "Edge-triggered memory: captures D on a rising CLK edge.",
      "gate:KEY BUTTON": "Toggle output with each press of an assigned keyboard key. Select it and press K to assign.",
      "gate:KEY BUTTON:var": "Output stays ON while the assigned keyboard key is held. Select it and press K to assign."
    };

    const infoBox = document.createElement("div");
    infoBox.id = "part-info";
    infoBox.style.cssText =
      "margin-top:8px;padding:8px 10px;border:1px solid #333;background:#111;color:#ddd;font:11px/1.4 monospace;min-height:42px;";
    infoBox.textContent = "Hover or select a part to see what it does. Press I to replace selected parts.";
    menu.parentElement.appendChild(infoBox);

    let selectedDescription = infoBox.textContent;

    function addRow(left, right) {
      const row = document.createElement("div");
      row.className = "menu-row";
      row.appendChild(left);
      if (right) row.appendChild(right);
      menu.appendChild(row);
    }

    const getItem = (label, kind, name, variant = false) => {
      const el = document.createElement("button");
      el.className = "menu-item"; el.draggable = true;
      const desc = PART_DESCRIPTIONS[
        kind === "gate" ? `gate:${name}${variant ? ":var" : ""}` : `${kind}:${name}`
      ] || `${label} component.`;
      el.title = desc;
      el.innerHTML = `<canvas width="32" height="32"></canvas><span>${label}</span>`;
      const icon = el.querySelector("canvas");
      const iconCtx = icon.getContext("2d");
      if (kind === "gate") {
        const gate = createGate(name, variant);
        gate.values = Object.fromEntries([...Object.keys(gate.def.inputs), ...Object.keys(gate.def.outputs)].map(p => [p, false]));
        drawGate(iconCtx, gate, 0, 0, 32);
      } else if (kind === "button" || kind === "light") {
        iconCtx.fillStyle = "#111"; iconCtx.strokeStyle = "#777"; iconCtx.lineWidth = 2;
        iconCtx.beginPath(); iconCtx.arc(16, 16, 12, 0, Math.PI * 2); iconCtx.fill(); iconCtx.stroke();
        iconCtx.fillStyle = kind === "button" ? "#555" : "#554b00";
        iconCtx.beginPath(); iconCtx.arc(16, 16, 7, 0, Math.PI * 2); iconCtx.fill();
      } else if (kind === "box") {
        iconCtx.strokeStyle = "#fff"; iconCtx.lineWidth = 2;
        iconCtx.strokeRect(5, 8, 22, 16);
      } else if (kind === "text") {
        iconCtx.fillStyle = "#fff"; iconCtx.font = "bold 20px monospace";
        iconCtx.textAlign = "center"; iconCtx.textBaseline = "middle";
        iconCtx.fillText("T", 16, 16);
      } else if (kind === "longlight") {
        iconCtx.strokeStyle = "#ffe100"; iconCtx.lineWidth = 6; iconCtx.lineCap = "round";
        iconCtx.beginPath(); iconCtx.moveTo(5, 16); iconCtx.lineTo(27, 16); iconCtx.stroke();
      } else if (kind === "clock") {
        iconCtx.fillStyle = "#111"; iconCtx.strokeStyle = "#777"; iconCtx.lineWidth = 2;
        iconCtx.beginPath(); iconCtx.arc(16, 16, 12, 0, Math.PI * 2); iconCtx.fill(); iconCtx.stroke();
        iconCtx.strokeStyle = "#62b7ff"; iconCtx.shadowBlur = 5; iconCtx.shadowColor = "#62b7ff";
        iconCtx.beginPath(); iconCtx.moveTo(16, 16); iconCtx.lineTo(16, 8); iconCtx.moveTo(16, 16); iconCtx.lineTo(22, 16); iconCtx.stroke();
        iconCtx.shadowBlur = 0;
      }
      el.addEventListener("mouseenter", () => {
        infoBox.textContent = `${label}: ${desc}`;
      });
      el.addEventListener("mouseleave", () => {
        infoBox.textContent = selectedDescription;
      });
      el.addEventListener("dragstart", e => {
        if (playMode) { e.preventDefault(); return; }
        e.dataTransfer.setData("application/x-logic-part", JSON.stringify({ kind, name, variant }));
      });
      el.addEventListener("click", () => {
        if (playMode) return;
        menu.querySelectorAll(".menu-item.active").forEach(btn => btn.classList.remove("active"));
        el.classList.add("active");
        selectedDescription = `${label}: ${desc}`;
        infoBox.textContent = selectedDescription;
        const [wx, wy] = screenToWorld(innerWidth * 0.65, innerHeight * 0.5);
        const [x, y] = snapPoint(wx, wy);
        addPart(kind, name, x, y, variant);
      });
      return el;
    };

    addRow(getItem("Box (B)", "box", null), getItem("Text (T)", "text", null));
    addRow(getItem("Button", "button", null), getItem("Light", "light", null));
    addRow(getItem("Clock", "clock", null), getItem("Long Light", "longlight", null));
    if (Gates["HEX DISPLAY"]) addRow(getItem("4-BIT", "gate", "HEX DISPLAY"), getItem("7-SEG", "gate", "7-SEG DISPLAY"));
    if (Gates.AND) addRow(getItem("AND", "gate", "AND"), Gates.AND.variantName ? getItem(Gates.AND.variantName, "gate", "AND", true) : null);
    if (Gates.OR) addRow(getItem("OR", "gate", "OR"), Gates.OR.variantName ? getItem(Gates.OR.variantName, "gate", "OR", true) : null);
    if (Gates.XOR) addRow(getItem("XOR", "gate", "XOR"), Gates.XOR.variantName ? getItem(Gates.XOR.variantName, "gate", "XOR", true) : null);
    if (Gates.NOT) addRow(getItem("NOT", "gate", "NOT"), Gates.NOT.variantName ? getItem(Gates.NOT.variantName, "gate", "NOT", true) : null);
    if (Gates["SR LATCH"]) addRow(getItem("SR LATCH", "gate", "SR LATCH"), null);
    if (Gates["D FLIP-FLOP"]) addRow(getItem("D FLIP-FLOP", "gate", "D FLIP-FLOP"), Gates["D FF SET/CLR"] ? getItem("D FF S/C", "gate", "D FF SET/CLR") : null);
    if (Gates.DELAY) addRow(getItem("DELAY", "gate", "DELAY"), null);
    if (Gates["LED WHITE"]) {
      addRow(getItem("WHITE LED", "gate", "LED WHITE"), getItem("RED LED", "gate", "LED RED"));
      addRow(getItem("GREEN LED", "gate", "LED GREEN"), getItem("BLUE LED", "gate", "LED BLUE"));
    }
    if (Gates["LINK SEND"]) addRow(getItem("SEND", "gate", "LINK SEND"), getItem("RECEIVE", "gate", "LINK RECEIVE"));
    if (Gates["RGB DISPLAY"]) addRow(getItem("RGB SCREEN", "gate", "RGB DISPLAY"), null);
    if (Gates.DECODER) addRow(getItem("DEC", "gate", "DECODER"), getItem("ENC", "gate", "ENCODER"));
    if (Gates["KEY BUTTON"]) {
      addRow(
        getItem("KEY BUTTON", "gate", "KEY BUTTON"),
        getItem("HOLD KEY", "gate", "KEY BUTTON", true)
      );
    }
  }

  resize();
  loadGateFiles();
});
console.log("Logic gates build: grid snap drag v6");