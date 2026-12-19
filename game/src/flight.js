// flight.js — how the mail plane flies, and why it cannot simply climb.
// The engine is tired: at cruise throttle it barely offsets the sink.
// Altitude is something you borrow from a wind ribbon and spend crossing
// the gaps. Full throttle buys climb at a ruinous fuel price; gliding
// inside a ribbon is nearly free. That one rule shapes every route.

import { angleDiff, groundHeightAt, ribbonAt, stormAt, stripAlt } from './world.js';

export function createPlane(island) {
  return {
    x: island.x, y: island.y, alt: stripAlt(island) + 320,
    heading: island.runway, speed: 92, vs: 0,
    roll: 0, pitch: 0, throttle: 0.62,
    fuel: 100, damage: 0, g: 1, turbulence: 0,
    inRibbon: false, ribbonLift: 0, ribbonAlt: 0, stalled: false,
    gearDown: true, propAngle: 0, shake: 0, landed: false,
  };
}

// Advance the plane one step. `input` is {roll, pitch, throttleDelta}
// each in -1..1 (throttleDelta is a rate). Returns event strings:
// 'landed' | 'crashed-sea' | 'crashed-land' | 'stall' | 'fuel-empty'.
export function stepFlight(G, dt) {
  const p = G.plane, input = G.input, world = G.world;
  const events = [];

  // Controls: roll banks and turns, pitch trades speed for climb.
  const rollTarget = input.roll * 0.95;
  p.roll += (rollTarget - p.roll) * Math.min(1, dt * 3.2);
  const pitchTarget = input.pitch;
  const pitchRate = (pitchTarget - p.pitch) * Math.min(1, dt * 2.6);
  p.pitch += pitchRate;
  p.throttle = clamp(p.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  if (p.fuel <= 0) { p.throttle = 0; if (!p.fuelWarned) { p.fuelWarned = true; events.push('fuel-empty'); } }

  const turnRate = p.roll * 0.62 * (95 / Math.max(45, p.speed));
  p.heading += turnRate * dt;

  // Where are we relative to the wind and the weather?
  const rib = ribbonAt(world, p.x, p.y, p.alt);
  p.ribbonLift = rib.lift;
  p.inRibbon = rib.lift > 0.18;
  p.ribbonAlt = rib.alt;
  const storm = stormAt(world, p.x, p.y);
  p.turbulence = storm.depth;
  const gust = storm.depth > 0
    ? Math.sin(G.t * 7.3) * 5.5 * storm.depth + Math.sin(G.t * 13.1 + 2) * 3.2 * storm.depth
    : 0;
  p.shake = storm.depth * (0.6 + 0.4 * Math.sin(G.t * 17));

  // Speed: throttle pushes, pitch and drag pull, a ribbon carries you.
  const targetSpeed = 52 + p.throttle * 78 - p.pitch * 30 + rib.lift * 22 - storm.depth * 12;
  p.speed += (targetSpeed - p.speed) * Math.min(1, dt * 0.55);
  p.stalled = p.speed < 52;
  if (p.stalled && !p.stallWarned) { p.stallWarned = true; events.push('stall'); }
  if (!p.stalled) p.stallWarned = false;

  // Vertical speed — the heart of the game. Constant sink, a tired
  // engine, and ribbon lift that dwarfs both.
  const engineClimb = (p.throttle - 0.58) * 8.5;
  const sink = 5.6 + Math.abs(p.roll) * 2.4 + (p.stalled ? 9 : 0);
  const vsTarget = p.pitch * 13 + engineClimb - sink + rib.lift * 13.5 + gust;
  p.vs += (vsTarget - p.vs) * Math.min(1, dt * 1.9);
  p.alt += p.vs * dt;

  // G-load for the fragile-cargo contracts.
  p.g = 1 + Math.abs(p.roll) * 0.85 + Math.max(0, pitchRate / Math.max(dt, 0.001)) * 0.22
    + storm.depth * Math.abs(Math.sin(G.t * 9.7)) * 0.9;

  // Move over the sea. (Arcade scale: displayed knots, generous metres.)
  const ms = p.speed * 0.514 * 1.85;
  p.x += Math.cos(p.heading) * ms * dt;
  p.y += Math.sin(p.heading) * ms * dt;
  p.propAngle += dt * (6 + p.throttle * 55);

  // Fuel: full throttle drinks, ribbon gliding sips.
  const burn = (0.16 + p.throttle * p.throttle * 1.35) * (p.inRibbon ? 0.32 : 1);
  p.fuel = Math.max(0, p.fuel - burn * dt * 0.62);

  // Storms chew the airframe if you linger deep inside one.
  if (storm.depth > 0.55) p.damage = Math.min(100, p.damage + dt * 1.6 * storm.depth);

  // Ground contact: a strip landing, a rough arrival, or the sea.
  const ground = groundHeightAt(world, p.x, p.y);
  const floorAlt = Math.max(0, ground.h);
  if (p.alt <= floorAlt + 2) {
    const isl = ground.island;
    const onStrip = isl && isl.strip && Math.hypot(p.x - isl.x, p.y - isl.y) < isl.r * 0.42;
    const aligned = isl && Math.abs(angleDiff(p.heading, isl.runway)) < 0.68
      || isl && Math.abs(angleDiff(p.heading, isl.runway + Math.PI)) < 0.68;
    if (onStrip && aligned && p.speed < 104 && p.vs > -9.5) {
      p.alt = stripAlt(isl); p.landed = true; p.landedIsland = isl;
      p.landingVs = p.vs; p.landingSpeed = p.speed;
      events.push('landed');
    } else if (floorAlt <= 0.5) {
      events.push('crashed-sea');
    } else if (p.vs > -4 && p.speed < 78) {
      // A survivable belly arrival on a beach or a bare rock.
      p.alt = floorAlt; p.landed = true; p.landedIsland = isl; p.roughLanding = true;
      p.damage = Math.min(100, p.damage + 22);
      p.landingVs = p.vs; p.landingSpeed = p.speed;
      events.push('landed');
    } else {
      events.push('crashed-land');
    }
  }
  if (p.damage >= 100) events.push('crashed-land');
  return events;
}

// Grade a touchdown for the debrief card.
export function gradeLanding(plane) {
  const vs = Math.abs(plane.landingVs ?? plane.vs);
  const spd = plane.landingSpeed ?? plane.speed;
  if (plane.roughLanding) return { grade: 'rough arrival', bonus: 10 };
  if (vs < 1.6 && spd < 72) return { grade: 'greased it', bonus: 90 };
  if (vs < 3.2 && spd < 84) return { grade: 'firm and tidy', bonus: 55 };
  if (vs < 5.2) return { grade: 'heavy thump', bonus: 25 };
  return { grade: 'arrived, technically', bonus: 5 };
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
