defineGate("SR LATCH", {
  inputs: { set: [1, 4], reset: [1, 12] },
  outputs: { q: [15, 8] },
  shape: [
    { path: "M1 4 h3 M1 12 h3 M12 8 h3", stroke: "#ffffff", width: 0.6 },
    {
      path: "M4 2 h8 v12 h-8 z",
      fill: "rgb(10, 10, 10)", stroke: "rgb(80, 255, 150)",
      width: 0.6, glow: 9, glowColor: "rgb(80, 255, 150)"
    }
  ],
  logic: ({ set, reset }, state) => {
    if (reset) state.q = false;
    else if (set) state.q = true;
    else if (state.q === undefined) state.q = false;
    return { q: !!state.q };
  }
});
