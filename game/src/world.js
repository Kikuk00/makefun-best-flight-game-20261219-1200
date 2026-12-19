// world.js — seeded island chain, wind ribbons and storm cells.
// Everything here is deterministic: the same seed always builds the same
// archipelago, so a route can be learned and a screenshot can be reproduced.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ISLAND_NAMES = [
  'Kestrel Cay', 'Port Saffron', 'Gullwing Atoll', 'Tern Rock',
  'Lantern Isle', 'Marrow Reef', 'Cinder Bay', 'Albatross Rest',
  'Final Post',
];

const TAU = Math.PI * 2;

export function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export function headingDeg(rad) {
  return ((rad * 180) / Math.PI % 360 + 360) % 360;
}

// Build the archipelago: nine islands strung eastward, a glowing wind
// ribbon arcing between each neighbouring pair (plus two shortcuts),
// and three drifting storm cells that sit near — never on — the ribbons.
export function makeWorld(seed) {
  const rand = mulberry32(seed);
  const islands = [];
  for (let i = 0; i < ISLAND_NAMES.length; i++) {
    const x = i * 3900 + (rand() - 0.5) * 700;
    const y = Math.sin(i * 0.85) * 2100 + (rand() - 0.5) * 900;
    const r = 950 + rand() * 550;
    const h = 70 + rand() * 130;
    const palms = [];
    for (let p = 0; p < 26; p++) {
      const a = rand() * TAU, d = (0.25 + rand() * 0.68) * r;
      palms.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, s: 0.7 + rand() * 0.8, lean: (rand() - 0.5) * 0.7 });
    }
    const houses = [];
    for (let p = 0; p < 7; p++) {
      const a = rand() * TAU, d = (0.2 + rand() * 0.5) * r;
      houses.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, s: 0.8 + rand() * 0.9, roof: Math.floor(rand() * 3) });
    }
    islands.push({
      id: i, name: ISLAND_NAMES[i], x, y, r, h,
      strip: i !== 5, // Marrow Reef is a bare rock: no strip, rescue water
      runway: 0, // filled below, aligned with the chain
      hue: 95 + rand() * 45,
      palms, houses,
      lighthouse: i % 3 === 1,
      tower: i % 2 === 0,
    });
  }
  for (let i = 0; i < islands.length; i++) {
    const prev = islands[Math.max(0, i - 1)], next = islands[Math.min(islands.length - 1, i + 1)];
    islands[i].runway = Math.atan2(next.y - prev.y, next.x - prev.x);
  }

  const ribbons = [];
  const addRibbon = (from, to, bowSign) => {
    const a = islands[from], b = islands[to];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const px = -dy / len, py = dx / len; // perpendicular
    const bow = (420 + rand() * 380) * bowSign;
    const pts = [];
    const N = 44;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const lift = Math.sin(t * Math.PI);
      pts.push({
        x: a.x + dx * t + px * bow * lift,
        y: a.y + dy * t + py * bow * lift,
        alt: stripAlt(a) + (stripAlt(b) - stripAlt(a)) * t + 115 + lift * 285,
        t,
      });
    }
    ribbons.push({ id: ribbons.length, from, to, pts, width: 300, phase: rand() * TAU });
  };
  for (let i = 0; i < islands.length - 1; i++) addRibbon(i, i + 1, i % 2 === 0 ? 1 : -1);
  addRibbon(1, 3, -1); // shortcut ribbons reward exploring off the chain
  addRibbon(4, 6, 1);

  const storms = [];
  for (let i = 0; i < 3; i++) {
    const anchor = islands[2 + i * 2];
    storms.push({
      x: anchor.x + (rand() - 0.5) * 1600,
      y: anchor.y + (i % 2 === 0 ? 1750 : -1750) + (rand() - 0.5) * 600,
      r: 1250 + rand() * 450,
      vx: (rand() - 0.5) * 14, vy: (rand() - 0.5) * 10,
      phase: rand() * TAU,
    });
  }
  return { seed, islands, ribbons, storms };
}

export function stripAlt(island) { return island.h * 0.85; }

// Smooth island height at a point (0 over open sea).
export function groundHeightAt(world, x, y) {
  let best = 0, who = null;
  for (const isl of world.islands) {
    const d = Math.hypot(x - isl.x, y - isl.y);
    if (d >= isl.r) continue;
    const h = isl.h * Math.pow(1 - (d / isl.r) * (d / isl.r), 0.55);
    if (h > best) { best = h; who = isl; }
  }
  return { h: best, island: who };
}

// How deep inside a wind ribbon is this point? lift 0..1, plus the
// ribbon's own altitude and direction there so the HUD can coach you.
export function ribbonAt(world, x, y, alt) {
  let best = { lift: 0, dist: Infinity, alt: 0, dir: 0, ribbon: null };
  for (const rib of world.ribbons) {
    for (let i = 0; i < rib.pts.length; i++) {
      const p = rib.pts[i];
      const dh = Math.hypot(x - p.x, y - p.y);
      if (dh > rib.width) continue;
      const dv = Math.abs(alt - p.alt);
      if (dv > 170) continue;
      const lift = (1 - dh / rib.width) * (1 - dv / 170);
      if (lift > best.lift) {
        const q = rib.pts[Math.min(rib.pts.length - 1, i + 1)];
        best = { lift, dist: dh, alt: p.alt, dir: Math.atan2(q.y - p.y, q.x - p.x), ribbon: rib };
      }
    }
  }
  return best;
}

export function stormAt(world, x, y) {
  let depth = 0, cell = null;
  for (const s of world.storms) {
    const d = Math.hypot(x - s.x, y - s.y);
    const k = 1 - d / s.r;
    if (k > depth) { depth = k; cell = s; }
  }
  return { depth: Math.max(0, depth), cell };
}

export function stepStorms(world, dt, t) {
  for (const s of world.storms) {
    s.x += (s.vx + Math.sin(t * 0.05 + s.phase) * 6) * dt;
    s.y += (s.vy + Math.cos(t * 0.04 + s.phase) * 5) * dt;
  }
}
