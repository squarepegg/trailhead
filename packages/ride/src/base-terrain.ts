// Ground in range coordinates. The lift looks down Main Street (+z); rider left is +x.
export const dirt = [
  { x: 19, name: 'Green', color: 0x34ce80, rise: 1, gap: 3 },
  { x: 35, name: 'Blue', color: 0x279fff, rise: 1.4, gap: 5 },
  { x: 51, name: 'Black', color: 0x25213b, rise: 1.8, gap: 8 },
];
export const lips = [64, 86, 108];
export const practice = [
  { x: 68, name: 'Airbag', color: 0xff7033 },
  { x: 86, name: 'Foam pit', color: 0xb95afe },
];
export const practiceLip = 68;
// A flat-ground hop rises 0.72 m above the 0.12 m street.
export const rails = [{ x: -54, top: .64 }, { x: -73, top: .78 }];
export const ledges = [{ x: -44, top: .56 }, { x: -63, top: .84 }, { x: -83, top: 1.12 }];
export const bowls = [{ x: -50, floor: 4 }, { x: -76, floor: 6 }];
export const railStart = 61, railEnd = 76;
// In order: right around the bank, down the return straight and back to the checks.
export const pumpGates = [[0, 105, false], [-11, 117, true], [-22, 105, false], [-22, 67, false], [-11, 55, true]] as const;

const ramp = (n: number) => Math.min(1, Math.max(0, n));

/** Offset from the centre line of a stadium, positive on the outer bank. */
export function pumpOffset(x: number, z: number) {
  return Math.hypot(x + 11, Math.max(0, 66 - z, z - 106)) - 11;
}

function pump(x: number, z: number) {
  const offset = pumpOffset(x, z);
  const edge = ramp((6 - Math.abs(offset)) / 2);
  const bend = Math.max(0, 66 - z, z - 106);
  const bank = ramp(bend / 9) * ramp((offset + 3) / 8) ** 2 * 2.3;
  const roller = bend ? 0 : .54 * Math.sin((z - 66) * Math.PI / 8) ** 2;
  return edge * (.12 + bank + roller);
}

function skate(x: number, z: number) {
  const edge = ramp(Math.min(x + 94, -32 - x, z - 50, 120 - z) / 6);
  if (z < 80) {
    for (const l of ledges) {
      if (Math.abs(x - l.x) <= 1.5) {
        const end = ramp(Math.min(z - 58, 79 - z) / 3);
        return .12 * edge + (l.top - .12) * end * ramp((1.5 - Math.abs(x - l.x)) * 2);
      }
    }
    return .12 * edge;
  }
  // Raised apron lets the concrete curve down to the street without cutting a
  // hole in the range's ground. A flat bottom in each pocket joins the walls.
  const bowl = bowls[x < -63 ? 1 : 0]!;
  const wall = ramp((Math.hypot(x - bowl.x, z - 98) - bowl.floor) / (10 - bowl.floor));
  return .12 * edge + 2.4 * Math.min(wall * wall, ramp((z - 80) / 6), edge);
}

function kicker(d: number, rise: number, gap: number) {
  if (d < 0) return rise * ramp(1 + d / 5) ** 2;
  // A rollable table, a stepped-down double and a full-height gap. The landing
  // is lower than the takeoff so clearing the gap leads into a downslope.
  const drop = Math.min(rise, (gap - 2) * .35);
  if (d < gap) return rise - .25 * d / gap - (drop - .25) * ramp(Math.min(d, gap - d) / 2);
  return (rise - .25) * ramp(1 - (d - gap) / 5) ** 2;
}

export function baseSafe(x: number, z: number) {
  return z >= practiceLip + 1 && z <= practiceLip + 21 && (Math.abs(x - 68) <= 6 || Math.abs(x - 86) <= 6);
}

export function baseHeight(x: number, z: number) {
  if (z < 44 || z > 128 || x < -94 || x > 94) return 0;
  if (x < -32) return skate(x, z);
  if (x < 10) return pump(x, z);
  if (x < 60) {
    const line = dirt[x < 27 ? 0 : x < 43 ? 1 : 2]!;
    const lip = lips[z < 80 ? 0 : z < 102 ? 1 : 2]!;
    const edge = ramp((6 - Math.abs(x - line.x)) / 2) * ramp(Math.min(z - 44, 128 - z) / 4);
    return edge * (.1 + kicker(z - lip, line.rise, line.gap));
  }
  const dx = Math.abs(x - (x < 77 ? 68 : 86));
  const d = z - practiceLip;
  const edge = ramp((8 - dx) / 2) * ramp(Math.min(z - 44, 96 - z) / 4);
  const lip = 2.25 * (d <= 0 ? ramp(1 + d / 6) ** 2 : ramp(1 - d / 2));
  const pad = (x < 77 ? 1.12 - .012 * dx * dx : .56) * ramp(Math.min(1 + d, 23 - d) / 2);
  return edge * (.12 + Math.max(lip, pad));
}

export function baseRail(x: number, z: number) {
  if (z < railStart || z > railEnd) return;
  for (const rail of rails) if (Math.abs(x - rail.x) <= .48) return rail.top;
}

// Two rows of shops; ride straight through each open bay. Leave clearance for
// the bike around the solid display walls on either side of the opening.
export function baseBlocked(x: number, z: number) {
  const dx = Math.abs(Math.abs(x) - 13);
  const dz = Math.min(Math.abs(z - 20), Math.abs(z - 34));
  return dx < 5.45 && dz > 3.05 && dz < 5.45;
}

export const baseTerrain = {
  height: baseHeight,
  rail: baseRail,
  blocked: baseBlocked,
  safe: baseSafe,
  pump: (x: number, z: number) => Math.abs(pumpOffset(x, z)) < 5.5,
};
