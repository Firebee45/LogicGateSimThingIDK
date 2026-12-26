// Seven-segment displays. Sizes and draw() are in pixels; pin positions are
// in the same 4px units as the other gates.
(function () {
  // Segment a..g as [x1, y1, x2, y2] inside a 96x128 display.
  const SEGMENTS = {
    a: [42, 20, 72, 20], b: [76, 24, 76, 60], c: [76, 68, 76, 104],
    d: [42, 108, 72, 108], e: [38, 68, 38, 104], f: [38, 24, 38, 60],
    g: [42, 64, 72, 64]
  };

  // Lit segments for 0-F.
  const HEX = [
    "abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc",
    "abcdefg", "abcdfg", "abcefg", "cdefg", "adef", "bcdeg", "adefg", "aefg"
  ];

  function drawDisplay(ctx, lit, labels) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0a0a0a";
    ctx.strokeStyle = "#777";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(2, 2, 92, 124, 8);
    ctx.fill();
    ctx.stroke();

    ctx.lineWidth = 6;
    for (const [name, [x1, y1, x2, y2]] of Object.entries(SEGMENTS)) {
      const on = lit.includes(name);
      ctx.strokeStyle = on ? "#ff3b30" : "#2b1211";
      ctx.shadowColor = "#ff3b30";
      ctx.shadowBlur = on ? 10 : 0;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#999";
    ctx.font = "9px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const [text, y] of labels) ctx.fillText(text, 10, y);
  }

  // 4-bit: top pin is 8, bottom pin is 1.
  defineGate("HEX DISPLAY", {
    width: 96, height: 128, upright: true,
    inputs: { b8: [1, 4], b4: [1, 12], b2: [1, 20], b1: [1, 28] },
    outputs: {},
    draw: (ctx, v) => {
      const n = (v.b8 ? 8 : 0) + (v.b4 ? 4 : 0) + (v.b2 ? 2 : 0) + (v.b1 ? 1 : 0);
      drawDisplay(ctx, HEX[n], [["8", 16], ["4", 48], ["2", 80], ["1", 112]]);
    },
    logic: () => ({})
  });

  // 7-link: one pin per segment.
  const names = Object.keys(SEGMENTS);
  defineGate("7-SEG DISPLAY", {
    width: 96, height: 128, pinRadius: 8, upright: true,
    inputs: Object.fromEntries(names.map((name, i) => [name, [1, 4 + i * 4]])),
    outputs: {},
    draw: (ctx, v) => drawDisplay(
      ctx,
      names.filter(name => v[name]).join(""),
      names.map((name, i) => [name, 16 + i * 16])
    ),
    logic: () => ({})
  });
})();