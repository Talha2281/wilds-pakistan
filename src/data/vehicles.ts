import { UpgradeId, VehicleId } from '../types/game';

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  nameUr: string;
  tagline: string;
  taglineUr: string;
  unlockCoins: number;
  unlockXp: number;
  maxSpeed: number; // world units/sec (1 u/s ~ 3.2 km/h)
  reverseSpeed: number;
  accel: number;
  brakeDecel: number;
  turnRate: number; // rad/sec
  baseHealth: number;
  baseFuel: number;
  fuelDrainPerSec: number;
  fuelDrainPerMeter: number;
  waterFactor: number; // speed multiplier in river crossings
  mudFactor: number; // speed multiplier in mud patches
  collisionWidth: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

export const VEHICLES: Record<VehicleId, VehicleSpec> = {
  jeep: {
    id: 'jeep',
    name: 'Karakoram 4×4 Jeep',
    nameUr: 'قراقرم 4×4 جیپ',
    tagline: 'Open-top starter 4×4 with roll cage, spare tire & steady framing.',
    taglineUr: 'اوپن ٹاپ 4×4 جیپ، پہاڑی اور صحرائی راستوں کے لیے بہترین۔',
    unlockCoins: 0,
    unlockXp: 0,
    maxSpeed: 24.5,
    reverseSpeed: 9.5,
    accel: 20.0,
    brakeDecel: 35.0,
    turnRate: 2.0,
    baseHealth: 115,
    baseFuel: 115,
    fuelDrainPerSec: 0.4,
    fuelDrainPerMeter: 0.024,
    waterFactor: 0.65,
    mudFactor: 0.68,
    collisionWidth: 1.35,
    primaryColor: '#3f5f40',
    secondaryColor: '#d4a656',
    accentColor: '#1f2937',
  },
  bike: {
    id: 'bike',
    name: 'Markhor Scrambler Bike',
    nameUr: 'مارخور اسکرامبلر بائیک',
    tagline: 'Agile dirt bike built for tight gaps, ramps & blazing turns.',
    taglineUr: 'تیز رفتار ڈرٹ بائیک، جمپ ریمپس اور تنگ راستوں کے لیے شاندار۔',
    unlockCoins: 120,
    unlockXp: 0,
    maxSpeed: 29.5,
    reverseSpeed: 7.5,
    accel: 26.5,
    brakeDecel: 40.0,
    turnRate: 2.65,
    baseHealth: 90,
    baseFuel: 100,
    fuelDrainPerSec: 0.32,
    fuelDrainPerMeter: 0.02,
    waterFactor: 0.56,
    mudFactor: 0.6,
    collisionWidth: 0.84,
    primaryColor: '#ea580c',
    secondaryColor: '#1e293b',
    accentColor: '#facc15',
  },
  rally_car: {
    id: 'rally_car',
    name: 'Thar Desert Rally Car',
    nameUr: 'تھر ریلی کار',
    tagline: 'High-speed adventure rally coupe with turbo boost & sharp grip.',
    taglineUr: 'تیز رفتار ریلی کار، ٹربو بوسٹ اور بہترین گرپ کے ساتھ۔',
    unlockCoins: 220,
    unlockXp: 0,
    maxSpeed: 32.0,
    reverseSpeed: 11.0,
    accel: 28.0,
    brakeDecel: 42.0,
    turnRate: 2.35,
    baseHealth: 110,
    baseFuel: 110,
    fuelDrainPerSec: 0.42,
    fuelDrainPerMeter: 0.025,
    waterFactor: 0.58,
    mudFactor: 0.72,
    collisionWidth: 1.32,
    primaryColor: '#dc2626',
    secondaryColor: '#f8fafc',
    accentColor: '#f59e0b',
  },
  boat: {
    id: 'boat',
    name: 'Indus Jet Boat',
    nameUr: 'انڈس جیٹ بوٹ',
    tagline: 'Hydro-skid craft: flies over river crossings & floods (free on Indus).',
    taglineUr: 'دریائی گزرگاہوں اور سیلابی راستوں پر تیز رفتار جیٹ بوٹ۔',
    unlockCoins: 260,
    unlockXp: 0,
    maxSpeed: 25.5,
    reverseSpeed: 8.5,
    accel: 22.0,
    brakeDecel: 32.0,
    turnRate: 2.2,
    baseHealth: 110,
    baseFuel: 120,
    fuelDrainPerSec: 0.42,
    fuelDrainPerMeter: 0.023,
    waterFactor: 1.28,
    mudFactor: 0.82,
    collisionWidth: 1.3,
    primaryColor: '#0284c7',
    secondaryColor: '#f8fafc',
    accentColor: '#f59e0b',
  },
  atv: {
    id: 'atv',
    name: 'Deosai Quad ATV',
    nameUr: 'دیوسائی کواڈ اے ٹی وی',
    tagline: '4-wheel straddle quad that shreds mud patches & rocky climbs.',
    taglineUr: 'کیچڑ اور پتھریلے راستوں پر بے مثال گرفت والا کواڈ بائیک۔',
    unlockCoins: 340,
    unlockXp: 0,
    maxSpeed: 27.5,
    reverseSpeed: 9.0,
    accel: 25.5,
    brakeDecel: 39.0,
    turnRate: 2.45,
    baseHealth: 125,
    baseFuel: 120,
    fuelDrainPerSec: 0.36,
    fuelDrainPerMeter: 0.021,
    waterFactor: 0.78,
    mudFactor: 0.94,
    collisionWidth: 1.12,
    primaryColor: '#16a34a',
    secondaryColor: '#0f172a',
    accentColor: '#eab308',
  },
  expedition_truck: {
    id: 'expedition_truck',
    name: 'Himalayan 6×6 Rig',
    nameUr: 'ہمالین 6×6 ایکسپیڈیشن ٹرک',
    tagline: 'Heavy 6-wheel expedition beast with massive hull & huge fuel tank.',
    taglineUr: 'مضبوط 6 پہیوں والا ٹرک، زیادہ ہیلتھ اور بڑا فیول ٹینک۔',
    unlockCoins: 480,
    unlockXp: 0,
    maxSpeed: 25.0,
    reverseSpeed: 9.0,
    accel: 19.5,
    brakeDecel: 34.0,
    turnRate: 1.85,
    baseHealth: 170,
    baseFuel: 155,
    fuelDrainPerSec: 0.44,
    fuelDrainPerMeter: 0.024,
    waterFactor: 0.85,
    mudFactor: 0.88,
    collisionWidth: 1.55,
    primaryColor: '#0f766e',
    secondaryColor: '#f59e0b',
    accentColor: '#1e293b',
  },
};

export const VEHICLE_ORDER: VehicleId[] = [
  'jeep',
  'bike',
  'rally_car',
  'boat',
  'atv',
  'expedition_truck',
];

export interface UpgradeSpec {
  id: UpgradeId;
  name: string;
  nameUr: string;
  description: string;
  descriptionUr: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
}

export const UPGRADE_CATALOG: Record<UpgradeId, UpgradeSpec> = {
  armor: {
    id: 'armor',
    name: 'Reinforced Roll Cage',
    nameUr: 'مضبوط حفاظتی باڈی',
    description: '+20 max hull health & 10% less obstacle damage per level.',
    descriptionUr: 'ہر لیول پر +20 ہیلتھ اور رکاوٹوں سے 10% کم نقصان۔',
    maxLevel: 4,
    baseCost: 80,
    costStep: 70,
  },
  fuel_tank: {
    id: 'fuel_tank',
    name: 'Auxiliary Fuel Tank',
    nameUr: 'اضافی فیول ٹینک',
    description: '+22 max fuel capacity & 8% better mileage per level.',
    descriptionUr: 'ہر لیول پر +22 فیول اور 8% کم خرچ۔',
    maxLevel: 4,
    baseCost: 75,
    costStep: 65,
  },
  camera_lens: {
    id: 'camera_lens',
    name: 'Telephoto Stabilizer',
    nameUr: 'تیز کیمرہ لینس',
    description: '18% faster auto-focus lock & wider golden scoring bonus.',
    descriptionUr: 'جانوروں پر 18% تیز فوکس اور بہتر فوٹو سکور۔',
    maxLevel: 4,
    baseCost: 90,
    costStep: 75,
  },
  repair_kit: {
    id: 'repair_kit',
    name: 'Field Mechanic Kit',
    nameUr: 'فوری مرمت کٹ',
    description: '+25% health & fuel restored per trail pickup (+auto regen).',
    descriptionUr: 'ہر ریپئر کٹ اور فیول کین سے +25% زیادہ بحالی۔',
    maxLevel: 4,
    baseCost: 85,
    costStep: 70,
  },
};

export const UPGRADE_ORDER: UpgradeId[] = ['armor', 'fuel_tank', 'camera_lens', 'repair_kit'];

export function getUpgradeCost(id: UpgradeId, currentLevel: number): number {
  const spec = UPGRADE_CATALOG[id];
  if (currentLevel >= spec.maxLevel) return 0;
  return spec.baseCost + currentLevel * spec.costStep;
}

export function computeEffectiveVehicleStats(
  vehicleId: VehicleId,
  upgrades: Partial<Record<UpgradeId, number>> = {},
) {
  const spec = VEHICLES[vehicleId] ?? VEHICLES.jeep;
  const armorLv = Math.max(0, upgrades.armor ?? 0);
  const tankLv = Math.max(0, upgrades.fuel_tank ?? 0);
  const lensLv = Math.max(0, upgrades.camera_lens ?? 0);
  const repairLv = Math.max(0, upgrades.repair_kit ?? 0);

  return {
    ...spec,
    maxHealth: spec.baseHealth + armorLv * 20,
    damageMitigation: Math.max(0.55, 1 - armorLv * 0.1),
    maxFuel: spec.baseFuel + tankLv * 22,
    fuelEfficiency: Math.max(0.65, 1 - tankLv * 0.08),
    captureTimeSec: Math.max(0.45, 0.95 * Math.pow(0.84, lensLv)),
    photoScoreBoost: 1 + lensLv * 0.08,
    pickupBonusFactor: 1 + repairLv * 0.25,
    passiveRepairPerSec: repairLv * 0.28,
  };
}
