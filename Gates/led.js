// 3x3 LED tiles: off or on. Touching tiles of the same colour join and light together.
(function () {
  const TILE = 96; // 3 x 3 grid squares

  for (const [name, on, off] of [
    ["LED WHITE", "#ffffff", "#2c2c2c"],
    ["LED RED", "#ff0000", "#361212"],
    ["LED GREEN", "#00ff00", "#0f2e19"],
    ["LED BLUE", "#0000ff", "#101f3a"]
  ]) {
    defineGate(name, {
      tile: true,
      upright: true,
      width: TILE,
      height: TILE,
      pinRadius: 8,
      inputs: { a: [12, 12] }, // centre of the tile
      outputs: {},

      draw(ctx, values) {
        // values.joined: which sides touch a tile of this colour (1 top, 2 right, 4 bottom, 8 left)
        const joined = values.joined || 0;
        const top = joined & 1 ? 0 : 2, right = joined & 2 ? 0 : 2;
        const bottom = joined & 4 ? 0 : 2, left = joined & 8 ? 0 : 2;
        ctx.shadowBlur = 0;
        ctx.fillStyle = values.lit ? on : off;
        ctx.fillRect(left, top, TILE - left - right, TILE - top - bottom);
      },

      logic() {
        return {};
      }
    });
  }
})();