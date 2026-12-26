// D flip-flop with SET (force Q on) and CLR (force Q off). Both act instantly,
// without a clock edge. CLR wins if both are on.
(function () {
  function update({ d, clk, set, clr }, state) {
    if (clr) state.q = false;
    else if (set) state.q = true;
    else if (clk && !state.prevClk) state.q = !!d;
    state.prevClk = !!clk;
    state.q = !!state.q;
  }

  defineGate("D FF SET/CLR", {
    inputs: { d: [1, 4], clk: [1, 12], set: [8, 1], clr: [8, 15] },
    outputs: { q: [15, 8] },
    // Which way wires leave the top and bottom pins (1 = down, 3 = up).
    pinDirs: { set: 3, clr: 1 },
    shape: [
      { path: "M1 4 h3 M1 12 h3 M12 8 h3 M8 1 v1 M8 14 v1", stroke: "#ffffff", width: 0.6 },
      {
        path: "M4 2 h8 v12 h-8 z",
        fill: "rgb(10, 10, 10)", stroke: "rgb(100, 180, 255)",
        width: 0.6, glow: 9, glowColor: "rgb(100, 180, 255)"
      },
      { path: "M4 10 l2 2 l-2 2", stroke: "rgb(100, 180, 255)", width: 0.6 },
      { path: "M6 4 h2 M6 12 h2", stroke: "rgb(180, 220, 255)", width: 0.45 },
      // Small "S" and "C" markers beside their pins.
      { path: "M8.8 3.2 h-1.6 v1 h1.6 v1 h-1.6 M8.8 10.8 h-1.6 v2 h1.6", stroke: "rgb(255, 216, 74)", width: 0.45 }
    ],
    updateState: update,
    // Run on every evaluation so SET/CLR don't wait for a clock tick.
    applyOverride(inputs, state) {
      if (inputs.set || inputs.clr) update(inputs, state);
    },
    logic: (inputs, state) => {
      update(inputs, state);
      return { q: state.q };
    }
  });
})();