import {
  BiomeId,
  ExpeditionBoostPad,
  ExpeditionCheckpoint,
  ExpeditionHazard,
  ExpeditionPickup,
  ExpeditionRamp,
  ExpeditionTrailData,
  NpcSpeciesId,
  PoacherTruckState,
  TrailHazardKind,
  TrailSample,
} from '../types/game';
import { createRng, randRange } from './prng';

export interface ExpeditionGoalSpec {
  id: string;
  title: string;
  titleUr: string;
  targetSpecies?: NpcSpeciesId;
  targetPhotoCount: number;
  requireGolden?: boolean;
  requireReachEnd: boolean;
}

const BIOME_HAZARD_WEIGHTS: Record<BiomeId, TrailHazardKind[]> = {
  northern_mountains: [
    'rockslide',
    'narrow_bridge',
    'sharp_turn',
    'rock',
    'river_crossing',
    'fallen_log',
  ],
  deosai_plateau: [
    'river_crossing',
    'mud_patch',
    'rock',
    'narrow_bridge',
    'sharp_turn',
    'fallen_log',
  ],
  ziarat_juniper: [
    'fallen_log',
    'sharp_turn',
    'rockslide',
    'narrow_bridge',
    'mud_patch',
    'rock',
  ],
  indus_river: [
    'river_crossing',
    'mud_patch',
    'narrow_bridge',
    'fallen_log',
    'sharp_turn',
    'rock',
  ],
  thar_desert: [
    'sharp_turn',
    'rock',
    'mud_patch',
    'rockslide',
    'fallen_log',
    'narrow_bridge',
  ],
};

interface BiomeFixedRouteSpec {
  trailLength: number;
  phaseA: number;
  phaseB: number;
  ampA: number;
  ampB: number;
  freqA: number;
  freqB: number;
  hazardPattern: TrailHazardKind[];
}

// Fixed, learnable canonical route per biome (identical track geometry across runs)
const BIOME_FIXED_ROUTES: Record<BiomeId, BiomeFixedRouteSpec> = {
  northern_mountains: {
    trailLength: 2050,
    phaseA: 0.55,
    phaseB: 1.4,
    ampA: 40,
    ampB: 26,
    freqA: 0.0085,
    freqB: 0.0165,
    hazardPattern: ['fallen_log', 'rock', 'narrow_bridge', 'rockslide', 'fallen_log', 'sharp_turn', 'river_crossing'],
  },
  deosai_plateau: {
    trailLength: 2050,
    phaseA: 1.85,
    phaseB: 0.65,
    ampA: 36,
    ampB: 18,
    freqA: 0.0078,
    freqB: 0.015,
    hazardPattern: ['fallen_log', 'river_crossing', 'rock', 'mud_patch', 'narrow_bridge', 'fallen_log', 'sharp_turn'],
  },
  ziarat_juniper: {
    trailLength: 2050,
    phaseA: 2.7,
    phaseB: 2.1,
    ampA: 38,
    ampB: 22,
    freqA: 0.0082,
    freqB: 0.016,
    hazardPattern: ['fallen_log', 'rock', 'fallen_log', 'sharp_turn', 'rockslide', 'narrow_bridge', 'mud_patch'],
  },
  indus_river: {
    trailLength: 2050,
    phaseA: 1.15,
    phaseB: 2.95,
    ampA: 30,
    ampB: 16,
    freqA: 0.0072,
    freqB: 0.014,
    hazardPattern: ['river_crossing', 'fallen_log', 'narrow_bridge', 'mud_patch', 'rock', 'fallen_log', 'sharp_turn'],
  },
  thar_desert: {
    trailLength: 2050,
    phaseA: 3.6,
    phaseB: 0.9,
    ampA: 42,
    ampB: 20,
    freqA: 0.0084,
    freqB: 0.0155,
    hazardPattern: ['fallen_log', 'rock', 'sharp_turn', 'mud_patch', 'fallen_log', 'rockslide', 'narrow_bridge'],
  },
};

const HAZARD_LABELS: Record<TrailHazardKind, { label: string; labelUr: string; damage: number }> = {
  fallen_log: { label: 'Log Hurdle — JUMP!', labelUr: 'راستے میں لکڑی کی رکاوٹ — جمپ کریں!', damage: 15 },
  fallen_tree: { label: 'Fallen Tree — JUMP!', labelUr: 'راستے میں گرا ہوا درخت — جمپ کریں!', damage: 18 },
  river_log: { label: 'Drifting River Log — JUMP!', labelUr: 'دریا میں بہتا تنا — جمپ کریں!', damage: 14 },
  debris: { label: 'Trail Debris — JUMP!', labelUr: 'راستے میں ملبہ — جمپ کریں!', damage: 13 },
  rock: { label: 'Boulder Barrier — JUMP!', labelUr: 'راستے میں چٹانیں — جمپ کریں!', damage: 16 },
  mud_patch: { label: 'Deep Mud Patch', labelUr: 'گہرا کیچڑ', damage: 4 },
  river_crossing: { label: 'River Bridge Ahead', labelUr: 'آگے دریا کا پل ہے', damage: 4 },
  rockslide: { label: 'Rockslide Barrier — JUMP!', labelUr: 'پہاڑی تودہ — جمپ کریں!', damage: 22 },
  narrow_bridge: { label: 'Narrow River Bridge', labelUr: 'تنگ دریائی پل', damage: 18 },
  sharp_turn: { label: 'Sharp Hairpin Turn', labelUr: 'خطرناک تیز موڑ', damage: 12 },
};

export interface ProgressiveDifficultyCurve {
  difficultyFactor: number;
  tier: 'Easy' | 'Medium' | 'Hard' | 'Expert';
  spawnIntervalSec: number;
  damageScale: number;
  speedScale: number;
  resourceDrainScale: number;
  rewardMultiplier: number;
}

/**
 * Natural progressive difficulty curve:
 * Starts gentle & accessible in early rounds / opening stretch, then ramps smoothly
 * through Medium -> Hard -> Expert as track progress & level climb.
 */
export function computeProgressiveDifficulty(
  round: number,
  progressRatio: number,
): ProgressiveDifficultyCurve {
  const r = Math.max(1, round);
  const p = Math.max(0, Math.min(1, progressRatio));
  const roundOffset = (r - 1) * 0.22;
  const trackRamp = p * 0.48;
  const difficultyFactor = Number(
    Math.min(1.95, 0.72 + roundOffset + trackRamp).toFixed(2),
  );
  const tier: ProgressiveDifficultyCurve['tier'] =
    difficultyFactor < 0.94
      ? 'Easy'
      : difficultyFactor < 1.22
        ? 'Medium'
        : difficultyFactor < 1.52
          ? 'Hard'
          : 'Expert';

  const delta = difficultyFactor - 0.72;
  return {
    difficultyFactor,
    tier,
    spawnIntervalSec: Math.max(2.15, 5.4 - delta * 2.55),
    damageScale: Math.max(0.72, Math.min(1.42, 0.74 + delta * 0.54)),
    speedScale: Math.min(1.38, 0.88 + delta * 0.4),
    resourceDrainScale: Math.max(0.82, Math.min(1.3, 0.84 + delta * 0.36)),
    rewardMultiplier: Number((1 + (r - 1) * 0.16 + p * 0.15).toFixed(2)),
  };
}

export function generateExpeditionTrail(
  seed: number,
  biomeId: BiomeId,
  round = 1,
  options?: { isFirstRun?: boolean },
): ExpeditionTrailData {
  const rng = createRng(seed ^ (round * 0x517cc1b7));
  const route = BIOME_FIXED_ROUTES[biomeId];
  const isFirstRun = Boolean(options?.isFirstRun);
  const trailLength = isFirstRun ? 950 : route.trailLength;
  const stepZ = 24;
  const controlPoints: Array<{ z: number; x: number; elev: number; halfWidth?: number }> = [];

  const phaseA = route.phaseA + randRange(rng, -1.7, 1.7);
  const phaseB = route.phaseB + randRange(rng, -1.7, 1.7);
  const phaseC = randRange(rng, 0, Math.PI * 2);
  const ampA = route.ampA * randRange(rng, 0.88, 1.18);
  const ampB = route.ampB * randRange(rng, 0.88, 1.24);
  const ampC = randRange(rng, 7.5, 13.5);
  const freqA = route.freqA * randRange(rng, 0.94, 1.14);
  const freqB = route.freqB * randRange(rng, 0.94, 1.16);
  const freqC = randRange(rng, 0.022, 0.031);
  const narrowPhase = randRange(rng, 0, Math.PI * 2);

  for (let z = -72; z <= trailLength + 120; z += stepZ) {
    // Begin winding jungle S-curves early (from z = 12m) instead of a long straight highway
    const fadeIn = Math.min(1, Math.max(0, (z - 4) / 32));
    const rawX =
      (Math.sin(z * freqA + phaseA) * ampA +
        Math.cos(z * freqB + phaseB) * ampB +
        Math.sin(z * freqC + phaseC) * ampC) *
      fadeIn;

    let elev = 1.6;
    if (biomeId === 'northern_mountains') {
      elev = 1.8 + Math.sin(z * 0.0045 + phaseA) * 3.8 + (z / trailLength) * 5.2;
    } else if (biomeId === 'deosai_plateau') {
      elev = 2.0 + Math.sin(z * 0.006 + phaseB) * 2.2;
    } else if (biomeId === 'ziarat_juniper') {
      elev = 2.2 + Math.sin(z * 0.008 + phaseA) * 3.1;
    } else if (biomeId === 'indus_river') {
      elev = 1.1 + Math.sin(z * 0.0055 + phaseB) * 0.75;
    } else {
      elev = 1.7 + Math.sin(z * 0.009 + phaseA) * 2.1;
    }

    // Organic trail width: ~4.6m standard dirt path, pinching to ~3.35m in narrow jungle/canyon passages
    const isNarrowPassage =
      !isFirstRun && z > 110 && z < trailLength - 90 && Math.sin(z * 0.0115 + narrowPhase) < -0.55;
    const halfWidth = isNarrowPassage ? 3.35 : 4.65;

    controlPoints.push({ z, x: rawX, elev, halfWidth });
  }

  const riverSegments: Array<{ startZ: number; endZ: number }> = [];
  const bridgeSegments: Array<{
    startZ: number;
    endZ: number;
    centerX: number;
    halfWidth: number;
    deckY: number;
    style?: 'river_bridge' | 'narrow_bridge';
  }> = [];
  const mudSegments: Array<{ startZ: number; endZ: number; centerX: number; radius: number }> = [];
  const hazards: ExpeditionHazard[] = [];

  const baseTrail: ExpeditionTrailData = {
    biomeId,
    seed,
    trailLength,
    controlPoints,
    hazards,
    pickups: [],
    ramps: [],
    boostPads: [],
    checkpoints: [],
    poacherTrucks: [],
    stormBands: [],
    nightBands: [],
    bridgeSegments,
    riverSegments,
    mudSegments,
    riskRoutes: [],
  };

  const sampleRaw = (z: number) => sampleTrailAtZ(z, baseTrail);
  const weightPool = BIOME_HAZARD_WEIGHTS[biomeId];
  const patternOffset = Math.floor(rng() * route.hazardPattern.length);
  const pattern = route.hazardPattern.map(
    (h, idx) => (idx % 3 === 1 ? weightPool[(idx + patternOffset) % weightPool.length] : h),
  );
  let hazardIdx = 0;
  let z = isFirstRun ? 132 : 190;

  // Natural intra-track pacing: easy wide spacing at start, denser thrilling hazards toward finish
  while (z < trailLength - 90) {
    const progress = z / trailLength;
    const rawKind = pattern[(hazardIdx + patternOffset) % pattern.length];
    // Keep opening stretch (and first run) forgiving
    const kind: TrailHazardKind =
      isFirstRun && (rawKind === 'rockslide' || rawKind === 'narrow_bridge')
        ? hazardIdx % 2 === 0
          ? 'fallen_log'
          : 'river_crossing'
        : progress < 0.25 && rawKind === 'rockslide'
          ? 'fallen_log'
          : rawKind;
    const s = sampleRaw(z);
    const meta = HAZARD_LABELS[kind];

    if (kind === 'river_crossing') {
      const startZ = z - 17;
      const endZ = z + 17;
      const bridgeDeckY = Math.max(1.05, s.elevation + 0.5);
      riverSegments.push({ startZ, endZ });
      bridgeSegments.push({
        startZ,
        endZ,
        centerX: s.centerX,
        halfWidth: 4.15,
        deckY: bridgeDeckY,
        style: 'river_bridge',
      });
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: bridgeDeckY,
        z,
        width: 8.3,
        length: 34,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else if (kind === 'narrow_bridge') {
      const startZ = z - 17;
      const endZ = z + 17;
      const bridgeDeckY = Math.max(1.15, s.elevation + 0.62);
      riverSegments.push({ startZ, endZ });
      bridgeSegments.push({
        startZ,
        endZ,
        centerX: s.centerX,
        halfWidth: 2.85,
        deckY: bridgeDeckY,
        style: 'narrow_bridge',
      });
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: bridgeDeckY,
        z,
        width: 5.7,
        length: 34,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else if (kind === 'mud_patch') {
      const laneOffset = hazardIdx % 2 === 0 ? -1.1 : 1.1;
      const radius = 3.8;
      mudSegments.push({
        startZ: z - radius,
        endZ: z + radius,
        centerX: s.centerX + laneOffset,
        radius,
      });
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX + laneOffset,
        y: s.elevation,
        z,
        width: radius * 2,
        length: radius * 2,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else if (kind === 'sharp_turn') {
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: s.elevation,
        z,
        width: 7.5,
        length: 14,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else if (kind === 'fallen_log') {
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: s.elevation,
        z,
        width: 8.2,
        length: 1.55,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else {
      const span = kind === 'rockslide' ? 7.2 : 5.8;
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: s.elevation,
        z,
        width: span,
        length: 2.0,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    }
    hazardIdx++;
    const stepSpacing = isFirstRun
      ? progress < 0.45
        ? 98
        : 78
      : progress < 0.3
        ? 90 + randRange(rng, -6, 8)
        : progress < 0.68
          ? 72 + randRange(rng, -5, 7)
          : 56 + randRange(rng, -4, 6);
    z += Math.round(stepSpacing);
  }

  // Risk Shortcut Route: forkable high-risk high-reward path on dry terrain around mid-run
  const riskLen = isFirstRun ? 105 : 175;
  let riskStart = Math.round(trailLength * randRange(rng, 0.36, 0.48));
  for (let attempt = 0; attempt < 12; attempt++) {
    const overlapsWater = riverSegments.some(
      (r) => !(riskStart + riskLen + 14 < r.startZ || riskStart - 14 > r.endZ),
    );
    if (!overlapsWater) break;
    riskStart = Math.max(140, Math.min(trailLength - riskLen - 90, riskStart + 42));
  }
  const riskEnd = Math.min(trailLength - 70, riskStart + riskLen);
  const riskSide = rng() < 0.5 ? -1 : 1;
  const riskOffsetX = riskSide * randRange(rng, 9.2, 11.4);
  baseTrail.riskRoutes = [
    {
      id: 'risk-shortcut-1',
      startZ: riskStart,
      endZ: riskEnd,
      offsetX: riskOffsetX,
      halfWidth: 2.9,
      bonusScore: 250,
      triggered: false,
    },
  ];
  const riskMidZ = Math.round((riskStart + riskEnd) * 0.5);
  const riskMidSample = sampleRaw(riskMidZ);
  hazards.push({
    id: 'haz-risk-1',
    kind: 'rock',
    label: 'Shortcut Boulder — JUMP!',
    labelUr: 'شارٹ کٹ چٹان — جمپ کریں!',
    x: riskMidSample.centerX + riskOffsetX,
    y: riskMidSample.elevation,
    z: riskMidZ,
    width: 4.4,
    length: 1.8,
    heading: riskMidSample.tangentAngle,
    damage: 14,
  });

  // Fuel cans, repair kits & adventure gold coin piles placed inside the trail corridor
  const pickups: ExpeditionPickup[] = [];
  let pIdx = 0;
  for (let pz = 128; pz < trailLength - 95; pz += isFirstRun ? 120 : 132) {
    const s = sampleRaw(pz);
    const lane = (pIdx % 3 === 0 ? -1 : pIdx % 3 === 1 ? 1 : 0) * randRange(rng, 1.3, 2.4);
    const kind: 'fuel_can' | 'repair_kit' = pIdx % 4 === 2 ? 'repair_kit' : 'fuel_can';
    pickups.push({
      id: `pickup-${pIdx}`,
      kind,
      x: s.centerX + lane,
      y: s.elevation + 0.65,
      z: pz,
      collected: false,
      amount: kind === 'fuel_can' ? 32 : 28,
    });
    pIdx++;
  }

  let cIdx = 0;
  for (let cz = 68; cz < trailLength - 65; cz += 86) {
    const s = sampleRaw(cz);
    if (s.isWater) continue;
    const lane = (cIdx % 2 === 0 ? 1 : -1) * randRange(rng, 0.9, 2.5);
    pickups.push({
      id: `coin-${cIdx}`,
      kind: 'coin_pile',
      x: s.centerX + lane,
      y: s.elevation + 0.72,
      z: cz,
      collected: false,
      amount: 12 + (cIdx % 3) * 4,
    });
    cIdx++;
  }

  // Bonus coins along the Risk Shortcut
  for (const offsetFrac of [0.35, 0.7]) {
    const rcz = Math.round(riskStart + (riskEnd - riskStart) * offsetFrac);
    const rcs = sampleRaw(rcz);
    pickups.push({
      id: `coin-risk-${offsetFrac}`,
      kind: 'coin_pile',
      x: rcs.centerX + riskOffsetX,
      y: rcs.elevation + 0.75,
      z: rcz,
      collected: false,
      amount: 35,
    });
  }

  // Wooden jump ramps & turbo boost strips on dry track sections
  const ramps: ExpeditionRamp[] = [];
  const boostPads: ExpeditionBoostPad[] = [];
  let featIdx = 0;
  for (let fz = 92; fz < trailLength - 110; fz += 164) {
    const s = sampleRaw(fz);
    if (!s.isWater && !s.isBridge) {
      const lane = (featIdx % 2 === 0 ? -1 : 1) * 1.45;
      ramps.push({
        id: `ramp-${featIdx}`,
        x: s.centerX + lane,
        y: s.elevation,
        z: fz,
        width: 3.8,
        length: 6.0,
        heading: s.tangentAngle,
        triggeredCooldown: 0,
      });
    }
    const bz = fz + 72;
    const bs = sampleRaw(bz);
    if (bz < trailLength - 85 && !bs.isWater && !bs.isBridge) {
      boostPads.push({
        id: `boost-${featIdx}`,
        x: bs.centerX + (featIdx % 2 === 0 ? 1.35 : -1.35),
        y: bs.elevation + 0.08,
        z: bz,
        width: 3.2,
        length: 6.6,
        heading: bs.tangentAngle,
        triggeredCooldown: 0,
      });
    }
    featIdx++;
  }

  const checkpoints: ExpeditionCheckpoint[] = [0.25, 0.5, 0.75].map((frac, idx) => {
    const cz = Math.round(trailLength * frac);
    const cs = sampleRaw(cz);
    return {
      id: `checkpoint-${idx}`,
      index: idx + 1,
      label: `Checkpoint ${idx + 1} (${Math.round(frac * 100)}%)`,
      x: cs.centerX,
      y: cs.elevation,
      z: cz,
      heading: cs.tangentAngle,
      passed: false,
    };
  });

  const truckZs = isFirstRun
    ? [Math.round(trailLength * 0.65)]
    : [
        Math.round(trailLength * randRange(rng, 0.25, 0.32)),
        Math.round(trailLength * randRange(rng, 0.58, 0.66)),
        Math.round(trailLength * randRange(rng, 0.81, 0.87)),
      ];
  const poacherTrucks: PoacherTruckState[] = truckZs.map((tz, idx) => {
    const s = sampleRaw(tz);
    const laneOffset = idx % 2 === 0 ? -1.6 : 1.6;
    return {
      id: `poacher-truck-${idx}`,
      x: s.centerX + laneOffset,
      y: s.elevation,
      z: tz,
      heading: idx % 2 === 0 ? Math.PI : 0,
      laneOffset,
      speed: 7.2 + (idx % 2) * 1.8,
      direction: idx % 2 === 0 ? -1 : 1,
      hitCooldown: 0,
    };
  });

  const stormBands = isFirstRun
    ? [{ startZ: Math.round(trailLength * 0.68), endZ: Math.round(trailLength * 0.8) }]
    : [
        { startZ: Math.round(trailLength * 0.22), endZ: Math.round(trailLength * 0.34) },
        { startZ: Math.round(trailLength * 0.72), endZ: Math.round(trailLength * 0.84) },
      ];
  const nightBands = isFirstRun
    ? []
    : [{ startZ: Math.round(trailLength * 0.45), endZ: Math.round(trailLength * 0.6) }];

  baseTrail.pickups = pickups;
  baseTrail.ramps = ramps;
  baseTrail.boostPads = boostPads;
  baseTrail.checkpoints = checkpoints;
  baseTrail.poacherTrucks = poacherTrucks;
  baseTrail.stormBands = stormBands;
  baseTrail.nightBands = nightBands;

  return baseTrail;
}

export function sampleTrailAtZ(z: number, trail: ExpeditionTrailData): TrailSample {
  const pts = trail.controlPoints;
  if (pts.length === 0) {
    return {
      z,
      centerX: 0,
      halfWidth: 4.65,
      elevation: 1.5,
      tangentAngle: 0,
      curvature: 0,
      isBridge: false,
      isWater: false,
      isMud: false,
    };
  }

  const firstZ = pts[0].z;
  const stepZ = pts.length > 1 ? pts[1].z - pts[0].z : 24;
  const rawIdx = (z - firstZ) / stepZ;
  const i0 = Math.max(0, Math.min(pts.length - 2, Math.floor(rawIdx)));
  const i1 = i0 + 1;
  const frac = Math.max(0, Math.min(1, rawIdx - i0));
  const smooth = frac * frac * (3 - 2 * frac);

  const p0 = pts[i0];
  const p1 = pts[i1];
  const centerX = p0.x + (p1.x - p0.x) * smooth;
  // Roads are never allowed to dip under the river/lake water plane (WATER_LEVEL = -0.35).
  const elevation = Math.max(0.2, p0.elev + (p1.elev - p0.elev) * smooth);
  const hw0 = p0.halfWidth ?? 4.65;
  const hw1 = p1.halfWidth ?? 4.65;
  const interpHalfWidth = hw0 + (hw1 - hw0) * smooth;

  const dx = p1.x - p0.x;
  const dz = Math.max(0.01, p1.z - p0.z);
  const tangentAngle = Math.atan2(dx, dz);

  const iPrev = Math.max(0, i0 - 1);
  const iNext = Math.min(pts.length - 1, i1 + 1);
  const prevSlope = (p0.x - pts[iPrev].x) / stepZ;
  const nextSlope = (pts[iNext].x - p1.x) / stepZ;
  const curvature = Math.abs(nextSlope - prevSlope);

  const bridge = trail.bridgeSegments.find((b) => z >= b.startZ && z <= b.endZ);
  const isWater = trail.riverSegments.some((r) => z >= r.startZ && z <= r.endZ);
  const isMud = trail.mudSegments.some((m) => z >= m.startZ && z <= m.endZ);

  let finalElev = isWater && !bridge ? -0.95 : elevation;
  if (bridge) {
    // Smooth 4.5m approach & exit ramp transition onto the bridge deck
    const rampDist = 4.5;
    const distStart = z - bridge.startZ;
    const distEnd = bridge.endZ - z;
    const edgeFrac = Math.min(1, Math.min(distStart, distEnd) / rampDist);
    const rampSmooth = edgeFrac * edgeFrac * (3 - 2 * edgeFrac);
    finalElev = elevation + (bridge.deckY - elevation) * rampSmooth;
  }

  // Blend the winding trail smoothly into / out of every bridge so the road has no sideways jump.
  const BLEND = 30;
  const bridgeWeight = (zz: number): { w: number; b: (typeof trail.bridgeSegments)[number] | null } => {
    let best = 0;
    let bb: (typeof trail.bridgeSegments)[number] | null = null;
    for (const br of trail.bridgeSegments) {
      const d = zz < br.startZ ? br.startZ - zz : zz > br.endZ ? zz - br.endZ : 0;
      if (d >= BLEND) continue;
      const t = 1 - d / BLEND;
      const w = t * t * (3 - 2 * t);
      if (w > best) {
        best = w;
        bb = br;
      }
    }
    return { w: best, b: bb };
  };
  const blendedCenter = (zz: number, pathX: number): number => {
    const { w, b } = bridgeWeight(zz);
    return b ? pathX + (b.centerX - pathX) * w : pathX;
  };
  const pathAt = (zz: number): number => {
    const r = (zz - firstZ) / stepZ;
    const j0 = Math.max(0, Math.min(pts.length - 2, Math.floor(r)));
    const f = Math.max(0, Math.min(1, r - j0));
    const sm = f * f * (3 - 2 * f);
    return pts[j0].x + (pts[j0 + 1].x - pts[j0].x) * sm;
  };
  const finalCenter = blendedCenter(z, centerX);
  const eps = 1.5;
  const slopeX = (blendedCenter(z + eps, pathAt(z + eps)) - blendedCenter(z - eps, pathAt(z - eps))) / (2 * eps);
  const bw = bridgeWeight(z);
  const finalHalf = bw.b ? interpHalfWidth + (bw.b.halfWidth - interpHalfWidth) * bw.w : interpHalfWidth;

  return {
    z,
    centerX: finalCenter,
    halfWidth: bridge ? bridge.halfWidth : finalHalf,
    elevation: finalElev,
    tangentAngle: Math.atan2(slopeX, 1),
    curvature,
    isBridge: Boolean(bridge),
    isWater,
    isMud,
  };
}

export function getExpeditionGoalMeta(
  biomeId: BiomeId,
  seed: number,
  isFirstRun = false,
): ExpeditionGoalSpec {
  if (isFirstRun) {
    return {
      id: 'goal-first-run',
      title: 'Photograph 2 animals & finish the starter jungle trail',
      titleUr: '2 جانوروں کی تصویر کھینچیں اور پہلا جنگل ٹریک مکمل کریں',
      targetPhotoCount: 2,
      requireReachEnd: true,
    };
  }
  const roll = Math.abs(seed) % 3;
  if (roll === 0) {
    const targetByBiome: Record<BiomeId, { sp: NpcSpeciesId; en: string; ur: string }> = {
      northern_mountains: {
        sp: 'snow_leopard_npc',
        en: 'Photograph a Snow Leopard before the pass closes',
        ur: 'درّہ بند ہونے سے پہلے برفانی چیتے کی تصویر کھینچیں',
      },
      deosai_plateau: {
        sp: 'brown_bear_npc',
        en: 'Photograph a Deosai Brown Bear & reach Base Camp',
        ur: 'دیوسائی بھورے ریچھ کی تصویر کھینچیں اور بیس کیمپ پہنچیں',
      },
      ziarat_juniper: {
        sp: 'markhor_npc',
        en: 'Photograph a Suleiman Markhor along the juniper ridge',
        ur: 'زیارت کے جنگل میں سلیمان مارخور کی تصویر کھینچیں',
      },
      indus_river: {
        sp: 'indus_dolphin_npc',
        en: 'Photograph an Indus River Dolphin & reach the barrage',
        ur: 'انڈس ڈولفن کی تصویر کھینچ کر منزل تک پہنچیں',
      },
      thar_desert: {
        sp: 'gazelle',
        en: 'Photograph a Chinkara Gazelle & cross the Thar dunes',
        ur: 'چنکارا ہرن کی تصویر کھینچیں اور تھر کا ٹریک مکمل کریں',
      },
    };
    const pick = targetByBiome[biomeId];
    return {
      id: `goal-species-${biomeId}`,
      title: pick.en,
      titleUr: pick.ur,
      targetSpecies: pick.sp,
      targetPhotoCount: 2,
      requireReachEnd: true,
    };
  }
  if (roll === 1) {
    return {
      id: 'goal-3-species',
      title: 'Reach the end with 3 species photographed',
      titleUr: 'کم از کم 3 جنگلی جانوروں کی تصاویر کے ساتھ منزل تک پہنچیں',
      targetPhotoCount: 3,
      requireReachEnd: true,
    };
  }
  return {
    id: 'goal-golden-detour',
    title: 'Capture a rare Golden Variant or 4 species & finish route',
    titleUr: 'نایاب سنہری جانور یا 4 تصاویر کے ساتھ مہم مکمل کریں',
    targetPhotoCount: 4,
    requireGolden: true,
    requireReachEnd: true,
  };
}
