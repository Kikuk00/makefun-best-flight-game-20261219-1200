// render.js — a pseudo-3D chase view drawn entirely in code.
// The camera rides behind and above the mail plane; the world is
// projected point by point (islands, runway quads, ribbon curves,
// storm walls, sea sparkle) and painted far-to-near. The wind ribbons
// are the brightest thing in the sky on purpose: they are the game.

import { angleDiff, groundHeightAt, stripAlt } from './world.js';
import { clamp, lerp } from './flight.js';

const TAU = Math.PI * 2;

// ---- palette: day -> dusk, greyed by storm -------------------------------
function mix(c1, c2, t) {
  return [0, 1, 2].map((i) => Math.round(lerp(c1[i], c2[i], t)));
}
function css(c, a = 1) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }

function palette(G) {
  const d = clamp(G.dusk, 0, 1), s = clamp(G.stormGrey, 0, 1);
  const pick = (day, dusk, storm) => mix(mix(day, dusk, d), storm, s * 0.75);
  return {
    skyTop: pick([46, 111, 183], [38, 36, 92], [52, 64, 78]),
    skyMid: pick([116, 178, 222], [138, 74, 122], [92, 108, 120]),
    horizon: pick([214, 238, 240], [255, 154, 86], [150, 164, 168]),
    seaFar: pick([64, 150, 178], [86, 92, 140], [70, 96, 108]),
    seaNear: pick([18, 92, 122], [22, 44, 76], [34, 58, 72]),
    sun: pick([255, 244, 200], [255, 138, 60], [200, 205, 205]),
    islandFar: pick([88, 140, 110], [96, 84, 110], [80, 98, 96]),
    islandNear: pick([46, 116, 66], [58, 88, 66], [52, 84, 70]),
    sand: pick([232, 214, 160], [214, 164, 128], [170, 168, 150]),
  };
}

// ---- projection -----------------------------------------------------------
// Heading vector is (cos, sin) in world x/y; right of heading is
// (sin, -cos). Returns null for points behind the camera.
export function projectPoint(G, x, y, alt, W, H) {
  const p = G.plane;
  const dx = x - p.x, dy = y - p.y;
  const cosH = Math.cos(p.heading), sinH = Math.sin(p.heading);
  const fwd = dx * cosH + dy * sinH;
  if (fwd < 24) return null;
  const right = dx * sinH - dy * cosH;
  const F = H * 0.92;
  const scale = F / fwd;
  const horizonY = H * 0.375 + p.pitch * H * 0.075 + (G.shakeY || 0);
  return {
    x: W / 2 + right * scale,
    y: horizonY - (alt - p.alt) * scale,
    scale, fwd, right,
  };
}

function hash2(a, b) {
  let h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

// ---- scene ----------------------------------------------------------------
export function drawScene(ctx, G, W, H) {
  const pal = palette(G);
  const p = G.plane;
  const horizonY = H * 0.375 + p.pitch * H * 0.075 + (G.shakeY || 0);

  drawSky(ctx, G, W, H, pal, horizonY);
  drawSea(ctx, G, W, H, pal, horizonY);

  // Storm walls first (they loom behind the islands), then islands
  // far-to-near, then the ribbons glowing over everything.
  const storms = [...G.world.storms]
    .map((s) => ({ s, d: Math.hypot(s.x - p.x, s.y - p.y) }))
    .sort((a, b) => b.d - a.d);
  for (const { s } of storms) drawStorm(ctx, G, W, H, s);

  const islands = [...G.world.islands]
    .map((isl) => ({ isl, d: Math.hypot(isl.x - p.x, isl.y - p.y) }))
    .sort((a, b) => b.d - a.d);
  for (const { isl } of islands) drawIsland(ctx, G, W, H, pal, isl);

  drawRibbons(ctx, G, W, H);
  drawObjectiveProps(ctx, G, W, H);
  drawBirds(ctx, G, W, H);
  drawPlaneShadow(ctx, G, W, H);

  // The plane itself, banked and breathing with the turbulence.
  const shakeX = p.shake * Math.sin(G.t * 23) * 5;
  const shakeY = p.shake * Math.cos(G.t * 19) * 4;
  drawPlane(ctx, {
    x: W / 2 + shakeX, y: H * 0.685 + shakeY - p.pitch * H * 0.035,
    s: Math.min(W, H * 1.6) / 1280 * 1.06,
    bank: p.roll, pitch: p.pitch, throttle: p.throttle, t: G.t,
    inRibbon: p.inRibbon, gearDown: p.gearDown, propAngle: p.propAngle,
    damage: p.damage, speed: p.speed,
  });

  if (p.inRibbon) drawRibbonStream(ctx, G, W, H);
  if (p.turbulence > 0.04) drawRain(ctx, G, W, H);
  if (G.lightning > 0.02) {
    ctx.fillStyle = `rgba(230,238,255,${G.lightning * 0.35})`;
    ctx.fillRect(0, 0, W, H);
  }
  // Vignette to seat the HUD.
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(4,10,22,0)');
  vg.addColorStop(1, 'rgba(4,10,22,0.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}

function drawSky(ctx, G, W, H, pal, horizonY) {
  const g = ctx.createLinearGradient(0, 0, 0, horizonY * 1.15);
  g.addColorStop(0, css(pal.skyTop));
  g.addColorStop(0.62, css(pal.skyMid));
  g.addColorStop(1, css(pal.horizon));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, Math.max(horizonY, 0) + 2);

  // Early stars as dusk deepens.
  if (G.dusk > 0.5) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 90; i++) {
      const sx = hash2(i, 7) * W, sy = hash2(i, 13) * horizonY * 0.7;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(G.t * 1.4 + i));
      ctx.globalAlpha = (G.dusk - 0.5) * 1.6 * tw;
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  // Sun, placed by its true bearing so turning swings it across the sky.
  const sunBearing = 2.75; // west-northwest, where the day is going
  const rel = angleDiff(sunBearing, G.plane.heading);
  if (Math.abs(rel) < 1.35) {
    const F = H * 0.92;
    const sx = W / 2 + Math.tan(rel) * F * 0.9;
    const sy = horizonY - lerp(H * 0.34, H * 0.045, G.dusk);
    const r = H * 0.055;
    const glow = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 6);
    glow.addColorStop(0, css(pal.sun, 0.85));
    glow.addColorStop(0.25, css(pal.sun, 0.32));
    glow.addColorStop(1, css(pal.sun, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(sx - r * 6, sy - r * 6, r * 12, r * 12);
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU);
    ctx.fillStyle = css(pal.sun); ctx.fill();
  }

  // Drifting cloud puffs on a world grid, lit from the dusk side.
  const p = G.plane;
  const cell = 1500;
  const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    const cx = (gx + i) * cell + hash2(gx + i, gy + j) * cell;
    const cy = (gy + j) * cell + hash2(gy + j, gx + i) * cell;
    const alt = 760 + hash2(i * 3, j * 5) * 320;
    const pr = projectPoint(G, cx, cy, alt, W, H);
    if (!pr || pr.fwd > 9000) continue;
    const w = clamp(620 * pr.scale, 24, 460);
    const a = clamp(1.15 - pr.fwd / 8000, 0, 0.75);
    ctx.fillStyle = css(mix(pal.horizon, [255, 255, 255], 0.35), a * 0.55);
    for (let k = 0; k < 5; k++) {
      const ox = (k - 2) * w * 0.24, oy = Math.sin(k * 2.1 + i) * w * 0.05;
      ctx.beginPath();
      ctx.ellipse(pr.x + ox, pr.y + oy, w * (0.3 - Math.abs(k - 2) * 0.045), w * 0.11, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = css(pal.skyMid, a * 0.28);
    ctx.beginPath();
    ctx.ellipse(pr.x, pr.y + w * 0.07, w * 0.52, w * 0.09, 0, 0, TAU);
    ctx.fill();
  }
}

function drawSea(ctx, G, W, H, pal, horizonY) {
  const g = ctx.createLinearGradient(0, horizonY, 0, H);
  g.addColorStop(0, css(pal.seaFar));
  g.addColorStop(0.35, css(mix(pal.seaFar, pal.seaNear, 0.55)));
  g.addColorStop(1, css(pal.seaNear));
  ctx.fillStyle = g;
  ctx.fillRect(0, Math.max(horizonY, 0), W, H - Math.max(horizonY, 0));

  // Sun glitter path + wave sparkle on a world grid.
  const p = G.plane, cell = 300;
  const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
  ctx.lineCap = 'round';
  for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) {
    const wx = (gx + i) * cell + hash2(gx + i, gy + j) * cell * 0.7;
    const wy = (gy + j) * cell + hash2(gy + j, gx + i) * cell * 0.7;
    const pr = projectPoint(G, wx, wy, 0, W, H);
    if (!pr || pr.fwd > 7500 || pr.y < horizonY || pr.y > H + 20) continue;
    const tw = 0.5 + 0.5 * Math.sin(G.t * 2.2 + hash2(i, j) * 20);
    const len = clamp(46 * pr.scale, 2, 42);
    ctx.strokeStyle = `rgba(255,${215 + Math.floor(G.dusk * 20)},170,${0.1 + tw * 0.3 * clamp(1 - pr.fwd / 7500, 0, 1)})`;
    ctx.lineWidth = clamp(2.4 * pr.scale, 0.6, 2.6);
    ctx.beginPath();
    ctx.moveTo(pr.x - len / 2, pr.y);
    ctx.lineTo(pr.x + len / 2, pr.y);
    ctx.stroke();
  }
  // Foam streaks streaming beneath when low and fast.
  if (p.alt < 260) {
    ctx.strokeStyle = 'rgba(235,248,255,0.35)';
    for (let i = 0; i < 26; i++) {
      const a = hash2(i, Math.floor(G.t * 2)) * TAU;
      const d = 180 + hash2(i, 31) * 900;
      const pr = projectPoint(G, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 0, W, H);
      if (!pr) continue;
      ctx.lineWidth = clamp(3 * pr.scale, 0.8, 3);
      ctx.beginPath();
      ctx.moveTo(pr.x - 26 * pr.scale, pr.y);
      ctx.lineTo(pr.x + 26 * pr.scale, pr.y + 4 * pr.scale);
      ctx.stroke();
    }
  }
}

function drawIsland(ctx, G, W, H, pal, isl) {
  const p = G.plane;
  const centre = projectPoint(G, isl.x, isl.y, 0, W, H);
  if (!centre || centre.fwd > 12000) return;
  const dist = Math.hypot(isl.x - p.x, isl.y - p.y);
  const fade = clamp(1.25 - dist / 11000, 0.25, 1);
  const halfW = isl.r * centre.scale;
  if (centre.x + halfW < -80 || centre.x - halfW > W + 80) return;
  const baseY = centre.y;
  const peak = projectPoint(G, isl.x, isl.y, isl.h * 1.82, W, H);
  const peakY = peak ? peak.y : baseY - isl.h * centre.scale;
  const peakX = centre.x + isl.r * 0.16 * centre.scale;

  // Water shadow / reflection smear.
  ctx.fillStyle = `rgba(8,30,48,${0.22 * fade})`;
  ctx.beginPath();
  ctx.ellipse(centre.x, baseY + halfW * 0.05, halfW * 1.04, Math.max(3, halfW * 0.09), 0, 0, TAU);
  ctx.fill();
  // Sand rim.
  ctx.fillStyle = css(pal.sand, fade);
  ctx.beginPath();
  ctx.ellipse(centre.x, baseY, halfW, Math.max(2.5, halfW * 0.075), 0, 0, TAU);
  ctx.fill();

  // The mound: layered greens, sunlit west face, shaded east face.
  const body = ctx.createLinearGradient(centre.x - halfW, peakY, centre.x + halfW, baseY);
  const near = mix(pal.islandNear, pal.islandFar, clamp(dist / 9000, 0, 0.8));
  body.addColorStop(0, css(mix(near, [190, 220, 130], 0.45), fade));
  body.addColorStop(0.45, css(near, fade));
  body.addColorStop(1, css(mix(near, [10, 40, 30], 0.5), fade));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(centre.x - halfW, baseY);
  ctx.bezierCurveTo(centre.x - halfW * 0.72, lerp(baseY, peakY, 0.72),
    peakX - halfW * 0.34, peakY + (baseY - peakY) * 0.12, peakX, peakY);
  ctx.bezierCurveTo(peakX + halfW * 0.4, peakY + (baseY - peakY) * 0.16,
    centre.x + halfW * 0.78, lerp(baseY, peakY, 0.6), centre.x + halfW, baseY);
  ctx.closePath(); ctx.fill();

  // Hill shading: a shaded east face falling from the peak and a
  // sunlit ridge highlight along the west slope, so the mound reads
  // as a hill rather than a flat pancake. (Runway/palms draw over.)
  const rise = baseY - peakY;
  ctx.fillStyle = `rgba(8,42,34,${0.2 * fade})`;
  ctx.beginPath();
  ctx.moveTo(peakX, peakY);
  ctx.bezierCurveTo(peakX + halfW * 0.4, peakY + rise * 0.16,
    centre.x + halfW * 0.78, lerp(baseY, peakY, 0.6), centre.x + halfW, baseY);
  ctx.lineTo(centre.x + halfW * 0.12, baseY);
  ctx.bezierCurveTo(peakX + halfW * 0.1, lerp(baseY, peakY, 0.42),
    peakX + halfW * 0.06, peakY + rise * 0.3, peakX, peakY);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = `rgba(255,240,180,${0.1 * fade})`;
  ctx.beginPath();
  ctx.ellipse(peakX - halfW * 0.2, peakY + rise * 0.3,
    halfW * 0.3, Math.max(2, rise * 0.2), -0.32, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,246,200,${0.38 * fade})`;
  ctx.lineWidth = Math.max(1.4, halfW * 0.018);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(centre.x - halfW * 0.66, lerp(baseY, peakY, 0.52));
  ctx.bezierCurveTo(centre.x - halfW * 0.44, lerp(baseY, peakY, 0.86),
    peakX - halfW * 0.2, peakY + rise * 0.05, peakX + halfW * 0.05, peakY + rise * 0.02);
  ctx.stroke();

  // Contour terraces.
  ctx.strokeStyle = `rgba(255,255,235,${0.13 * fade})`;
  ctx.lineWidth = Math.max(1, halfW * 0.008);
  for (let k = 1; k <= 3; k++) {
    const t = k / 4;
    ctx.beginPath();
    ctx.ellipse(lerp(centre.x, peakX, t), lerp(baseY, peakY, t) + (baseY - peakY) * 0.05,
      halfW * (1 - t * 0.78), Math.max(2, halfW * 0.07 * (1 - t)), 0, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
  }

  if (dist < 6500) {
    // Palms: curved trunk + frond star, projected one by one.
    ctx.lineCap = 'round';
    for (const palm of isl.palms) {
      const wx = isl.x + palm.dx, wy = isl.y + palm.dy;
      const gh = groundHeightAt(G.world, wx, wy).h;
      const pr = projectPoint(G, wx, wy, gh, W, H);
      if (!pr) continue;
      const s = clamp(17 * palm.s * pr.scale * 2.2, 1.5, 30);
      ctx.strokeStyle = `rgba(74,52,34,${fade})`;
      ctx.lineWidth = Math.max(1, s * 0.14);
      ctx.beginPath();
      ctx.moveTo(pr.x, pr.y);
      ctx.quadraticCurveTo(pr.x + palm.lean * s * 0.4, pr.y - s * 0.7, pr.x + palm.lean * s, pr.y - s);
      ctx.stroke();
      ctx.strokeStyle = `rgba(34,110,58,${fade})`;
      ctx.lineWidth = Math.max(1, s * 0.11);
      for (let f = 0; f < 5; f++) {
        const a = -Math.PI * 0.92 + f * 0.46;
        ctx.beginPath();
        ctx.moveTo(pr.x + palm.lean * s, pr.y - s);
        ctx.quadraticCurveTo(
          pr.x + palm.lean * s + Math.cos(a) * s * 0.55, pr.y - s + Math.sin(a) * s * 0.4 - s * 0.16,
          pr.x + palm.lean * s + Math.cos(a) * s * 0.85, pr.y - s + Math.sin(a) * s * 0.55 + s * 0.12);
        ctx.stroke();
      }
    }
    // Village houses with coloured roofs near the strip.
    const roofCols = ['#c8553d', '#e0a458', '#7a9e7e'];
    for (const house of isl.houses) {
      const wx = isl.x + house.dx, wy = isl.y + house.dy;
      const gh = groundHeightAt(G.world, wx, wy).h;
      const pr = projectPoint(G, wx, wy, gh, W, H);
      if (!pr) continue;
      const s = clamp(26 * house.s * pr.scale * 2.4, 2, 42);
      ctx.fillStyle = `rgba(246,238,220,${fade})`;
      ctx.fillRect(pr.x - s / 2, pr.y - s * 0.55, s, s * 0.55);
      ctx.fillStyle = roofCols[house.roof];
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.moveTo(pr.x - s * 0.62, pr.y - s * 0.55);
      ctx.lineTo(pr.x, pr.y - s * 1.02);
      ctx.lineTo(pr.x + s * 0.62, pr.y - s * 0.55);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
      if (G.dusk > 0.35 && s > 7) { // lamplit windows
        ctx.fillStyle = `rgba(255,196,92,${fade})`;
        ctx.fillRect(pr.x - s * 0.16, pr.y - s * 0.38, s * 0.13, s * 0.16);
        ctx.fillRect(pr.x + s * 0.08, pr.y - s * 0.38, s * 0.13, s * 0.16);
      }
    }
  }

  if (isl.lighthouse && dist < 8000) {
    const wx = isl.x + isl.r * 0.55, wy = isl.y - isl.r * 0.4;
    const pr = projectPoint(G, wx, wy, groundHeightAt(G.world, wx, wy).h, W, H);
    if (pr) {
      const s = clamp(90 * pr.scale * 2.2, 4, 130);
      for (let band = 0; band < 4; band++) {
        ctx.fillStyle = band % 2 ? '#e8e2d4' : '#c8433c';
        ctx.globalAlpha = fade;
        const bw = s * (0.34 - band * 0.045);
        ctx.fillRect(pr.x - bw / 2, pr.y - s * (band + 1) / 4, bw, s / 4);
      }
      ctx.globalAlpha = 1;
      // Rotating beam at dusk.
      if (G.dusk > 0.3) {
        const a = G.t * 0.7 + isl.id;
        const bx = pr.x + Math.cos(a) * s * 3.4, by = pr.y - s + Math.sin(a) * s * 0.5;
        const beam = ctx.createLinearGradient(pr.x, pr.y - s, bx, by);
        beam.addColorStop(0, 'rgba(255,226,150,0.5)');
        beam.addColorStop(1, 'rgba(255,226,150,0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(pr.x, pr.y - s);
        ctx.lineTo(bx, by - s * 0.22); ctx.lineTo(bx, by + s * 0.22);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath(); ctx.arc(pr.x, pr.y - s, Math.max(1.6, s * 0.09), 0, TAU); ctx.fill();
    }
  }

  if (isl.strip) drawRunway(ctx, G, W, H, isl, fade, dist);

  // Name label for the destination and nearby strips.
  const isTarget = G.objective && G.objective.island === isl;
  if ((isTarget || dist < 2600) && centre.fwd > 300) {
    ctx.font = `600 ${clamp(15 * centre.scale * 2.4, 11, 19)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = isl.name.toUpperCase() + (isl.strip ? '' : ' · NO STRIP');
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(8,18,34,0.55)';
    roundRect(ctx, centre.x - tw / 2 - 8, peakY - 30, tw + 16, 22, 6); ctx.fill();
    ctx.fillStyle = isTarget ? '#ffd98a' : 'rgba(235,244,255,0.92)';
    ctx.fillText(label, centre.x, peakY - 15);
  }
}

function drawRunway(ctx, G, W, H, isl, fade, dist) {
  const alt = stripAlt(isl);
  const dirx = Math.cos(isl.runway), diry = Math.sin(isl.runway);
  const perpx = -diry, perpy = dirx;
  const len = isl.r * 1.05, wid = 46;
  const corner = (along, side) => projectPoint(G,
    isl.x + dirx * along + perpx * side,
    isl.y + diry * along + perpy * side, alt, W, H);
  const c1 = corner(-len / 2, -wid), c2 = corner(-len / 2, wid);
  const c3 = corner(len / 2, wid), c4 = corner(len / 2, -wid);
  if (!c1 || !c2 || !c3 || !c4) return;

  // Cleared earth apron, then the strip itself.
  ctx.fillStyle = `rgba(196,170,120,${0.85 * fade})`;
  quad(ctx, [corner(-len / 2 - 90, -wid - 60), corner(-len / 2 - 90, wid + 60),
    corner(len / 2 + 90, wid + 60), corner(len / 2 + 90, -wid - 60)]);
  const stripGrad = ctx.createLinearGradient(c1.x, c1.y, c3.x, c3.y);
  stripGrad.addColorStop(0, `rgba(58,62,72,${fade})`);
  stripGrad.addColorStop(1, `rgba(38,42,52,${fade})`);
  ctx.fillStyle = stripGrad;
  quad(ctx, [c1, c2, c3, c4]);

  // Threshold piano keys, centreline dashes, edge lights.
  ctx.fillStyle = `rgba(248,248,240,${fade})`;
  for (const endSign of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      const a = corner(endSign * (len / 2 - 60), k * wid * 0.36 - 7);
      const b = corner(endSign * (len / 2 - 60), k * wid * 0.36 + 7);
      const c = corner(endSign * (len / 2 - 190), k * wid * 0.36 + 7);
      const d = corner(endSign * (len / 2 - 190), k * wid * 0.36 - 7);
      if (a && b && c && d) quad(ctx, [a, b, c, d]);
    }
  }
  for (let i = 0; i < 9; i++) {
    const t0 = -len / 2 + 240 + i * (len - 480) / 9;
    const a = corner(t0, -6), b = corner(t0, 6);
    const c = corner(t0 + (len - 480) / 18, 6), d = corner(t0 + (len - 480) / 18, -6);
    if (a && b && c && d) quad(ctx, [a, b, c, d]);
  }
  const blink = 0.65 + 0.35 * Math.sin(G.t * 4);
  for (let i = 0; i <= 10; i++) {
    const along = -len / 2 + (len * i) / 10;
    for (const side of [-wid - 14, wid + 14]) {
      const pr = corner(along, side);
      if (!pr) continue;
      const r = clamp(5.5 * pr.scale * 2.4, 1.2, 6);
      ctx.fillStyle = `rgba(255,214,120,${fade * blink})`;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(255,214,120,${fade * 0.22})`;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r * 2.6, 0, TAU); ctx.fill();
    }
  }
  // PAPI glide lights beside the near threshold.
  if (dist < 4200) {
    const onGlide = Math.abs(G.plane.alt - alt - dist * 0.09) < 45;
    for (let i = 0; i < 4; i++) {
      const pr = corner(-len / 2 + 120, -wid - 60 - i * 34);
      if (!pr) continue;
      const r = clamp(7 * pr.scale * 2.4, 1.6, 8);
      ctx.fillStyle = (i < 2) === onGlide || i < 2 ? '#ff5a4e' : '#ffffff';
      if (onGlide) ctx.fillStyle = i < 2 ? '#ff5a4e' : '#ffffff';
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r, 0, TAU); ctx.fill();
    }
  }
  // Windsock: orange cone streaming with the ribbon wind.
  const sockBase = corner(-len / 2 + 160, wid + 90);
  if (sockBase && dist < 5200) {
    const s = clamp(64 * sockBase.scale * 2.4, 3, 84);
    ctx.strokeStyle = `rgba(230,234,240,${fade})`;
    ctx.lineWidth = Math.max(1, s * 0.05);
    ctx.beginPath(); ctx.moveTo(sockBase.x, sockBase.y); ctx.lineTo(sockBase.x, sockBase.y - s); ctx.stroke();
    const flap = Math.sin(G.t * 6 + isl.id) * 0.16;
    ctx.fillStyle = `rgba(255,122,40,${fade})`;
    ctx.beginPath();
    ctx.moveTo(sockBase.x, sockBase.y - s);
    ctx.lineTo(sockBase.x + s * 0.95, sockBase.y - s * (0.86 + flap));
    ctx.lineTo(sockBase.x, sockBase.y - s * 0.74);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${fade})`;
    ctx.beginPath();
    ctx.moveTo(sockBase.x + s * 0.34, sockBase.y - s * (0.955 + flap * 0.35));
    ctx.lineTo(sockBase.x + s * 0.6, sockBase.y - s * (0.915 + flap * 0.6));
    ctx.lineTo(sockBase.x + s * 0.6, sockBase.y - s * 0.815);
    ctx.lineTo(sockBase.x + s * 0.34, sockBase.y - s * 0.835);
    ctx.closePath(); ctx.fill();
  }
}

function quad(ctx, pts) {
  if (pts.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath(); ctx.fill();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---- the wind ribbons: the whole point ------------------------------------
function drawRibbons(ctx, G, W, H) {
  const p = G.plane;
  const ordered = [...G.world.ribbons].map((rib) => {
    let best = Infinity;
    for (const pt of rib.pts) best = Math.min(best, Math.hypot(pt.x - p.x, pt.y - p.y));
    return { rib, best };
  }).sort((a, b) => b.best - a.best);

  for (const { rib, best } of ordered) {
    if (best > 9500) continue;
    const isRoute = G.routeRibbon && (rib.from === G.routeRibbon.from && rib.to === G.routeRibbon.to
      || rib.from === G.routeRibbon.to && rib.to === G.routeRibbon.from);
    const pts = rib.pts.map((pt) => projectPoint(G, pt.x, pt.y, pt.alt, W, H));
    const alpha = isRoute ? 1 : 0.42;

    // Taper factor: ribbons converge on island strips, and several
    // meet at one island — fade + narrow both ends so the glow never
    // stacks into a blob that swallows the runway. A faint thread
    // still reaches the strip; the mid-span stays full strength.
    const endFade = (t) => {
      const e = clamp(Math.min(t, 1 - t) / 0.17, 0, 1);
      return e * e * (3 - 2 * e); // smoothstep
    };

    // Faint curtain of falling light under the ribbon, so its height
    // over the sea reads at a glance.
    ctx.lineWidth = 1;
    for (let i = 2; i < rib.pts.length; i += 4) {
      const top = pts[i];
      if (!top || top.fwd > 7000) continue;
      const sea = projectPoint(G, rib.pts[i].x, rib.pts[i].y, 0, W, H);
      if (!sea) continue;
      ctx.strokeStyle = `rgba(94,234,212,${0.10 * alpha * endFade(rib.pts[i].t)})`;
      ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(sea.x, sea.y); ctx.stroke();
    }

    // Tube: three passes — wide glow, coloured body, bright core —
    // each segment sized by its own depth and tapered at the ends.
    const passes = [
      { w: 1.0, rgb: '45,212,191', a: 0.11 },
      { w: 0.55, rgb: '94,234,212', a: 0.27 },
      { w: 0.2, rgb: '220,255,248', a: 0.6 },
    ];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const pass of passes) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (!a || !b) continue;
        if (a.fwd > 9000 && b.fwd > 9000) continue;
        const f = endFade((rib.pts[i - 1].t + rib.pts[i].t) / 2);
        const wdt = clamp(rib.width * ((a.scale + b.scale) / 2) * pass.w, 1.2, 62 * pass.w + 5)
          * (0.22 + 0.78 * f);
        ctx.strokeStyle = `rgba(${pass.rgb},${pass.a * alpha * (0.1 + 0.9 * f)})`;
        ctx.lineWidth = wdt;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }

    // Gold chevrons flowing along the ribbon: the wind's direction,
    // readable from across the map.
    for (let i = 1; i < pts.length - 1; i++) {
      const flow = (i / 3 + G.t * 1.15) % 1;
      if (flow > 0.42) continue;
      const a = pts[i], b = pts[i + 1];
      if (!a || !b || a.fwd > 8000) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const s = clamp(40 * a.scale * 2.2, 4, 32);
      ctx.save();
      ctx.translate(a.x, a.y); ctx.rotate(ang);
      ctx.strokeStyle = `rgba(255,205,92,${0.9 * alpha * (0.15 + 0.85 * endFade(rib.pts[i].t))})`;
      ctx.lineWidth = clamp(s * 0.16, 1.4, 6);
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, -s * 0.62); ctx.lineTo(s * 0.42, 0); ctx.lineTo(-s * 0.5, s * 0.62);
      ctx.stroke();
      ctx.restore();
    }

    // Spiral motes corkscrewing up inside the tube.
    ctx.fillStyle = `rgba(190,255,240,${0.85 * alpha})`;
    for (let i = 0; i < rib.pts.length; i++) {
      const pr = pts[i];
      if (!pr || pr.fwd > 6000) continue;
      for (let k = 0; k < 2; k++) {
        const ph = G.t * 2.6 + i * 0.85 + k * Math.PI + rib.phase;
        const rad = clamp(rib.width * 0.34 * pr.scale, 2, 60);
        const mx = pr.x + Math.cos(ph) * rad;
        const my = pr.y + Math.sin(ph) * rad * 0.42 - ((G.t * 26 + i * 13 + k * 40) % 46) * pr.scale * 1.6;
        const r = clamp(3.4 * pr.scale * 2.2, 0.8, 4.2);
        ctx.globalAlpha = (0.35 + 0.65 * Math.abs(Math.sin(ph))) * (0.1 + 0.9 * endFade(rib.pts[i].t));
        ctx.beginPath(); ctx.arc(mx, my, r, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

// ---- storm walls ------------------------------------------------------------
function drawStorm(ctx, G, W, H, storm) {
  const base = projectPoint(G, storm.x, storm.y, 0, W, H);
  if (!base || base.fwd > 13000) return;
  const top = projectPoint(G, storm.x, storm.y, 980, W, H);
  const halfW = storm.r * base.scale;
  if (base.x + halfW < 0 || base.x - halfW > W) return;
  const topY = top ? top.y : base.y - 300;
  const fade = clamp(1.2 - base.fwd / 12000, 0.2, 0.95);

  // Rain veil under the cloud base.
  const veil = ctx.createLinearGradient(0, topY + (base.y - topY) * 0.45, 0, base.y);
  veil.addColorStop(0, `rgba(120,140,155,${0.34 * fade})`);
  veil.addColorStop(1, `rgba(120,140,155,${0.05 * fade})`);
  ctx.fillStyle = veil;
  ctx.fillRect(base.x - halfW * 0.92, topY + (base.y - topY) * 0.45, halfW * 1.84, base.y - topY);
  ctx.strokeStyle = `rgba(200,220,235,${0.28 * fade})`;
  ctx.lineWidth = 1;
  for (let i = 0; i < 46; i++) {
    const rx = base.x - halfW * 0.9 + hash2(i, storm.phase * 10) * halfW * 1.8;
    const ry = topY + (base.y - topY) * (0.5 + hash2(i, 3) * 0.45);
    const len = clamp(38 * base.scale * 2.4, 5, 44);
    ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - len * 0.24, ry + len); ctx.stroke();
  }

  // Billowing dark mass, anvilled at the top.
  for (let layer = 0; layer < 3; layer++) {
    const ly = lerp(base.y - (base.y - topY) * 0.42, topY, layer / 2);
    const lw = halfW * (1 - layer * 0.16);
    const shade = [58, 68, 86][layer];
    for (let k = 0; k < 7; k++) {
      const ox = (k - 3) / 3 * lw * 0.82;
      const r = lw * (0.34 - Math.abs(k - 3) * 0.028) * (1 + 0.08 * Math.sin(G.t * 0.6 + k + layer));
      const grad = ctx.createRadialGradient(base.x + ox, ly - r * 0.4, r * 0.15, base.x + ox, ly, r);
      grad.addColorStop(0, `rgba(${shade + 46},${shade + 52},${shade + 66},${0.92 * fade})`);
      grad.addColorStop(1, `rgba(${shade - 12},${shade - 8},${shade + 4},${0.92 * fade})`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(base.x + ox, ly, r, r * 0.62, 0, 0, TAU);
      ctx.fill();
    }
  }
  // Lightning fork, deterministic flicker.
  const boltCycle = (G.t * 0.45 + storm.phase) % 1;
  if (boltCycle < 0.045 && base.fwd < 9000) {
    G.lightning = Math.max(G.lightning, 0.75);
    ctx.strokeStyle = 'rgba(240,246,255,0.95)';
    ctx.lineWidth = clamp(3.4 * base.scale * 2.4, 1.2, 4);
    let bx = base.x + (hash2(Math.floor(G.t * 2), storm.phase) - 0.5) * halfW;
    let by = topY + (base.y - topY) * 0.5;
    ctx.beginPath(); ctx.moveTo(bx, by);
    for (let seg = 0; seg < 6; seg++) {
      bx += (hash2(seg, Math.floor(G.t * 3)) - 0.5) * halfW * 0.16;
      by += (base.y - by) / (6 - seg);
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
  }
}

// ---- objective props: beacon, flare, raft ----------------------------------
function drawObjectiveProps(ctx, G, W, H) {
  const obj = G.objective;
  if (!obj) return;
  // Beacon pillar over the destination so it reads through dusk.
  const base = projectPoint(G, obj.x, obj.y, obj.alt, W, H);
  if (base && base.fwd < 11000) {
    const top = projectPoint(G, obj.x, obj.y, obj.alt + 620, W, H);
    if (top) {
      const wdt = clamp(26 * base.scale * 2.2, 2, 30);
      const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
      grad.addColorStop(0, 'rgba(255,205,92,0)');
      grad.addColorStop(1, 'rgba(255,205,92,0.4)');
      ctx.fillStyle = grad;
      ctx.fillRect(base.x - wdt / 2, top.y, wdt, base.y - top.y);
    }
    // Pulsing diamond marker.
    const s = clamp(15 * base.scale * 2.4, 7, 20) * (1 + 0.14 * Math.sin(G.t * 4));
    ctx.save();
    ctx.translate(base.x, base.y - clamp(120 * base.scale * 2.2, 16, 90));
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#ffcd5c';
    ctx.strokeStyle = 'rgba(60,36,4,0.85)'; ctx.lineWidth = 2;
    ctx.fillRect(-s / 2, -s / 2, s, s); ctx.strokeRect(-s / 2, -s / 2, s, s);
    ctx.restore();
  }

  // Distress flare: orange smoke column, a swamped boat, waving figure.
  if (G.mission && G.mission.kind === 'rescue' && G.mission.phase === 'out') {
    const f = G.mission.flare;
    const pr = projectPoint(G, f.x, f.y, 0, W, H);
    if (pr && pr.fwd < 9000) {
      const s = clamp(pr.scale * 2.4, 0.14, 2.6);
      for (let i = 0; i < 9; i++) {
        const rise = ((G.t * 14 + i * 17) % 150) * s;
        ctx.fillStyle = `rgba(255,${110 + i * 8},40,${0.5 - rise / (340 * s)})`;
        ctx.beginPath();
        ctx.ellipse(pr.x + Math.sin(G.t * 2 + i) * 9 * s + rise * 0.22, pr.y - rise,
          (10 + rise * 0.16) * s, (8 + rise * 0.12) * s, 0, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = '#ffb03a';
      ctx.beginPath(); ctx.arc(pr.x, pr.y - 4 * s, 6 * s, 0, TAU); ctx.fill();
      // Boat hull awash + mast.
      ctx.fillStyle = '#5a3d28';
      ctx.beginPath();
      ctx.moveTo(pr.x - 44 * s, pr.y);
      ctx.lineTo(pr.x + 44 * s, pr.y);
      ctx.lineTo(pr.x + 28 * s, pr.y + 13 * s);
      ctx.lineTo(pr.x - 28 * s, pr.y + 13 * s);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3c2a1c'; ctx.lineWidth = Math.max(1, 3 * s);
      ctx.beginPath(); ctx.moveTo(pr.x, pr.y); ctx.lineTo(pr.x + 4 * s, pr.y - 52 * s); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(pr.x, pr.y + 12 * s, 58 * s, 9 * s, 0, 0, TAU);
      ctx.stroke();
    }
  }

  // A dropped raft under its parachute.
  if (G.raft) {
    const pr = projectPoint(G, G.raft.x, G.raft.y, G.raft.alt, W, H);
    if (pr) {
      const s = clamp(pr.scale * 2.6, 0.2, 3);
      ctx.fillStyle = '#ff7a3c';
      ctx.beginPath();
      ctx.arc(pr.x, pr.y - 30 * s, 34 * s, Math.PI, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3e2';
      ctx.beginPath();
      ctx.arc(pr.x, pr.y - 30 * s, 34 * s, Math.PI * 1.34, Math.PI * 1.66);
      ctx.lineTo(pr.x, pr.y - 30 * s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(240,240,240,0.9)'; ctx.lineWidth = Math.max(1, 1.6 * s);
      for (const ox of [-30, -10, 10, 30]) {
        ctx.beginPath();
        ctx.moveTo(pr.x + ox * s, pr.y - 30 * s);
        ctx.lineTo(pr.x, pr.y + 6 * s);
        ctx.stroke();
      }
      ctx.fillStyle = '#e4572e';
      roundRect(ctx, pr.x - 20 * s, pr.y + 6 * s, 40 * s, 13 * s, 6 * s); ctx.fill();
      ctx.fillStyle = '#ffd9a8';
      roundRect(ctx, pr.x - 13 * s, pr.y + 8 * s, 26 * s, 6 * s, 3 * s); ctx.fill();
    }
  }
}

function drawBirds(ctx, G, W, H) {
  // A skein of terns crossing the route, flapping in loose formation.
  const p = G.plane;
  const cycle = (G.t * 26) % 5200;
  const bx = p.x + Math.cos(p.heading) * 1900 - Math.sin(p.heading) * (cycle - 2600) * 0.8;
  const by = p.y + Math.sin(p.heading) * 1900 + Math.cos(p.heading) * (cycle - 2600) * 0.8;
  ctx.strokeStyle = 'rgba(24,34,48,0.85)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const row = Math.ceil(i / 2), side = i % 2 === 0 ? 1 : -1;
    const ox = side * row * 46, oy = -row * 34;
    const pr = projectPoint(G, bx + ox, by + oy, p.alt + 60 + row * 9, W, H);
    if (!pr) continue;
    const s = clamp(15 * pr.scale * 2.4, 3, 22);
    const flap = Math.sin(G.t * 9 + i * 1.3) * 0.55;
    ctx.lineWidth = Math.max(1.2, s * 0.14);
    ctx.beginPath();
    ctx.moveTo(pr.x - s, pr.y + flap * s * 0.6);
    ctx.quadraticCurveTo(pr.x - s * 0.4, pr.y - s * 0.34, pr.x, pr.y);
    ctx.quadraticCurveTo(pr.x + s * 0.4, pr.y - s * 0.34, pr.x + s, pr.y + flap * s * 0.6);
    ctx.stroke();
  }
}

function drawPlaneShadow(ctx, G, W, H) {
  const p = G.plane;
  const ground = groundHeightAt(G.world, p.x, p.y).h;
  const pr = projectPoint(G, p.x + 60, p.y - 40, Math.max(0, ground), W, H);
  if (!pr) return;
  const hAbove = p.alt - ground;
  const a = clamp(0.34 - hAbove / 1400, 0, 0.34);
  if (a <= 0.01) return;
  const w = clamp(210 * pr.scale * 2.2, 8, 300);
  ctx.fillStyle = `rgba(6,20,36,${a})`;
  ctx.beginPath();
  ctx.ellipse(pr.x, pr.y, w, w * 0.16, 0, 0, TAU);
  ctx.fill();
  ctx.fillRect(pr.x - w * 0.09, pr.y - w * 0.3, w * 0.18, w * 0.6);
}

function drawRibbonStream(ctx, G, W, H) {
  // Motes streaming past the wings: you can feel the lift carrying you.
  ctx.fillStyle = 'rgba(190,255,240,0.8)';
  for (let i = 0; i < 42; i++) {
    const seed = hash2(i, 77);
    const prog = (seed + G.t * (0.55 + seed * 0.5)) % 1;
    const ang = seed * TAU + i;
    const rad = 60 + prog * Math.max(W, H) * 0.62;
    const x = W / 2 + Math.cos(ang) * rad * 1.25;
    const y = H * 0.56 + Math.sin(ang) * rad * 0.72;
    const r = 1 + prog * 3.4;
    ctx.globalAlpha = (1 - prog) * 0.75;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawRain(ctx, G, W, H) {
  const n = Math.floor(140 * G.plane.turbulence) + 30;
  ctx.strokeStyle = 'rgba(205,228,245,0.5)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = hash2(i, Math.floor(G.t * 9)) * W;
    const y = hash2(i * 3, Math.floor(G.t * 9) + 5) * H;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 9, y + 30);
  }
  ctx.stroke();
}

// ---- the mail plane, drawn from behind-above --------------------------------
export function drawPlane(ctx, o) {
  const { x, y, s, bank, pitch, throttle, t, inRibbon, gearDown, propAngle, damage, speed } = o;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bank * 0.88);
  ctx.scale(s, s * (1 - Math.abs(pitch) * 0.06));
  ctx.lineJoin = 'round';

  // Wingtip vortex trails when the wind has hold of her: soft,
  // gently curling streams that thin and fade out behind the wing
  // (drawn in short segments so width and alpha can taper).
  if (inRibbon) {
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      for (let strand = 0; strand < 2; strand++) {
        const rgb = strand ? '94,234,212' : '255,205,92';
        const steps = 14;
        let px = side * (206 - strand * 7), py = -12 + strand * 9;
        for (let k = 1; k <= steps; k++) {
          const u = k / steps;
          const nx = side * (206 - strand * 7 - u * 58)
            + Math.sin(t * 3.2 + u * 4.6 + strand * 2.1) * 11 * u;
          const ny = -12 + strand * 9 + u * 168;
          ctx.strokeStyle = `rgba(${rgb},${(strand ? 0.34 : 0.3) * (1 - u) * (1 - u)})`;
          ctx.lineWidth = (strand ? 4.5 : 6) * (1 - u * 0.82);
          ctx.beginPath(); ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px, (py + ny) / 2, nx, ny);
          ctx.stroke();
          px = nx; py = ny;
        }
      }
    }
  }
  // Speed streaks off the wingtips at full chat.
  if (speed > 118) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 212, -10);
      ctx.lineTo(side * 196, 86);
      ctx.stroke();
    }
  }

  const cream = '#f4ead2', red = '#c8433c', deepRed = '#9c2f2c', teal = '#177e7a';

  // Tailplane + elevators (nearest the camera, drawn first).
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.moveTo(-96, 118); ctx.quadraticCurveTo(-100, 96, -78, 94);
  ctx.lineTo(78, 94); ctx.quadraticCurveTo(100, 96, 96, 118);
  ctx.quadraticCurveTo(50, 132, 0, 130);
  ctx.quadraticCurveTo(-50, 132, -96, 118);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = cream;
  ctx.fillRect(-96, 106, 192, 7);
  ctx.strokeStyle = 'rgba(90,30,28,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-78, 112); ctx.lineTo(78, 112); ctx.stroke();

  // Main wing: broad, slightly swept, with aileron and flap lines.
  const wingGrad = ctx.createLinearGradient(-215, 0, 215, 0);
  wingGrad.addColorStop(0, deepRed);
  wingGrad.addColorStop(0.5, red);
  wingGrad.addColorStop(1, deepRed);
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-214, 6);
  ctx.quadraticCurveTo(-218, -26, -188, -34);
  ctx.lineTo(-38, -44);
  ctx.lineTo(38, -44);
  ctx.lineTo(188, -34);
  ctx.quadraticCurveTo(218, -26, 214, 6);
  ctx.quadraticCurveTo(150, 22, 40, 24);
  ctx.lineTo(-40, 24);
  ctx.quadraticCurveTo(-150, 22, -214, 6);
  ctx.closePath(); ctx.fill();
  // Cream leading-edge band + teal tips.
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.moveTo(-196, -30); ctx.lineTo(-38, -42); ctx.lineTo(38, -42); ctx.lineTo(196, -30);
  ctx.lineTo(192, -18); ctx.lineTo(-192, -18);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = teal;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 214, 6);
    ctx.quadraticCurveTo(side * 218, -26, side * 188, -34);
    ctx.lineTo(side * 168, -32);
    ctx.quadraticCurveTo(side * 184, -8, side * 182, 12);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(90,30,28,0.6)'; ctx.lineWidth = 2.4;
  for (const side of [-1, 1]) {
    ctx.beginPath(); // aileron hinge
    ctx.moveTo(side * 118, -20); ctx.lineTo(side * 196, -12); ctx.stroke();
    ctx.beginPath(); // flap hinge
    ctx.moveTo(side * 44, 16); ctx.lineTo(side * 112, 14); ctx.stroke();
    ctx.beginPath(); // spar line
    ctx.moveTo(side * 46, -34); ctx.lineTo(side * 186, -24); ctx.stroke();
  }
  // POST lettering across the wing, readable from the chase view.
  ctx.fillStyle = 'rgba(255,248,230,0.95)';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save(); ctx.translate(-118, -2); ctx.rotate(0.035); ctx.fillText('POST', 0, 0); ctx.restore();
  ctx.save(); ctx.translate(118, -2); ctx.rotate(-0.035); ctx.fillText('MAIL', 0, 0); ctx.restore();
  // Roundels.
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.arc(side * 168, -4, 13, 0, TAU);
    ctx.fillStyle = cream; ctx.fill();
    ctx.beginPath(); ctx.arc(side * 168, -4, 8.5, 0, TAU);
    ctx.fillStyle = teal; ctx.fill();
    ctx.beginPath(); ctx.arc(side * 168, -4, 4, 0, TAU);
    ctx.fillStyle = '#ffcd5c'; ctx.fill();
  }
  // Nav lights, blinking.
  const blinkOn = (t * 1.4) % 1 < 0.62;
  ctx.fillStyle = blinkOn ? '#ff4b3e' : '#7c231d';
  ctx.beginPath(); ctx.arc(-214, -8, 5.5, 0, TAU); ctx.fill();
  ctx.fillStyle = blinkOn ? '#3ee06f' : '#1d5c30';
  ctx.beginPath(); ctx.arc(214, -8, 5.5, 0, TAU); ctx.fill();
  if (blinkOn) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(0, 128, 4, 0, TAU); ctx.fill();
  }

  // Fuselage: tapered body from tail (near) to cowling (far).
  const fuseGrad = ctx.createLinearGradient(-34, 0, 34, 0);
  fuseGrad.addColorStop(0, '#d9c9a4');
  fuseGrad.addColorStop(0.42, cream);
  fuseGrad.addColorStop(0.62, '#fff8e6');
  fuseGrad.addColorStop(1, '#cbb488');
  ctx.fillStyle = fuseGrad;
  ctx.beginPath();
  ctx.moveTo(-17, 132);
  ctx.bezierCurveTo(-30, 70, -34, 6, -31, -52);
  ctx.bezierCurveTo(-29, -96, -20, -128, 0, -134);
  ctx.bezierCurveTo(20, -128, 29, -96, 31, -52);
  ctx.bezierCurveTo(34, 6, 30, 70, 17, 132);
  ctx.quadraticCurveTo(0, 140, -17, 132);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,96,60,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  // Cheatline stripe + panel rings.
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.moveTo(-31, -34); ctx.lineTo(31, -34); ctx.lineTo(33, -8); ctx.lineTo(-33, -8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = teal;
  ctx.fillRect(-33, -8, 66, 6);
  ctx.strokeStyle = 'rgba(120,96,60,0.4)';
  for (const ry of [34, 66, 98]) {
    ctx.beginPath();
    ctx.moveTo(-29 + ry * 0.07, ry); ctx.lineTo(29 - ry * 0.07, ry); ctx.stroke();
  }
  // Cabin windows.
  ctx.fillStyle = '#274b63';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      roundRect(ctx, side * 21 - 6, 2 + i * 26, 12, 15, 5); ctx.fill();
    }
  }
  // Mail sacks bulging at the cabin sides, envelope stencils.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#b98d54';
    ctx.beginPath();
    ctx.ellipse(side * 40, 52, 17, 27, side * 0.24, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#8a6538'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.strokeStyle = '#8a6538';
    ctx.beginPath();
    ctx.moveTo(side * 40 - 9, 40); ctx.lineTo(side * 40 + 9, 40);
    ctx.lineTo(side * 40, 50); ctx.closePath(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * 31, 34); ctx.quadraticCurveTo(side * 40, 26, side * 49, 34); ctx.stroke();
  }

  // Canopy glass with a dusk glint.
  const glass = ctx.createLinearGradient(-20, -108, 20, -58);
  glass.addColorStop(0, '#bfe6f2');
  glass.addColorStop(0.45, '#3d7ea6');
  glass.addColorStop(1, '#1d4258');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(-19, -56);
  ctx.bezierCurveTo(-21, -88, -13, -108, 0, -110);
  ctx.bezierCurveTo(13, -108, 21, -88, 19, -56);
  ctx.quadraticCurveTo(0, -48, -19, -56);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(30,50,66,0.8)'; ctx.lineWidth = 2.6; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-11, -100); ctx.quadraticCurveTo(-15, -80, -12, -64); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -109); ctx.lineTo(0, -52); ctx.stroke();
  // Pilot's head and scarf, because somebody has to fly the post.
  ctx.fillStyle = '#8a5a3b';
  ctx.beginPath(); ctx.arc(0, -84, 8.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#5a3d28';
  ctx.beginPath(); ctx.arc(0, -88, 8.5, Math.PI, 0); ctx.fill();
  ctx.strokeStyle = '#ffcd5c'; ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(4, -78);
  ctx.quadraticCurveTo(16 + Math.sin(t * 9) * 4, -66, 13 + Math.sin(t * 9 + 1) * 6, -50);
  ctx.stroke();

  // Vertical fin + rudder with registration.
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.moveTo(-4, 40);
  ctx.bezierCurveTo(-6, 84, -5, 116, -3, 134);
  ctx.lineTo(9, 134);
  ctx.bezierCurveTo(11, 100, 10, 66, 6, 44);
  ctx.quadraticCurveTo(1, 34, -4, 40);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = cream;
  ctx.fillRect(-4.5, 92, 15, 8);
  ctx.save();
  ctx.translate(2.5, 118); ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#fff8e6';
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.fillText('TP-07', 0, 0);
  ctx.restore();
  // Antenna wire from canopy to fin.
  ctx.strokeStyle = 'rgba(40,44,52,0.65)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(0, -104); ctx.lineTo(2, 44); ctx.stroke();

  // Cowling, exhausts and the prop blur disc.
  ctx.fillStyle = deepRed;
  ctx.beginPath();
  ctx.ellipse(0, -128, 25, 17, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#6e201e';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * 15, -124, 7, 5, 0, 0, TAU); ctx.fill();
  }
  const blurA = 0.16 + throttle * 0.3;
  ctx.fillStyle = `rgba(226,232,238,${blurA})`;
  ctx.beginPath(); ctx.ellipse(0, -140, 86, 15, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = `rgba(240,246,250,${blurA + 0.14})`;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, -140, 86, 15, 0, 0, TAU); ctx.stroke();
  // Two blade ghosts at the prop angle.
  ctx.strokeStyle = `rgba(70,52,38,${0.35 + throttle * 0.3})`;
  ctx.lineWidth = 7; ctx.lineCap = 'round';
  for (const flip of [0, Math.PI]) {
    const a = propAngle + flip;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 14, -140 + Math.sin(a) * 3.4);
    ctx.lineTo(Math.cos(a) * 82, -140 + Math.sin(a) * 13.5);
    ctx.stroke();
  }
  ctx.fillStyle = '#e8c96a';
  ctx.beginPath(); ctx.arc(0, -140, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = '#b98d2e';
  ctx.beginPath(); ctx.arc(0, -140, 3.6, 0, TAU); ctx.fill();

  // Exhaust puffs, fatter when she is working hard or hurt.
  const puffN = damage > 45 ? 6 : 4;
  for (let i = 0; i < puffN; i++) {
    const prog = (t * (0.9 + throttle) + i / puffN) % 1;
    const side = i % 2 === 0 ? -1 : 1;
    ctx.fillStyle = damage > 45
      ? `rgba(70,70,78,${0.4 * (1 - prog)})`
      : `rgba(238,240,242,${0.32 * (1 - prog)})`;
    ctx.beginPath();
    ctx.arc(side * (26 + prog * 26), -112 + prog * 128, 5 + prog * 17, 0, TAU);
    ctx.fill();
  }

  // Fixed gear with spats, down for landing.
  if (gearDown) {
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#4a4f58'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(side * 30, 6); ctx.lineTo(side * 56, 44); ctx.stroke();
      ctx.fillStyle = red;
      ctx.beginPath();
      ctx.ellipse(side * 58, 52, 13, 21, side * 0.12, 0, TAU); ctx.fill();
      ctx.fillStyle = '#22262e';
      ctx.beginPath(); ctx.arc(side * 58, 66, 10, 0, TAU); ctx.fill();
      ctx.fillStyle = '#cfd6de';
      ctx.beginPath(); ctx.arc(side * 58, 66, 4.4, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = '#4a4f58'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 126); ctx.lineTo(0, 146); ctx.stroke();
    ctx.fillStyle = '#22262e';
    ctx.beginPath(); ctx.arc(0, 150, 6, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
