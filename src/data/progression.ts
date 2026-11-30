import { AnimalId, BiomeId, GrowthStage, SkinSpec, UpgradeId, VehicleId } from '../types/game';
import { ANIMALS } from './animals';
import { getCurrentWeekKey } from './dailyExpedition';
import { UPGRADE_CATALOG, VEHICLES, getUpgradeCost } from './vehicles';

const PROG_KEY = 'wild_pakistan_progression_v1';

export const BIOME_PROGRESSION_ORDER: BiomeId[] = [
  'ziarat_juniper',
  'northern_mountains',
  'deosai_plateau',
  'indus_river',
  'thar_desert',
];

export interface BiomeBestRecord {
  bestScore: number;
  bestDistanceMeters: number;
  bestStars?: number;
}

export interface ProgressionState {
  xp: number;
  coins: number;
  runsCompleted: number;
  unlockedBiomes: BiomeId[];
  equippedSkins: Partial<Record<AnimalId, string>>;
  selectedVehicle: VehicleId;
  unlockedVehicles: VehicleId[];
  upgradeLevels: Record<UpgradeId, number>;
  goldenSpeciesFound: string[];
  bestByBiome: Partial<Record<BiomeId, BiomeBestRecord>>;
  tutorialCompleted: boolean;
  dailyCompletedDates: string[];
  weeklyCounters: Record<
    string,
    {
      orbs: number;
      arrests: number;
      photos: number;
      runs: number;
      claimed?: boolean;
    }
  >;
}

const DEFAULT_UPGRADES: Record<UpgradeId, number> = {
  armor: 0,
  fuel_tank: 0,
  camera_lens: 0,
  repair_kit: 0,
};

const DEFAULT_PROG: ProgressionState = {
  xp: 0,
  coins: 100,
  runsCompleted: 0,
  unlockedBiomes: ['ziarat_juniper'],
  equippedSkins: {},
  selectedVehicle: 'jeep',
  unlockedVehicles: ['jeep'],
  upgradeLevels: { ...DEFAULT_UPGRADES },
  goldenSpeciesFound: [],
  bestByBiome: {},
  tutorialCompleted: false,
  dailyCompletedDates: [],
  weeklyCounters: {},
};

export function loadProgression(): ProgressionState {
  try {
    const raw = localStorage.getItem(PROG_KEY);
    if (!raw) return { ...DEFAULT_PROG, upgradeLevels: { ...DEFAULT_UPGRADES } };
    const parsed = JSON.parse(raw) as Partial<ProgressionState>;
    const validVehicles = new Set<VehicleId>([
      'jeep',
      'bike',
      'rally_car',
      'boat',
      'atv',
      'expedition_truck',
    ]);
    const unlockedVehicles: VehicleId[] = Array.isArray(parsed.unlockedVehicles)
      ? Array.from(
          new Set<VehicleId>([
            'jeep',
            ...parsed.unlockedVehicles.filter((v): v is VehicleId =>
              validVehicles.has(v as VehicleId),
            ),
          ]),
        )
      : ['jeep'];
    const selectedVehicle: VehicleId =
      parsed.selectedVehicle && unlockedVehicles.includes(parsed.selectedVehicle)
        ? parsed.selectedVehicle
        : 'jeep';
    const validBiomes = new Set<BiomeId>(BIOME_PROGRESSION_ORDER);
    const unlockedBiomes: BiomeId[] = Array.isArray(parsed.unlockedBiomes)
      ? Array.from(
          new Set<BiomeId>([
            'ziarat_juniper',
            ...parsed.unlockedBiomes.filter((b): b is BiomeId => validBiomes.has(b as BiomeId)),
          ]),
        )
      : ['ziarat_juniper'];

    return {
      xp: Math.max(0, Number(parsed.xp) || 0),
      coins: parsed.coins != null ? Math.max(0, Number(parsed.coins) || 0) : DEFAULT_PROG.coins,
      runsCompleted: Math.max(0, Number(parsed.runsCompleted) || 0),
      unlockedBiomes,
      equippedSkins: parsed.equippedSkins ?? {},
      selectedVehicle,
      unlockedVehicles,
      upgradeLevels: {
        armor: Math.max(0, Math.min(4, Number(parsed.upgradeLevels?.armor) || 0)),
        fuel_tank: Math.max(0, Math.min(4, Number(parsed.upgradeLevels?.fuel_tank) || 0)),
        camera_lens: Math.max(0, Math.min(4, Number(parsed.upgradeLevels?.camera_lens) || 0)),
        repair_kit: Math.max(0, Math.min(4, Number(parsed.upgradeLevels?.repair_kit) || 0)),
      },
      goldenSpeciesFound: Array.isArray(parsed.goldenSpeciesFound)
        ? Array.from(new Set(parsed.goldenSpeciesFound))
        : [],
      bestByBiome: parsed.bestByBiome ?? {},
      tutorialCompleted: Boolean(parsed.tutorialCompleted),
      dailyCompletedDates: Array.isArray(parsed.dailyCompletedDates) ? parsed.dailyCompletedDates : [],
      weeklyCounters: parsed.weeklyCounters ?? {},
    };
  } catch {
    return { ...DEFAULT_PROG, upgradeLevels: { ...DEFAULT_UPGRADES } };
  }
}

export function saveProgression(state: ProgressionState): void {
  try {
    localStorage.setItem(PROG_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getLevelFromXp(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progress: number;
} {
  const level = Math.floor(xp / 180) + 1;
  const currentLevelXp = (level - 1) * 180;
  const nextLevelXp = level * 180;
  const progress = Math.min(1, Math.max(0, (xp - currentLevelXp) / 180));
  return { level, currentLevelXp, nextLevelXp, progress };
}

export function isAnimalUnlocked(
  animalId: AnimalId,
  xp: number,
  dailyAnimalId?: AnimalId,
): boolean {
  if (dailyAnimalId && animalId === dailyAnimalId) return true;
  return xp >= ANIMALS[animalId].unlockXp;
}

export function isSkinUnlocked(skin: SkinSpec, xp: number): boolean {
  return xp >= skin.xpRequired;
}

export function getEquippedSkin(animalId: AnimalId, state: ProgressionState): SkinSpec {
  const skins = ANIMALS[animalId].skins;
  const pickedId = state.equippedSkins[animalId];
  const found = skins.find((s) => s.id === pickedId && isSkinUnlocked(s, state.xp));
  return found ?? skins[0];
}

export function equipSkin(animalId: AnimalId, skinId: string): ProgressionState {
  const st = loadProgression();
  const skin = ANIMALS[animalId].skins.find((s) => s.id === skinId);
  if (skin && isSkinUnlocked(skin, st.xp)) {
    st.equippedSkins[animalId] = skinId;
    saveProgression(st);
  }
  return st;
}

export function isVehicleAvailable(
  vehicleId: VehicleId,
  state: ProgressionState,
  biomeId?: BiomeId,
): boolean {
  if (vehicleId === 'jeep') return true;
  // River boat is also available as a rental craft on Indus River routes
  if (vehicleId === 'boat' && biomeId === 'indus_river') return true;
  return state.unlockedVehicles.includes(vehicleId);
}

export function selectVehicle(vehicleId: VehicleId, biomeId?: BiomeId): ProgressionState {
  const st = loadProgression();
  if (isVehicleAvailable(vehicleId, st, biomeId)) {
    st.selectedVehicle = vehicleId;
    saveProgression(st);
  }
  return st;
}

export function unlockVehicleWithCoins(vehicleId: VehicleId): {
  ok: boolean;
  state: ProgressionState;
  reason?: string;
} {
  const st = loadProgression();
  if (st.unlockedVehicles.includes(vehicleId)) {
    st.selectedVehicle = vehicleId;
    saveProgression(st);
    return { ok: true, state: st };
  }
  const spec = VEHICLES[vehicleId];
  if (st.coins < spec.unlockCoins) {
    return {
      ok: false,
      state: st,
      reason: `Need ${spec.unlockCoins} coins to unlock ${spec.name}. Earn coins on runs!`,
    };
  }
  st.coins -= spec.unlockCoins;
  st.unlockedVehicles = Array.from(new Set([...st.unlockedVehicles, vehicleId]));
  st.selectedVehicle = vehicleId;
  saveProgression(st);
  return { ok: true, state: st };
}

export function purchaseUpgrade(upgradeId: UpgradeId): {
  ok: boolean;
  state: ProgressionState;
  reason?: string;
} {
  const st = loadProgression();
  const curLv = st.upgradeLevels[upgradeId] ?? 0;
  const spec = UPGRADE_CATALOG[upgradeId];
  if (curLv >= spec.maxLevel) {
    return { ok: false, state: st, reason: `${spec.name} is already maxed.` };
  }
  const cost = getUpgradeCost(upgradeId, curLv);
  if (st.coins < cost) {
    return { ok: false, state: st, reason: `Need ${cost} coins for Level ${curLv + 1}.` };
  }
  st.coins -= cost;
  st.upgradeLevels[upgradeId] = curLv + 1;
  saveProgression(st);
  return { ok: true, state: st };
}

export function isBiomeUnlockedInExpedition(
  biomeId: BiomeId,
  state: ProgressionState,
  dailyBiomeId?: BiomeId,
): boolean {
  if (dailyBiomeId && biomeId === dailyBiomeId) return true;
  return state.unlockedBiomes.includes(biomeId);
}

export function getNextUnlockTarget(state: ProgressionState): {
  vehicleId: VehicleId;
  name: string;
  unlockCoins: number;
  coinsRemaining: number;
} | null {
  const order: VehicleId[] = ['bike', 'rally_car', 'boat', 'atv', 'expedition_truck'];
  for (const id of order) {
    if (!state.unlockedVehicles.includes(id)) {
      const spec = VEHICLES[id];
      return {
        vehicleId: id,
        name: spec.name,
        unlockCoins: spec.unlockCoins,
        coinsRemaining: Math.max(0, spec.unlockCoins - state.coins),
      };
    }
  }
  return null;
}

export function awardExpeditionRewards(params: {
  xpDelta: number;
  coinsDelta: number;
  biomeId?: BiomeId;
  score?: number;
  distanceMeters?: number;
  starsEarned?: number;
  victory?: boolean;
  goldenSpecies?: string[];
}): ProgressionState & { newlyUnlockedBiome?: BiomeId } {
  const st = loadProgression();
  st.xp = Math.max(0, st.xp + Math.round(params.xpDelta));
  st.coins = Math.max(0, st.coins + Math.round(params.coinsDelta));
  if (params.goldenSpecies && params.goldenSpecies.length > 0) {
    st.goldenSpeciesFound = Array.from(
      new Set([...st.goldenSpeciesFound, ...params.goldenSpecies]),
    );
  }
  let newlyUnlockedBiome: BiomeId | undefined;
  if (params.biomeId) {
    const prev = st.bestByBiome[params.biomeId] ?? {
      bestScore: 0,
      bestDistanceMeters: 0,
      bestStars: 0,
    };
    st.bestByBiome[params.biomeId] = {
      bestScore: Math.max(prev.bestScore, Math.round(params.score ?? 0)),
      bestDistanceMeters: Math.max(prev.bestDistanceMeters, Math.round(params.distanceMeters ?? 0)),
      bestStars: Math.max(prev.bestStars ?? 0, Math.round(params.starsEarned ?? 0)),
    };
    if (params.victory) {
      st.runsCompleted = (st.runsCompleted || 0) + 1;
      const curIdx = BIOME_PROGRESSION_ORDER.indexOf(params.biomeId);
      const nextBiome =
        curIdx >= 0
          ? BIOME_PROGRESSION_ORDER[(curIdx + 1) % BIOME_PROGRESSION_ORDER.length]
          : BIOME_PROGRESSION_ORDER.find((b) => !st.unlockedBiomes.includes(b));
      if (nextBiome && !st.unlockedBiomes.includes(nextBiome)) {
        st.unlockedBiomes = Array.from(new Set([...st.unlockedBiomes, nextBiome]));
        newlyUnlockedBiome = nextBiome;
      }
    }
  }
  saveProgression(st);
  return { ...st, newlyUnlockedBiome };
}

export function addProgressionXp(amount: number): ProgressionState {
  const st = loadProgression();
  st.xp = Math.max(0, st.xp + Math.round(amount));
  saveProgression(st);
  return st;
}

export function markTutorialCompleted(): ProgressionState {
  const st = loadProgression();
  if (!st.tutorialCompleted) {
    st.tutorialCompleted = true;
    st.xp += 100;
    st.coins += 25;
    saveProgression(st);
  }
  return st;
}

export function recordDailyCompletion(dateKey: string): ProgressionState {
  const st = loadProgression();
  if (!st.dailyCompletedDates.includes(dateKey)) {
    st.dailyCompletedDates = [dateKey, ...st.dailyCompletedDates].slice(0, 30);
    st.xp += 150;
    st.coins += 50;
    saveProgression(st);
  }
  return st;
}

export function updateWeeklyProgress(
  delta: {
    orbs?: number;
    arrests?: number;
    photos?: number;
    runs?: number;
  },
  weeklyTarget?: { metric: 'orbs' | 'arrests' | 'photos' | 'runs'; targetCount: number; rewardXp: number },
): ProgressionState {
  const st = loadProgression();
  const wk = getCurrentWeekKey();
  const cur = st.weeklyCounters[wk] ?? { orbs: 0, arrests: 0, photos: 0, runs: 0 };
  const updated = {
    orbs: cur.orbs + (delta.orbs ?? 0),
    arrests: cur.arrests + (delta.arrests ?? 0),
    photos: cur.photos + (delta.photos ?? 0),
    runs: cur.runs + (delta.runs ?? 0),
    claimed: cur.claimed,
  };
  if (weeklyTarget && !updated.claimed && updated[weeklyTarget.metric] >= weeklyTarget.targetCount) {
    updated.claimed = true;
    st.xp += weeklyTarget.rewardXp;
  }
  st.weeklyCounters[wk] = updated;
  saveProgression(st);
  return st;
}

export function getGrowthStageFromRunXp(runXp: number): {
  stage: GrowthStage;
  progress: number;
  scaleFactor: number;
  powerFactor: number;
} {
  if (runXp < 75) {
    return {
      stage: 'cub',
      progress: Math.min(1, runXp / 75),
      scaleFactor: 0.68,
      powerFactor: 0.85,
    };
  }
  if (runXp < 175) {
    return {
      stage: 'juvenile',
      progress: Math.min(1, (runXp - 75) / 100),
      scaleFactor: 0.88,
      powerFactor: 1.05,
    };
  }
  return {
    stage: 'adult',
    progress: 1,
    scaleFactor: 1.1,
    powerFactor: 1.3,
  };
}
