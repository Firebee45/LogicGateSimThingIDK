// Fast clock engine: turns the circuit into plain code over a byte array, which the
// browser compiles to machine code. It is rebuilt only when the circuit changes.
(function () {
  const PER_FUNCTION = 150; // small functions are optimised much better than huge ones

  // Output for every input combination, or null if the gate reads its state.
  function truthTable(def, invert, inputs, outputs) {
    let usesState = false;
    const state = new Proxy({}, { get: () => { usesState = true; return false; } });
    const tables = outputs.map(() => []);
    for (let n = 0; n < 1 << inputs.length; n++) {
      const values = Object.fromEntries(inputs.map((pin, i) => [pin, !!(n >> i & 1)]));
      const out = def.logic(values, state);
      outputs.forEach((pin, o) => tables[o].push(+(!!out[pin] !== !!invert)));
    }
    return usesState ? null : tables;
  }

  // The shortest code for a truth table.
  function expression(table, args, constants) {
    const all = table.length - 1;
    const same = fn => table.every((v, n) => v === +fn(n));
    const parity = n => { let p = 0; for (; n; n >>= 1) p ^= n & 1; return p; };
    for (const flip of [false, true]) {
      const not = code => flip ? `(${code})^1` : code;
      const is = fn => same(n => fn(n) !== flip);
      if (is(() => false)) return flip ? "1" : "0";
      if (is(n => n === all)) return not(args.join("&"));
      if (is(n => n !== 0)) return not(args.join("|"));
      if (is(n => parity(n))) return not(args.join("^"));
    }
    constants.push(Uint8Array.from(table));
    return `K[${constants.length - 1}][${args.map((a, i) => `${a}<<${i}`).join("|") || 0}]`;
  }

  // Try a flip-flop or latch with every input and stored bit once, so that while
  // running it is only a table lookup. Returns null if it can't be tabulated.
  function tabulate(def, inputs, outputs) {
    if (inputs.length > 8 || outputs.length > 6) return null;
    const known = state => Object.keys(state).every(key => key === "q" || key === "prevClk" || outputs.includes(key));
    const size = 1 << (inputs.length + 2);
    const force = def.applyOverride ? new Uint8Array(size) : null, step = new Uint8Array(size);
    for (let n = 0; n < size; n++) {
      const values = () => Object.fromEntries(inputs.map((pin, i) => [pin, !!(n >> i & 1)]));
      const before = () => ({ q: !!(n >> inputs.length & 1), prevClk: !!(n >> inputs.length + 1 & 1) });
      if (force) {
        const state = before();
        def.applyOverride(values(), state);
        if (!known(state)) return null;
        force[n] = +!!state.q | +!!state.prevClk << 1;
      }
      const state = before();
      let out = null;
      if (typeof def.updateState === "function") def.updateState(values(), state);
      else {
        out = def.logic(values(), state);
        if ("q" in out) state.q = !!out.q;
      }
      if (!known(state)) return null;
      step[n] = +!!state.q | +!!state.prevClk << 1;
      outputs.forEach((pin, o) => { step[n] |= +!!(out ? out[pin] : state[pin]) << (2 + o); });
    }
    return { force, step };
  }

  // Change-driven stepping: when a signal flips, only what reads it is updated.
  // Used for circuits made of ordinary gates (no feedback loops), D flip-flops
  // and screens. Returns null otherwise, and the full sweep above is used.
  function eventStepper(s, constants, gates, flops, screens, screenFns, clockSlots) {
    const readers = new Map(); // signal -> what has to be looked at when it flips
    const at = signal => {
      if (!readers.has(signal)) readers.set(signal, { gates: [], flops: [], screens: [] });
      return readers.get(signal);
    };
    const signalsIn = code => new Set([...code.matchAll(/s\[(\d+)\]/g)].map(m => +m[1]));
    for (const gate of gates) for (const signal of signalsIn(gate[1])) at(signal).gates.push(gate);
    flops.forEach((f, i) => { for (const signal of signalsIn(f.clk)) at(signal).flops.push(i); });
    screens.forEach((c, i) => { for (const signal of signalsIn(c.draw + c.clr + c.finish)) at(signal).screens.push(i); });

    // Updates chain by direct calls. Give up if a chain could get very deep, or
    // if paths split and rejoin so often that gates would be redone many times.
    const cost = new Map(), depth = new Map();
    for (let i = gates.length - 1; i >= 0; i--) { // gates are in signal order
      const signal = gates[i][0];
      let total = 1, deep = 1;
      for (const [next] of at(signal).gates) {
        total += cost.get(next) || 1;
        deep = Math.max(deep, 1 + (depth.get(next) || 1));
      }
      if (total > 500 || deep > 500) return null;
      cost.set(signal, total);
      depth.set(signal, deep);
    }

    const body = [];
    for (const [signal, list] of readers) {
      const lines = list.gates.map(([target, code]) =>
        `v=${code};if(v!==s[${target}]){s[${target}]=v;${readers.has(target) ? `p${target}();` : ""}}`);
      for (const i of list.flops) lines.push(`if(!Q[${i}]){Q[${i}]=1;L[n++]=${i};}`);
      for (const i of list.screens) lines.push(`R[${i}]=1;`);
      body.push(`function p${signal}(){let v;\n${lines.join("\n")}\n}`);
    }
    const PART = 150;
    const sample = [], commit = [];
    flops.forEach((f, i) => {
      sample.push(`case ${i}:{const k=${f.clk};N[${i}]=k&(s[${f.prev}]^1)?${f.d}:s[${f.q}];s[${f.prev}]=k;break;}`);
      commit.push(`case ${i}:if(s[${f.q}]!==N[${i}]){s[${f.q}]=N[${i}];${readers.has(f.q) ? `p${f.q}();` : ""}}break;`);
    });
    const split = (name, cases) => {
      const out = [];
      for (let i = 0; i < cases.length; i += PART) out.push(`function ${name}${i / PART}(i){switch(i){\n${cases.slice(i, i + PART).join("\n")}\n}}`);
      const table = out.map((_, i) => name + i).join(",");
      return out.join("\n") + `\nconst ${name}=[${table}];`;
    };
    const flips = clockSlots.map(c => `function(){s[${c}]^=1;${readers.has(c) ? `p${c}();` : ""}}`);
    return new Function("s", "K", "S", `
const N=new Uint8Array(${flops.length}),Q=new Uint8Array(${flops.length}),R=new Uint8Array(${screens.length});
let L=new Int32Array(${flops.length}),B=new Int32Array(${flops.length}),n=0;
${body.join("\n")}
${split("A", sample)}
${split("Z", commit)}
return {
  flips:[${flips.join(",")}],
  settle(){
    for(let pass=0;pass<${flops.length + gates.length + 2};pass++){
      for(let i=0;i<${screens.length};i++)if(R[i]){R[i]=0;S[i]();}
      if(!n)return;
      const list=L,count=n;L=B;B=list;n=0;
      for(let i=0;i<count;i++){const f=list[i];Q[f]=0;A[f/${PART}|0](f);}
      for(let i=0;i<count;i++){const f=list[i];Z[f/${PART}|0](f);}
    }
  }
};`)(s, constants, screenFns);
  }

  // model: { groups, sequential, clocks, sources(part, pin) -> [{part, pin}] }
  function compile({ groups, sequential, clocks, sources }) {
    const slots = new Map(); // part -> pin -> index into s
    let size = 0;
    const slot = (part, pin) => {
      if (!slots.has(part)) slots.set(part, new Map());
      const pins = slots.get(part);
      if (!pins.has(pin)) pins.set(pin, size++);
      return pins.get(pin);
    };
    const read = (part, pin) => {
      const list = sources(part, pin).map(w => `s[${slot(w.part, w.pin)}]`);
      return list.length > 1 ? `(${list.join("|")})` : list[0] || "0";
    };
    const constants = [], calls = [], outputs = [];

    // ---- ordinary gates, in signal order ----
    const comb = [], late = []; // late: only feed displays and lights, so can wait
    const gates = []; // every-edge gates as [signal, code], for change-driven stepping
    let loopFree = true;
    // A gate is needed on every edge if it leads to a flip-flop, latch or feedback loop.
    const needed = new Set();
    const need = parts => {
      for (const stack = [...parts]; stack.length;) {
        const part = stack.pop();
        if (needed.has(part) || !part.def?.inputs) continue;
        needed.add(part);
        const pins = Object.keys(part.def.inputs);
        if (part.def.linkReceive) pins.push("a");
        for (const pin of pins) for (const w of sources(part, pin)) stack.push(w.part);
      }
    };
    need(sequential);
    for (const group of groups) {
      const own = new Set(group);
      if (group.length > 1 || group.some(part => Object.keys(part.def.inputs).some(pin => sources(part, pin).some(w => own.has(w.part))))) need(group);
    }
    let straight = [];
    const flush = () => {
      for (let i = 0; i < straight.length; i += PER_FUNCTION) comb.push(straight.slice(i, i + PER_FUNCTION).join("\n"));
      straight = [];
    };
    for (const group of groups) {
      const lines = [];
      for (const part of group) {
        const { def } = part;
        const inputs = Object.keys(def.inputs), outs = Object.keys(def.outputs);
        if (def.linkReceive) inputs.push("a");
        if (!outs.length) continue;
        const tables = inputs.length <= 8 ? truthTable(def, part.invert, inputs, outs) : null;
        if (inputs.length <= 8 && !tables) continue; // delay, key button: fixed while clocks run
        const targets = outs.map(pin => slot(part, pin));
        for (const pin of outs) outputs.push([part, pin]);
        if (tables) {
          const args = inputs.map(pin => read(part, pin));
          outs.forEach((pin, o) => lines.push([targets[o], expression(tables[o], args, constants)]));
        } else { // very wide parts (big encoders): call their own logic
          calls.push({ part, inputs, outs, targets, values: {} });
          lines.push([null, `C(${calls.length - 1})`]);
        }
      }
      const own = new Set(group);
      const loops = group.length > 1 || group.some(part =>
        Object.keys(part.def.inputs).some(pin => sources(part, pin).some(w => own.has(w.part))));
      if (!loops) {
        const list = group.some(part => needed.has(part)) ? straight : late;
        for (const [target, code] of lines) list.push(target === null ? `${code};` : `s[${target}]=${code};`);
        if (list === straight) {
          if (lines.some(([target]) => target === null)) loopFree = false;
          else gates.push(...lines);
        }
        continue;
      }
      loopFree = false;
      flush();
      const body = lines.map(([target, code]) => target === null ? `if(${code})d=1;` : `v=${code};if(v!==s[${target}]){s[${target}]=v;d=1}`);
      comb.push(`let v,d,n=0;do{d=0;\n${body.join("\n")}\n}while(d&&++n<${group.length * 12 + 100});`);
    }
    flush();

    // ---- flip-flops and latches ----
    const flops = [], others = [], tabled = [], screens = [];
    for (const part of sequential) {
      for (const pin of Object.keys(part.def.outputs)) outputs.push([part, pin]);
      if (part.def.writer) { // screens: only look at the other pins when DRAW rises
        const pins = Object.keys(part.def.inputs);
        const bus = letter => pins.filter(pin => pin[0] === letter && /\d/.test(pin))
          .map(pin => `${read(part, pin)}<<${pin.slice(1)}`).join("|") || "0";
        screens.push({
          part, draw: read(part, "draw"), clr: read(part, "clr"),
          prevDraw: slot(part, "#prevDraw"), prevClr: slot(part, "#prevClr"),
          finish: read(part, "finish"), prevFinish: slot(part, "#prevFinish"),
          x: bus("x"), y: bus("y"), r: bus("r"), g: bus("g"), b: bus("b")
        });
        continue;
      }
      if (part.name === "D FLIP-FLOP") {
        flops.push({ part, q: slot(part, "q"), prev: slot(part, "#clk"), d: read(part, "d"), clk: read(part, "clk") });
      } else {
        const inputs = Object.keys(part.def.inputs), outs = Object.keys(part.def.outputs);
        const table = tabulate(part.def, inputs, outs);
        if (table) {
          const args = inputs.map((pin, i) => `${read(part, pin)}<<${i}`);
          const q = slot(part, "#q"), prev = slot(part, "#clk");
          args.push(`s[${q}]<<${inputs.length}`, `s[${prev}]<<${inputs.length + 1}`);
          tabled.push({ part, table, q, prev, index: args.join("|"), targets: outs.map(pin => slot(part, pin)) });
          continue;
        }
        others.push({
          part, inputs, values: {},
          reads: inputs.map(pin => sources(part, pin).map(w => slot(w.part, w.pin))),
          targets: Object.keys(part.def.outputs).map(pin => [pin, slot(part, pin)])
        });
      }
    }
    for (const clock of clocks) slot(clock, "q");

    const s = new Uint8Array(size + 1);
    const C = i => {
      const call = calls[i];
      for (const pin of call.inputs) call.values[pin] = sources(call.part, pin).some(w => !!s[slot(w.part, w.pin)]);
      const out = call.part.def.logic(call.values, call.part.state);
      let changed = false;
      call.outs.forEach((pin, o) => {
        const v = +(!!out[pin] !== !!call.part.invert);
        if (s[call.targets[o]] !== v) { s[call.targets[o]] = v; changed = true; }
      });
      return changed;
    };

    // Every flip-flop reads before any of them changes.
    const chunks = [];
    for (let i = 0; i < flops.length; i += PER_FUNCTION) chunks.push(flops.slice(i, i + PER_FUNCTION));
    const next = new Uint8Array(flops.length);
    const sample = [], commit = [];
    chunks.forEach((chunk, c) => {
      const base = c * PER_FUNCTION;
      sample.push(chunk.map((f, i) => `{const k=${f.clk};N[${base + i}]=k&(s[${f.prev}]^1)?${f.d}:s[${f.q}];s[${f.prev}]=k;}`).join("\n"));
      commit.push("let d=0;\n" + chunk.map((f, i) => `if(s[${f.q}]!==N[${base + i}]){s[${f.q}]=N[${base + i}];d=1}`).join("\n") + "\nreturn d;");
    });

    const forced = [], nextTabled = new Uint8Array(tabled.length);
    for (let c = 0; c < tabled.length; c += PER_FUNCTION) {
      const chunk = tabled.slice(c, c + PER_FUNCTION);
      const F = chunk.map((t, i) => [t, c + i]).filter(([t]) => t.table.force);
      if (F.length) forced.push("let d=0,r;\n" + F.map(([t, k]) =>
        `r=F[${k}][${t.index}];s[${t.prev}]=r>>1&1;if(s[${t.q}]!==(r&1)){s[${t.q}]=r&1;d=1}` +
        t.targets.map((target, o) => o ? "" : `if(s[${target}]!==(r&1)){s[${target}]=r&1;d=1}`).join("")).join("\n") + "\nreturn d;");
      sample.push(chunk.map((t, i) => `M[${c + i}]=T[${c + i}][${t.index}];`).join("\n"));
      commit.push("let d=0,r;\n" + chunk.map((t, i) =>
        `r=M[${c + i}];s[${t.q}]=r&1;s[${t.prev}]=r>>1&1;` +
        t.targets.map((target, o) => `if(s[${target}]!==(r>>${2 + o}&1)){s[${target}]=r>>${2 + o}&1;d=1}`).join("")).join("\n") + "\nreturn d;");
    }
    const F = tabled.map(t => t.table.force), T = tabled.map(t => t.table.step);
    const make = body => new Function("s", "K", "C", "N", "F", "T", "M", `return function(){\n${body}\n}`)(s, constants, C, next, F, T, nextTabled);
    const forceFns = forced.map(make);
    const combFns = comb.map(make), sampleFns = sample.map(make), commitFns = commit.map(make);

    const readOthers = () => {
      for (const o of others) {
        o.inputs.forEach((pin, i) => {
          let on = 0;
          for (const index of o.reads[i]) on |= s[index];
          o.values[pin] = !!on;
        });
      }
    };
    const writeOthers = () => {
      let changed = false;
      for (const { part, targets, out } of others) {
        for (const [pin, index] of targets) {
          const v = +!!(out ? out[pin] : part.state[pin]);
          if (s[index] !== v) { s[index] = v; changed = true; }
        }
      }
      return changed;
    };

    const limit = sequential.length + groups.length + 2;
    function settle() {
      for (let pass = 0; pass < limit; pass++) {
        for (let i = 0; i < combFns.length; i++) combFns[i]();
        let changed = false;
        if (forceFns.length) { // SET / CLR act at once
          // Repeat, because one forced output can set or clear the next part.
          for (let n = 0; n <= tabled.length * 2; n++) {
            let hit = 0;
            for (let i = 0; i < forceFns.length; i++) hit |= forceFns[i]();
            if (!hit) break;
            for (let i = 0; i < combFns.length; i++) combFns[i]();
          }
        }
        if (others.length) {
          readOthers();
          let forced = false;
          for (const o of others) {
            if (!o.part.def.applyOverride) continue;
            o.part.def.applyOverride(o.values, o.part.state);
            for (const [pin, index] of o.targets) {
              const v = +!!o.part.state[pin];
              if (s[index] !== v) { s[index] = v; forced = true; }
            }
          }
          if (forced) for (let i = 0; i < combFns.length; i++) combFns[i]();
          readOthers();
        }
        for (let i = 0; i < screenFns.length; i++) screenFns[i]();
        for (let i = 0; i < sampleFns.length; i++) sampleFns[i]();
        for (const o of others) {
          const { def, state } = o.part;
          o.out = null;
          if (typeof def.updateState === "function") def.updateState(o.values, state);
          else {
            o.out = def.logic(o.values, state);
            if ("q" in o.out) state.q = !!o.out.q;
          }
        }
        for (let i = 0; i < commitFns.length; i++) if (commitFns[i]()) changed = true;
        if (others.length && writeOthers()) changed = true;
        if (!changed) break;
      }
    }

    const writers = [];
    const screenFns = screens.map((c, i) => new Function("s", "K", "W", `return function(){
const d=${c.draw},k=${c.clr};
if(k){if(!s[${c.prevClr}])W[${i}].clear()}
else if(d&&!s[${c.prevDraw}])W[${i}].plot(${c.x},${c.y},(${c.r})<<16|(${c.g})<<8|(${c.b}));
const f=${c.finish};
if(f&&!s[${c.prevFinish}])W[${i}].finish();
s[${c.prevDraw}]=d;s[${c.prevClr}]=k;s[${c.prevFinish}]=f;
}`)(s, constants, writers));

    const lateFns = [];
    for (let i = 0; i < late.length; i += PER_FUNCTION) lateFns.push(make(late.slice(i, i + PER_FUNCTION).join("\n")));

    const clockSlots = clocks.map(clock => slot(clock, "q"));
    const events = loopFree && !others.length && !tabled.length
      ? eventStepper(s, constants, gates, flops, screens, screenFns, clockSlots) : null;
    // The first edge after load() sweeps everything, so all signals agree.
    let fresh = true;
    const toggle = i => {
      if (events && !fresh) events.flips[i]();
      else s[clockSlots[i]] ^= 1;
    };
    const step = () => {
      if (events && !fresh) return events.settle();
      settle();
      fresh = false;
    };

    return {
      settle: step,
      toggle,
      // Several clocks running in step: flip them all together, many times.
      runAll(count) {
        const ticks = window.SimTicks;
        for (let n = 0; n < count; n++) {
          if (ticks) ticks.n++;
          for (let i = 0; i < clockSlots.length; i++) toggle(i);
          step();
        }
      },
      // A single clock, many edges in one go.
      run(count) {
        const ticks = window.SimTicks;
        for (let n = 0; n < count; n++) { if (ticks) ticks.n++; toggle(0); step(); }
      },
      // Copy the board's signals in before running, and back out afterwards.
      load() {
        fresh = true;
        for (const [part, pins] of slots) {
          for (const [pin, index] of pins) {
            s[index] = +!!(pin === "#clk" ? part.state.prevClk : pin === "#q" ? part.state.q
              : pin[0] === "#" ? part.state[pin.slice(1)] : part.values?.[pin]);
          }
        }
        clocks.forEach((clock, i) => { s[clockSlots[i]] = +!!clock.on; });
        screens.forEach((c, i) => { writers[i] = c.part.def.writer(c.part.state); });
      },
      store() {
        for (const c of screens) { c.part.state.prevDraw = !!s[c.prevDraw]; c.part.state.prevClr = !!s[c.prevClr]; c.part.state.prevFinish = !!s[c.prevFinish]; }
        for (let i = 0; i < lateFns.length; i++) lateFns[i]();
        for (const [part, pin] of outputs) part.values[pin] = !!s[slot(part, pin)];
        for (const f of [...flops, ...tabled]) { f.part.state.q = !!s[f.q]; f.part.state.prevClk = !!s[f.prev]; }
        clocks.forEach((clock, i) => { clock.on = !!s[clockSlots[i]]; clock.values = { q: clock.on }; });
      }
    };
  }

  window.FastSim = { compile };
})();