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
): ExpeditionTrailData {
  const rng = createRng(seed ^ (round * 0x517cc1b7));
  const route = BIOME_FIXED_ROUTES[biomeId];
  const trailLength = route.trailLength;
  const stepZ = 40;
  const controlPoints: Array<{ z: number; x: number; elev: number }> = [];

  const { phaseA, phaseB, ampA, ampB, freqA, freqB } = route;

  for (let z = -80; z <= trailLength + 120; z += stepZ) {
    // Keep start straight near z = 0..45 so spawn & initial acceleration feel crisp
    const fadeIn = Math.min(1, Math.max(0, (z - 20) / 80));
    const rawX =
      (Math.sin(z * freqA + phaseA) * ampA + Math.cos(z * freqB + phaseB) * ampB) * fadeIn;

    let elev = 1.6;
    if (biomeId === 'northern_mountains') {
      elev = 1.8 + Math.sin(z * 0.004 + phaseA) * 3.8 + (z / trailLength) * 5.2;
    } else if (biomeId === 'deosai_plateau') {
      elev = 2.0 + Math.sin(z * 0.0055 + phaseB) * 2.2;
    } else if (biomeId === 'ziarat_juniper') {
      elev = 2.2 + Math.sin(z * 0.007 + phaseA) * 3.1;
    } else if (biomeId === 'indus_river') {
      elev = 1.1 + Math.sin(z * 0.005 + phaseB) * 0.75;
    } else {
      elev = 1.7 + Math.sin(z * 0.009 + phaseA) * 2.1;
    }

    controlPoints.push({ z, x: rawX, elev });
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
  };

  const sampleRaw = (z: number) => sampleTrailAtZ(z, baseTrail);
  const pattern = route.hazardPattern;
  let hazardIdx = 0;
  let z = 124;

  // Natural intra-track pacing: easy wide spacing at start, denser thrilling hazards toward finish
  while (z < trailLength - 95) {
    const progress = z / trailLength;
    const rawKind = pattern[hazardIdx % pattern.length];
    // Keep opening 25% forgiving (swap punishing rockslides for gentle log hurdles early)
    const kind: TrailHazardKind =
      progress < 0.25 && rawKind === 'rockslide' ? 'fallen_log' : rawKind;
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
        halfWidth: 4.35,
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
        width: 8.7,
        length: 34,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else if (kind === 'narrow_bridge') {
      const startZ = z - 17;
      const endZ = z + 17;
      const bridgeDeckY = Math.max(1.15, s.elevation + 0.62);
      // Every bridge spans across a flowing river channel underneath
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
      const laneOffset = hazardIdx % 2 === 0 ? -1.4 : 1.4;
      const radius = 4.4;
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
        width: 9,
        length: 16,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else if (kind === 'fallen_log') {
      // Wide track-spanning log hurdle so player anticipates and jumps cleanly over it
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: s.elevation,
        z,
        width: 10.6,
        length: 1.65,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    } else {
      // rock / rockslide — wide jumpable track barrier centered on the fixed route
      const span = kind === 'rockslide' ? 8.8 : 7.2;
      hazards.push({
        id: `haz-${hazardIdx}`,
        kind,
        label: meta.label,
        labelUr: meta.labelUr,
        x: s.centerX,
        y: s.elevation,
        z,
        width: span,
        length: 2.2,
        heading: s.tangentAngle,
        damage: meta.damage,
      });
    }
    hazardIdx++;
    // Smooth progressive spacing: ~94m early (Easy) -> ~74m mid -> ~58m late (Intense)
    const stepSpacing = progress < 0.3 ? 94 : progress < 0.68 ? 74 : 58;
    z += stepSpacing;
  }

  // Fuel cans, repair kits & adventure gold coin piles placed inside the fixed track corridor
  const pickups: ExpeditionPickup[] = [];
  let pIdx = 0;
  for (let z = 140; z < trailLength - 110; z += 135) {
    const s = sampleRaw(z);
    const lane = (pIdx % 3 === 0 ? -1 : pIdx % 3 === 1 ? 1 : 0) * randRange(rng, 1.8, 3.2);
    const kind: 'fuel_can' | 'repair_kit' = pIdx % 5 === 2 || pIdx % 5 === 4 ? 'repair_kit' : 'fuel_can';
    pickups.push({
      id: `pickup-${pIdx}`,
      kind,
      x: s.centerX + lane,
      y: s.elevation + 0.65,
      z,
      collected: false,
      amount: kind === 'fuel_can' ? 32 : 28,
    });
    pIdx++;
  }

  // Coin pickups scattered along racing lines inside the fixed track
  let cIdx = 0;
  for (let z = 75; z < trailLength - 70; z += 92) {
    const s = sampleRaw(z);
    if (s.isWater) continue;
    const lane = (cIdx % 2 === 0 ? 1 : -1) * randRange(rng, 1.2, 3.6);
    pickups.push({
      id: `coin-${cIdx}`,
      kind: 'coin_pile',
      x: s.centerX + lane,
      y: s.elevation + 0.72,
      z,
      collected: false,
      amount: 12 + (cIdx % 3) * 4,
    });
    cIdx++;
  }

  // Fixed wooden jump ramps & turbo boost strips on dry track sections
  const ramps: ExpeditionRamp[] = [];
  const boostPads: ExpeditionBoostPad[] = [];
  let featIdx = 0;
  for (let z = 96; z < trailLength - 120; z += 168) {
    const s = sampleRaw(z);
    if (!s.isWater && !s.isBridge) {
      const lane = (featIdx % 2 === 0 ? -1 : 1) * 1.9;
      ramps.push({
        id: `ramp-${featIdx}`,
        x: s.centerX + lane,
        y: s.elevation,
        z,
        width: 4.4,
        length: 6.2,
        heading: s.tangentAngle,
        triggeredCooldown: 0,
      });
    }
    const bz = z + 74;
    const bs = sampleRaw(bz);
    if (bz < trailLength - 90 && !bs.isWater && !bs.isBridge) {
      boostPads.push({
        id: `boost-${featIdx}`,
        x: bs.centerX + (featIdx % 2 === 0 ? 1.7 : -1.7),
        y: bs.elevation + 0.08,
        z: bz,
        width: 3.8,
        length: 7.0,
        heading: bs.tangentAngle,
        triggeredCooldown: 0,
      });
    }
    featIdx++;
  }

  // Checkpoint arches at 25%, 50%, 75%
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

  // Poacher trucks patrolling 3 fixed segments
  const truckZs = [
    Math.round(trailLength * 0.28),
    Math.round(trailLength * 0.62),
    Math.round(trailLength * 0.84),
  ];
  const poacherTrucks: PoacherTruckState[] = truckZs.map((tz, idx) => {
    const s = sampleRaw(tz);
    const laneOffset = idx % 2 === 0 ? -2.2 : 2.2;
    return {
      id: `poacher-truck-${idx}`,
      x: s.centerX + laneOffset,
      y: s.elevation,
      z: tz,
      heading: idx % 2 === 0 ? Math.PI : 0,
      laneOffset,
      speed: 7.5 + (idx % 2) * 1.8,
      direction: idx % 2 === 0 ? -1 : 1,
      hitCooldown: 0,
    };
  });

  // 2 Storm sections + 1 Night section per run
  const stormBands = [
    { startZ: Math.round(trailLength * 0.22), endZ: Math.round(trailLength * 0.34) },
    { startZ: Math.round(trailLength * 0.72), endZ: Math.round(trailLength * 0.84) },
  ];
  const nightBands = [
    { startZ: Math.round(trailLength * 0.44), endZ: Math.round(trailLength * 0.61) },
  ];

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
      halfWidth: 6.4,
      elevation: 1.5,
      tangentAngle: 0,
      curvature: 0,
      isBridge: false,
      isWater: false,
      isMud: false,
    };
  }

  const firstZ = pts[0].z;
  const stepZ = pts.length > 1 ? pts[1].z - pts[0].z : 40;
  const rawIdx = (z - firstZ) / stepZ;
  const i0 = Math.max(0, Math.min(pts.length - 2, Math.floor(rawIdx)));
  const i1 = i0 + 1;
  const frac = Math.max(0, Math.min(1, rawIdx - i0));
  const smooth = frac * frac * (3 - 2 * frac);

  const p0 = pts[i0];
  const p1 = pts[i1];
  const centerX = p0.x + (p1.x - p0.x) * smooth;
  const elevation = p0.elev + (p1.elev - p0.elev) * smooth;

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

  return {
    z,
    centerX: bridge ? bridge.centerX : centerX,
    halfWidth: bridge ? bridge.halfWidth : 6.4,
    elevation: finalElev,
    tangentAngle,
    curvature,
    isBridge: Boolean(bridge),
    isWater,
    isMud,
  };
}

export function getExpeditionGoalMeta(
  biomeId: BiomeId,
  seed: number,
): ExpeditionGoalSpec {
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
