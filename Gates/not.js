defineGate("NOT", {
  inputs:  { a: [1, 8] },
  outputs: { q: [15, 8] },
  invert: true,
  variantName: "BUFFER",
  shape: [
    { path: "M1 8 h3 M12 8 h3", stroke: "#ffffff", width: 0.6 },
    {
      path: "M4 3 L12.25 8 L4 13 z",
      fill: "rgb(10, 10, 10)", stroke: "rgb(255, 145, 0)",
      width: 0.6, glow: 9, glowColor: "rgb(255, 145, 0)"
    }
  ],
  logic: ({ a }) => ({ q: !!a })
});