// audio.js — every sound is synthesised: a puttering engine whose pitch
// follows the throttle, wind that rises with speed and ribbon lift,
// a soft chime when the ribbon catches you, and distant thunder.

let ctx = null, master = null, engineOsc = null, engineGain = null;
let windGain = null, windFilter = null, muted = false, wasInRibbon = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { return; }
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);

  // Engine: two detuned saws through a lowpass, putter from an LFO.
  engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 62;
  const sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = 31;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
  engineGain = ctx.createGain(); engineGain.gain.value = 0.0;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 11;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.018;
  lfo.connect(lfoGain); lfoGain.connect(engineGain.gain);
  engineOsc.connect(lp); sub.connect(lp); lp.connect(engineGain); engineGain.connect(master);
  engineOsc.start(); sub.start(); lfo.start();
  engineOsc._sub = sub; engineOsc._lp = lp; engineOsc._lfo = lfo;

  // Wind: looped noise through a bandpass that opens with speed.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; data[i] = last * 3.2; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 600; windFilter.Q.value = 0.6;
  windGain = ctx.createGain(); windGain.gain.value = 0.0;
  src.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
  src.start();
  audio._noiseBuf = buf;
}

const audio = { _noiseBuf: null };

export function updateAudio(G) {
  if (!ctx || !engineOsc) return;
  const p = G.plane, flying = G.mode === 'fly';
  const t = ctx.currentTime;
  const rpm = flying ? 0.25 + p.throttle * 0.75 : 0;
  engineOsc.frequency.setTargetAtTime(48 + rpm * 74, t, 0.08);
  engineOsc._sub.frequency.setTargetAtTime(24 + rpm * 37, t, 0.08);
  engineOsc._lfo.frequency.setTargetAtTime(7 + rpm * 15, t, 0.1);
  engineOsc._lp.frequency.setTargetAtTime(300 + rpm * 700, t, 0.1);
  engineGain.gain.setTargetAtTime(flying ? 0.045 + rpm * 0.05 : 0, t, 0.15);
  const wind = flying ? Math.min(0.16, (p.speed / 140) * 0.09 + p.ribbonLift * 0.07 + p.turbulence * 0.06) : 0;
  windGain.gain.setTargetAtTime(wind, t, 0.2);
  windFilter.frequency.setTargetAtTime(420 + p.speed * 5 + p.ribbonLift * 500, t, 0.2);
  if (flying && p.inRibbon && !wasInRibbon) chime(880, 0.12, 0.05);
  wasInRibbon = flying && p.inRibbon;
}

function tone(freq, dur, vol, type = 'sine', slideTo = null) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export function chime(freq = 880, dur = 0.35, vol = 0.08) {
  tone(freq, dur, vol); tone(freq * 1.5, dur * 0.8, vol * 0.5);
}
export function thunk() { tone(90, 0.28, 0.22, 'sine', 42); }
export function splash() { tone(320, 0.5, 0.12, 'triangle', 70); }
export function click() { tone(660, 0.06, 0.05, 'triangle'); }
export function warning() { tone(520, 0.16, 0.07, 'square'); setTimeout(() => tone(520, 0.16, 0.07, 'square'), 200); }

export function thunder() {
  if (!ctx || !audio._noiseBuf) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = audio._noiseBuf;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.setValueAtTime(320, t);
  lp.frequency.exponentialRampToValueAtTime(60, t + 1.6);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.3, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
  src.connect(lp); lp.connect(g); g.connect(master);
  src.start(t); src.stop(t + 2);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }
