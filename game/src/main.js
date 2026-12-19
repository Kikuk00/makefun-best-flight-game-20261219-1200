// main.js — TAILWIND POST: your mail plane only climbs by riding the
// visible wind ribbons between island strips.
//
// State machine, mission flow and the frame loop. The world, flight
// model, renderer, HUD, input and synth each live in their own module;
// this file wires them together and owns the contract ledger.

import { makeWorld, ribbonAt, stepStorms, stripAlt } from './world.js';
import { makeCampaign, objective, objectiveLine, scoreMission } from './missions.js';
import { createPlane, stepFlight, gradeLanding, clamp } from './flight.js';
import { drawScene } from './render.js';
import {
  drawHUD, drawTitle, drawBoard, drawHelp, drawPause,
  drawComplete, drawCrashed, drawCampaignEnd,
} from './hud.js';
import { createInput } from './input.js';
import {
  initAudio, updateAudio, chime, thunk, splash, click, warning, thunder, toggleMute,
} from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 20261219;

const G = {
  world: makeWorld(seed),
  campaign: null, mission: null, missionIndex: 0, selected: 0,
  completed: new Set(), postage: 0, carryDamage: 0,
  plane: null, input: null, mode: 'title', returnMode: 'title',
  t: 0, dusk: 0.62, stormGrey: 0, lightning: 0, shakeY: 0,
  objective: null, objDist: 0, timeLeft: 0, message: null,
  raft: null, raftCooldown: 0, buttons: [], mouse: { x: -99, y: -99 },
  muted: false, routeRibbon: null, ribbonDir: 0,
  lastResult: null, failTitle: '', failText: '',
  attract: true, attractT: 0.3, thunderCooldown: 0, shot: null,
};
G.campaign = makeCampaign(G.world);
G.mission = G.campaign[0];
G.plane = createPlane(G.world.islands[0]);
refreshObjective();

function refreshObjective() {
  G.objective = objective(G.mission, G.world);
  G.objDist = Math.hypot(G.objective.x - G.plane.x, G.objective.y - G.plane.y);
  const from = G.mission.from;
  const to = G.mission.kind === 'rescue' ? G.mission.from : G.mission.to;
  G.routeRibbon = G.world.ribbons.find((r) =>
    (r.from === from && r.to === to) || (r.from === to && r.to === from))
    || G.world.ribbons[Math.min(from, G.world.ribbons.length - 1)];
}

// ---- mission flow -------------------------------------------------------------
function startMission(index) {
  G.missionIndex = index;
  G.selected = index;
  const m = G.campaign[index];
  m.phase = 'out'; m.integrity = 100;
  m.rafts = m.kind === 'rescue' ? 3 : 0;
  m.ribbonTime = 0; m.airTime = 0;
  G.mission = m;
  const home = G.world.islands[m.from];
  G.plane = createPlane(home);
  G.plane.x -= Math.cos(home.runway) * 700;
  G.plane.y -= Math.sin(home.runway) * 700;
  G.plane.fuel = m.fuel;
  G.plane.damage = G.carryDamage;
  G.timeLeft = m.time;
  G.dusk = m.dusk;
  G.raft = null; G.raftCooldown = 0;
  G.attract = false;
  G.mode = 'fly';
  refreshObjective();
  say(objectiveLine(m, G.world), 4.2);
  statusEl.textContent = `${m.title}. ${objectiveLine(m, G.world)}`;
}

function say(text, seconds = 3) {
  G.message = { text, until: G.t + seconds };
}

function completeMission() {
  const m = G.mission;
  const landing = gradeLanding(G.plane);
  const result = scoreMission(m, G.plane, G.timeLeft, landing);
  G.postage += result.total;
  G.completed.add(m.id);
  G.carryDamage = Math.round(G.plane.damage / 2);
  G.lastResult = {
    ...result,
    headline: m.kind === 'rescue'
      ? 'The raft is away and the crew will see morning.'
      : `Sacks down at ${G.world.islands[m.to].name} — touchdown: ${landing.grade}.`,
  };
  G.missionIndex = Math.min(G.campaign.length, Math.max(G.missionIndex + 1, m.id + 1));
  G.selected = Math.min(G.campaign.length - 1, G.missionIndex);
  G.mode = 'complete';
  chime(740, 0.5, 0.09);
  setTimeout(() => chime(1108, 0.6, 0.07), 160);
  statusEl.textContent = `Delivered. Earned ${result.total} postage.`;
}

function failMission(title, text) {
  G.failTitle = title;
  G.failText = text;
  G.mode = 'crashed';
  statusEl.textContent = `${title}. ${text}`;
}

function dropRaft() {
  const m = G.mission, p = G.plane;
  if (G.mode !== 'fly' || m.kind !== 'rescue' || m.phase !== 'out') return;
  if (m.rafts <= 0 || G.raft || G.raftCooldown > 0) return;
  m.rafts -= 1;
  G.raft = {
    x: p.x + Math.cos(p.heading) * 60,
    y: p.y + Math.sin(p.heading) * 60,
    alt: Math.max(30, p.alt - 12),
    vx: Math.cos(p.heading) * p.speed * 0.32,
    vy: Math.sin(p.heading) * p.speed * 0.32,
  };
  say('RAFT AWAY!', 1.8);
  chime(520, 0.25, 0.06);
}

// ---- per-frame simulation -------------------------------------------------------
function updateFly(dt) {
  const p = G.plane, m = G.mission;
  G.timeLeft -= dt;
  G.dusk = clamp(m.dusk + (1 - G.timeLeft / m.time) * 0.34, 0, 0.97);
  stepStorms(G.world, dt, G.t);
  G.raftCooldown = Math.max(0, G.raftCooldown - dt);
  m.airTime += dt;
  if (p.inRibbon) m.ribbonTime += dt;

  if (p.landed) { updateGroundRoll(dt); refreshObjective(); return; }

  const events = stepFlight(G, dt);
  const rib = ribbonAt(G.world, p.x, p.y, p.alt);
  G.ribbonDir = rib.dir;
  G.stormGrey = clamp(p.turbulence * 0.85, 0, 0.8);
  refreshObjective();

  if (m.kind === 'fragile') {
    if (p.g > 1.85) m.integrity = Math.max(0, m.integrity - (p.g - 1.85) * 26 * dt);
    if (p.turbulence > 0.5) m.integrity = Math.max(0, m.integrity - p.turbulence * 7 * dt);
    if (m.integrity <= 0 && !m.cargoWarned) {
      m.cargoWarned = true;
      say('THE CARGO IS SHATTERED — DELIVER WHAT IS LEFT', 4);
      warning();
    }
  }

  // Raft falling under its canopy.
  if (G.raft) {
    const r = G.raft;
    r.alt -= 15 * dt;
    r.x += r.vx * dt; r.y += r.vy * dt;
    r.vx *= (1 - dt * 0.7); r.vy *= (1 - dt * 0.7);
    if (r.alt <= 0) {
      const d = Math.hypot(r.x - m.flare.x, r.y - m.flare.y);
      G.raft = null;
      G.raftCooldown = 2;
      splash();
      if (d < 520) {
        m.phase = 'return';
        refreshObjective();
        say('RAFT ON THE WATER BESIDE THEM — NOW GET HOME', 4.5);
        chime(880, 0.5, 0.09);
      } else if (m.rafts > 0) {
        say(`RAFT MISSED BY ${Math.round(d)} m — CIRCLE AND DROP AGAIN`, 4);
        warning();
      } else {
        failMission('OUT OF RAFTS',
          'The last raft drifted wide of the flare. The sea keeps what it catches — circle back, slower and lower, and drop again.');
      }
    }
  }

  for (const ev of events) {
    if (ev === 'landed') {
      thunk();
      const dest = G.objective.island;
      if (G.objective.land && dest && p.landedIsland === dest && !p.roughLanding) {
        completeMission();
      } else if (G.objective.land && dest && p.landedIsland === dest && p.roughLanding) {
        p.damage = Math.min(100, p.damage + 10);
        completeMission();
      } else {
        say(`DOWN AT ${p.landedIsland ? p.landedIsland.name.toUpperCase() : 'NOWHERE'} — WRONG STRIP. THROTTLE UP, PULL W TO CLIMB OUT`, 5);
        warning();
      }
    } else if (ev === 'crashed-sea') {
      splash();
      failMission('INTO THE SEA',
        'She sank out of the wind and the water took her gently, which is more than the mail deserved. Stay in the ribbons; they are the only road up here.');
    } else if (ev === 'crashed-land') {
      thunk();
      failMission('HARD ARRIVAL',
        'Too fast, too steep, or too storm-beaten — the island collected its toll. Slow down, line up with the strip, and let the checklist go green.');
    } else if (ev === 'stall') {
      warning();
      say('STALL — NOSE DOWN, THROTTLE UP, FIND THE RIBBON', 3);
    } else if (ev === 'fuel-empty') {
      warning();
      say('TANKS DRY — YOU ARE A GLIDER NOW. RIBBONS OR SWIM', 4);
    }
  }

  if (G.mode === 'fly' && G.timeLeft <= 0) {
    failMission('DUSK WINS',
      'The light went, the strip lamps came on without you, and the post office locks its door at dark. Ride the ribbons harder and spend less time sightseeing.');
  }
}

function updateGroundRoll(dt) {
  const p = G.plane;
  // Rolling on a strip: steer with A/D, throttle up and pull W to fly again.
  p.heading += G.input.roll * 0.5 * dt;
  const target = p.throttle * 118;
  p.speed += (target - p.speed) * Math.min(1, dt * 0.7);
  p.roll *= (1 - dt * 4);
  p.pitch += (G.input.pitch - p.pitch) * Math.min(1, dt * 3);
  const ms = p.speed * 0.514 * 1.85;
  p.x += Math.cos(p.heading) * ms * dt;
  p.y += Math.sin(p.heading) * ms * dt;
  p.propAngle += dt * (6 + p.throttle * 55);
  p.vs = 0;
  if (p.speed > 64 && G.input.pitch > 0.3) {
    p.landed = false;
    p.roughLanding = false;
    p.alt += 6;
    p.vs = 4;
    say('AIRBORNE AGAIN — BACK TO THE RIBBON', 2.6);
  }
}

// Title-screen attract: the plane endlessly rides the first ribbon.
function updateAttract(dt) {
  G.attractT = (G.attractT + dt * 0.016) % 1;
  const rib = G.world.ribbons[0];
  const idx = G.attractT * (rib.pts.length - 2);
  const i = Math.floor(idx), f = idx - i;
  const a = rib.pts[i], b = rib.pts[i + 1];
  const p = G.plane;
  p.x = a.x + (b.x - a.x) * f;
  p.y = a.y + (b.y - a.y) * f;
  p.alt = a.alt + (b.alt - a.alt) * f;
  p.heading = Math.atan2(b.y - a.y, b.x - a.x);
  p.roll = Math.sin(G.t * 0.55) * 0.34;
  p.pitch = 0.32;
  p.speed = 112; p.throttle = 0.6; p.vs = 6;
  p.inRibbon = true; p.ribbonLift = 0.85; p.turbulence = 0;
  p.gearDown = false;
  p.propAngle += dt * 40;
  G.dusk = 0.64;
  G.stormGrey = 0;
  refreshObjective();
}

// ---- input wiring -----------------------------------------------------------------
function doAction(action) {
  initAudio(); click();
  if (action === 'start') startMission(Math.min(G.missionIndex, G.campaign.length - 1));
  else if (action === 'board') { G.mode = 'board'; }
  else if (action === 'title') { G.mode = 'title'; G.attract = true; }
  else if (action === 'fly-selected') startMission(G.selected);
  else if (action.startsWith('select-')) G.selected = Number(action.slice(7));
  else if (action === 'resume') G.mode = 'fly';
  else if (action === 'restart') startMission(G.mission.id);
  else if (action === 'next') {
    if (G.missionIndex >= G.campaign.length) G.mode = 'campaignEnd';
    else G.mode = 'board';
  } else if (action === 'again') {
    G.campaign = makeCampaign(G.world);
    G.completed.clear(); G.postage = 0; G.carryDamage = 0;
    G.missionIndex = 0; G.selected = 0; G.mission = G.campaign[0];
    G.mode = 'board';
  } else if (action === 'close-help') G.mode = G.returnMode;
}

G.input = createInput(canvas, {
  onKey(k) {
    initAudio();
    if (k === 'm') { G.muted = toggleMute(); return; }
    if (k === 'h') {
      if (G.mode === 'help') G.mode = G.returnMode;
      else { G.returnMode = G.mode; G.mode = 'help'; }
      return;
    }
    if (k === 'p' || k === 'escape') {
      if (G.mode === 'fly') G.mode = 'pause';
      else if (G.mode === 'pause') G.mode = 'fly';
      return;
    }
    if (k === ' ') { dropRaft(); return; }
    if (k === 'g' && G.mode === 'fly') {
      G.plane.gearDown = !G.plane.gearDown;
      say(G.plane.gearDown ? 'GEAR DOWN' : 'GEAR UP — SLEEKER, FASTER', 1.6);
      return;
    }
    if (k === 'r' && ['fly', 'pause', 'crashed'].includes(G.mode)) { startMission(G.mission.id); return; }
    if (k === 'enter') {
      if (G.mode === 'title') doAction('start');
      else if (G.mode === 'board') doAction('fly-selected');
      else if (G.mode === 'complete') doAction('next');
      else if (G.mode === 'crashed') doAction('restart');
      else if (G.mode === 'pause') G.mode = 'fly';
      else if (G.mode === 'campaignEnd') doAction('again');
      return;
    }
    if (G.mode === 'board' && k >= '1' && k <= '8') G.selected = Number(k) - 1;
    if (G.mode === 'board' && k === 'arrowdown') G.selected = Math.min(7, G.selected + 1);
    if (G.mode === 'board' && k === 'arrowup') G.selected = Math.max(0, G.selected - 1);
  },
  onPointerDown(x, y) {
    initAudio();
    G.mouse.x = x; G.mouse.y = y;
    for (let i = G.buttons.length - 1; i >= 0; i--) {
      const b = G.buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        doAction(b.action);
        return;
      }
    }
  },
  onWheel(delta) {
    if (G.mode === 'fly') G.plane.throttle = clamp(G.plane.throttle + delta, 0, 1);
  },
});
window.addEventListener('pointermove', (e) => { G.mouse.x = e.clientX; G.mouse.y = e.clientY; });

// ---- deterministic screenshot scenes ----------------------------------------------
function placeOnRibbon(rib, frac, headingOffset = 0) {
  const idx = frac * (rib.pts.length - 2);
  const i = Math.floor(idx), f = idx - i;
  const a = rib.pts[i], b = rib.pts[Math.min(rib.pts.length - 1, i + 3)];
  const p = G.plane;
  p.x = a.x + (rib.pts[i + 1].x - a.x) * f;
  p.y = a.y + (rib.pts[i + 1].y - a.y) * f;
  p.alt = a.alt;
  p.heading = Math.atan2(b.y - a.y, b.x - a.x) + headingOffset;
  p.inRibbon = true; p.ribbonLift = 0.84;
  G.ribbonDir = Math.atan2(b.y - a.y, b.x - a.x);
}

function setupShot(n) {
  G.shot = n;
  G.buttons = [];
  if (n === 1) {
    // Cover: climbing the ribbon toward Port Saffron at dusk, storm astern-left.
    startMission(0);
    G.postage = 340; G.t = 14.2; G.timeLeft = 97; G.dusk = 0.68;
    placeOnRibbon(G.world.ribbons[0], 0.44, -0.09);
    const p = G.plane;
    p.speed = 112; p.throttle = 0.6; p.fuel = 68; p.damage = 8;
    p.roll = 0.3; p.pitch = 0.36; p.vs = 6.4; p.gearDown = false;
    const fwd = { x: Math.cos(p.heading), y: Math.sin(p.heading) };
    const left = { x: -Math.sin(p.heading), y: Math.cos(p.heading) };
    const storm = G.world.storms[0];
    storm.x = p.x + fwd.x * 3000 + left.x * 2500;
    storm.y = p.y + fwd.y * 3000 + left.y * 2500;
    storm.r = 1500;
    refreshObjective();
    say('', 0); G.message = null;
  } else if (n === 2) {
    // Final approach: runway big ahead, checklist lit, morning gold.
    startMission(0);
    G.postage = 340; G.t = 8.7; G.timeLeft = 42; G.dusk = 0.3;
    const isl = G.world.islands[1];
    const p = G.plane;
    p.x = isl.x - Math.cos(isl.runway) * 1180 - Math.sin(isl.runway) * 40;
    p.y = isl.y - Math.sin(isl.runway) * 1180 + Math.cos(isl.runway) * 40;
    p.heading = isl.runway + 0.03;
    p.alt = stripAlt(isl) + 112;
    p.speed = 69; p.throttle = 0.34; p.fuel = 54; p.damage = 8;
    p.roll = 0.07; p.pitch = -0.16; p.vs = -2.4; p.gearDown = true;
    p.inRibbon = false; p.ribbonLift = 0.12;
    refreshObjective();
    G.message = null;
  } else if (n === 3) {
    // Storm rescue: raft under canopy, flare smoking, lightning about.
    startMission(1);
    G.postage = 460; G.t = 21.4; G.timeLeft = 134; G.dusk = 0.2;
    const m = G.mission, p = G.plane;
    const toFlare = Math.atan2(m.flare.y - G.world.islands[1].y, m.flare.x - G.world.islands[1].x);
    p.x = m.flare.x - Math.cos(toFlare) * 1180;
    p.y = m.flare.y - Math.sin(toFlare) * 1180;
    p.heading = toFlare + 0.06;
    p.alt = 248; p.speed = 86; p.throttle = 0.72; p.fuel = 61; p.damage = 26;
    p.roll = -0.36; p.pitch = 0.14; p.vs = 1.8; p.gearDown = false;
    p.inRibbon = false; p.ribbonLift = 0.05; p.turbulence = 0.55; p.shake = 0.5;
    G.stormGrey = 0.5;
    const storm = G.world.storms[0];
    storm.x = m.flare.x + Math.cos(toFlare + 0.7) * 1500;
    storm.y = m.flare.y + Math.sin(toFlare + 0.7) * 1500;
    storm.r = 1650;
    m.rafts = 2;
    G.raft = {
      x: p.x + Math.cos(p.heading) * 640 + Math.sin(p.heading) * 210,
      y: p.y + Math.sin(p.heading) * 640 - Math.cos(p.heading) * 210,
      alt: 96, vx: 0, vy: 0,
    };
    G.lightning = 0.55;
    refreshObjective();
    say('RAFT AWAY — HOLD HER STEADY', 99);
  } else if (n === 4) {
    // Contract board: chart, stamps, the fragile run selected.
    G.completed = new Set([0, 1]);
    G.missionIndex = 2; G.selected = 2; G.postage = 812;
    G.mission = G.campaign[2];
    G.t = 5.2; G.dusk = 0.5;
    placeOnRibbon(G.world.ribbons[1], 0.4, 0);
    G.plane.speed = 104; G.plane.throttle = 0.58; G.plane.gearDown = false;
    G.plane.roll = 0.24; G.plane.pitch = 0.3;
    refreshObjective();
    G.mode = 'board';
    G.message = null;
  }
  G.mode = n === 4 ? 'board' : 'fly';
}
window.__shot = setupShot;

// ---- frame loop ---------------------------------------------------------------------
let W = 1280, H = 800;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const shotParam = params.get('shot');
if (shotParam) setupShot(Number(shotParam) || 1);
else { G.attract = true; updateAttract(0); }

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  G.buttons = [];
  G.lightning = Math.max(0, G.lightning - dt * 2.4);
  G.thunderCooldown = Math.max(0, G.thunderCooldown - dt);

  if (!G.shot) {
    if (G.mode === 'fly') {
      G.t += dt;
      G.input.poll(W, H);
      updateFly(dt);
    } else if (G.mode === 'title' || (G.mode === 'board' && G.attract)) {
      G.t += dt;
      updateAttract(dt);
    } else if (G.mode !== 'pause' && G.mode !== 'help') {
      G.t += dt; // ribbons keep flowing behind menus
    }
  }

  updateAudio(G);
  drawScene(ctx, G, W, H);
  if (G.lightning > 0.65 && G.thunderCooldown <= 0 && G.mode === 'fly' && !G.shot) {
    thunder();
    G.thunderCooldown = 4.5;
  }
  if (G.mode === 'fly' || G.mode === 'pause' || G.mode === 'help') drawHUD(ctx, G, W, H);
  if (G.mode === 'title') drawTitle(ctx, G, W, H);
  else if (G.mode === 'board') drawBoard(ctx, G, W, H);
  else if (G.mode === 'help') drawHelp(ctx, G, W, H);
  else if (G.mode === 'pause') drawPause(ctx, G, W, H);
  else if (G.mode === 'complete') drawComplete(ctx, G, W, H);
  else if (G.mode === 'crashed') drawCrashed(ctx, G, W, H);
  else if (G.mode === 'campaignEnd') drawCampaignEnd(ctx, G, W, H);
}
requestAnimationFrame(frame);
