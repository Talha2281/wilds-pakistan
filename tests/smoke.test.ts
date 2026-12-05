import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VEHICLE_ENGINE_PROFILES, soundEngine } from '../src/audio/soundEngine';
import { getConservationEnding } from '../src/data/conservation';
import { getDailyExpedition } from '../src/data/dailyExpedition';
import {
  FEEDBACK_COOLDOWN_MS,
  buildFeedbackEntry,
  recordFeedbackSubmitted,
  shouldPromptForFeedback,
} from '../src/data/feedback';
import {
  awardExpeditionRewards,
  getNextUnlockTarget,
  isBiomeUnlockedInExpedition,
  loadProgression,
} from '../src/data/progression';
import { buildRecordSummary } from '../src/data/records';
import { VEHICLE_ORDER, VEHICLES } from '../src/data/vehicles';
import {
  computeProgressiveDifficulty,
  generateExpeditionTrail,
  getExpeditionGoalMeta,
  sampleTrailAtZ,
} from '../src/sim/expeditionTrail';
import {
  PLAYABLE_RADIUS,
  WATER_LEVEL,
  createTerrainConfig,
  getRiverCenterX,
  getTerrainHeight,
  getWorldBridgeDeckHeightAt,
  getWorldRiverBridges,
} from '../src/sim/terrainMath';
import { GameSimulation, SimInput } from '../src/sim/worldSim';

const IDLE_INPUT: SimInput = {
  moveX: 0,
  moveZ: 0,
  cameraYaw: 0,
  sprint: false,
  actionPressed: false,
  callPressed: false,
};

function runSmokeTests() {
  // 1. Expanded Biome scale & unique non-repeating spawns on restart
  assert.ok(PLAYABLE_RADIUS >= 350, 'All 5 biomes must be vastly expanded (>=350m playable radius)');

  const simA = new GameSimulation({
    mode: 'wild_life',
    animalId: 'snow_leopard',
    biomeId: 'northern_mountains',
    seed: 1001,
    startPlaying: true,
  });
  const simB = new GameSimulation({
    mode: 'wild_life',
    animalId: 'snow_leopard',
    biomeId: 'northern_mountains',
    seed: 2002,
    previousSpawns: [{ x: simA.playerX, z: simA.playerZ }],
    startPlaying: true,
  });

  const spawnDist = Math.hypot(simA.playerX - simB.playerX, simA.playerZ - simB.playerZ);
  assert.ok(spawnDist > 20, 'Different restarts must place player at distinct unique coordinates');

  const orbA = simA.layout.items.find((i) => i.kind === 'orb')!;
  const orbB = simB.layout.items.find((i) => i.kind === 'orb')!;
  assert.notEqual(
    `${orbA.x.toFixed(2)},${orbA.z.toFixed(2)}`,
    `${orbB.x.toFixed(2)},${orbB.z.toFixed(2)}`,
    'Different seeds should randomize orb positions',
  );

  // 2. Snow Leopard Prey Pounce & auto-hunt catch + Growth progression
  const prey = simA.layout.npcs.find((n) => n.kind === 'prey' && n.species !== 'river_fish')!;
  simA.food = 50;
  simA.playerX = prey.x - 6.5;
  simA.playerZ = prey.z;
  simA.step(0.016, IDLE_INPUT);
  assert.equal(simA.isAirborne, true, 'Snow Leopard spotting prey within 8.5m should launch airborne Prey Pounce');
  assert.ok(simA.lungeTimer > 0, 'Prey Pounce should engage lungeTimer');

  simA.playerX = prey.x - 1.5;
  simA.playerZ = prey.z;
  simA.step(0.016, IDLE_INPUT);
  assert.equal(simA.preyCaught, 1, 'Predator approaching prey should auto-hunt and catch it');
  assert.ok(simA.food > 50, 'Catching prey should restore food');
  assert.ok(simA.xpEarned > 0, 'Hunting should earn run XP toward Cub -> Juvenile -> Adult growth');

  // 3. Markhor Hill Leap & Horn Charge vs attacking Snow Leopard & Shikari
  const simMarkhor = new GameSimulation({
    mode: 'wild_life',
    animalId: 'markhor',
    biomeId: 'ziarat_juniper',
    season: 'winter',
    seed: 3003,
    startPlaying: true,
  });
  assert.ok(
    simMarkhor.getMigrationLabel().includes('Winter Valley Descent'),
    'Winter season must display Winter Valley Descent migration',
  );

  const groundAtMarkhor = getTerrainHeight(simMarkhor.playerX, simMarkhor.playerZ, simMarkhor.layout.terrain);
  const leaped = simMarkhor.triggerPrimaryAbility();
  assert.equal(leaped, true, 'Markhor should trigger Hill Leap');
  assert.equal(simMarkhor.isAirborne, true, 'Hill Leap should make Markhor airborne');
  simMarkhor.step(0.05, IDLE_INPUT);
  assert.ok(simMarkhor.playerY > groundAtMarkhor + 0.1, 'Markhor Hill Leap must elevate above hill terrain');

  simMarkhor.isAirborne = false;
  simMarkhor.playerY = groundAtMarkhor;
  const predator = simMarkhor.layout.npcs.find((n) => n.kind === 'predator')!;
  assert.ok(predator, 'Wild Life biome should spawn stalking Snow Leopard predator');
  predator.x = simMarkhor.playerX + 3.2;
  predator.z = simMarkhor.playerZ;
  const charged = simMarkhor.triggerSecondaryAbility();
  assert.equal(charged, true, 'Markhor Horn Charge should activate');
  assert.equal(predator.aiState, 'flee', 'Markhor horning an attacking Snow Leopard should force leopard to recoil/flee');
  assert.ok(simMarkhor.adrenalineTimer > 0, 'Markhor horning an attacker should activate protective escape speed burst');

  // 4. Shikari rifle gunfire must genuinely hurt animal on hit!
  simMarkhor.secondaryActiveTimer = 0;
  simMarkhor.secondaryCooldown = 0;
  simMarkhor.adrenalineTimer = 0;
  simMarkhor.isAirborne = false;
  simMarkhor.playerY = getTerrainHeight(simMarkhor.playerX, simMarkhor.playerZ, simMarkhor.layout.terrain);
  const hpBeforeShot = simMarkhor.health;
  simMarkhor.shikariShots.push({
    id: 'test-shot-1',
    x: simMarkhor.playerX,
    y: simMarkhor.playerY + 0.75,
    z: simMarkhor.playerZ,
    vx: 30,
    vy: 0,
    vz: 0,
    life: 1.0,
  });
  simMarkhor.step(0.016, IDLE_INPUT);
  assert.ok(simMarkhor.health < hpBeforeShot, 'Shikari rifle gunfire impact must damage player health');
  assert.ok(simMarkhor.damageTaken > 0, 'Shikari impact must record damageTaken');
  assert.ok(simMarkhor.playerHurtTimer > 0, 'Shikari impact must trigger playerHurtTimer');

  // 5. Brown Bear Slam & Thunder Roar
  const simBear = new GameSimulation({
    mode: 'wild_life',
    animalId: 'brown_bear',
    biomeId: 'deosai_plateau',
    seed: 4004,
    startPlaying: true,
  });
  const bearThreat = simBear.layout.npcs.find((n) => n.kind === 'shikari')!;
  bearThreat.x = simBear.playerX + 5.0;
  bearThreat.z = simBear.playerZ;
  assert.equal(simBear.triggerPrimaryAbility(), true, 'Brown Bear Slam should trigger');
  assert.equal(bearThreat.aiState, 'stunned', 'Brown Bear Slam should stun nearby Shikari');

  // 6. Indus River Dolphin: Jaal entanglement, Breach Jump ABOVE Jaal, and Deep Dive UNDER Jaal
  const simDolphin = new GameSimulation({
    mode: 'wild_life',
    animalId: 'indus_dolphin',
    biomeId: 'indus_river',
    seed: 5005,
    startPlaying: true,
  });
  const jaals = simDolphin.layout.items.filter((i) => i.kind === 'jaal');
  assert.ok(jaals.length >= 2, 'Indus River should spawn multiple Jaal fishing net barriers');

  const jaal1 = jaals[0];
  simDolphin.playerX = jaal1.x;
  simDolphin.playerZ = jaal1.z;
  simDolphin.playerY = WATER_LEVEL - 0.12;
  simDolphin.isDiving = false;
  simDolphin.isAirborne = false;
  simDolphin.step(0.02, IDLE_INPUT);
  assert.ok(simDolphin.health < 100, 'Swimming directly into a Jaal without leaping or diving should cause entanglement damage');

  simDolphin.primaryCooldown = 0;
  simDolphin.jaalsCleared = 0;
  simDolphin.playerY = WATER_LEVEL - 0.1;
  assert.equal(simDolphin.triggerPrimaryAbility(), true, 'Dolphin Breach Jump should trigger');
  for (let i = 0; i < 6; i++) simDolphin.step(0.03, IDLE_INPUT);
  assert.ok(simDolphin.playerY >= WATER_LEVEL + 0.45, 'Breach Jump should lift Dolphin high above water surface');
  simDolphin.playerX = jaal1.x;
  simDolphin.playerZ = jaal1.z;
  simDolphin.step(0.016, IDLE_INPUT);
  assert.equal(jaal1.collected, true, 'Breach Jumping above Jaal should clear it cleanly');
  assert.equal(simDolphin.jaalsCleared, 1, 'jaalsCleared counter should increment');

  const jaal2 = jaals[1];
  simDolphin.secondaryCooldown = 0;
  simDolphin.isAirborne = false;
  simDolphin.playerY = WATER_LEVEL - 0.12;
  simDolphin.playerX = jaal2.x;
  simDolphin.playerZ = jaal2.z - 8;
  assert.equal(simDolphin.triggerSecondaryAbility(), true, 'Dolphin Deep Dive should toggle on');
  assert.equal(simDolphin.isDiving, true, 'isDiving should be true after Deep Dive toggle');
  for (let i = 0; i < 20; i++) simDolphin.step(0.04, IDLE_INPUT);
  assert.ok(simDolphin.playerY <= WATER_LEVEL - 0.85, 'Deep Dive should submerge Dolphin well underneath Jaal depth');
  assert.ok(simDolphin.oxygen < 100, 'Deep Dive underwater must consume oxygen');
  simDolphin.playerX = jaal2.x;
  simDolphin.playerZ = jaal2.z;
  simDolphin.step(0.016, IDLE_INPUT);
  assert.equal(jaal2.collected, true, 'Deep Diving underneath Jaal should clear it cleanly');
  assert.equal(simDolphin.jaalsCleared, 2, 'jaalsCleared should increment for Deep Dive clearance');

  // 7. Swimming, Darts, Arrests & Conservation score increase
  const simSwim = new GameSimulation({
    mode: 'ranger_patrol',
    animalId: 'ranger',
    biomeId: 'indus_river',
    seed: 777,
    startPlaying: true,
  });
  const initialCons = simSwim.conservationScore;
  const riverZ = 10;
  const riverX = getRiverCenterX(riverZ, simSwim.layout.terrain);
  assert.ok(
    getTerrainHeight(riverX, riverZ, simSwim.layout.terrain) < WATER_LEVEL,
    'River center must be below water level',
  );
  simSwim.playerX = riverX;
  simSwim.playerZ = riverZ;
  simSwim.step(0.03, { ...IDLE_INPUT, moveZ: 1 });
  assert.equal(simSwim.isSwimming, true, 'Ranger in river must transition to swimming');
  assert.equal(simSwim.playerGait, 'swim', 'Ranger gait in river must be swim');

  const poacher = simSwim.layout.npcs.find((n) => n.kind === 'poacher')!;
  poacher.x = simSwim.playerX;
  poacher.z = simSwim.playerZ + 12;
  simSwim.playerHeading = 0;
  assert.equal(simSwim.fireDart(), true, 'Ranger should fire tranquilizer dart');

  for (let i = 0; i < 30; i++) {
    simSwim.step(0.02, IDLE_INPUT);
  }
  assert.equal(poacher.aiState, 'sedated', 'Dart hitting poacher should sedate them');

  simSwim.playerX = poacher.x;
  simSwim.playerZ = poacher.z - 1.2;
  simSwim.step(0.02, IDLE_INPUT);
  assert.equal(poacher.aiState, 'arrested', 'Ranger near poacher should auto-arrest');
  assert.equal(simSwim.poachersArrested, 1, 'Arrest counter should increment');
  assert.ok(simSwim.conservationScore > initialCons, 'Arresting poacher must raise biome Conservation Score');

  const trapped = simSwim.layout.npcs.find((n) => n.kind === 'trapped_animal')!;
  simSwim.playerX = trapped.x;
  simSwim.playerZ = trapped.z;
  simSwim.step(0.02, IDLE_INPUT);
  assert.equal(simSwim.animalsRescued, 1, 'Ranger near cage should rescue trapped animal');

  const snare = simSwim.layout.items.find((i) => i.kind === 'snare')!;
  simSwim.playerX = snare.x;
  simSwim.playerZ = snare.z;
  simSwim.step(0.02, IDLE_INPUT);
  assert.equal(simSwim.snaresCleared, 1, 'Ranger near snare should clear it');

  // 8. Jungle Expedition steady auto-capture & vehicle start test
  const simPhoto = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'northern_mountains',
    vehicleId: 'jeep',
    seed: 555,
    startPlaying: true,
  });
  const targetAnimal = simPhoto.layout.npcs.find((n) => n.kind === 'predator' || n.kind === 'prey')!;
  targetAnimal.isBlockingPath = false;
  targetAnimal.x = simPhoto.playerX;
  targetAnimal.z = simPhoto.playerZ + 12;
  for (let i = 0; i < 40; i++) {
    simPhoto.step(0.04, { ...IDLE_INPUT, cameraYaw: 0 });
  }
  assert.equal(simPhoto.health, 100, 'Non-blocking wildlife must not damage vehicle hull when stationary');
  assert.ok(simPhoto.photosTaken >= 1, 'Holding wildlife steady in viewfinder should auto-capture photo');

  // 9. Daily Expedition Determinism + Conservation Endings + Growth Tiers
  const fixedDate = new Date('2026-11-16T10:00:00Z');
  const d1 = getDailyExpedition(fixedDate);
  const d2 = getDailyExpedition(fixedDate);
  assert.equal(d1.seed, d2.seed, 'Daily Expedition seed must be deterministic per UTC date');

  assert.equal(getConservationEnding(85).tier, 'thriving');
  assert.equal(getConservationEnding(65).tier, 'recovering');
  assert.equal(getConservationEnding(30).tier, 'fragile');

  // 10. 1-2 minute timed rounds, mission rotation, sector clustering, carried XP & species call events
  const simTimed = new GameSimulation({
    mode: 'wild_life',
    animalId: 'markhor',
    biomeId: 'ziarat_juniper',
    seed: 9091,
    round: 1,
    startPlaying: true,
  });
  assert.ok(
    simTimed.roundDurationSec >= 90 && simTimed.roundDurationSec <= 120,
    'Round duration must stay in 1-2 minute range (90-120s)',
  );
  const m1 = simTimed.getRoundMissionMeta(1);
  const m2 = simTimed.getRoundMissionMeta(2);
  assert.notEqual(m1.title, m2.title, 'Each round must present a fresh mission title');

  const round1Orbs = simTimed.layout.items.filter((i) => i.kind === 'orb');
  for (const orb of round1Orbs) {
    const d = Math.hypot(orb.x - simTimed.layout.playerStart.x, orb.z - simTimed.layout.playerStart.z);
    assert.ok(d <= 165, `Sector orbs must stay reachable within 165m for 1-2 min rounds (got ${d.toFixed(1)}m)`);
  }

  // Trigger proximity animal sound call & timed round completion
  const nearbyPrey = simTimed.layout.npcs.find((n) => n.kind === 'prey')!;
  nearbyPrey.x = simTimed.playerX + 8;
  nearbyPrey.z = simTimed.playerZ;
  simTimed.pendingEvents.length = 0;
  simTimed.ambientCallCooldown = 0;
  simTimed.elapsedSec = simTimed.roundDurationSec - 0.02;
  simTimed.step(0.05, IDLE_INPUT);
  const events = [...simTimed.pendingEvents];
  assert.equal(simTimed.phase, 'victory', 'Reaching roundDurationSec must cleanly conclude the round with victory');
  assert.ok(events.some((e) => e.type === 'victory'), 'Timed completion must emit victory event');
  assert.ok(
    events.some((e) => e.type === 'nearby_animal_call' && e.speciesId === nearbyPrey.species),
    'Nearby animal within range must emit nearby_animal_call with speciesId',
  );

  // Carried run XP across rounds should keep Adult progression
  const simAdultCarry = new GameSimulation({
    mode: 'wild_life',
    animalId: 'snow_leopard',
    biomeId: 'northern_mountains',
    round: 2,
    initialRunXp: 180,
    startPlaying: true,
  });
  assert.equal(simAdultCarry.growthStage, 'adult', 'Carrying >=175 run XP into Round 2 must keep Adult stage');

  // 11. Animal <-> Animal, Ranger Man <-> Animal & Ranger Man <-> Co-op Ranger non-overlapping collision + dynamic audio env
  // 11a. Wild Life: Predator <-> Prey non-overlap
  const simWildSep = new GameSimulation({
    mode: 'wild_life',
    animalId: 'markhor',
    biomeId: 'ziarat_juniper',
    seed: 6062,
    startPlaying: true,
  });
  const wlPrey = simWildSep.layout.npcs.find((n) => n.kind === 'prey')!;
  const wlPred = simWildSep.layout.npcs.find((n) => n.kind === 'predator')!;
  const safeTestX = simWildSep.playerX + (simWildSep.playerX > 0 ? -35 : 35);
  const safeTestZ = simWildSep.playerZ + (simWildSep.playerZ > 0 ? -35 : 35);
  wlPrey.x = safeTestX;
  wlPrey.z = safeTestZ;
  wlPred.x = safeTestX + 0.1;
  wlPred.z = safeTestZ;
  simWildSep.step(0.016, IDLE_INPUT);
  const wlSep = Math.hypot(wlPrey.x - wlPred.x, wlPrey.z - wlPred.z);
  assert.ok(
    wlSep >= wlPrey.radius + wlPred.radius + 0.3,
    `Overlapping wild animals must physically separate beyond combined radii (got ${wlSep.toFixed(2)}m)`,
  );

  // 11b. Ranger Patrol: Actor <-> Actor & Ranger Man <-> Animal & Ranger Man <-> Co-op Ranger non-overlap
  const simOverlap = new GameSimulation({
    mode: 'ranger_patrol',
    animalId: 'ranger',
    biomeId: 'ziarat_juniper',
    seed: 6061,
    startPlaying: true,
  });
  const npcA = simOverlap.layout.npcs.find((n) => n.kind === 'prey')!;
  const npcB = simOverlap.layout.npcs.find(
    (n) => n.id !== npcA.id && n.kind !== 'trapped_animal',
  )!;
  const rSafeX = simOverlap.playerX + (simOverlap.playerX > 0 ? -35 : 35);
  const rSafeZ = simOverlap.playerZ + (simOverlap.playerZ > 0 ? -35 : 35);
  npcA.x = rSafeX;
  npcA.z = rSafeZ;
  npcB.x = rSafeX + 0.1;
  npcB.z = rSafeZ;
  simOverlap.step(0.016, IDLE_INPUT);
  const npcSep = Math.hypot(npcA.x - npcB.x, npcA.z - npcB.z);
  assert.ok(
    npcSep >= npcA.radius + npcB.radius + 0.3,
    `Overlapping actors in Ranger Patrol must physically separate beyond combined radii (got ${npcSep.toFixed(2)}m)`,
  );

  // Place Ranger directly overlapping npcA
  simOverlap.playerX = npcA.x + 0.1;
  simOverlap.playerZ = npcA.z;
  simOverlap.step(0.016, IDLE_INPUT);
  const rangerNpcSep = Math.hypot(simOverlap.playerX - npcA.x, simOverlap.playerZ - npcA.z);
  const expectedRangerNpcMin = npcA.radius + simOverlap.getPlayerCollisionRadius() + 0.25;
  assert.ok(
    rangerNpcSep >= expectedRangerNpcMin,
    `Ranger Man and animal must never overlap (got ${rangerNpcSep.toFixed(2)}m, expected >= ${expectedRangerNpcMin.toFixed(2)}m)`,
  );

  // Co-op Ranger peer separation
  simOverlap.setCoopPeers([
    {
      peerId: 'peer-ranger-2',
      playerName: 'Fellow Ranger',
      animalId: 'ranger',
      x: simOverlap.playerX + 0.15,
      y: simOverlap.playerY,
      z: simOverlap.playerZ,
      heading: 0,
      gait: 'idle',
      updatedAt: Date.now(),
    },
  ]);
  simOverlap.step(0.016, IDLE_INPUT);
  const peerSep = Math.hypot(
    simOverlap.playerX - simOverlap.coopPeers[0].x,
    simOverlap.playerZ - simOverlap.coopPeers[0].z,
  );
  assert.ok(
    peerSep >= simOverlap.getPlayerCollisionRadius() + 1.15 + 0.25,
    `Co-op Rangers must separate cleanly without overlapping (got ${peerSep.toFixed(2)}m)`,
  );

  // Dynamic environment metrics for localized audio engine
  const dolphinSnap = simDolphin.getSnapshot();
  const ziaratSnap = simOverlap.getSnapshot();
  assert.equal(dolphinSnap.distanceToWater, 0, 'Indus Dolphin inside river should report distanceToWater === 0');
  assert.ok(Number.isFinite(ziaratSnap.elevation), 'Snapshot must expose finite elevation for wind modulation');
  assert.ok(ziaratSnap.distanceToWater >= 0, 'Snapshot must expose non-negative distanceToWater');

  // 12. Ranger Toolkit (Binoculars, Camera, Tranq Dart) & Jungle Expedition (Manual Snap, Telephoto, Call Pose, Grades)
  const simToolkit = new GameSimulation({
    mode: 'ranger_patrol',
    animalId: 'ranger',
    biomeId: 'ziarat_juniper',
    seed: 8080,
    startPlaying: true,
  });
  const tkPoacher = simToolkit.layout.npcs.find((n) => n.kind === 'poacher')!;
  tkPoacher.x = simToolkit.playerX;
  tkPoacher.z = simToolkit.playerZ + 18;
  simToolkit.playerHeading = 0;

  // 12a. Binoculars: switch, aim, scout & tag
  simToolkit.setEquippedTool('binoculars');
  assert.equal(simToolkit.equippedTool, 'binoculars', 'Ranger should equip binoculars');
  simToolkit.step(0.02, { ...IDLE_INPUT, cameraYaw: 0 });
  assert.ok(simToolkit.binocularsTarget !== null, 'Binoculars aimed at poacher must acquire target');
  const scoreBeforeScout = simToolkit.score;
  assert.equal(simToolkit.triggerPrimaryAbility(), true, 'Binoculars primary action should scout & tag target');
  assert.ok(simToolkit.scoutedActorIds.size >= 1, 'Binoculars scouting must record scouted target');
  assert.ok(simToolkit.score >= scoreBeforeScout + 65, 'Scouting threat with Binoculars must award +65 score');

  // 12b. Camera in Ranger Patrol: evidence capture boosts conservationScore
  simToolkit.setEquippedTool('camera');
  assert.equal(simToolkit.equippedTool, 'camera', 'Ranger should equip camera');
  simToolkit.step(0.02, { ...IDLE_INPUT, cameraYaw: 0 });
  const consBeforeEvidence = simToolkit.conservationScore;
  assert.equal(simToolkit.triggerPrimaryAbility(), true, 'Ranger Camera should snap poacher evidence photo');
  assert.ok(simToolkit.evidencePhotosTaken >= 1, 'Ranger Camera must increment evidencePhotosTaken on poacher shot');
  assert.ok(simToolkit.conservationScore > consBeforeEvidence, 'Evidence photo must raise Conservation Score');

  // 12c. Tranq Dart: target lock + fire
  simToolkit.setEquippedTool('dart');
  assert.equal(simToolkit.equippedTool, 'dart', 'Ranger should equip dart rifle');
  simToolkit.step(0.02, { ...IDLE_INPUT, cameraYaw: 0 });
  assert.ok(simToolkit.dartTargetName !== null, 'Dart rifle aimed at active poacher should display lock target');
  const dartsBefore = simToolkit.darts.length;
  assert.equal(simToolkit.triggerPrimaryAbility(), true, 'Dart primary action should fire tranquilizer dart');
  assert.equal(simToolkit.darts.length, dartsBefore + 1, 'Firing dart should spawn active dart projectile');

  // 12d. Jungle Expedition upgrades: Telephoto Zoom, Horn pose/clear, Manual S-Rank Snap
  const simSafari = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'northern_mountains',
    vehicleId: 'jeep',
    seed: 9191,
    startPlaying: true,
  });
  const safariWild = simSafari.layout.npcs.find(
    (n) => (n.kind === 'predator' || n.kind === 'prey') && !n.isBlockingPath,
  )!;
  safariWild.x = simSafari.playerX;
  safariWild.z = simSafari.playerZ + 11;

  assert.equal(simSafari.triggerSecondaryAbility(), true, 'Jungle Expedition secondary action must toggle Telephoto Zoom');
  assert.equal(simSafari.telephotoZoomed, true, 'telephotoZoomed must be active');

  simSafari.step(0.02, { ...IDLE_INPUT, cameraYaw: 0, callPressed: true });
  assert.equal(safariWild.aiState, 'alert_freeze', 'Pressing Horn (E) in Jungle Expedition must pause nearby wildlife for portrait pose');
  assert.ok(simSafari.photoTarget !== null, 'Viewfinder aimed at framed wildlife must populate photoTarget');

  simSafari.pendingEvents.length = 0;
  assert.equal(simSafari.triggerPrimaryAbility(), true, 'Jungle Expedition snap action must capture photo immediately');
  assert.ok(simSafari.photosTaken >= 1, 'Manual snap must increment photosTaken');
  assert.equal(simSafari.lastPhotoGrade, 'S', 'Close centered shot (<14m) must earn S-Rank grade');
  assert.ok(
    simSafari.pendingEvents.some((e) => e.type === 'photo_captured'),
    'Manual photo snap must emit photo_captured event for 3D album capture & SFX',
  );

  // 13. Jungle Expedition Rarity x Quality Scoring, Golden Variants & Leaderboard Summary
  const simRarity = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'northern_mountains',
    vehicleId: 'bike',
    seed: 9393,
    round: 1,
    startPlaying: true,
  });

  // 13a. Common species shot vs Legendary species shot
  const commonIbex = simRarity.layout.npcs.find((n) => n.species === 'ibex' && !n.isBlockingPath)!;
  const legLeopard = simRarity.layout.npcs.find(
    (n) => n.species === 'snow_leopard_npc' && !n.isBlockingPath,
  )!;
  legLeopard.x = simRarity.playerX - 180;
  legLeopard.z = simRarity.playerZ - 180;
  commonIbex.x = simRarity.playerX;
  commonIbex.z = simRarity.playerZ + 12;

  simRarity.step(0.02, { ...IDLE_INPUT, cameraYaw: 0 });
  assert.ok(simRarity.photoTarget !== null, 'Ibex should lock in viewfinder');
  assert.equal(simRarity.photoTarget?.rarity, 'common', 'Ibex should report Common rarity');
  const commonWasDaily = Boolean(simRarity.photoTarget?.isSpeciesOfDay);
  const commonProjected = Math.round(
    (simRarity.photoTarget?.projectedPoints ?? 0) / (commonWasDaily ? 2 : 1),
  );
  assert.equal(simRarity.triggerPrimaryAbility(), true, 'Should snap Common Ibex');
  const scoreAfterCommon = simRarity.score;

  commonIbex.x = simRarity.playerX - 160;
  legLeopard.x = simRarity.playerX;
  legLeopard.z = simRarity.playerZ + 12;
  for (let i = 0; i < 12; i++) simRarity.step(0.05, { ...IDLE_INPUT, cameraYaw: 0 });
  simRarity.step(0.02, { ...IDLE_INPUT, cameraYaw: 0, callPressed: true });
  assert.equal(legLeopard.aiState, 'alert_freeze', 'Predator in Jungle Expedition must hold Portrait Pose on E Horn');
  assert.equal(simRarity.photoTarget?.rarity, 'legendary', 'Snow Leopard must report Legendary rarity');
  const legWasDaily = Boolean(simRarity.photoTarget?.isSpeciesOfDay);
  const legProjected = Math.round(
    (simRarity.photoTarget?.projectedPoints ?? 0) / (legWasDaily ? 2 : 1),
  );
  assert.ok(
    legProjected > commonProjected * 2,
    `Legendary Snow Leopard (${legProjected} pts) must score well over 2x Common Ibex (${commonProjected} pts)`,
  );

  assert.equal(simRarity.triggerPrimaryAbility(), true, 'Should snap Legendary Snow Leopard');
  assert.ok(simRarity.score - scoreAfterCommon >= 780, 'Legendary S-Rank capture must award high score');
  assert.ok(simRarity.rareShotsCount >= 1 && simRarity.sRankCount >= 2, 'Snapshot must track rareShotsCount and sRankCount');

  const lbSummary = buildRecordSummary(simRarity.getSnapshot());
  assert.ok(lbSummary.includes('S-Rank') && lbSummary.includes('Rare+'), `Leaderboard summary must highlight S-Rank & Rare+: ${lbSummary}`);

  // 14. Full Jungle Expedition Run Lifecycle: Start -> Drive -> Pickups/Hazards -> Photo -> Victory & GameOver
  const simExp = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'thar_desert',
    vehicleId: 'jeep',
    upgradeLevels: { armor: 1, fuel_tank: 1, camera_lens: 1, repair_kit: 1 },
    seed: 4242,
    startPlaying: false,
  });
  assert.equal(simExp.phase, 'intro', 'Jungle Expedition should begin in intro briefing');
  simExp.startFromIntro();
  assert.equal(simExp.phase, 'playing', 'startFromIntro must transition expedition to playing');

  const trail = simExp.layout.terrain.expeditionTrail!;
  assert.ok(trail && trail.trailLength >= 1800, 'Trail must span full 3-5 min expedition route');
  const startFuel = simExp.fuel;
  const startZ = simExp.playerZ;
  for (let i = 0; i < 35; i++) {
    simExp.step(0.05, { ...IDLE_INPUT, moveZ: 1, moveX: 0.15, cameraYaw: 0 });
  }
  assert.ok(simExp.playerZ > startZ + 12, 'Driving forward must advance vehicle along the trail');
  assert.ok(simExp.distanceMeters > 10, 'Snapshot distanceMeters must increase while driving');
  assert.ok(simExp.fuel < startFuel, 'Driving must consume fuel');

  const speedBeforeBrake = simExp.playerSpeed;
  simExp.step(0.05, { ...IDLE_INPUT, brake: true, cameraYaw: 0 });
  assert.ok(simExp.playerSpeed < speedBeforeBrake, 'Space brake must slow down the vehicle');

  // Test multiple coin-unlocked vehicles exist (6 distinct vehicles)
  assert.ok(VEHICLE_ORDER.length >= 6, 'Expedition Garage must include at least 6 vehicles');
  assert.ok(
    VEHICLE_ORDER.filter((id) => VEHICLES[id].unlockCoins > 0).length >= 5,
    'Multiple vehicles must be unlockable with coins',
  );

  // Test fuel pickup, coin pickup, ramp jump & boost pad -> xCount combo multiplier
  const fuelCan = trail.pickups.find((p) => p.kind === 'fuel_can' && !p.collected)!;
  simExp.fuel = 40;
  simExp.playerX = fuelCan.x;
  simExp.playerZ = fuelCan.z;
  simExp.step(0.02, IDLE_INPUT);
  assert.equal(fuelCan.collected, true, 'Driving over a fuel_can must collect it');
  assert.ok(simExp.fuel > 40, 'Collecting fuel_can must refill vehicle fuel');

  const coinPile = trail.pickups.find((p) => p.kind === 'coin_pile' && !p.collected)!;
  simExp.playerX = coinPile.x;
  simExp.playerZ = coinPile.z;
  simExp.step(0.02, IDLE_INPUT);
  assert.equal(coinPile.collected, true, 'Driving over a coin_pile must collect trail coins');

  const ramp = trail.ramps[0];
  simExp.playerX = ramp.x;
  simExp.playerZ = ramp.z;
  simExp.playerSpeed = 18;
  simExp.step(0.04, { ...IDLE_INPUT, moveZ: 1 });
  assert.ok(simExp.isAirborne && simExp.xCount >= 2, 'Hitting a track ramp must launch airborne and raise xCount');

  // Clear airborne state before rock crash test
  simExp.jumpHeightOffset = 0;
  simExp.playerVy = 0;
  simExp.isAirborne = false;

  const boostPad = trail.boostPads[0];
  simExp.playerX = boostPad.x;
  simExp.playerZ = boostPad.z;
  simExp.step(0.02, { ...IDLE_INPUT, moveZ: 1 });
  assert.ok(simExp.boostTimer > 0 && simExp.xCount >= 3, 'Boost pad must activate turbo boost and bump xCount');

  // Test hazard collision triggers rock crash fall/tumble & resets xCount
  const rockHaz = trail.hazards.find((h) => h.kind === 'rock' || h.kind === 'fallen_log')!;
  const hullBeforeHit = simExp.vehicleHealth;
  simExp.playerX = rockHaz.x;
  simExp.playerZ = rockHaz.z;
  simExp.step(0.02, IDLE_INPUT);
  assert.ok(simExp.vehicleHealth < hullBeforeHit, 'Hitting a rock/fallen_log obstacle must damage vehicle hull');
  assert.ok(simExp.crashTimer > 0, 'Hitting a rock/fallen_log must trigger crash fall/tumble state');
  assert.equal(simExp.xCount, 1, 'Crashing into an obstacle must reset xCount combo multiplier');

  // Recover from crash before taking photo
  simExp.crashTimer = 0;
  simExp.jumpHeightOffset = 0;
  simExp.playerVy = 0;

  // Take a photo while driving fast (high-speed shot bonus + xCount boost)
  const goldenNpc =
    simExp.layout.npcs.find((n) => n.isGolden) ??
    simExp.layout.npcs.find((n) => (n.kind === 'prey' || n.kind === 'predator') && !n.isBlockingPath)!;
  goldenNpc.x = simExp.playerX;
  goldenNpc.z = simExp.playerZ + 13;
  simExp.playerSpeed = 16;
  simExp.playerHeading = 0;
  simExp.step(0.02, { ...IDLE_INPUT, moveZ: 1, cameraYaw: 0 });
  assert.ok(simExp.photoTarget !== null, 'Wildlife ahead while driving must lock in viewfinder');
  assert.equal(simExp.snapPhotoManual(), true, 'Must capture wildlife photo while driving');
  assert.ok(simExp.photosTaken >= 1, 'Photos taken counter must increment');
  assert.ok(simExp.xCount >= 2, 'Wildlife photo must raise xCount combo score multiplier');

  // Reach trail finish line to end run with victory, stars & coins
  simExp.playerZ = trail.trailLength + 1;
  simExp.step(0.02, { ...IDLE_INPUT, moveZ: 1 });
  const expEndSnap = simExp.getSnapshot();
  assert.equal(expEndSnap.phase, 'victory', 'Crossing finish line must end Jungle Expedition with victory');
  assert.ok(expEndSnap.starsEarned >= 1 && expEndSnap.starsEarned <= 3, 'Finished run must award 1-3 stars');
  assert.ok(expEndSnap.coinsEarned > 0, 'Finished run must award upgrade coins');
  assert.ok(expEndSnap.xCountBest >= 3, 'Snapshot must preserve best xCount combo achieved');

  // Out-of-fuel gameover check
  const simOutOfFuel = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'indus_river',
    vehicleId: 'boat',
    seed: 7171,
    startPlaying: true,
  });
  simOutOfFuel.fuel = 0.001;
  simOutOfFuel.step(0.1, { ...IDLE_INPUT, moveZ: 1 });
  assert.equal(simOutOfFuel.phase, 'playing', 'First out-of-fuel is rescued by the Ranger Rescue Team');
  assert.ok(simOutOfFuel.fuel > 10, 'Rescue refuels the vehicle');
  simOutOfFuel.fuel = 0.001;
  simOutOfFuel.step(0.1, { ...IDLE_INPUT, moveZ: 1 });
  assert.equal(simOutOfFuel.phase, 'gameover', 'Running out of fuel must end Jungle Expedition run');

  // 14b. Static Environment Physics Collision (push-out + bounce/stop), Vehicle Flip/Ragdoll & Jump Button
  const simPhys = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'northern_mountains',
    vehicleId: 'jeep',
    seed: 8181,
    startPlaying: true,
  });
  const physTrail = simPhys.layout.terrain.expeditionTrail!;

  // Vehicle Jump button / J-key test + cooldown
  assert.equal(simPhys.triggerVehicleJump(), true, 'triggerVehicleJump must launch vehicle in Jungle Expedition');
  assert.equal(simPhys.isAirborne, true, 'Vehicle Jump must make vehicle airborne');
  assert.ok(simPhys.vehicleJumpCooldown > 0, 'Vehicle Jump must start jump cooldown');
  assert.equal(simPhys.triggerVehicleJump(), false, 'Cannot double-jump while airborne / on cooldown');

  // Clear airborne + cooldown before static collision & flip tests
  simPhys.jumpHeightOffset = 0;
  simPhys.playerVy = 0;
  simPhys.isAirborne = false;
  simPhys.vehicleJumpCooldown = 0;

  // Moderate collision against a static rockSpots boulder must push vehicle out and stop/bounce
  const staticRock = simPhys.layout.rockSpots[0];
  simPhys.playerX = staticRock.x + 0.1;
  simPhys.playerZ = staticRock.z;
  simPhys.playerSpeed = 7.0;
  simPhys.step(0.02, IDLE_INPUT);
  const rockDistAfter = Math.hypot(simPhys.playerX - staticRock.x, simPhys.playerZ - staticRock.z);
  assert.ok(
    rockDistAfter >= 0.95 * staticRock.scale,
    `Static boulder collision must push vehicle cleanly outside boulder radius (got ${rockDistAfter.toFixed(2)}m)`,
  );
  assert.ok(simPhys.playerSpeed <= 0, 'Static boulder impact must stop or bounce vehicle backward');

  // High-speed impact against fallen_log / rock hazard must flip vehicle & activate ragdoll!
  simPhys.crashTimer = 0;
  simPhys.crashRecoveryGrace = 0;
  simPhys.vehicleFlipped = false;
  simPhys.jumpHeightOffset = 0;
  simPhys.playerVy = 0;
  simPhys.isAirborne = false;
  const highSpeedHaz = physTrail.hazards.find((h) => h.kind === 'fallen_log' || h.kind === 'rock')!;
  simPhys.playerX = highSpeedHaz.x;
  simPhys.playerZ = highSpeedHaz.z;
  simPhys.playerSpeed = 16.5;
  simPhys.pendingEvents.length = 0;
  simPhys.step(0.02, IDLE_INPUT);
  const physSnap = simPhys.getSnapshot();
  assert.equal(physSnap.vehicleFlipped, true, 'High-speed obstacle impact must flip vehicle');
  assert.equal(physSnap.ragdollActive, true, 'Vehicle flip must activate player avatar ragdoll animation');
  assert.ok(
    simPhys.pendingEvents.some((e) => e.type === 'vehicle_flip'),
    'Vehicle flip must emit vehicle_flip event',
  );

  // 14c. Seeded Trail Variation + Deterministic Daily Route + Early Wildlife + First-Run & Risk Shortcut
  const dailyA = generateExpeditionTrail(4242, 'ziarat_juniper', 1);
  const dailyB = generateExpeditionTrail(4242, 'ziarat_juniper', 1);
  const variedC = generateExpeditionTrail(9999, 'ziarat_juniper', 1);
  assert.deepEqual(
    dailyA.controlPoints,
    dailyB.controlPoints,
    'Same seed + biome (Daily Expedition) must produce deterministic identical trail geometry',
  );
  assert.deepEqual(
    dailyA.hazards.map((h) => ({ kind: h.kind, x: h.x, z: h.z, width: h.width })),
    dailyB.hazards.map((h) => ({ kind: h.kind, x: h.x, z: h.z, width: h.width })),
    'Same seed + biome must preserve deterministic hazards for shared daily runs',
  );
  assert.notDeepEqual(
    dailyA.controlPoints.map((c) => Number(c.x.toFixed(2))),
    variedC.controlPoints.map((c) => Number(c.x.toFixed(2))),
    'Different seeds must generate distinct winding trail variations per run',
  );
  assert.ok(dailyA.riskRoutes.length >= 1, 'Expedition trail must include at least 1 risk shortcut route');

  const firstRunTrail = generateExpeditionTrail(4242, 'ziarat_juniper', 1, { isFirstRun: true });
  const firstRunGoal = getExpeditionGoalMeta('ziarat_juniper', 4242, true);
  assert.equal(firstRunTrail.trailLength, 950, 'First run must generate a short 950m starter trail');
  assert.equal(firstRunGoal.targetPhotoCount, 2, 'First run goal must require 2 easy wildlife photos');

  const simTrack = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'ziarat_juniper',
    vehicleId: 'bike',
    seed: 1234,
    startPlaying: true,
  });
  const earlyWildlife = simTrack.layout.npcs.filter(
    (n) => n.kind === 'prey' && n.z >= 16 && n.z <= 50,
  );
  assert.ok(
    earlyWildlife.length >= 2,
    `Jungle Expedition must spawn >= 2 visible wildlife actors in the first 50m (found ${earlyWildlife.length})`,
  );
  for (let i = 0; i < 65; i++) {
    simTrack.step(0.05, { ...IDLE_INPUT, moveZ: 1, moveX: 1, cameraYaw: 0 });
  }
  const trackSample = sampleTrailAtZ(simTrack.playerZ, simTrack.layout.terrain.expeditionTrail!);
  assert.ok(
    Math.abs(simTrack.playerX - trackSample.centerX) <= trackSample.halfWidth + 0.05,
    `Hard outward steering must stay confined inside fixed track corridor (offset=${Math.abs(simTrack.playerX - trackSample.centerX).toFixed(2)}, halfW=${trackSample.halfWidth})`,
  );

  // Jumping over a wide fallen_log hindrance must clear it without crashing & award hindrance_cleared
  const logHurdle = simTrack.layout.terrain.expeditionTrail!.hazards.find((h) => h.kind === 'fallen_log')!;
  simTrack.crashTimer = 0;
  simTrack.crashRecoveryGrace = 0;
  simTrack.vehicleFlipped = false;
  simTrack.vehicleJumpCooldown = 0;
  simTrack.playerX = logHurdle.x;
  simTrack.playerZ = logHurdle.z - 2.6;
  simTrack.playerHeading = 0;
  simTrack.playerSpeed = 14.5;
  const scoreBeforeJump = simTrack.score;
  simTrack.pendingEvents.length = 0;
  simTrack.step(0.05, { ...IDLE_INPUT, moveZ: 1, jumpPressed: true });
  for (let i = 0; i < 12; i++) {
    simTrack.step(0.04, { ...IDLE_INPUT, moveZ: 1 });
  }
  assert.equal(simTrack.crashTimer, 0, 'Jumping cleanly over a fallen_log hurdle must not crash');
  assert.ok(
    simTrack.pendingEvents.some((e) => e.type === 'hindrance_cleared') || simTrack.score > scoreBeforeJump,
    'Jumping cleanly over a hindrance must emit hindrance_cleared / award score',
  );

  // Per-vehicle audio profiles & safe triggers for all 6 vehicles
  const engineIdlePitches = new Set<number>();
  for (const vId of VEHICLE_ORDER) {
    const prof = VEHICLE_ENGINE_PROFILES[vId];
    assert.ok(prof && prof.idleHz > 0 && prof.maxHz > prof.idleHz, `Vehicle ${vId} must have valid engine pitch profile`);
    engineIdlePitches.add(prof.idleHz);
    soundEngine.updateVehicleEngine(vId, 12, false, false, false, false, false);
    soundEngine.playVehicleJump(vId);
    soundEngine.playVehicleHorn(vId);
  }
  soundEngine.stopVehicleEngine();
  assert.equal(engineIdlePitches.size, VEHICLE_ORDER.length, 'Every vehicle must have a distinct engine audio profile');

  // 14d. Dynamic Track Obstacle Spawner (fallen_tree, river_log, debris), Strict Track Bounds & Monthly/Random Feedback Policy
  const simDyn = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'indus_river',
    vehicleId: 'boat',
    seed: 5151,
    startPlaying: true,
  });
  const dynTrail = simDyn.layout.terrain.expeditionTrail!;
  const dynBefore = dynTrail.hazards.filter((h) => h.isDynamic).length;
  simDyn.crashesTaken = -1000; // this test drives recklessly; do not end the run on 3 collisions

  // Drive continuously with aggressive steering to verify strict on-track bounds + automatic spawner
  for (let i = 0; i < 120; i++) {
    simDyn.step(0.05, {
      ...IDLE_INPUT,
      moveZ: 1,
      moveX: i % 40 < 20 ? 1 : -1,
      cameraYaw: 0,
    });
    const s = sampleTrailAtZ(simDyn.playerZ, dynTrail);
    assert.ok(
      Math.abs(simDyn.playerX - s.centerX) <= s.halfWidth * 0.88 + 0.05,
      `Vehicle must remain strictly on fixed track during driving & collisions (dx=${Math.abs(simDyn.playerX - s.centerX).toFixed(2)}, limit=${(s.halfWidth * 0.88).toFixed(2)})`,
    );
  }
  const dynAfterAuto = dynTrail.hazards.filter((h) => h.isDynamic);
  assert.ok(dynAfterAuto.length > dynBefore, 'Dynamic obstacle spawner must automatically spawn track hazards ahead of driving player');

  // Explicitly test each dynamic obstacle type: fallen_tree, river_log (lateral drift), and debris
  simDyn.pendingEvents.length = 0;
  const spawnedTree = simDyn.spawnDynamicTrackObstacle('fallen_tree', 36);
  const spawnedLog = simDyn.spawnDynamicTrackObstacle('river_log', 44);
  const spawnedDebris = simDyn.spawnDynamicTrackObstacle('debris', 52);
  assert.ok(spawnedTree && spawnedLog && spawnedDebris, 'Must spawn fallen_tree, river_log, and debris ahead on track');
  assert.equal(spawnedTree.kind, 'fallen_tree');
  assert.equal(spawnedLog.kind, 'river_log');
  assert.equal(spawnedDebris.kind, 'debris');
  assert.ok(
    simDyn.pendingEvents.some((e) => e.type === 'dynamic_obstacle_spawned'),
    'Spawning dynamic track obstacle must emit dynamic_obstacle_spawned SFX event',
  );

  const logStartX = spawnedLog.x;
  simDyn.step(0.25, IDLE_INPUT);
  assert.notEqual(spawnedLog.x, logStartX, 'Dynamic river_log obstacle must drift across the river track');

  // Impact with dynamic debris triggers collision physics & hull damage
  simDyn.crashTimer = 0;
  simDyn.crashRecoveryGrace = 0;
  simDyn.jumpHeightOffset = 0;
  simDyn.playerVy = 0;
  simDyn.isAirborne = false;
  spawnedDebris.dropOffsetY = 0;
  simDyn.playerX = spawnedDebris.x;
  simDyn.playerZ = spawnedDebris.z;
  simDyn.playerSpeed = 12;
  const hullBeforeDynHit = simDyn.vehicleHealth;
  simDyn.pendingEvents.length = 0;
  simDyn.step(0.02, IDLE_INPUT);
  assert.ok(simDyn.vehicleHealth < hullBeforeDynHit, 'Hitting dynamic debris must damage vehicle hull');
  assert.ok(simDyn.crashTimer > 0, 'Hitting dynamic debris must trigger crash physics');
  assert.ok(
    simDyn.pendingEvents.some((e) => e.type === 'vehicle_crash'),
    'Dynamic obstacle impact must emit vehicle_crash sound/physics event',
  );

  // Feedback prompt gating: new player -> prompt; submitted -> suppressed for 30 days; after 30 days -> random
  const originalLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const memStore = new Map<string, string>();
  (globalThis as { localStorage: Storage }).localStorage = {
    get length() {
      return memStore.size;
    },
    clear() {
      memStore.clear();
    },
    getItem(k: string) {
      return memStore.has(k) ? memStore.get(k)! : null;
    },
    key(index: number) {
      return Array.from(memStore.keys())[index] ?? null;
    },
    removeItem(k: string) {
      memStore.delete(k);
    },
    setItem(k: string, v: string) {
      memStore.set(k, String(v));
    },
  };
  try {
    const t0 = 1_700_000_000_000;
    const playerKey = 'ranger.new@example.com';
    assert.equal(shouldPromptForFeedback(playerKey, t0, 0.99), true, 'New player who has not given feedback must be prompted');
    recordFeedbackSubmitted(playerKey, t0);
    assert.equal(
      shouldPromptForFeedback(playerKey, t0 + 5 * 24 * 60 * 60 * 1000, 0.01),
      false,
      'Player who submitted feedback must NOT be prompted again within 1 month (30 days)',
    );
    assert.equal(
      shouldPromptForFeedback(playerKey, t0 + FEEDBACK_COOLDOWN_MS + 1000, 0.2),
      true,
      'After 1 month cooldown, feedback prompt should trigger randomly when roll hits',
    );
    assert.equal(
      shouldPromptForFeedback(playerKey, t0 + FEEDBACK_COOLDOWN_MS + 1000, 0.8),
      false,
      'After 1 month cooldown, feedback prompt must NOT show on every run when random roll misses',
    );
  } finally {
    if (originalLocalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage: Storage }).localStorage = originalLocalStorage;
    }
  }

  // 14e. Every River Has a Bridge Over It + Natural Progressive Difficulty Curve
  const riverTrail = generateExpeditionTrail(2026, 'indus_river', 1);
  assert.ok(riverTrail.riverSegments.length >= 2, 'Indus River expedition trail must have river segments');
  for (const rSeg of riverTrail.riverSegments) {
    const midZ = (rSeg.startZ + rSeg.endZ) * 0.5;
    const sampleMid = sampleTrailAtZ(midZ, riverTrail);
    assert.equal(
      sampleMid.isBridge,
      true,
      `Every river segment (z=${rSeg.startZ}..${rSeg.endZ}) must have a bridge spanning over it`,
    );
    const bridgeTerrain = { ...createTerrainConfig(2026, 'indus_river'), expeditionTrail: riverTrail };
    const deckHeight = getTerrainHeight(sampleMid.centerX, midZ, bridgeTerrain);
    const sideRiverBed = getTerrainHeight(sampleMid.centerX + sampleMid.halfWidth + 4, midZ, bridgeTerrain);
    assert.ok(deckHeight > WATER_LEVEL + 0.3, `Bridge deck (${deckHeight.toFixed(2)}) must sit cleanly above river water`);
    assert.ok(sideRiverBed < WATER_LEVEL - 0.3, `River water channel (${sideRiverBed.toFixed(2)}) must flow beneath the bridge`);
  }

  // Non-expedition river biomes also expose scenic bridges over their rivers
  const indusTerrain = createTerrainConfig(3030, 'indus_river');
  const worldBridges = getWorldRiverBridges(indusTerrain);
  assert.ok(worldBridges.length >= 3, 'River biomes in Wild Life / Ranger Patrol must have bridges across the river');
  const wbDeck = getWorldBridgeDeckHeightAt(worldBridges[0].x, worldBridges[0].z, indusTerrain);
  assert.ok(wbDeck !== null && wbDeck > WATER_LEVEL, 'World river bridge deck must support dry crossing above river water');

  // Progressive difficulty starts Easy and climbs smoothly across track & rounds
  const diffStartLv1 = computeProgressiveDifficulty(1, 0);
  const diffMidLv1 = computeProgressiveDifficulty(1, 0.55);
  const diffEndLv1 = computeProgressiveDifficulty(1, 0.95);
  const diffLv3 = computeProgressiveDifficulty(3, 0.65);
  assert.equal(diffStartLv1.tier, 'Easy', 'Opening of Level 1 must start Easy');
  assert.ok(
    diffStartLv1.difficultyFactor < diffMidLv1.difficultyFactor &&
      diffMidLv1.difficultyFactor < diffEndLv1.difficultyFactor &&
      diffEndLv1.difficultyFactor < diffLv3.difficultyFactor,
    'Difficulty factor must climb smoothly from start -> mid -> late track -> higher levels',
  );
  assert.ok(
    diffStartLv1.spawnIntervalSec > diffEndLv1.spawnIntervalSec &&
      diffEndLv1.spawnIntervalSec > diffLv3.spawnIntervalSec,
    'Obstacle spawn cadence must start relaxed and speed up naturally as difficulty rises',
  );
  assert.ok(
    diffStartLv1.damageScale < diffEndLv1.damageScale &&
      diffLv3.rewardMultiplier > diffStartLv1.rewardMultiplier,
    'Higher difficulty tiers must scale challenge while boosting rewards',
  );

  // Guaranteed surprise event (>42% trail), Risk Shortcut Route entry, & Progressive Biome Unlock
  const simSurprise = new GameSimulation({
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'ziarat_juniper',
    vehicleId: 'jeep',
    seed: 7788,
    startPlaying: true,
  });
  const sTrail = simSurprise.layout.terrain.expeditionTrail!;
  const risk = sTrail.riskRoutes[0];
  assert.ok(risk, 'Trail must provide a risk shortcut fork');
  const riskMidZ = (risk.startZ + risk.endZ) * 0.5;
  const riskMidX = sampleTrailAtZ(riskMidZ, sTrail).centerX + risk.offsetX;
  simSurprise.playerX = riskMidX;
  simSurprise.playerZ = riskMidZ;
  simSurprise.playerSpeed = 12;
  simSurprise.pendingEvents.length = 0;
  simSurprise.step(0.05, IDLE_INPUT);
  const riskSnap = simSurprise.getSnapshot();
  assert.equal(riskSnap.onRiskRoute, true, 'Driving onto the risk shortcut path must flag onRiskRoute');
  assert.ok(riskSnap.riskRoutesTaken >= 1, 'Entering a risk shortcut must increment riskRoutesTaken');

  // Drive past 42% mark to trigger the guaranteed per-run Surprise Event
  const pastMidZ = sTrail.trailLength * 0.46;
  const midSample = sampleTrailAtZ(pastMidZ, sTrail);
  simSurprise.crashTimer = 0;
  simSurprise.crashRecoveryGrace = 0;
  simSurprise.vehicleFlipped = false;
  simSurprise.playerX = midSample.centerX;
  simSurprise.playerZ = pastMidZ;
  simSurprise.surpriseEventTriggered = false;
  simSurprise.pendingEvents.length = 0;
  simSurprise.step(0.05, IDLE_INPUT);
  assert.equal(simSurprise.surpriseEventTriggered, true, 'Crossing 42% trail distance must trigger a guaranteed surprise event');
  assert.ok(
    simSurprise.pendingEvents.some((e) => e.type === 'event_alert'),
    'Guaranteed surprise event must emit an event_alert',
  );

  // Progression: first victory in ziarat_juniper unlocks northern_mountains & reports Bike unlock target
  const origLS = (globalThis as { localStorage?: Storage }).localStorage;
  const progMem = new Map<string, string>();
  (globalThis as { localStorage: Storage }).localStorage = {
    get length() {
      return progMem.size;
    },
    clear() {
      progMem.clear();
    },
    getItem(k: string) {
      return progMem.has(k) ? progMem.get(k)! : null;
    },
    key(index: number) {
      return Array.from(progMem.keys())[index] ?? null;
    },
    removeItem(k: string) {
      progMem.delete(k);
    },
    setItem(k: string, v: string) {
      progMem.set(k, String(v));
    },
  };
  try {
    const startProg = loadProgression();
    assert.equal(isBiomeUnlockedInExpedition('ziarat_juniper', startProg), true);
    assert.equal(isBiomeUnlockedInExpedition('northern_mountains', startProg), false);
    const nextTarget = getNextUnlockTarget(startProg);
    assert.ok(nextTarget && nextTarget.vehicleId === 'bike' && nextTarget.unlockCoins === 120, 'First unlock target must be the 120-coin Bike');
    const afterWin = awardExpeditionRewards({
      xpDelta: 120,
      coinsDelta: 30,
      biomeId: 'ziarat_juniper',
      score: 1450,
      distanceMeters: 950,
      starsEarned: 3,
      victory: true,
    });
    assert.equal(afterWin.newlyUnlockedBiome, 'northern_mountains', 'Completing Ziarat Juniper must unlock Northern Mountains');
    assert.equal(afterWin.bestByBiome.ziarat_juniper?.bestStars, 3, 'Best stars per biome must be recorded');
  } finally {
    if (origLS === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage: Storage }).localStorage = origLS;
    }
  }

  // 15. Post-Game Feedback builder, README & SEO/AEO/GEO verification
  const fb = buildFeedbackEntry({
    playerName: '  Amina Khan  ',
    userEmail: 'amina@example.com',
    rating: 7,
    category: 'Jungle Expedition',
    mode: 'jungle_expedition',
    animalId: 'ranger',
    biomeId: 'northern_mountains',
    round: 2,
    score: 2140,
    victory: true,
    comment: 'Loved driving the Jeep and photographing the Snow Leopard in Winter!',
  });
  assert.equal(fb.rating, 5, 'Feedback rating must clamp to max 5');
  assert.equal(fb.playerName, 'Amina Khan', 'Feedback builder should trim playerName');
  assert.ok(fb.id.startsWith('fb-'), 'Feedback ID must have fb- prefix');

  const rootDir = process.cwd();
  const touchSrc = fs.readFileSync(path.join(rootDir, 'src/components/TouchControls.tsx'), 'utf8');
  assert.ok(
    touchSrc.includes('Jump Vehicle') && !touchSrc.includes('md:hidden'),
    'TouchControls must include Jump button and work flexibly across mobile & desktop screens',
  );
  assert.ok(
    !touchSrc.includes('animate-pulse') && !touchSrc.includes('backdrop-blur'),
    'TouchControls must not use animate-pulse or backdrop-blur',
  );
  const gamePageSrc = fs.readFileSync(path.join(rootDir, 'src/pages/GamePage.tsx'), 'utf8');
  assert.ok(
    gamePageSrc.includes('triggerVehicleJump') && gamePageSrc.includes('setShowTouchPad'),
    'GamePage must wire Jump button and on-screen Controls toggle',
  );
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  assert.ok(readme.includes('Wild Pakistan') && readme.includes('Jungle Expedition'), 'README.md must exist and document Wild Pakistan & Jungle Expedition');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('"@type": ["VideoGame", "WebApplication"]') && indexHtml.includes('FAQPage'), 'index.html must include VideoGame/WebApplication & FAQPage JSON-LD');
  assert.ok(indexHtml.includes('GTM-M9MM7V2P'), 'index.html must include GTM-M9MM7V2P Analytics & Tag Manager');
  const gameHtml = fs.readFileSync(path.join(rootDir, 'game/index.html'), 'utf8');
  assert.ok(gameHtml.includes('GTM-M9MM7V2P'), 'game/index.html must include GTM-M9MM7V2P Analytics & Tag Manager');
  const gscVerify = fs.readFileSync(path.join(rootDir, 'public/google65279c545b3dd3d2.html'), 'utf8');
  assert.ok(
    gscVerify.trim() === 'google-site-verification: google65279c545b3dd3d2.html',
    'Google Search Console verification file must exist in public/',
  );
  const llmsTxt = fs.readFileSync(path.join(rootDir, 'public/llms.txt'), 'utf8');
  assert.ok(llmsTxt.includes('Jungle Expedition') && llmsTxt.includes('Ranger Toolkit'), 'public/llms.txt must document Jungle Expedition & Ranger Toolkit for AEO/GEO');

  const schemaSql = fs.readFileSync(path.join(rootDir, 'supabase/schema.sql'), 'utf8');
  assert.ok(
    schemaSql.includes('register_player') && schemaSql.includes('login_player') && schemaSql.includes('player_accounts'),
    'supabase/schema.sql must define pgcrypto bcrypt account tables & RPCs',
  );
  const authSrc = fs.readFileSync(path.join(rootDir, 'src/data/auth.ts'), 'utf8');
  assert.ok(authSrc.includes('fetchJsonSafe'), 'src/data/auth.ts must guard /api fetches with fetchJsonSafe');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  const authModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/AuthModal.tsx'), 'utf8');
  assert.ok(
    appSrc.includes('onPlayAsGuest') && appSrc.includes('lazy(') && authModalSrc.includes('onPlayAsGuest'),
    'src/App.tsx & AuthModal.tsx must support frictionless Play as Guest and lazy code-splitting',
  );
  assert.ok(
    !authModalSrc.includes('animate-pulse') && !authModalSrc.includes('backdrop-blur') &&
      !gamePageSrc.includes('animate-pulse') && !gamePageSrc.includes('backdrop-blur'),
    'UI modals and pages must not use animate-pulse or backdrop-blur',
  );

  console.log(
    'ALL SMOKE TESTS PASSED: expanded scale (>=350m), unique spawns, 1-2 min timed rounds, non-overlapping animal/ranger/coop separation, dynamic audio env metrics, Ranger Toolkit (Binoculars/Camera/Dart), Jungle Expedition static collisions/flip-ragdoll/jump/driving/hazards/pickups/photos/stars/coins/endings, Markhor horn-counter, lethal Shikari gunfire, seasonal migration, carried XP growth tiers, Daily Expedition, Conservation endings, Dolphin breach/dive, Ranger patrol, Feedback, Auth Login Gate & SEO/AEO/GEO checks',
  );
}

runSmokeTests();
