// Variable delay: the output copies the input after 0.1 to 1 second (default 0.5).
// Every change is delayed by the same time, so short pulses keep their length.
(function () {
  const DEFAULT = 0.5;
  // Changes still on their way. Kept outside state so they are never saved.
  const pending = new WeakMap();

  defineGate("DELAY", {
    delay: { min: 0.1, max: 1 },
    width: 64,
    height: 64,
    pinRadius: 8,
    inputs: { a: [1, 8] },
    outputs: { q: [15, 8] },

    draw(ctx, values, state) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#0a0a0a";
      ctx.strokeStyle = values.q ? "#ffffff" : "#5ee0a0";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(4, 12, 56, 40, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ddd";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 12px monospace";
      ctx.fillText(`${state?.delay ?? DEFAULT}s`, 32, 33);
    },

    logic(values, state) {
      return { q: !!state.q };
    },

    // Called on a timer. Returns true when the output has just changed.
    tick(input, state, now) {
      let wait = pending.get(state);
      if (!wait) pending.set(state, wait = { last: !!state.q, queue: [] });
      if (input !== wait.last) {
        wait.last = input;
        wait.queue.push({ value: input, at: now + (state.delay ?? DEFAULT) * 1000 });
      }
      let changed = false;
      while (wait.queue.length && wait.queue[0].at <= now) {
        const { value } = wait.queue.shift();
        changed = !!state.q !== value;
        state.q = value;
        if (changed) break; // show one edge per tick
      }
      return changed;
    }
  });
})();