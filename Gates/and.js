defineGate("AND", {
  inputs:  { a: [1, 4], b: [1, 12] },
  outputs: { q: [15, 8] },
  variantName: "NAND",
  shape: [
    { path: "M1 4 h3 M1 12 h3 M12 8 h3", stroke: "#ffffff", width: 0.6 },
    {
      path: "M4 2 h3 c7 0 7 12 0 12 h-3 z",
      fill: "rgb(10, 10, 10)", stroke: "rgb(236, 11, 180)",
      width: 0.6, glow: 9, glowColor: "rgb(236, 11, 180)"
    }
  ],
  logic: ({ a, b }) => ({ q: !!(a && b) })
});