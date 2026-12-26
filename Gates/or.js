defineGate("OR", {
  inputs:  { a: [1, 4], b: [1, 12] },
  outputs: { q: [15, 8] },
  variantName: "NOR",
  shape: [
    { path: "M1 4 h3.5 M1 12 h3.5 M12 8 h3", stroke: "#ffffff", width: 0.6 },
    {
      path: "M3 2 h3 c3 0 5 2 6.25 6 c-1.25 4 -3.25 6 -6.25 6 h-3 c2.5 -4 2.5 -8 0 -12 z",
      fill: "rgb(10, 10, 10)", stroke: "rgb(0, 210, 255)",
      width: 0.6, glow: 9, glowColor: "rgb(0, 210, 255)"
    }
  ],
  logic: ({ a, b }) => ({ q: !!(a || b) })
});