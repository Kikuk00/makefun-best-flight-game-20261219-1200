// hud.js — instruments, mission card, minimap and every screen that
// is not the sky: title, contract board, help, pause and debriefs.
// Altitude, speed and heading are always lit; the ribbon state is a
// pill you can read at thumbnail size, because it is the whole game.

import { angleDiff, headingDeg, stripAlt } from './world.js';
import { clamp } from './flight.js';
import { MISSION_KINDS, objectiveLine } from './missions.js';
import { projectPoint, roundRect, drawPlane } from './render.js';

const INK = '#eaf2fb', DIM = '#9db4cc', GOLD = '#ffcd5c', TEAL = '#5eead4';
const PANEL = 'rgba(9,20,38,0.78)', EDGE = 'rgba(140,180,220,0.35)';

export function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = PANEL;
  roundRect(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = EDGE; ctx.lineWidth = 1.4;
  roundRect(ctx, x, y, w, h, r); ctx.stroke();
}

export function addButton(ctx, G, x, y, w, h, label, action, primary = false) {
  G.buttons.push({ x, y, w, h, action });
  const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  ctx.fillStyle = primary ? (hover ? '#ffd98a' : GOLD) : (hover ? 'rgba(70,110,150,0.9)' : 'rgba(28,48,74,0.92)');
  roundRect(ctx, x, y, w, h, 9); ctx.fill();
  ctx.strokeStyle = primary ? '#8a5f14' : EDGE; ctx.lineWidth = 1.4;
  roundRect(ctx, x, y, w, h, 9); ctx.stroke();
  ctx.fillStyle = primary ? '#3a2804' : INK;
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

function bar(ctx, x, y, w, h, frac, colour, label, valueText) {
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.fillStyle = DIM;
  ctx.fillText(label, x, y - 4);
  ctx.textAlign = 'right'; ctx.fillStyle = INK;
  ctx.fillText(valueText, x + w, y - 4);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, x, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.01) { roundRect(ctx, x, y, Math.max(h, w * clamp(frac, 0, 1)), h, h / 2); ctx.fill(); }
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// ---- in-flight HUD ----------------------------------------------------------
export function drawHUD(ctx, G, W, H) {
  const p = G.plane, m = G.mission;
  drawCompass(ctx, G, W);
  drawMissionCard(ctx, G, m);
  drawPostageCard(ctx, G, W);
  drawTape(ctx, 16, H * 0.36, 92, H * 0.38, p.alt, 50, 260, 'ALT m',
    (v) => `${Math.round(v)}`, [[0, 90, '#ff6b5e']]);
  drawTape(ctx, W - 108, H * 0.36, 92, H * 0.38, p.speed, 10, 62, 'SPEED kt',
    (v) => `${Math.round(v)}`, [[0, 54, '#ff6b5e'], [54, 68, '#ffb03a'], [118, 200, '#ff6b5e']]);
  drawGauges(ctx, G, H);
  drawMinimap(ctx, G, W - 276, H - 196, 260, 180, false);
  drawRibbonPill(ctx, G, W);
  drawObjectiveLabel(ctx, G, W, H);
  if (G.objective && G.objective.land && G.objDist < 1750) drawLandingGuide(ctx, G, W, H);
  if (G.message && G.t < G.message.until) {
    ctx.font = '800 25px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(G.message.text).width;
    panel(ctx, W / 2 - tw / 2 - 22, H * 0.2, tw + 44, 46, 12);
    ctx.fillStyle = GOLD;
    ctx.fillText(G.message.text, W / 2, H * 0.2 + 32);
  }
  // Stall / sink warnings flash where the eyes already are.
  const warn = p.stalled ? 'STALL — NOSE DOWN, FIND THE RIBBON'
    : p.fuel <= 0 ? 'TANKS DRY — GLIDE THE RIBBON HOME'
    : p.alt < 130 && G.objDist > 900 ? 'LOW — YOU ARE SINKING OUT OF THE WIND'
    : null;
  if (warn && (G.t * 1.6) % 1 < 0.78) {
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(warn).width;
    ctx.fillStyle = 'rgba(120,22,16,0.85)';
    roundRect(ctx, W / 2 - tw / 2 - 18, H * 0.845, tw + 36, 38, 9); ctx.fill();
    ctx.fillStyle = '#ffe9e2';
    ctx.fillText(warn, W / 2, H * 0.845 + 26);
  }
}

function drawCompass(ctx, G, W) {
  const p = G.plane;
  const w = Math.min(560, W * 0.46), x = W / 2 - w / 2, y = 14, h = 46;
  panel(ctx, x, y, w, h, 10);
  const hdg = headingDeg(p.heading);
  const pxPerDeg = w / 110;
  ctx.save();
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 8); ctx.clip();
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const sx = W / 2 + (deg - hdg + (deg - hdg > 180 ? -360 : deg - hdg < -180 ? 360 : 0)) * pxPerDeg;
    if (sx < x + 6 || sx > x + w - 6) continue;
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(sx, y + h - 8); ctx.lineTo(sx, y + h - (major ? 20 : 14)); ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] || String(deg / 10).padStart(2, '0');
      ctx.fillStyle = 'NSEW'.includes(label) ? GOLD : INK;
      ctx.fillText(label, sx, y + 20);
    }
  }
  // Target bug (gold) and ribbon-direction bug (teal).
  const bug = (bearing, colour, dy) => {
    const rel = angleDiff(bearing, p.heading) * 180 / Math.PI;
    if (Math.abs(rel) > 54) return;
    const sx = W / 2 + rel * pxPerDeg;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(sx, y + h - 6 + dy); ctx.lineTo(sx - 7, y + h - 17 + dy); ctx.lineTo(sx + 7, y + h - 17 + dy);
    ctx.closePath(); ctx.fill();
  };
  if (G.objective) bug(Math.atan2(G.objective.y - p.y, G.objective.x - p.x), GOLD, 0);
  if (p.inRibbon) bug(G.ribbonDir || p.heading, TEAL, -13);
  ctx.restore();
  // Centre lubber + digital heading.
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(W / 2, y + h - 4); ctx.lineTo(W / 2 - 8, y + h - 18); ctx.lineTo(W / 2 + 8, y + h - 18);
  ctx.closePath(); ctx.fill();
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.fillStyle = INK;
  ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, y + 21);
}

function drawMissionCard(ctx, G, m) {
  const x = 16, y = 14, w = 352;
  const h = m.kind === 'fragile' ? 148 : m.kind === 'rescue' ? 148 : 122;
  panel(ctx, x, y, w, h);
  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText(`CONTRACT ${m.id + 1}/8 · ${MISSION_KINDS[m.kind].label}`, x + 16, y + 26);
  ctx.fillStyle = INK;
  ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillText(objectiveLine(m, G.world), x + 16, y + 52, w - 32);
  ctx.font = '600 14.5px system-ui, sans-serif';
  ctx.fillStyle = DIM;
  const distKm = (G.objDist / 1000).toFixed(1);
  ctx.fillText(`${G.objective.label} · ${distKm} km`, x + 16, y + 76);
  const urgent = G.timeLeft < 45;
  ctx.fillStyle = urgent && (G.t * 2) % 1 < 0.7 ? '#ff8a7a' : INK;
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.fillText(`⏱ ${fmtTime(G.timeLeft)} to dusk`, x + 16, y + 102);
  ctx.fillStyle = DIM;
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`pay ${m.reward} ✉`, x + w - 16, y + 102);
  ctx.textAlign = 'left';
  if (m.kind === 'fragile') {
    bar(ctx, x + 16, y + 126, w - 32, 9, m.integrity / 100,
      m.integrity > 55 ? TEAL : m.integrity > 25 ? '#ffb03a' : '#ff6b5e',
      'CARGO INTEGRITY', `${Math.round(m.integrity)}%`);
  }
  if (m.kind === 'rescue') {
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillStyle = INK;
    ctx.fillText(`Rafts aboard: ${'🛟'.repeat(Math.max(0, m.rafts)) || 'none'}`, x + 16, y + 130);
    ctx.fillStyle = DIM;
    ctx.fillText(m.phase === 'out' ? 'SPACE drops a raft' : 'head home', x + 170, y + 130);
  }
}

function drawPostageCard(ctx, G, W) {
  const w = 238, x = W - w - 16, y = 14;
  panel(ctx, x, y, w, 86);
  ctx.textAlign = 'left';
  ctx.fillStyle = DIM;
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('POSTAGE EARNED', x + 16, y + 25);
  ctx.fillStyle = GOLD;
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(`${G.postage} ✉`, x + 16, y + 58);
  // Dusk clock bar.
  const frac = clamp(G.dusk, 0, 1);
  const grad = ctx.createLinearGradient(x + 16, 0, x + w - 16, 0);
  grad.addColorStop(0, '#7db8dd'); grad.addColorStop(0.7, '#ff9a56'); grad.addColorStop(1, '#2b2a5e');
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, x + 16, y + 68, w - 32, 7, 3.5); ctx.fill();
  ctx.fillStyle = grad;
  roundRect(ctx, x + 16, y + 68, Math.max(7, (w - 32) * frac), 7, 3.5); ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(x + 16 + (w - 32) * frac, y + 71.5, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = DIM;
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(G.muted ? 'M unmute' : 'P pause · H help', x + w - 16, y + 25);
  ctx.textAlign = 'left';
}

function drawTape(ctx, x, y, w, h, value, step, span, label, fmt, zones) {
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 8); ctx.clip();
  const cy = y + h / 2;
  const pxPer = (h / 2) / span;
  for (const [lo, hi, col] of zones) {
    const yTop = cy - (hi - value) * pxPer, yBot = cy - (lo - value) * pxPer;
    ctx.fillStyle = col + '55';
    ctx.fillRect(x + w - 16, Math.max(y, yTop), 10, Math.min(y + h, yBot) - Math.max(y, yTop));
  }
  ctx.font = '600 12.5px system-ui, sans-serif';
  const first = Math.floor((value - span) / step) * step;
  for (let v = first; v <= value + span; v += step) {
    if (v < 0) continue;
    const sy = cy - (v - value) * pxPer;
    const major = Math.round(v / step) % 2 === 0;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(x + w - (major ? 30 : 20), sy); ctx.lineTo(x + w - 8, sy);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = DIM; ctx.textAlign = 'right';
      ctx.fillText(fmt(v), x + w - 36, sy + 4);
    }
  }
  ctx.restore();
  // Digital readout box at centre.
  ctx.fillStyle = 'rgba(6,14,26,0.92)';
  roundRect(ctx, x + 7, cy - 17, w - 14, 34, 7); ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.6;
  roundRect(ctx, x + 7, cy - 17, w - 14, 34, 7); ctx.stroke();
  ctx.fillStyle = '#fff6da';
  ctx.font = '800 21px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(fmt(value), x + w / 2, cy + 7);
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  const tipX = x < 200 ? x + w - 2 : x + 2;
  const dir = x < 200 ? 1 : -1;
  ctx.moveTo(tipX, cy); ctx.lineTo(tipX - dir * 10, cy - 7); ctx.lineTo(tipX - dir * 10, cy + 7);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = DIM;
  ctx.font = '800 11.5px system-ui, sans-serif';
  ctx.fillText(label, x + w / 2, y + 20);
}

function drawGauges(ctx, G, H) {
  const p = G.plane;
  const x = 16, w = 252, h = 168, y = H - h - 16;
  panel(ctx, x, y, w, h);
  bar(ctx, x + 16, y + 34, w - 32, 11, p.throttle, '#ffb03a', 'THROTTLE  Shift/Ctrl',
    `${Math.round(p.throttle * 100)}%`);
  bar(ctx, x + 16, y + 72, w - 32, 11, p.fuel / 100,
    p.fuel > 30 ? TEAL : p.fuel > 14 ? '#ffb03a' : '#ff6b5e', 'FUEL',
    `${Math.round(p.fuel)}%`);
  bar(ctx, x + 16, y + 110, w - 32, 11, 1 - p.damage / 100,
    p.damage < 40 ? '#8fd18b' : p.damage < 70 ? '#ffb03a' : '#ff6b5e', 'AIRFRAME',
    `${Math.round(100 - p.damage)}%`);
  // Vertical speed + G readouts.
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillStyle = DIM; ctx.textAlign = 'left';
  ctx.fillText('VERT SPEED', x + 16, y + 138);
  ctx.fillText('G-LOAD', x + 138, y + 138);
  ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillStyle = p.vs >= 0 ? TEAL : '#ff9a86';
  ctx.fillText(`${p.vs >= 0 ? '▲ +' : '▼ '}${p.vs.toFixed(1)} m/s`, x + 16, y + 160);
  ctx.fillStyle = p.g > 2 ? '#ff6b5e' : p.g > 1.6 ? '#ffb03a' : INK;
  ctx.fillText(`${p.g.toFixed(1)} g`, x + 138, y + 160);
  // Ribbon lift meter.
  ctx.fillStyle = DIM;
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText('LIFT', x + 196, y + 138);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, x + 196, y + 144, 40, 12, 6); ctx.fill();
  ctx.fillStyle = TEAL;
  if (p.ribbonLift > 0.02) {
    roundRect(ctx, x + 196, y + 144, Math.max(10, 40 * clamp(p.ribbonLift, 0, 1)), 12, 6); ctx.fill();
  }
}

function drawRibbonPill(ctx, G, W) {
  const p = G.plane;
  const y = 72;
  let text, bg, fg;
  if (G.objective && G.objective.land && G.objDist < 1700) {
    text = `🛬 FINAL APPROACH — GREASE HER ONTO THE STRIP`;
    bg = 'rgba(96,66,10,0.9)'; fg = '#ffe9b8';
  } else if (p.inRibbon) {
    text = `≋ IN THE RIBBON · CLIMBING ON WIND · FUEL SIPPING`;
    bg = 'rgba(10,80,72,0.88)'; fg = '#b8fff2';
  } else if (p.turbulence > 0.25) {
    text = `⛈ STORM CHOP — AIRFRAME TAKING A BEATING`;
    bg = 'rgba(70,52,86,0.9)'; fg = '#e6dcff';
  } else {
    text = `SINKING OUTSIDE THE WIND — FIND A RIBBON ≋`;
    bg = 'rgba(96,44,20,0.88)'; fg = '#ffe3c4';
  }
  ctx.font = '800 16.5px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const x = W / 2 - tw / 2 - 20;
  ctx.fillStyle = bg;
  roundRect(ctx, x, y, tw + 40, 36, 18); ctx.fill();
  ctx.strokeStyle = p.inRibbon ? TEAL : 'rgba(255,205,92,0.6)';
  ctx.lineWidth = 1.8;
  roundRect(ctx, x, y, tw + 40, 36, 18); ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.fillText(text, W / 2, y + 24);
}

function drawObjectiveLabel(ctx, G, W, H) {
  if (!G.objective) return;
  const pr = projectPoint(G, G.objective.x, G.objective.y, G.objective.alt, W, H);
  if (!pr) {
    // Off-screen arrow at the edge, pointing the way to turn.
    const rel = angleDiff(Math.atan2(G.objective.y - G.plane.y, G.objective.x - G.plane.x), G.plane.heading);
    const sx = rel > 0 ? W - 150 : 150;
    ctx.fillStyle = GOLD;
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(rel > 0 ? '➤' : '⬅', sx, H * 0.42);
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(`${G.objective.label} ${(G.objDist / 1000).toFixed(1)} km`, sx, H * 0.42 + 26);
    return;
  }
  const ly = pr.y - clamp(120 * pr.scale * 2.2, 16, 90) - 22;
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const text = `${G.objective.label} · ${(G.objDist / 1000).toFixed(1)} km`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(8,18,34,0.66)';
  roundRect(ctx, pr.x - tw / 2 - 10, ly - 19, tw + 20, 27, 7); ctx.fill();
  ctx.fillStyle = GOLD;
  ctx.fillText(text, pr.x, ly);
}

function drawLandingGuide(ctx, G, W, H) {
  const p = G.plane, isl = G.objective.island;
  if (!isl) return;
  const w = 238, x = W - w - 128, y = H * 0.36;
  panel(ctx, x, y, w, 168);
  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText('LANDING — LINE HER UP', x + 14, y + 24);
  const alignErr = Math.min(
    Math.abs(angleDiff(p.heading, isl.runway)),
    Math.abs(angleDiff(p.heading, isl.runway + Math.PI))) * 180 / Math.PI;
  const glideAlt = stripAlt(isl) + G.objDist * 0.09;
  const rows = [
    ['Heading aligned', alignErr < 22, `${Math.round(alignErr)}° off`],
    ['Speed under 92 kt', p.speed < 92, `${Math.round(p.speed)} kt`],
    ['On the glide path', Math.abs(p.alt - glideAlt) < 70,
      p.alt > glideAlt + 70 ? 'too high' : p.alt < glideAlt - 70 ? 'too low' : 'on path'],
    ['Gentle descent', p.vs > -5.5, `${p.vs.toFixed(1)} m/s`],
    ['Gear down', p.gearDown, p.gearDown ? 'down ✓' : 'G to lower'],
  ];
  rows.forEach(([label, ok, val], i) => {
    const ry = y + 52 + i * 23;
    ctx.fillStyle = ok ? '#8fd18b' : '#ff9a86';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText(ok ? '✓' : '✗', x + 14, ry);
    ctx.fillStyle = INK;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(label, x + 38, ry);
    ctx.fillStyle = DIM;
    ctx.textAlign = 'right';
    ctx.fillText(val, x + w - 14, ry);
    ctx.textAlign = 'left';
  });
}

// ---- minimap / chart ---------------------------------------------------------
export function drawMinimap(ctx, G, x, y, w, h, big) {
  panel(ctx, x, y, w, h, big ? 14 : 10);
  const isl = G.world.islands;
  const minX = Math.min(...isl.map((i) => i.x)) - 1600;
  const maxX = Math.max(...isl.map((i) => i.x)) + 1600;
  const minY = Math.min(...isl.map((i) => i.y)) - 2400;
  const maxY = Math.max(...isl.map((i) => i.y)) + 2400;
  const sx = (wx) => x + 12 + ((wx - minX) / (maxX - minX)) * (w - 24);
  const sy = (wy) => y + h - 12 - ((wy - minY) / (maxY - minY)) * (h - 24);
  ctx.save();
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 9); ctx.clip();
  const sea = ctx.createLinearGradient(0, y, 0, y + h);
  sea.addColorStop(0, '#173d5c'); sea.addColorStop(1, '#0e2a44');
  ctx.fillStyle = sea; ctx.fillRect(x, y, w, h);
  // Chart graticule.
  ctx.strokeStyle = 'rgba(140,190,230,0.14)'; ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    ctx.beginPath(); ctx.moveTo(x + (w * i) / 6, y); ctx.lineTo(x + (w * i) / 6, y + h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y + (h * i) / 6); ctx.lineTo(x + w, y + (h * i) / 6); ctx.stroke();
  }
  // Ribbons on the chart.
  ctx.strokeStyle = 'rgba(94,234,212,0.75)';
  ctx.lineWidth = big ? 3 : 2;
  ctx.setLineDash([6, 4]);
  for (const rib of G.world.ribbons) {
    ctx.beginPath();
    rib.pts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(sx(pt.x), sy(pt.y)); else ctx.lineTo(sx(pt.x), sy(pt.y));
    });
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Storms.
  for (const s of G.world.storms) {
    const r = (s.r / (maxX - minX)) * (w - 24);
    ctx.fillStyle = 'rgba(150,160,180,0.4)';
    ctx.beginPath(); ctx.arc(sx(s.x), sy(s.y), r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(200,210,230,0.7)';
    ctx.beginPath();
    ctx.arc(sx(s.x), sy(s.y), r * 0.55, G.t * 0.8, G.t * 0.8 + 4.2);
    ctx.stroke();
    ctx.font = `${big ? 17 : 13}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('⛈', sx(s.x), sy(s.y) + 5);
  }
  // Islands + strips + names.
  for (const island of isl) {
    const r = Math.max(big ? 13 : 8, (island.r / (maxX - minX)) * (w - 24));
    ctx.fillStyle = '#3f7d4e';
    ctx.beginPath(); ctx.ellipse(sx(island.x), sy(island.y), r, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d9c28e';
    ctx.beginPath(); ctx.ellipse(sx(island.x), sy(island.y), r * 0.72, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4c8a58';
    ctx.beginPath(); ctx.ellipse(sx(island.x), sy(island.y), r * 0.52, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();
    if (island.strip) {
      ctx.strokeStyle = '#f2ecd8'; ctx.lineWidth = big ? 3.4 : 2.2;
      const dx = Math.cos(island.runway) * r * 0.62, dy = -Math.sin(island.runway) * r * 0.62;
      ctx.beginPath();
      ctx.moveTo(sx(island.x) - dx, sy(island.y) - dy);
      ctx.lineTo(sx(island.x) + dx, sy(island.y) + dy);
      ctx.stroke();
    }
    if (big) {
      // Per-island label placement (dx px, side -1 above / +1 below),
      // tuned to the chain's shape so neighbouring names never collide:
      // Gullwing tucks below-right of Port Saffron, Lantern/Marrow sit
      // on opposite sides, Albatross drops below so Final Post's label
      // can go above its own icon.
      const LABEL_POS = [
        { dx: 6, side: 1 }, { dx: -8, side: -1 }, { dx: 38, side: 1 },
        { dx: 12, side: -1 }, { dx: -10, side: -1 }, { dx: -14, side: 1 },
        { dx: 18, side: 1 }, { dx: -20, side: 1 }, { dx: -4, side: -1 },
      ];
      const lp = LABEL_POS[island.id] || { dx: 0, side: island.id % 2 ? -1 : 1 };
      const lx = sx(island.x) + lp.dx;
      const ly = lp.side < 0 ? sy(island.y) - r - 5 : sy(island.y) + r + 16;
      ctx.font = '600 12.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(6,18,32,0.85)';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(island.name, lx, ly);
      ctx.fillStyle = 'rgba(234,242,251,0.95)';
      ctx.fillText(island.name, lx, ly);
    }
  }
  // Flare + objective ring.
  if (G.mission && G.mission.kind === 'rescue' && G.mission.phase === 'out') {
    ctx.font = `${big ? 20 : 15}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('🔥', sx(G.mission.flare.x), sy(G.mission.flare.y) + 6);
  }
  if (G.objective) {
    const r = (big ? 17 : 12) * (1 + 0.16 * Math.sin(G.t * 4));
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(sx(G.objective.x), sy(G.objective.y), r, 0, Math.PI * 2); ctx.stroke();
  }
  // The plane arrow.
  const px = sx(G.plane.x), py = sy(G.plane.y);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-G.plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#17304a'; ctx.lineWidth = 1.4;
  const s = big ? 1.25 : 1;
  ctx.beginPath();
  ctx.moveTo(11 * s, 0); ctx.lineTo(-7 * s, -7 * s); ctx.lineTo(-3.4 * s, 0); ctx.lineTo(-7 * s, 7 * s);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = DIM;
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(big ? 'ARCHIPELAGO CHART · ≋ WIND RIBBONS' : 'CHART ≋', x + 12, y + 19);
  ctx.textAlign = 'right';
  ctx.fillText('N ↑', x + w - 12, y + 19);
  ctx.textAlign = 'left';
}

// ---- screens ------------------------------------------------------------------
export function drawTitle(ctx, G, W, H) {
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(6,14,28,0.88)');
  grad.addColorStop(0.55, 'rgba(6,14,28,0.55)');
  grad.addColorStop(1, 'rgba(6,14,28,0.08)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  const x = 64;
  ctx.textAlign = 'left';
  ctx.fillStyle = TEAL;
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.fillText('≋  THE ARCHIPELAGO POSTAL SERVICE  ≋', x, 118);
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 86px system-ui, sans-serif';
  ctx.fillText('TAILWIND', x - 4, 202);
  ctx.fillText('POST', x - 4, 286);
  ctx.fillStyle = GOLD;
  ctx.fillRect(x, 308, 340, 5);
  ctx.fillStyle = INK;
  ctx.font = '600 22px system-ui, sans-serif';
  wrapText(ctx, 'Your mail plane only climbs by riding the visible wind ribbons between island strips. Outside the wind, she sinks. Inside it, she soars for free.', x, 348, 520, 31);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = DIM;
  const lines = [
    'A / D or ← →   bank and turn        W / S   climb / descend',
    'Shift / Ctrl   throttle (wheel trims)   SPACE   drop a raft',
    'G gear · P pause · H help · M mute · drag mouse to steer',
  ];
  lines.forEach((line, i) => ctx.fillText(line, x, 486 + i * 30));
  addButton(ctx, G, x, 596, 252, 56, '▶  FLY THE POST', 'start', true);
  addButton(ctx, G, x + 272, 596, 252, 56, 'CONTRACT BOARD', 'board');
  ctx.fillStyle = DIM;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('8 contracts · mail runs, storm rescues, fragile cargo, fuel-starved glides', x, 694);
}

export function drawBoard(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(5,12,24,0.82)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText('CONTRACT BOARD', 44, 62);
  ctx.fillStyle = GOLD;
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`POSTAGE ${G.postage} ✉`, W - 44, 62);
  ctx.textAlign = 'left';
  drawMinimap(ctx, G, 44, 88, 640, 430, true);
  // Selected contract detail under the chart.
  const m = G.campaign[G.selected];
  panel(ctx, 44, 536, 640, 150);
  ctx.fillStyle = GOLD;
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(`${MISSION_KINDS[m.kind].label} · PAY ${m.reward} ✉ · FUEL ${m.fuel}% · ${fmtTime(m.time)} TO DUSK`, 66, 570);
  ctx.fillStyle = INK;
  ctx.font = '600 18px system-ui, sans-serif';
  wrapText(ctx, m.brief, 66, 600, 596, 26);
  addButton(ctx, G, 44, 706, 300, 54, `▶  FLY CONTRACT ${m.id + 1}`, 'fly-selected', true);
  addButton(ctx, G, 364, 706, 220, 54, '← TITLE', 'title');
  ctx.fillStyle = DIM;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('Repairs & refuel between contracts. Damage carries at half.', 604, 738);
  // Contract rows.
  const rx = 716, rw = W - rx - 44;
  G.campaign.forEach((c, i) => {
    const ry = 88 + i * 76;
    const done = G.completed.has(i);
    const current = i === G.missionIndex;
    const selected = i === G.selected;
    G.buttons.push({ x: rx, y: ry, w: rw, h: 66, action: `select-${i}` });
    ctx.fillStyle = selected ? 'rgba(38,70,104,0.95)' : 'rgba(14,28,48,0.9)';
    roundRect(ctx, rx, ry, rw, 66, 10); ctx.fill();
    ctx.strokeStyle = selected ? GOLD : EDGE;
    ctx.lineWidth = selected ? 2.4 : 1.2;
    roundRect(ctx, rx, ry, rw, 66, 10); ctx.stroke();
    ctx.fillStyle = done ? '#8fd18b' : current ? GOLD : DIM;
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.fillText(done ? '✓' : String(i + 1), rx + 16, ry + 42);
    ctx.fillStyle = INK;
    ctx.font = '800 16.5px system-ui, sans-serif';
    ctx.fillText(MISSION_KINDS[c.kind].label, rx + 52, ry + 28);
    ctx.fillStyle = DIM;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(`${G.world.islands[c.from].name} → ${c.kind === 'rescue' ? 'open sea' : G.world.islands[c.to].name}`, rx + 52, ry + 50);
    ctx.textAlign = 'right';
    ctx.fillStyle = GOLD;
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillText(done ? 'DELIVERED' : `${c.reward} ✉`, rx + rw - 16, ry + 40);
    ctx.textAlign = 'left';
  });
}

export function drawHelp(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(5,12,24,0.78)';
  ctx.fillRect(0, 0, W, H);
  const w = 760, h = 560, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('HOW THE POST FLIES', x + 40, y + 58);
  const rows = [
    ['The one rule', 'Your engine cannot hold altitude. The glowing teal ribbons are rivers of wind between the islands: inside one you climb and sip fuel; outside, you sink toward the sea.'],
    ['Steer', 'A/D or ←/→ bank · W climb, S descend · Shift/Ctrl throttle · mouse wheel trims · hold and drag the mouse to steer.'],
    ['Land', 'Line up with the strip, under 92 kt, gentle descent, gear down (G). The checklist appears on approach. PAPI lights: two red, two white is the glide path.'],
    ['Rescue', 'Find the orange flare, slow down low, SPACE to drop a raft. Three aboard. Then land back home.'],
    ['Fragile', 'Watch the G-meter. Hard banks and storm chop shatter the cargo; ribbons are smooth.'],
    ['Storms', 'Grey walls push you around and chew the airframe. The ribbon usually threads past them — take the long way.'],
    ['Keys', 'P pause · H help · M mute · R restart contract · Enter confirm.'],
  ];
  let ry = y + 96;
  for (const [head, body] of rows) {
    ctx.fillStyle = GOLD;
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText(head, x + 40, ry);
    ctx.fillStyle = INK;
    ctx.font = '600 16px system-ui, sans-serif';
    ry = wrapText(ctx, body, x + 170, ry, w - 210, 22) + 16;
  }
  addButton(ctx, G, W / 2 - 130, y + h - 74, 260, 50, 'BACK TO THE SKY', 'close-help', true);
}

export function drawPause(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(5,12,24,0.62)';
  ctx.fillRect(0, 0, W, H);
  const w = 440, h = 380, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.fillText('HOLDING PATTERN', W / 2, y + 66);
  ctx.fillStyle = DIM;
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('The wind waits for no one. Well — just this once.', W / 2, y + 96);
  addButton(ctx, G, x + 70, y + 128, w - 140, 52, '▶  RESUME', 'resume', true);
  addButton(ctx, G, x + 70, y + 194, w - 140, 52, 'RESTART CONTRACT', 'restart');
  addButton(ctx, G, x + 70, y + 260, w - 140, 52, 'CONTRACT BOARD', 'board');
}

export function drawComplete(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(5,12,24,0.55)';
  ctx.fillRect(0, 0, W, H);
  const w = 560, h = 520, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  ctx.textAlign = 'center';
  ctx.font = '54px system-ui, sans-serif';
  ctx.fillText('✉️', W / 2, y + 76);
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.fillText('DELIVERED!', W / 2, y + 126);
  ctx.fillStyle = DIM;
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText(G.lastResult?.headline || '', W / 2, y + 154);
  let ry = y + 196;
  ctx.font = '600 17px system-ui, sans-serif';
  for (const [label, value] of G.lastResult?.rows || []) {
    ctx.textAlign = 'left'; ctx.fillStyle = INK;
    ctx.fillText(label, x + 56, ry);
    ctx.textAlign = 'right'; ctx.fillStyle = GOLD;
    ctx.fillText(`${value} ✉`, x + w - 56, ry);
    ry += 30;
  }
  ctx.strokeStyle = EDGE;
  ctx.beginPath(); ctx.moveTo(x + 56, ry - 16); ctx.lineTo(x + w - 56, ry - 16); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText('Contract total', x + 56, ry + 18);
  ctx.textAlign = 'right';
  ctx.fillStyle = GOLD;
  ctx.fillText(`${G.lastResult?.total ?? 0} ✉`, x + w - 56, ry + 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = DIM;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(`Postage banked: ${G.postage} ✉ · airframe patched, tanks topped`, W / 2, ry + 52);
  const last = G.missionIndex >= G.campaign.length;
  addButton(ctx, G, x + 56, y + h - 82, w - 112, 54,
    last ? '★  FINAL LEDGER' : `▶  NEXT CONTRACT ${G.missionIndex + 1}`, 'next', true);
}

export function drawCrashed(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(24,8,10,0.66)';
  ctx.fillRect(0, 0, W, H);
  const w = 560, h = 420, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  ctx.textAlign = 'center';
  ctx.font = '54px system-ui, sans-serif';
  ctx.fillText('🛩️', W / 2, y + 80);
  ctx.fillStyle = '#ffd9d2';
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.fillText(G.failTitle || 'DOWN SHE GOES', W / 2, y + 132);
  ctx.fillStyle = INK;
  ctx.font = '600 17.5px system-ui, sans-serif';
  wrapText(ctx, G.failText || '', x + 56, y + 172, w - 112, 26, 'center');
  ctx.fillStyle = DIM;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('The post must go through. So must you — try again.', W / 2, y + 262);
  addButton(ctx, G, x + 56, y + h - 150, w - 112, 54, '↻  FLY IT AGAIN', 'restart', true);
  addButton(ctx, G, x + 56, y + h - 82, w - 112, 54, 'CONTRACT BOARD', 'board');
}

export function drawCampaignEnd(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(5,12,24,0.6)';
  ctx.fillRect(0, 0, W, H);
  const w = 640, h = 500, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 16);
  ctx.textAlign = 'center';
  ctx.font = '58px system-ui, sans-serif';
  ctx.fillText('🏆', W / 2, y + 84);
  ctx.fillStyle = '#fff6da';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText('THE FINAL POST IS IN', W / 2, y + 140);
  ctx.fillStyle = INK;
  ctx.font = '600 18px system-ui, sans-serif';
  wrapText(ctx, 'Eight contracts, three storms, one tired engine and a sky full of wind. The archipelago reads its letters tonight because you rode the ribbons home.', x + 60, y + 182, w - 120, 27, 'center');
  ctx.fillStyle = GOLD;
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText(`${G.postage} ✉`, W / 2, y + 320);
  ctx.fillStyle = DIM;
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('TOTAL POSTAGE EARNED', W / 2, y + 350);
  addButton(ctx, G, x + 70, y + h - 92, w - 140, 56, '↻  FLY THE SEASON AGAIN', 'again', true);
}

export function wrapText(ctx, text, x, y, maxWidth, lineHeight, align = 'left') {
  const words = text.split(' ');
  let line = '', cy = y;
  ctx.textAlign = align;
  const drawX = align === 'center' ? x + maxWidth / 2 : x;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, drawX, cy);
      line = word; cy += lineHeight;
    } else line = trial;
  }
  if (line) { ctx.fillText(line, drawX, cy); cy += lineHeight; }
  ctx.textAlign = 'left';
  return cy;
}

// Small plane portrait for the board corner / title accent.
export function drawPlanePortrait(ctx, x, y, s, t) {
  drawPlane(ctx, {
    x, y, s, bank: Math.sin(t * 0.8) * 0.22, pitch: 0.1, throttle: 0.65,
    t, inRibbon: true, gearDown: false, propAngle: t * 30, damage: 0, speed: 105,
  });
}
