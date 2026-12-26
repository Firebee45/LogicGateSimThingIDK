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
    ctx.translate(-def.width / 2, -def.height / 2);
    def.draw(ctx, values);
    for (const [pin, [px, py]] of Object.entries({ ...def.inputs, ...def.outputs })) {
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
  if (gate.rotation) {
    ctx.translate(8, 8);
    ctx.rotate((gate.rotation * Math.PI) / 2);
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

window.addEventListener("load", () => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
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
  let draggedWire = null;
  let dragWireOverrides = new Map();

  function screenToWorld(sx, sy) {
    return [(sx - camera.x) / camera.zoom, (sy - camera.y) / camera.zoom];
  }

  function getPosition(e) {
    const r = canvas.getBoundingClientRect();
    return screenToWorld(e.clientX - r.left, e.clientY - r.top);
  }

  function drawGrid() {
    ctx.fillStyle = "#090909";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const step = UNIT * camera.zoom;
    if (step < 6) return;
    const offsetX = ((camera.x % step) + step) % step;
    const offsetY = ((camera.y % step) + step) % step;

    ctx.strokeStyle = "#171717";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = offsetX; x < canvas.width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, canvas.height);
    }
    for (let y = offsetY; y < canvas.height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(canvas.width, y + 0.5);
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
    if (part.kind === "gate") {
      return {
        id: crypto.randomUUID(), kind: "gate", name: part.name, def: part.def,
        state: { ...part.state }, values: { ...part.values },
        invert: part.invert, key: part.key, rotation: part.rotation || 0,
        x: part.x + offsetX, y: part.y + offsetY
      };
    }
    if (part.kind === "clock") {
      return {
        id: crypto.randomUUID(), kind: "clock", on: false, hz: part.hz,
        rotation: part.rotation || 0, lastToggle: performance.now(),
        x: part.x + offsetX, y: part.y + offsetY, values: { q: false }
      };
    }
    if (part.kind === "button") {
      return {
        id: crypto.randomUUID(), kind: "button", on: false,
        rotation: part.rotation || 0, x: part.x + offsetX, y: part.y + offsetY,
        values: { q: false }
      };
    }
    return {
      id: crypto.randomUUID(), kind: part.kind, rotation: part.rotation || 0,
      x: part.x + offsetX, y: part.y + offsetY, values: { a: false }
    };
  }

  function snapshotBoard() {
    return {
      parts: placed.map(part => ({
        id: part.id, kind: part.kind, name: part.name, def: part.def,
        state: { ...part.state }, values: { ...part.values },
        invert: !!part.invert, key: part.key, on: !!part.on, hz: part.hz,
        rotation: part.rotation || 0, lastToggle: part.lastToggle,
        x: part.x, y: part.y
      })),
      wires: wires.map(wire => ({
        fromId: wire.from.part.id, fromPin: wire.from.pin,
        toId: wire.to.part.id, toPin: wire.to.pin,
        overrides: (wire.overrides || []).map(o => ({ ...o }))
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
      if (part.kind === "gate") placed.push({
        id: part.id, kind: "gate", name: part.name, def: part.def,
        state: { ...part.state }, values: { ...part.values },
        invert: part.invert, key: part.key, rotation: part.rotation || 0, x: part.x, y: part.y
      });
      if (part.kind === "clock") placed.push({
        id: part.id, kind: "clock", on: !!part.on, hz: part.hz,
        rotation: part.rotation || 0, lastToggle: part.lastToggle,
        x: part.x, y: part.y, values: { ...part.values }
      });
      if (part.kind === "button") placed.push({
        id: part.id, kind: "button", on: !!part.on,
        rotation: part.rotation || 0, x: part.x, y: part.y,
        values: { ...part.values }
      });
      if (part.kind === "light" || part.kind === "longlight") placed.push({
        id: part.id, kind: part.kind, rotation: part.rotation || 0,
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
      wires.push({ from, to, overrides: ref.overrides ? ref.overrides.map(o => ({ ...o })) : [] });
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
    if (part.kind === "longlight") {
      const [a, b] = barEnds(part);
      return pointToSegmentDistance({ x, y }, a, b) <= 10;
    }
    const b = bounds(part);
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  function rectIntersectsBounds(rect, b) {
    const rx = Math.min(rect.startX, rect.curX);
    const ry = Math.min(rect.startY, rect.curY);
    const rw = Math.abs(rect.curX - rect.startX);
    const rh = Math.abs(rect.curY - rect.startY);
    return rx < b.x + b.w && rx + rw > b.x && ry < b.y + b.h && ry + rh > b.y;
  }

  function deleteParts(targets) {
    if (!targets.length) return;
    pushHistory();
    const removeIds = new Set(targets.map(p => p.id));
    for (let i = wires.length - 1; i >= 0; i--) {
      if (removeIds.has(wires[i].from.part.id) || removeIds.has(wires[i].to.part.id)) {
        wires.splice(i, 1);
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
    status.textContent = targets.length === 1 ? "Part deleted" : `Deleted ${targets.length} parts`;
    render();
  }

  function overlap(a, b) {
    // Long lights may touch and cross so they can form digits and shapes.
    if (a.kind === "longlight" && b.kind === "longlight") {
      return a.x === b.x && a.y === b.y && (a.rotation || 0) % 4 === (b.rotation || 0) % 4;
    }
    const p = bounds(a), q = bounds(b);
    const margin = UNIT / 4;
    return p.x < q.x + q.w + margin &&
      p.x + p.w + margin > q.x &&
      p.y < q.y + q.h + margin &&
      p.y + p.h + margin > q.y;
  }

  function isBlockedCell(x, y, ignoreId) {
    for (const part of placed) {
      if (part.id === ignoreId || part.kind === "longlight") continue;
      const b = bounds(part);
      if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4) return true;
    }
    return false;
  }

  function getPinPoint(part, pin, kind) {
    if (part.kind === "gate") {
      const rel = kind === "output" ? part.def.outputs[pin] : part.def.inputs[pin];
      if (!rel) return { x: part.x, y: part.y };
      let px = part.x + (rel[0] * SIZE) / 16;
      let py = part.y + (rel[1] * SIZE) / 16;
      [px, py] = rotatePoint(...gateCentre(part), px, py, part.rotation || 0);
      return { x: px, y: py };
    }
    if (part.kind === "button" || part.kind === "clock") {
      let px = part.x + 24, py = part.y;
      [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
      return { x: px, y: py };
    }
    if (part.kind === "light") {
      let px = part.x - 24, py = part.y;
      [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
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
          [px, py] = rotatePoint(...gateCentre(part), px, py, part.rotation || 0);
          if (Math.hypot(x - px, y - py) < radius) return { part, pin, kind: "output", x: px, y: py };
        }
        for (const [pin, rel] of Object.entries(part.def.inputs)) {
          let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
          [px, py] = rotatePoint(...gateCentre(part), px, py, part.rotation || 0);
          if (Math.hypot(x - px, y - py) < radius) return { part, pin, kind: "input", x: px, y: py };
        }
      } else if (part.kind === "button" || part.kind === "clock") {
        let px = part.x + 24, py = part.y;
        [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
        if (Math.hypot(x - px, y - py) < 12) return { part, pin: "q", kind: "output", x: px, y: py };
      } else if (part.kind === "light") {
        let px = part.x - 24, py = part.y;
        [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
        if (Math.hypot(x - px, y - py) < 12) return { part, pin: "a", kind: "input", x: px, y: py };
      }
    }
    return null;
  }

  function route(start, end) {
    const segmentClear = (a, b) => {
      const minX = Math.min(a.x, b.x) - 4, maxX = Math.max(a.x, b.x) + 4;
      const minY = Math.min(a.y, b.y) - 4, maxY = Math.max(a.y, b.y) + 4;
      for (const part of placed) {
        if (part.kind === "longlight") continue;
        const bnd = bounds(part);
        if (
          minX < bnd.x + bnd.w && maxX > bnd.x &&
          minY < bnd.y + bnd.h && maxY > bnd.y &&
          !((a.x === start.x && a.y === start.y) || (b.x === end.x && b.y === end.y))
        ) return false;
      }
      return true;
    };

    if (Math.abs(start.y - end.y) < 3) {
      const direct = [start, end];
      if (segmentClear(direct[0], direct[1])) return direct;
    }

    const startOut = { x: start.x + (end.x >= start.x ? UNIT : -UNIT), y: start.y };
    const endIn = { x: end.x + (start.x < end.x ? -UNIT : UNIT), y: end.y };
    if (Math.abs(startOut.x - endIn.x) >= 0) {
      const routePoints = [
        start,
        { x: startOut.x, y: startOut.y },
        { x: startOut.x, y: endIn.y },
        { x: endIn.x, y: endIn.y },
        end
      ];
      if (routePoints.slice(0, -1).every((point, i) => segmentClear(point, routePoints[i + 1]))) {
        return routePoints;
      }
    }

    const sx = Math.max(0, Math.round(start.x / UNIT)), sy = Math.max(0, Math.round(start.y / UNIT));
    const ex = Math.max(0, Math.round(end.x / UNIT)), ey = Math.max(0, Math.round(end.y / UNIT));
    const cols = Math.max(1, Math.ceil(canvas.width / UNIT)), rows = Math.max(1, Math.ceil(canvas.height / UNIT));
    const open = [{ x: sx, y: sy, g: 0, f: 0, p: null }];
    const seen = new Set([`${sx},${sy}`]);
    while (open.length) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift();
      if (cur.x === ex && cur.y === ey) {
        const path = [];
        let n = cur;
        while (n) { path.push({ x: n.x * UNIT, y: n.y * UNIT }); n = n.p; }
        path.reverse();
        path[0] = { x: start.x, y: start.y };
        path[path.length - 1] = { x: end.x, y: end.y };
        return path;
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = cur.x + dx, y = cur.y + dy, key = `${x},${y}`;
        if (x < 0 || y < 0 || x >= cols || y >= rows || seen.has(key)) continue;
        if (isBlockedCell(x * UNIT, y * UNIT, null) && !(x === ex && y === ey)) continue;
        seen.add(key);
        const g = cur.g + 1;
        const h = Math.abs(ex - x) + Math.abs(ey - y);
        open.push({ x, y, g, f: g + h, p: cur });
      }
    }
    return [start, { x: start.x, y: end.y }, end];
  }

  function routeWire(wire) {
    const start = getPinPoint(wire.from.part, wire.from.pin, "output");
    const end = getPinPoint(wire.to.part, wire.to.pin, "input");
    const base = route(start, end);
    const result = base.map(p => ({ ...p }));
    const overrides = [...(wire.overrides || [])].sort((a, b) => b.segmentIndex - a.segmentIndex);
    for (const override of overrides) {
      if (override.segmentIndex < 0 || override.segmentIndex >= result.length - 1) continue;
      const a = result[override.segmentIndex], b = result[override.segmentIndex + 1];
      if (override.axis === "horizontal") {
        result.splice(override.segmentIndex + 1, 0, { x: a.x, y: override.offset }, { x: b.x, y: override.offset });
      } else {
        result.splice(override.segmentIndex + 1, 0, { x: override.offset, y: a.y }, { x: override.offset, y: b.y });
      }
    }
    return result;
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
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        if (Math.abs(a.x - b.x) > 2 && Math.abs(a.y - b.y) > 2) continue;
        const distance = pointToSegmentDistance({ x, y }, a, b);
        if (distance <= 8 && (!best || distance < best.distance)) {
          best = { wire, segmentIndex: i, axis: Math.abs(a.y - b.y) < 2 ? "horizontal" : "vertical", distance };
        }
      }
    }
    return best;
  }

  function readInput(part, pin) {
    return wires.some(
      w => w.to.part.id === part.id && w.to.pin === pin && !!w.from.part.values?.[w.from.pin]
    );
  }

  function settleCombinational() {
    const combinational = placed.filter(part => part.kind === "gate" && !isSequentialGate(part));
    const maxPasses = Math.max(8, combinational.length * 6 + 6);
    for (let pass = 0; pass < maxPasses; pass++) {
      let changed = false;
      for (const part of combinational) {
        const inputs = Object.fromEntries(Object.keys(part.def.inputs).map(pin => [pin, readInput(part, pin)]));
        const previous = { ...part.values };
        runGate(part, inputs);
        for (const pin of Object.keys(part.def.outputs)) {
          if (!!previous[pin] !== !!part.values[pin]) changed = true;
        }
      }
      if (!changed) break;
    }
  }

  function stepSequentialGates() {
    for (const part of placed) {
      if (part.kind !== "gate" || !isSequentialGate(part)) continue;
      const inputs = Object.fromEntries(
        Object.keys(part.def.inputs).map(pin => [pin, readInput(part, pin)])
      );
      if (part.state.q === undefined) part.state.q = false;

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
    }
  }

  function evaluate() {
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

    settleCombinational();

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
  }

  window.setInterval(() => {
    if (!playMode) return;
    const now = performance.now();
    let toggled = false;
    for (const part of placed) {
      if (part.kind !== "clock") continue;
      const period = 1000 / Math.max(0.1, part.hz);
      if (now - part.lastToggle >= period / 2) {
        part.on = !part.on;
        part.lastToggle = now;
        toggled = true;
      }
    }
    if (toggled) {
      evaluate();
      stepSequentialGates();
      evaluate();
      render();
    }
  }, 20);

  function roundedPath(points) {
    if (points.length < 2) return;
    const clean = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const prev = clean[clean.length - 1], p = points[i], next = points[i + 1];
      if ((prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y)) continue;
      clean.push(p);
    }
    clean.push(points.at(-1));
    if (clean.length === 2) {
      ctx.beginPath();
      ctx.moveTo(clean[0].x, clean[0].y);
      ctx.lineTo(clean[1].x, clean[1].y);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(clean[0].x, clean[0].y);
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
      ctx.lineTo(before.x, before.y);
      ctx.quadraticCurveTo(p.x, p.y, after.x, after.y);
    }
    ctx.lineTo(clean.at(-1).x, clean.at(-1).y);
  }

  function drawWire(wire) {
    const active = !!wire.from.part.values?.[wire.from.pin];
    const points = routeWire(wire);

    roundedPath(points);
    ctx.strokeStyle = active ? "#fff" : "#555";
    ctx.lineWidth = active ? 3 : 2;
    ctx.shadowBlur = active ? 10 : 0;
    ctx.shadowColor = active ? "#fff" : "transparent";
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function drawButton(part) {
    ctx.fillStyle = "#111"; ctx.strokeStyle = "#777"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(part.x, part.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = part.on ? "#fff" : "#555";
    ctx.shadowBlur = part.on ? 14 : 0; ctx.shadowColor = "#fff";
    ctx.beginPath(); ctx.arc(part.x, part.y, 12, 0, Math.PI * 2); ctx.fill();
    let px = part.x + 24, py = part.y;
    [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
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
    [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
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
    [px, py] = rotatePoint(part.x, part.y, px, py, part.rotation || 0);
    ctx.fillStyle = part.on ? "#62b7ff" : "#35566f";
    ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#b8dfff"; ctx.font = "9px monospace"; ctx.textAlign = "center";
    ctx.fillText(`${part.hz} Hz`, part.x, part.y + 32);
  }

  function drawHoverControls(part) {
    const b = bounds(part);
    ctx.save();
    if (part.kind === "gate" && !part.def.draw) {
      const labelNames = {};
      if (part.name === "SR LATCH") Object.assign(labelNames, { set: "SET", reset: "RESET", q: "READ" });
      if (part.name === "D FLIP-FLOP") Object.assign(labelNames, { d: "D", clk: "CLK", q: "READ" });
      for (const [pin, rel] of Object.entries(part.def.inputs)) {
        let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
        [px, py] = rotatePoint(...gateCentre(part), px, py, part.rotation || 0);
        ctx.font = "bold 10px monospace"; ctx.textAlign = "right"; ctx.fillStyle = "#ddd";
        ctx.fillText(labelNames[pin] || pin.toUpperCase(), px - 8, py + 4);
      }
      for (const [pin, rel] of Object.entries(part.def.outputs)) {
        let px = part.x + (rel[0] * SIZE) / 16, py = part.y + (rel[1] * SIZE) / 16;
        [px, py] = rotatePoint(...gateCentre(part), px, py, part.rotation || 0);
        ctx.font = "bold 10px monospace"; ctx.textAlign = "left"; ctx.fillStyle = "#ddd";
        ctx.fillText(labelNames[pin] || pin.toUpperCase(), px + 8, py + 4);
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

  function render() {
    drawGrid();
    evaluate();

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    for (const wire of wires) drawWire(wire);
    for (const part of placed) {
      if (part.kind === "gate") {
        drawGate(ctx, part, part.x, part.y, SIZE);
        if (part.def?.partKind === "key-button") {
          window.KeyButton?.drawOverlay(ctx, part, SIZE);
        }
      }
      if (part.kind === "button") drawButton(part);
      if (part.kind === "light") drawLight(part);
      if (part.kind === "longlight") drawLongLight(part);
      if (part.kind === "clock") drawClock(part);
    }
    if (!playMode) {
      ctx.save();
      ctx.strokeStyle = "#ffd84a"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.shadowBlur = 8; ctx.shadowColor = "#ffd84a";
      for (const part of selectedParts) {
        const b = bounds(part);
        ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
      }
      ctx.restore();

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
    // Shift right if the new size covers another part.
    for (let i = 0; i < 500 && placed.some(other => other !== part && overlap(part, other)); i++) part.x += UNIT;
    status.textContent = `${part.name}: ${bits} bit${bits === 1 ? "" : "s"}`;
    render();
  }

  function editValue(part) {
    if (part.kind === "clock") {
      askNumber("Clock Hz", part.hz, 0.1, 20, hz => {
        if (!placed.includes(part)) return;
        pushHistory();
        part.hz = hz;
        part.lastToggle = performance.now();
        status.textContent = `Clock: ${hz} Hz`;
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
    if (part) editValue(part);
  });
  canvas.addEventListener("mousedown", closeValueBox);

  function adjustClock(part, amount) {
    if (part.kind !== "clock") return;
    part.hz = Math.round(Math.min(20, Math.max(0.1, part.hz + amount)) * 10) / 10;
    part.lastToggle = performance.now();
    status.textContent = `Clock: ${part.hz} Hz`;
    render();
  }

  function addPart(kind, name, x, y, variant = false) {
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
    if (part.def?.coder) editValue(part);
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
    const activeControlPart = hoverPart || (!playMode ? selectedPart : null);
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
      if (hit.kind === "output") { pendingOutput = hit; status.textContent = "Select an input"; return; }
      if (hit.kind === "input" && pendingOutput) {
        if (pendingOutput.part.id !== hit.part.id) {
          pushHistory();
          wires.push({ from: pendingOutput, to: hit, overrides: [] });
          status.textContent = "Wire connected";
        }
        pendingOutput = null; render(); return;
      }
    }
    const clickedPart = placed.findLast(p => contains(p, x, y));
    if (!playMode && !clickedPart) {
      const wireSegment = findWireSegment(x, y);
      if (wireSegment) {
        pushHistory();
        wireSegment.wire.overrides ||= [];
        const existing = wireSegment.wire.overrides.find(o => o.segmentIndex === wireSegment.segmentIndex);
        if (existing) draggedWire = { wire: wireSegment.wire, override: existing };
        else {
          const override = {
            segmentIndex: wireSegment.segmentIndex,
            axis: wireSegment.axis,
            offset: wireSegment.axis === "horizontal" ? snapPoint(x, y)[1] : snapPoint(x, y)[0]
          };
          wireSegment.wire.overrides.push(override);
          draggedWire = { wire: wireSegment.wire, override };
        }
        status.textContent = "Moving wire";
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
      dragHistorySnapshot = snapshotBoard();
      dragOffset = [x - clickedPart.x, y - clickedPart.y];
      dragStarts = new Map((selectedParts.includes(clickedPart) ? selectedParts : [clickedPart]).map(p => [p.id, [p.x, p.y]]));
      dragWireOverrides = new Map();
      const movingIds = new Set(dragStarts.keys());
      for (const wire of wires) {
        if (movingIds.has(wire.from.part.id) && movingIds.has(wire.to.part.id)) {
          dragWireOverrides.set(wire, (wire.overrides || []).map(o => ({ ...o })));
        }
      }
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
      boxSelect = { startX: x, startY: y, curX: x, curY: y };
      status.textContent = "Selecting...";
      render();
    }
  });

  canvas.addEventListener("mousemove", e => {
    if (isPanning) {
      camera.x = panStartCam[0] + (e.clientX - panStartScreen[0]);
      camera.y = panStartCam[1] + (e.clientY - panStartScreen[1]);
      render();
      return;
    }

    const [x, y] = getPosition(e);
    hoverPoint = [x, y];

    if (boxSelect) {
      boxSelect.curX = x;
      boxSelect.curY = y;
      const matched = placed.filter(part => rectIntersectsBounds(boxSelect, bounds(part)));
      if (e.shiftKey) {
        const set = new Set(selectedParts);
        for (const p of matched) set.add(p);
        selectedParts = [...set];
      } else {
        selectedParts = matched;
      }
      selectedPart = selectedParts.at(-1) || null;
      render();
      return;
    }

    const previousHoverPart = hoverPart;
    hoveredPart = playMode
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
      const [sx, sy] = snapPoint(x, y);
      draggedWire.override.offset = draggedWire.override.axis === "horizontal" ? sy : sx;
      render();
    } else if (held) {
      const [sx, sy] = snapPoint(x - dragOffset[0], y - dragOffset[1]);
      const [originX, originY] = dragStarts.get(held.id) || [held.x, held.y];
      const dx = sx - originX, dy = sy - originY;
      const moving = dragStarts.size ? [...dragStarts.keys()].map(id => placed.find(p => p.id === id)).filter(Boolean) : [held];
      for (const part of moving) {
        const [startX, startY] = dragStarts.get(part.id);
        part.x = startX + dx; part.y = startY + dy;
      }
      for (const [wire, overrides] of dragWireOverrides) {
        wire.overrides = overrides.map(o => ({ ...o, offset: o.offset + (o.axis === "horizontal" ? dy : dx) }));
      }
      const collision = moving.some(a => placed.some(b => b !== a && overlap(a, b)));
      if (collision) {
        for (const part of moving) { const [startX, startY] = dragStarts.get(part.id); part.x = startX; part.y = startY; }
        for (const [wire, overrides] of dragWireOverrides) wire.overrides = overrides.map(o => ({ ...o }));
      }
      render();
    } else if (previousHoverPart !== hoverPart) {
      render();
      status.textContent = "Ready";
    }
  });

  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const [wx, wy] = screenToWorld(sx, sy);

    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.min(3, Math.max(0.25, camera.zoom * factor));
    camera.x = sx - wx * nextZoom;
    camera.y = sy - wy * nextZoom;
    camera.zoom = nextZoom;
    status.textContent = `Zoom: ${Math.round(camera.zoom * 100)}%`;
    render();
  }, { passive: false });

  window.addEventListener("mouseup", e => {
    if (isPanning && e.button === 1) {
      isPanning = false;
      canvas.style.cursor = "default";
    }
    if (boxSelect) {
      boxSelect = null;
      status.textContent = selectedParts.length ? `Selected ${selectedParts.length} parts` : "Ready";
      render();
    }
    if (held && dragHistorySnapshot) history.push(dragHistorySnapshot);
    if (draggedWire) status.textContent = "Wire moved";
    held = null; dragHistorySnapshot = null; dragStarts.clear(); dragWireOverrides.clear(); draggedWire = null;
  });

  window.addEventListener("resize", resize);

  canvas.addEventListener("contextmenu", e => {
    e.preventDefault();
    if (playMode) return;
    const [x, y] = getPosition(e);
    const part = placed.findLast(p => contains(p, x, y));
    if (!part) return;
    const targets = selectedParts.includes(part) && selectedParts.length > 1 ? selectedParts : [part];
    deleteParts(targets);
  });

  window.addEventListener("keydown", e => {
    if (!playMode && (e.key === "Delete" || e.key === "Backspace")) {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const targets = selectedParts.length ? selectedParts : (hoverPart || selectedPart ? [hoverPart || selectedPart] : []);
      if (targets.length) {
        e.preventDefault();
        deleteParts(targets);
      }
      return;
    }
    if (!playMode && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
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
              overrides: (wire.overrides || []).map(o => ({ ...o }))
            }))
        };
        status.textContent = `Copied ${targets.length} part${targets.length === 1 ? "" : "s"}`;
      }
      e.preventDefault(); return;
    }
    if (!playMode && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      if (clipboard) {
        pushHistory();
        const copies = clipboard.parts.map(part => clonePart(part, UNIT * 2, UNIT * 2));
        for (const candidate of copies) {
          let ring = 1, collision = placed.some(part => overlap(candidate, part));
          while (collision && ring < 12) { candidate.x += UNIT; candidate.y += UNIT; collision = placed.some(part => overlap(candidate, part)); ring++; }
          placed.push(candidate);
          if (candidate.def?.partKind === "key-button") window.KeyButton?.register(candidate);
        }
        for (const ref of clipboard.wires) {
          const fromPart = copies[ref.fromIndex], toPart = copies[ref.toIndex];
          if (!fromPart || !toPart) continue;
          wires.push({
            from: { part: fromPart, pin: ref.fromPin, ...getPinPoint(fromPart, ref.fromPin, "output") },
            to: { part: toPart, pin: ref.toPin, ...getPinPoint(toPart, ref.toPin, "input") },
            overrides: (ref.overrides || []).map(o => ({ ...o }))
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
        selectedPart = null; selectedParts = []; hoverPart = null; pendingOutput = null;
        status.textContent = "Undo"; render();
      } else status.textContent = "Nothing to undo";
      e.preventDefault(); return;
    }
    if (!playMode && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "e") {
      const part = hoverPart || selectedPart;
      if (part) { e.preventDefault(); editValue(part); }
      return;
    }
    if (playMode || e.key.toLowerCase() !== "r") return;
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
    playMode = !playMode;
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
      "coder.js"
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
      "longlight:null": "Bar light. Rotates in 45 degree steps (R); wire to its centre dot. Combine them to make displays.",
      "gate:HEX DISPLAY": "Shows 0-F from a 4-bit input (top pin 8, bottom pin 1).",
      "gate:7-SEG DISPLAY": "Seven-segment display with one input per segment, a to g.",
      "gate:D FLIP-FLOP": "Edge-triggered memory: captures D on a rising CLK edge.",
      "gate:KEY BUTTON": "Toggle output with each press of an assigned keyboard key. Select it and press K to assign.",
      "gate:KEY BUTTON:var": "Output stays ON while the assigned keyboard key is held. Select it and press K to assign."
    };

    const infoBox = document.createElement("div");
    infoBox.id = "part-info";
    infoBox.style.cssText =
      "margin-top:8px;padding:8px 10px;border:1px solid #333;background:#111;color:#ddd;font:11px/1.4 monospace;min-height:42px;";
    infoBox.textContent = "Hover or select a part to see what it does.";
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

    addRow(getItem("Button", "button", null), getItem("Light", "light", null));
    addRow(getItem("Clock", "clock", null), getItem("Long Light", "longlight", null));
    if (Gates["HEX DISPLAY"]) addRow(getItem("4-BIT", "gate", "HEX DISPLAY"), getItem("7-SEG", "gate", "7-SEG DISPLAY"));
    if (Gates.AND) addRow(getItem("AND", "gate", "AND"), Gates.AND.variantName ? getItem(Gates.AND.variantName, "gate", "AND", true) : null);
    if (Gates.OR) addRow(getItem("OR", "gate", "OR"), Gates.OR.variantName ? getItem(Gates.OR.variantName, "gate", "OR", true) : null);
    if (Gates.XOR) addRow(getItem("XOR", "gate", "XOR"), Gates.XOR.variantName ? getItem(Gates.XOR.variantName, "gate", "XOR", true) : null);
    if (Gates.NOT) addRow(getItem("NOT", "gate", "NOT"), Gates.NOT.variantName ? getItem(Gates.NOT.variantName, "gate", "NOT", true) : null);
    if (Gates["SR LATCH"]) addRow(getItem("SR LATCH", "gate", "SR LATCH"), null);
    if (Gates["D FLIP-FLOP"]) addRow(getItem("D FLIP-FLOP", "gate", "D FLIP-FLOP"), null);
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