// input.js — keyboard and mouse. A/D or arrows bank, W/S pitch,
// Shift/Ctrl work the throttle, Space drops a raft, the wheel trims
// throttle, and holding the mouse button steers toward the pointer.

export function createInput(canvas, hooks) {
  const keys = new Set();
  const input = {
    roll: 0, pitch: 0, throttleDelta: 0,
    mouseSteer: false, mouseX: 0, mouseY: 0, wheelDelta: 0,
  };

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (!keys.has(k)) hooks.onKey?.(k, e);
    keys.add(k);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (e) => {
    input.mouseSteer = true; input.mouseX = e.clientX; input.mouseY = e.clientY;
    hooks.onPointerDown?.(e.clientX, e.clientY);
  });
  window.addEventListener('pointermove', (e) => { input.mouseX = e.clientX; input.mouseY = e.clientY; });
  window.addEventListener('pointerup', () => { input.mouseSteer = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    input.wheelDelta += e.deltaY < 0 ? 0.06 : -0.06;
  }, { passive: false });

  // Fold the raw key/mouse state into flight controls each frame.
  input.poll = (W, H) => {
    let roll = 0, pitch = 0, thr = 0;
    if (keys.has('a') || keys.has('arrowleft')) roll -= 1;
    if (keys.has('d') || keys.has('arrowright')) roll += 1;
    if (keys.has('w') || keys.has('arrowup')) pitch += 1;   // W climbs
    if (keys.has('s') || keys.has('arrowdown')) pitch -= 1; // S descends
    if (keys.has('shift')) thr += 1;
    if (keys.has('control')) thr -= 1;
    if (input.mouseSteer) {
      roll += clampNum((input.mouseX - W / 2) / (W * 0.32), -1, 1);
      pitch += clampNum((H * 0.52 - input.mouseY) / (H * 0.34), -1, 1);
    }
    input.roll = clampNum(roll, -1, 1);
    input.pitch = clampNum(pitch, -1, 1);
    input.throttleDelta = thr;
    if (input.wheelDelta !== 0) hooks.onWheel?.(input.wheelDelta);
    input.wheelDelta = 0;
    return input;
  };
  return input;
}

function clampNum(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
