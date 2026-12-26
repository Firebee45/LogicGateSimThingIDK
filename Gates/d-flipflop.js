defineGate("D FLIP-FLOP", {
  inputs: { d: [1, 4], clk: [1, 12] },
  outputs: { q: [15, 8] },
  shape: [
    { path: "M1 4 h3 M1 12 h3 M12 8 h3", stroke: "#ffffff", width: 0.6 },
    {
      path: "M4 2 h8 v12 h-8 z",
      fill: "rgb(10, 10, 10)", stroke: "rgb(100, 180, 255)",
      width: 0.6, glow: 9, glowColor: "rgb(100, 180, 255)"
    },
    { path: "M4 10 l2 2 l-2 2", stroke: "rgb(100, 180, 255)", width: 0.6 },
    { path: "M6 4 h2 M6 12 h2", stroke: "rgb(180, 220, 255)", width: 0.45 }
  ],
  logic: ({ d, clk }, state) => {
    if (clk && !state.prevClk) state.q = !!d;
    state.prevClk = !!clk;
    if (state.q === undefined) state.q = false;
    return { q: !!state.q };
  }
});
