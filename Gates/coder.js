// Binary decoder and encoder with 1 to 10 bits. A bit count of N gives N pins
// on the binary side and 2^N numbered pins on the other side.
(function () {
  const WIDTH = 96;
  const SPACING = 16;

  function makeCoderDef(type, bits) {
    const lines = 2 ** bits;
    const height = Math.max(64, (lines + 1) * SPACING);
    const column = (prefix, count, x) => Object.fromEntries(
      Array.from({ length: count }, (_, i) => [prefix + i, [x, (i + 1) * SPACING / 4]])
    );
    const isDecoder = type === "DECODER";
    // Binary pins are named b<k> (worth 2^k), listed with the highest bit on top.
    const binary = x => Object.fromEntries(
      Array.from({ length: bits }, (_, i) => ["b" + (bits - 1 - i), [x, (i + 1) * SPACING / 4]])
    );
    const inputs = isDecoder ? binary(1) : column("n", lines, 1);
    const outputs = isDecoder ? column("n", lines, (WIDTH - 4) / 4) : binary((WIDTH - 4) / 4);
    const label = pin => pin[0] === "b" ? String(2 ** Number(pin.slice(1))) : pin.slice(1);

    return {
      coder: type, bits, width: WIDTH, height, pinRadius: 8, inputs, outputs,
      draw(ctx) {
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#0a0a0a";
        ctx.strokeStyle = isDecoder ? "#62b7ff" : "#ffb347";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(2, 2, WIDTH - 4, height - 4, 8);
        ctx.fill();
        ctx.stroke();
        ctx.font = "9px monospace";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#999";
        for (const [pins, x, align] of [[inputs, 11, "left"], [outputs, WIDTH - 11, "right"]]) {
          ctx.textAlign = align;
          for (const [pin, [, y]] of Object.entries(pins)) ctx.fillText(label(pin), x, y * 4);
        }
        ctx.save();
        ctx.translate(WIDTH / 2, height / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = "center";
        ctx.font = "bold 12px monospace";
        ctx.fillStyle = "#ddd";
        ctx.fillText(`${isDecoder ? "DEC" : "ENC"} ${bits}`, 0, 0);
        ctx.restore();
      },
      logic(values) {
        if (isDecoder) {
          let n = 0;
          for (let k = 0; k < bits; k++) if (values["b" + k]) n += 2 ** k;
          return Object.fromEntries(Object.keys(outputs).map(pin => [pin, pin === "n" + n]));
        }
        // Encoder: if several inputs are on, the highest number wins.
        let n = lines - 1;
        while (n > 0 && !values["n" + n]) n--;
        return Object.fromEntries(Object.keys(outputs).map(pin => [pin, !!(n & (2 ** Number(pin.slice(1))))]));
      }
    };
  }

  window.makeCoderDef = makeCoderDef;
  defineGate("DECODER", makeCoderDef("DECODER", 2));
  defineGate("ENCODER", makeCoderDef("ENCODER", 2));
})();