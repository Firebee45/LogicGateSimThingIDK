// One-way wire connectors for modules. Each has a single pin and a single joining side.
// Put their joining faces together and the signal goes across. Both can be turned and flipped.
(function () {
  const base = { tile: true, width: 32, height: 32, pinRadius: 6 };

  function end(ctx, on, pinX, barX) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = on ? "#ffffff" : "#666666";
    ctx.fillRect(Math.min(pinX, barX), 15, Math.abs(barX - pinX), 2); // wire
    ctx.fillRect(barX === 32 ? 28 : 0, 8, 4, 16);                    // joining face
  }

  defineGate("LINK SEND", {
    ...base,
    inputs: { a: [1, 4] },
    outputs: {},
    draw(ctx, values) { end(ctx, values.a, 4, 32); },
    logic() { return {}; }
  });

  defineGate("LINK RECEIVE", {
    ...base,
    linkReceive: true,
    inputs: {},
    outputs: { q: [7, 4] },
    draw(ctx, values) { end(ctx, values.q, 28, 0); },
    // values.a is supplied by the SEND end touching it.
    logic(values) { return { q: !!values.a }; }
  });
})();