// Save files: compact JSON, gzipped. Layout:
//   { v: 1, c: [camX, camY, zoom], p: [part...], w: [wire...] }
//   part = [kind, x, y, rotation, extras]
//   wire = [fromPart, fromPin, toPart, toPin, path?]
//   path = [startX, startY, endX, endY, x1, y1, x2, y2, ...]
(function () {
  const KINDS = ["gate", "button", "light", "clock", "longlight", "box", "text"];
  const round = n => Math.round(n * 100) / 100;

  function pack(board, camera) {
    const index = new Map(board.parts.map((part, i) => [part.id, i]));
    const parts = board.parts.map(part => {
      const extra = {};
      if (part.kind === "gate") {
        const def = part.def;
        if (def.coder) { extra.g = def.coder; extra.b = def.bits; }
        else extra.g = Object.keys(Gates).find(key => Gates[key] === def);
        if (part.name === def.variantName) extra.a = 1;
        if (part.invert) extra.i = 1;
        if (part.key) extra.k = part.key;
        if (Object.keys(part.state).length) extra.s = part.state;
        // Remember live outputs so latches built from plain gates survive.
        const on = Object.keys(def.outputs).filter(pin => part.values[pin]);
        if (on.length) extra.o = on;
      } else if (part.kind === "button" || part.kind === "clock") {
        if (part.on) extra.on = 1;
        if (part.kind === "clock") extra.hz = part.hz;
      } else if (part.kind === "box") {
        extra.w = part.w; extra.h = part.h;
      } else if (part.kind === "text") {
        extra.t = part.text;
      }
      if (part.flip) extra.f = 1;
      return [KINDS.indexOf(part.kind), round(part.x), round(part.y), part.rotation || 0, extra];
    });
    const wires = board.wires.map(wire => {
      const out = [index.get(wire.fromId), wire.fromPin, index.get(wire.toId), wire.toPin];
      if (wire.path) {
        const { start, end, points } = wire.path;
        out.push([start, end, ...points].flatMap(p => [round(p.x), round(p.y)]));
      }
      return out;
    });
    return { v: 1, c: [round(camera.x), round(camera.y), camera.zoom], p: parts, w: wires };
  }

  // Throws on anything invalid, so a bad file never half-replaces the board.
  function unpack(data) {
    const check = (ok, what) => { if (!ok) throw new Error(what); };
    const num = n => { check(Number.isFinite(n), "bad number"); return n; };
    check(data && data.v === 1 && Array.isArray(data.p) && Array.isArray(data.w), "not a circuit file");

    const parts = data.p.map(([kindIndex, x, y, rotation, extra]) => {
      const kind = KINDS[kindIndex];
      check(kind, "unknown part");
      const part = {
        id: crypto.randomUUID(), kind, x: num(x), y: num(y), rotation: num(rotation),
        flip: !!extra?.f, values: {}, state: {}
      };
      if (kind === "gate") {
        const coder = extra.g === "DECODER" || extra.g === "ENCODER";
        check(Object.hasOwn(Gates, extra.g), `missing gate "${extra.g}"`);
        if (coder) check(Number.isInteger(extra.b) && extra.b >= 1 && extra.b <= 10, "bad bit count");
        part.def = coder ? window.makeCoderDef(extra.g, extra.b) : Gates[extra.g];
        if (part.def.screen) { // the screen's size decides which pins it has
          const { cols = part.def.cols, rows = part.def.rows } = extra.s || {};
          check([cols, rows].every(n => Number.isInteger(n) && n >= 1 && n <= 4096), "bad screen size");
          part.def = window.makeScreenDef(cols, rows);
        }
        part.name = extra.a ? part.def.variantName : extra.g;
        part.invert = !!extra.i;
        part.key = extra.k;
        part.state = { ...extra.s };
        for (const pin of extra.o || []) part.values[pin] = true;
      } else if (kind === "button" || kind === "clock") {
        part.on = !!extra.on;
        part.values = { q: part.on };
        if (kind === "clock") {
          part.hz = Math.min(1000000, Math.max(0.1, num(extra.hz)));
          part.lastToggle = performance.now();
        }
      } else if (kind === "box") {
        part.w = num(extra.w); part.h = num(extra.h);
      } else if (kind === "text") {
        part.text = String(extra.t);
      }
      return part;
    });

    const hasPin = (part, pin, side) => part.kind === "gate"
      ? Object.hasOwn(part.def[side], pin)
      : side === "outputs"
        ? pin === "q" && (part.kind === "button" || part.kind === "clock")
        : pin === "a" && (part.kind === "light" || part.kind === "longlight");

    const wires = data.w.map(([from, fromPin, to, toPin, flat]) => {
      check(parts[from] && parts[to] && hasPin(parts[from], fromPin, "outputs") && hasPin(parts[to], toPin, "inputs"), "bad wire");
      let path = null;
      if (flat) {
        check(flat.length >= 4 && flat.length % 2 === 0, "bad wire path");
        const points = [];
        for (let i = 0; i < flat.length; i += 2) points.push({ x: num(flat[i]), y: num(flat[i + 1]) });
        const [start, end, ...rest] = points;
        path = { start, end, points: rest };
      }
      return { fromId: parts[from].id, fromPin, toId: parts[to].id, toPin, path };
    });

    const [x = 0, y = 0, zoom = 1] = data.c || [];
    return { board: { parts, wires }, camera: { x: num(x), y: num(y), zoom: Math.min(3, Math.max(0.05, num(zoom))) } };
  }

  async function encode(board, camera) {
    const stream = new Blob([JSON.stringify(pack(board, camera))]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Response(stream).blob();
  }

  // Also accepts a plain (un-zipped) JSON file.
  async function decode(file) {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    let stream = file.stream();
    if (head[0] === 0x1f && head[1] === 0x8b) stream = stream.pipeThrough(new DecompressionStream("gzip"));
    return unpack(JSON.parse(await new Response(stream).text()));
  }

  window.SaveLoad = { encode, decode };
})();