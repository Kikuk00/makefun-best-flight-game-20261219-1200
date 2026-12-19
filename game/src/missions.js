// missions.js — the campaign: eight postal contracts over one archipelago.
// Four kinds of work, each asking for a different kind of flying:
//   mail    — beat the dusk clock to the next strip
//   rescue  — drop a raft to a flare in storm water, then come home
//   fragile — glassware aboard: keep the G-meter gentle the whole way
//   glide   — near-empty tanks: the ribbons are your fuel

export const MISSION_KINDS = {
  mail:    { label: 'MAIL RUN',       verb: 'Deliver the mail sacks' },
  rescue:  { label: 'STORM RESCUE',   verb: 'Drop a raft to the flare' },
  fragile: { label: 'FRAGILE CARGO',  verb: 'Carry the glassware gently' },
  glide:   { label: 'FUEL-STARVED GLIDE', verb: 'Reach the strip on ribbon lift' },
};

export function makeCampaign(world) {
  const isl = world.islands;
  const flareNear = (i, dx, dy) => ({ x: isl[i].x + dx, y: isl[i].y + dy });
  const defs = [
    { kind: 'mail',    from: 0, to: 1, time: 210, fuel: 100, reward: 120, dusk: 0.55,
      brief: 'Evening post for Port Saffron. The engine alone will not hold you up — ride the ribbon and land before the light goes.' },
    { kind: 'rescue',  from: 1, to: 1, time: 300, fuel: 100, reward: 190, dusk: 0.25, flare: flareNear(2, -500, 1500),
      brief: 'A fishing boat is swamping under the storm wall. Find the orange flare, drop a raft with SPACE, then bring her home.' },
    { kind: 'fragile', from: 1, to: 2, time: 260, fuel: 100, reward: 170, dusk: 0.35,
      brief: 'Crates of lighthouse glass. Hard banks and storm chop will shatter them — watch the G-meter, fly like the cargo is listening.' },
    { kind: 'glide',   from: 2, to: 3, time: 300, fuel: 20, reward: 210, dusk: 0.7,
      brief: 'The fuel barge never came. Twenty percent in the tanks and a whole sea to cross: throttle is a luxury, ribbons are not.' },
    { kind: 'mail',    from: 3, to: 4, time: 180, fuel: 100, reward: 200, dusk: 0.8,
      brief: 'Last light over Lantern Isle and a sack of wedding invitations. Fast, low, and on the ribbon the whole way.' },
    { kind: 'rescue',  from: 4, to: 4, time: 320, fuel: 100, reward: 260, dusk: 0.15, flare: flareNear(5, 300, -1400),
      brief: 'Marrow Reef has no strip and the sea is standing up. Two rafts aboard — make the drop count, then turn for home.' },
    { kind: 'fragile', from: 4, to: 6, time: 340, fuel: 100, reward: 280, dusk: 0.45,
      brief: 'A piano, of all things, for Cinder Bay. Two islands out, glass-smooth flying, no storm shortcuts.' },
    { kind: 'glide',   from: 6, to: 8, time: 420, fuel: 26, reward: 400, dusk: 0.9,
      brief: 'The Final Post run. Dusk coming down, tanks nearly dry, two ribbons between you and the last strip in the chain.' },
  ];
  return defs.map((d, i) => ({
    id: i, ...d,
    title: `${MISSION_KINDS[d.kind].label} — ${isl[d.from].name} → ${d.kind === 'rescue' ? 'open sea' : isl[d.to].name}`,
    phase: 'out',       // rescue flips to 'return' after a good drop
    integrity: 100,     // fragile cargo
    rafts: d.kind === 'rescue' ? 3 : 0,
    ribbonTime: 0, airTime: 0,
  }));
}

// Where the pilot should be pointing right now, and what to call it.
export function objective(mission, world) {
  const isl = world.islands;
  if (mission.kind === 'rescue' && mission.phase === 'out') {
    return { x: mission.flare.x, y: mission.flare.y, alt: 120, label: 'DISTRESS FLARE', land: false };
  }
  const dest = isl[mission.kind === 'rescue' ? mission.from : mission.to];
  return { x: dest.x, y: dest.y, alt: dest.h * 0.85, label: dest.name.toUpperCase() + ' STRIP', land: true, island: dest };
}

export function objectiveLine(mission, world) {
  const isl = world.islands;
  switch (mission.kind) {
    case 'mail': return `Land at ${isl[mission.to].name} before dusk`;
    case 'glide': return `Glide the ribbons to ${isl[mission.to].name} — save every drop`;
    case 'fragile': return `Deliver intact to ${isl[mission.to].name} — keep G gentle`;
    case 'rescue':
      return mission.phase === 'out'
        ? 'Reach the flare, slow down, SPACE to drop a raft'
        : `Raft away — now land back at ${isl[mission.from].name}`;
    default: return '';
  }
}

// Postage for a finished contract: base pay plus honest bonuses for
// time in hand, fuel unburned, ribbon time and a gentle touchdown.
export function scoreMission(mission, plane, timeLeft, landing) {
  const rows = [['Contract pay', mission.reward]];
  rows.push(['Time in hand', Math.max(0, Math.round(timeLeft * 0.6))]);
  rows.push(['Fuel unburned', Math.round(plane.fuel * 0.8)]);
  const ribbonShare = mission.airTime > 0 ? mission.ribbonTime / mission.airTime : 0;
  rows.push([`Ribbon time ${Math.round(ribbonShare * 100)}%`, Math.round(ribbonShare * 120)]);
  if (landing) rows.push([`Touchdown (${landing.grade})`, landing.bonus]);
  if (mission.kind === 'fragile') rows.push(['Cargo intact', Math.round(mission.integrity * 1.2)]);
  if (mission.kind === 'rescue') rows.push(['Rafts to spare', mission.rafts * 25]);
  const total = rows.reduce((s, r) => s + r[1], 0);
  return { rows, total };
}
