(() => {
  const LEFT = UNIT + 16;
  const NOTCH = 12;
  const bitsFor = count => Math.max(1, Math.ceil(Math.log2(count)));
  const roundUp = length => Math.ceil(length / UNIT) * UNIT;
  const busPins = (letter, count) => Array.from({ length: count }, (_, i) => letter + (count - 1 - i));
  const readBus = (inputs, pins) => pins.reduce((value, pin) => value * 2 + (inputs[pin] ? 1 : 0), 0);

  // A picture of each screen, one canvas pixel per screen pixel, so that large
  // screens aren't redrawn square by square. Keyed by the screen's pixel list.
  const pictures = new WeakMap();
  const owners = new WeakMap(); // pixel list -> the state allowed to change it
  const hex = colour => colour >= 0 ? "#" + colour.toString(16).padStart(6, "0") : "#141414";

  // Frame stats. n counts clock edges; rate is the real edges per second.
  const ticks = window.SimTicks = { n: 0, rate: 0 };
  const meters = new WeakMap(); // screen state -> its stats
  const KEEP = 60; // finished frames remembered

  function meterOf(state) {
    let meter = meters.get(state);
    if (!meter) {
      meters.set(state, meter = {
        writes: 0, seen: 0, perSecond: 0, // pixel writes
        frames: 0, times: [], best: Infinity, worst: 0,
        start: null, startMs: 0, startWrites: 0, lastWrites: 0 // the frame in progress
      });
    }
    return meter;
  }

  function begin(meter) {
    meter.start = ticks.n;
    meter.startMs = performance.now();
    meter.startWrites = meter.writes;
  }

  // Seconds spent on the current frame. Counted in clock edges, because many
  // edges are simulated in one burst. Without a running clock, uses real time.
  function elapsed(meter) {
    const edges = ticks.n - meter.start;
    return edges && ticks.rate ? edges / ticks.rate : (performance.now() - meter.startMs) / 1000;
  }

  function finishFrame(meter) {
    // The first FINISH with nothing drawn only marks where frame 1 starts.
    const instant = !meter.frames && ticks.rate && meter.start === ticks.n; // no time to measure
    if (meter.start !== null && !instant) {
      const seconds = elapsed(meter);
      meter.frames++;
      meter.times.push(seconds);
      if (meter.times.length > KEEP) meter.times.shift();
      meter.best = Math.min(meter.best, seconds);
      meter.worst = Math.max(meter.worst, seconds);
      meter.lastWrites = meter.writes - meter.startWrites;
    }
    begin(meter);
  }

  window.ScreenStats = {
    of: meterOf,
    current: state => meterOf(state).start === null ? null : elapsed(meterOf(state)),
    reset: state => meters.delete(state)
  };

  function pictureOf(pixels, cols, rows) {
    let picture = pictures.get(pixels);
    if (!picture) {
      const canvas = document.createElement("canvas");
      canvas.width = cols;
      canvas.height = rows;
      const g = canvas.getContext("2d");
      const image = g.createImageData(cols, rows);
      for (let i = 0; i < pixels.length; i++) {
        const colour = pixels[i] >= 0 ? pixels[i] : 0x141414;
        const at = i * 4;
        image.data[at] = colour >> 16;
        image.data[at + 1] = colour >> 8 & 255;
        image.data[at + 2] = colour & 255;
        image.data[at + 3] = 255;
      }
      g.putImageData(image, 0, 0);
      pictures.set(pixels, picture = { canvas, g, image, top: rows, bottom: -1 });
    }
    if (picture.bottom >= picture.top) {
      picture.g.putImageData(picture.image, 0, 0, 0, picture.top, cols, picture.bottom - picture.top + 1);
      picture.top = rows;
      picture.bottom = -1;
    }
    return picture;
  }

  function makeScreenDef(cols, rows) {
    // Up to 32 pixels a side keeps the old size; bigger screens use smaller pixels.
    const longest = Math.max(cols, rows);
    const PIXEL = longest <= 32 ? UNIT * 2 : UNIT * 64 / longest;
    const gap = PIXEL >= 8 ? 1 : 0;
    const xPins = busPins("x", bitsFor(cols));
    const yPins = busPins("y", bitsFor(rows));
    const channels = ["r", "g", "b"].map(letter => busPins(letter, 8));
    const groups = [xPins, yPins, ...channels, ["draw", "clr", "finish"]];
    const names = groups.flat();
    const slots = groups.flatMap((group, g) => group.map(name => [name, names.indexOf(name) + g + 1]));
    const tints = { r: "#ff6b6b", g: "#6bff8a", b: "#6ba8ff" };
    const level = (values, pins) => Math.round(readBus(values, pins) * 255 / (2 ** pins.length - 1));
    const inputs = Object.fromEntries(slots.map(([name, slot]) => [name, [0, slot * 4]]));
    const width = roundUp(LEFT + cols * PIXEL + 8);
    const height = roundUp(Math.max(rows * PIXEL + 16, (names.length + groups.length) * 16));

    function blank(state) {
      state.pixels = Array(cols * rows).fill(-1);
      owners.set(state.pixels, state);
      state.drawn = 0;
    }

    // Returns fast functions for changing this screen's pixels.
    function writer(state) {
      if (!state.pixels || state.pixels.length !== cols * rows) blank(state);
      let pixels, picture;
      const refresh = () => {
        // A pasted or restored screen gets its own copy before its first change.
        if (owners.get(state.pixels) !== state) {
          state.pixels = state.pixels.slice();
          owners.set(state.pixels, state);
        }
        pixels = state.pixels;
        picture = pictures.get(pixels);
      };
      refresh();
      const meter = meterOf(state);
      return {
        clear() { blank(state); refresh(); },
        finish() { finishFrame(meter); },
        plot(x, y, colour) {
          if (x >= cols || y >= rows) return;
          if (meter.start === null) begin(meter);
          meter.writes++;
          const at = y * cols + x, old = pixels[at];
          if (old === colour) return;
          if (old < 0) state.drawn = (state.drawn || 0) + 1;
          pixels[at] = colour;
          if (!picture) return;
          const i = at * 4, data = picture.image.data;
          data[i] = colour >> 16;
          data[i + 1] = colour >> 8 & 255;
          data[i + 2] = colour & 255;
          if (y < picture.top) picture.top = y;
          if (y > picture.bottom) picture.bottom = y;
        }
      };
    }

    return {
      inputs,
      outputs: {},
      width,
      height,
      cols,
      rows,
      bits: cols * 10000 + rows,
      screen: true,
      writer,
      live: true,
      upright: true,
      sequential: true,
      pinRadius: 8,
      updateState(values, state) {
        if (!state.pixels || state.pixels.length !== cols * rows) blank(state);
        const draw = !!values.draw;
        if (values.clr) {
          if (!state.prevClr) blank(state);
        } else if (draw && !state.prevDraw) {
          const colour = channels.reduce((value, pins) => value * 256 + level(values, pins), 0);
          writer(state).plot(readBus(values, xPins), readBus(values, yPins), colour);
        }
        // After DRAW, so a pixel drawn on the same edge belongs to this frame.
        if (values.finish && !state.prevFinish) writer(state).finish();
        state.prevFinish = !!values.finish;
        state.prevDraw = draw;
        state.prevClr = !!values.clr;
      },
      draw(ctx, values, state) {
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#0b0b0b";
        ctx.strokeStyle = "#777";
        ctx.lineWidth = 1;
        ctx.fillRect(NOTCH, 0, width - NOTCH, height);
        ctx.strokeRect(NOTCH + 0.5, 0.5, width - NOTCH - 1, height - 1);
        slots.forEach(([name, slot]) => {
          ctx.strokeStyle = values[name] ? "#fff" : "#777";
          ctx.beginPath();
          ctx.moveTo(0, slot * 16);
          ctx.lineTo(NOTCH, slot * 16);
          ctx.stroke();
        });
        const across = cols * PIXEL, down = rows * PIXEL;
        if (state?.pixels?.length === cols * rows) {
          ctx.save();
          // Blend pixels when zoomed out past one per screen dot, to avoid speckles.
          ctx.imageSmoothingEnabled = Math.abs(ctx.getTransform().a) * PIXEL < 1;
          ctx.drawImage(pictureOf(state.pixels, cols, rows).canvas, LEFT, 8, across, down);
          ctx.restore();
        } else {
          ctx.fillStyle = "#141414";
          ctx.fillRect(LEFT, 8, across, down);
        }
        if (gap) { // thin lines between pixels, when they're big enough to see
          ctx.fillStyle = "#0b0b0b";
          for (let x = 1; x <= cols; x++) ctx.fillRect(LEFT + x * PIXEL - gap, 8, gap, down);
          for (let y = 1; y <= rows; y++) ctx.fillRect(LEFT, 8 + y * PIXEL - gap, across, gap);
        }

        ctx.font = "bold 9px monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        slots.forEach(([name, slot]) => {
          ctx.fillStyle = (name.length === 2 && tints[name[0]]) || "#ddd";
          ctx.fillText(name.toUpperCase(), NOTCH + (name.length > 4 ? 3 : 5), slot * 16);
        });
      }
    };
  }

  window.makeScreenDef = makeScreenDef;
  defineGate("RGB DISPLAY", makeScreenDef(8, 8));
})();