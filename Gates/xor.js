defineGate("XOR", {
  inputs:  { a: [1, 4], b: [1, 12] },
  outputs: { q: [15, 8] },
  variantName: "XNOR",
  shape: [
    { path: "M1 4 h2.4 M1 12 h2.4 M12 8 h3", stroke: "#ffffff", width: 0.6 },
    {
      path: "M4 2 h2 c3 0 5 2 6.25 6 c-1.25 4 -3.25 6 -6.25 6 h-2 c2.5 -4 2.5 -8 0 -12 z",
      fill: "rgb(10, 10, 10)", stroke: "rgb(160, 95, 255)",
      width: 0.6, glow: 9, glowColor: "rgb(160, 95, 255)"
    },
    {
      path: "M2.3 2 c2.5 4 2.5 8 0 12",
      stroke: "rgb(160, 95, 255)",
      width: 0.6, glow: 9
    }
  ],
  logic: ({ a, b }) => ({ q: !!a !== !!b })
});