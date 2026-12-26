(function () {
  const instances = new Set();
  let env = {
    isPlayMode: () => false,
    getSelectedPart: () => null,
    onBeforeMutate: () => {},
    onStatus: () => {},
    onRender: () => {}
  };
  let bindingPart = null;

  function normalizeKey(event) {
    if (event.code === "Space" || event.key === " ") return "space";
    return String(event.key || "").toLowerCase();
  }

  function ensurePart(part) {
    if (!part || part.def?.partKind !== "key-button") return null;
    if (!part.key) part.key = "f";
    part.state ||= {};
    if (part.state.pressed === undefined) part.state.pressed = false;
    if (part.state.toggled === undefined) part.state.toggled = false;
    part.state.hold = part.name === "HOLD KEY" || !!part.state.hold;
    instances.add(part);
    return part;
  }

  function bindKey(part) {
    const p = ensurePart(part);
    if (!p || env.isPlayMode()) return false;
    bindingPart = p;
    env.onStatus(`Press a key for ${p.name}. Press Escape to cancel.`);
    env.onRender();
    return true;
  }

  function drawOverlay(ctx, part, size) {
    const p = ensurePart(part);
    if (!p) return;
    ctx.save();
    ctx.fillStyle = p.values?.q ? "#08120c" : "#86d59a";
    ctx.font = "bold 12px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((p.key || "f").toUpperCase(), p.x + size * 0.44, p.y + size * 0.52);
    if (bindingPart === p) {
      ctx.strokeStyle = "#ffd84a";
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x - 2, p.y - 2, size + 4, size + 4);
    }
    ctx.restore();
  }

  function isTypingTarget() {
    const el = document.activeElement;
    return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
  }

  window.addEventListener("keydown", event => {
    const key = normalizeKey(event);

    if (bindingPart && !env.isPlayMode()) {
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Escape") {
        env.onStatus("Key assignment cancelled");
      } else {
        env.onBeforeMutate();
        bindingPart.key = key;
        env.onStatus(`Assigned key: ${key.toUpperCase()}`);
      }
      bindingPart = null;
      env.onRender();
      return;
    }

    if (isTypingTarget()) return;

    if (env.isPlayMode()) {
      let changed = false;
      for (const part of instances) {
        if ((part.key || "f") !== key) continue;
        ensurePart(part);
        if (part.state.hold) {
          if (!part.state.pressed) {
            part.state.pressed = true;
            changed = true;
          }
        } else if (!event.repeat) {
          part.state.toggled = !part.state.toggled;
          changed = true;
        }
      }
      if (changed) env.onRender();
      return;
    }

    if (key === "k") {
      const selected = env.getSelectedPart();
      if (selected?.def?.partKind === "key-button") {
        event.preventDefault();
        bindKey(selected);
      }
    }
  });

  window.addEventListener("keyup", event => {
    if (!env.isPlayMode()) return;
    const key = normalizeKey(event);
    let changed = false;
    for (const part of instances) {
      if ((part.key || "f") !== key || !part.state?.hold) continue;
      if (part.state.pressed) {
        part.state.pressed = false;
        changed = true;
      }
    }
    if (changed) env.onRender();
  });

  window.addEventListener("blur", () => {
    let changed = false;
    for (const part of instances) {
      if (part.state?.hold && part.state.pressed) {
        part.state.pressed = false;
        changed = true;
      }
    }
    if (changed && env.isPlayMode()) env.onRender();
  });

  window.KeyButton = {
    configure(nextEnv) { env = { ...env, ...nextEnv }; },
    register: ensurePart,
    unregister(part) {
      instances.delete(part);
      if (bindingPart === part) bindingPart = null;
    },
    bindKey,
    drawOverlay,
    clearBinding() { bindingPart = null; }
  };

  defineGate("KEY BUTTON", {
    inputs: {},
    outputs: { q: [15, 8] },
    partKind: "key-button",
    variantName: "HOLD KEY",
    shape: [
      { path: "M12 8 h3", stroke: "#ffffff", width: 0.6 },
      {
        path: "M2.5 2.5 h10.5 a1.5 1.5 0 0 1 1.5 1.5 v8 a1.5 1.5 0 0 1 -1.5 1.5 h-10.5 a1.5 1.5 0 0 1 -1.5 -1.5 v-8 a1.5 1.5 0 0 1 1.5 -1.5 z",
        fill: "rgb(14, 14, 14)",
        stroke: "rgb(120, 220, 160)",
        width: 0.7,
        glow: 7,
        glowColor: "rgb(120, 220, 160)"
      }
    ],
    logic: (_, state) => ({
      q: state.hold ? !!state.pressed : !!state.toggled
    })
  });
})();

