// ─── Brain: Hunt Module ──────────────────────────────────────────────────────
// Passive-animal hunting (cow, pig, sheep, chicken, rabbit, mooshroom).
//
// Loop-overlap safety (this module must never fight other brains):
//  1. Single-flight guard via bot._huntState — only one hunt can ever run.
//  2. Claims the brainCoordinator as owner 'hunt' (unique owner string, used by
//     nobody else) and renews it every iteration. If combat/stuck/modes take
//     the slot, renew() fails and the hunt aborts cleanly.
//  3. Kills are executed through attackBrain.startAttack({ allowPassive: true })
//     so hunting shares the ONE combat pathway (bot._combatState). Hunting and
//     defense can therefore never drive movement simultaneously. If defense
//     redirects combat onto a hostile, the hunt detects the target swap and
//     exits WITHOUT stopping the defensive fight.
//  4. Cancellation: the loop watches bot._currentTask (the global cancellation
//     token cleared by "!stop") and its own deadline.
//
// Drops reference (Minecraft wiki):
//  cow/mooshroom -> 1-3 raw beef (+0-2 leather), pig -> 1-3 raw porkchop,
//  sheep -> 1-2 raw mutton (+wool), chicken -> 1 raw chicken (+feathers),
//  rabbit -> 1 raw rabbit. Cooked versions restore 5-8 hunger.

const { collectDrops, sleep } = require('../utils');

const HUNTABLE_MOBS = ['cow', 'pig', 'sheep', 'chicken', 'rabbit', 'mooshroom'];

// Maps user words (singular/plural/drop names) to the animal to hunt
const MOB_ALIASES = {
  cow: 'cow', cows: 'cow', beef: 'cow', raw_beef: 'cow', steak: 'cow', leather: 'cow',
  pig: 'pig', pigs: 'pig', porkchop: 'pig', pork: 'pig', raw_porkchop: 'pig',
  sheep: 'sheep', mutton: 'sheep', raw_mutton: 'sheep', wool: 'sheep',
  chicken: 'chicken', chickens: 'chicken', raw_chicken: 'chicken', feather: 'chicken', feathers: 'chicken',
  rabbit: 'rabbit', rabbits: 'rabbit',
  mooshroom: 'mooshroom', mooshrooms: 'mooshroom',
};

// Primary meat drop of each animal (for gain tracking/reporting)
const MOB_TO_MEAT = {
  cow: 'raw_beef',
  mooshroom: 'raw_beef',
  pig: 'raw_porkchop',
  sheep: 'raw_mutton',
  chicken: 'raw_chicken',
  rabbit: 'raw_rabbit',
};

const MEAT_NAMES = [...new Set(Object.values(MOB_TO_MEAT))];

// Breed food per species (minecraft.wiki/Breeding). Feeding two adults puts
// them in love mode; a baby spawns shortly after.
const BREED_FOODS = {
  cow: ['wheat'],
  mooshroom: ['wheat'],
  sheep: ['wheat'],
  pig: ['carrot', 'potato', 'beetroot'],
  chicken: ['wheat_seeds', 'pumpkin_seeds', 'melon_seeds', 'beetroot_seeds', 'torchflower_seeds', 'pitcher_pod'],
  rabbit: ['carrot', 'dandelion', 'golden_carrot'],
};

// Autonomous hunts stop targeting a species below this population and breed
// a pair instead (only when breed food is available).
const ECOLOGY_MIN_POPULATION = 6;

function resolveMobName(raw) {
  if (!raw) return null;
  const normalized = String(raw).trim().toLowerCase().replace(/\s+/g, '_');
  if (['any', 'animal', 'animals', 'some', 'food', 'meat'].includes(normalized)) return null;
  return MOB_ALIASES[normalized] || null;
}

function countItem(bot, name) {
  return bot.inventory.items()
    .filter(item => item.name === name)
    .reduce((sum, item) => sum + item.count, 0);
}

function countMeats(bot) {
  const counts = {};
  for (const name of MEAT_NAMES) counts[name] = countItem(bot, name);
  return counts;
}

function diffMeats(before, after) {
  const gained = [];
  for (const name of MEAT_NAMES) {
    const diff = (after[name] || 0) - (before[name] || 0);
    if (diff > 0) gained.push(`${name} x${diff}`);
  }
  return gained;
}

function findHuntTarget(bot, { mob = null, maxDistance = 32 } = {}) {
  return bot.nearestEntity(entity => {
    if (!entity || !entity.isValid || entity.type !== 'mob') return false;
    if (!HUNTABLE_MOBS.includes(entity.name)) return false;
    if (mob && entity.name !== mob) return false;
    return entity.position.distanceTo(bot.entity.position) <= maxDistance;
  });
}

function countNearbyHuntable(bot, maxDistance = 24) {
  let found = 0;
  for (const entity of Object.values(bot.entities)) {
    if (!entity || !entity.isValid || entity.type !== 'mob') continue;
    if (!HUNTABLE_MOBS.includes(entity.name)) continue;
    if (entity.position.distanceTo(bot.entity.position) <= maxDistance) found++;
  }
  return found;
}

function countSpeciesNearby(bot, species, maxDistance = 32) {
  let found = 0;
  for (const entity of Object.values(bot.entities)) {
    if (!entity || !entity.isValid || entity.type !== 'mob') continue;
    if (entity.name !== species) continue;
    if (entity.position.distanceTo(bot.entity.position) <= maxDistance) found++;
  }
  return found;
}

function findBreedFood(bot, species) {
  const foods = BREED_FOODS[species];
  if (!foods) return null;
  for (const name of foods) {
    const item = bot.inventory.items().find(i => i.name === name && i.count >= 2);
    if (item) return item;
  }
  return null;
}

// Species with the most nearby animals that we also own breed food for
function pickBestBreedingSpecies(bot) {
  let best = null;
  let bestCount = 0;
  for (const species of Object.keys(BREED_FOODS)) {
    if (!findBreedFood(bot, species)) continue;
    const count = countSpeciesNearby(bot, species, 32);
    if (count >= 2 && count > bestCount) {
      best = species;
      bestCount = count;
    }
  }
  return best;
}

async function feedEntity(bot, entity, foodItem) {
  await bot.equip(foodItem, 'hand');
  try { await bot.lookAt(entity.position.offset(0, entity.height ? entity.height * 0.7 : 0.8, 0), true); } catch {}
  await bot.activateEntity(entity);
}

// Breeds one pair of `species`. No locking here — callers handle guards.
// Returns { success, babies } where babies = population delta after ~5 s.
async function breedPairOnce(bot, species, foodItem) {
  const pair = [];
  for (const entity of Object.values(bot.entities)) {
    if (!entity || !entity.isValid || entity.type !== 'mob') continue;
    if (entity.name !== species) continue;
    if (entity.position.distanceTo(bot.entity.position) > 32) continue;
    pair.push(entity);
    if (pair.length === 2) break;
  }
  // nearest two
  pair.sort((a, b) =>
    a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position));
  if (pair.length < 2) return { success: false, babies: 0, reason: 'need two animals' };

  const { goals } = require('mineflayer-pathfinder');
  const before = countSpeciesNearby(bot, species, 24);

  for (const animal of pair) {
    try {
      await bot.pathfinder.goto(new goals.GoalNear(animal.position.x, animal.position.y, animal.position.z, 2.2));
    } catch (_) { /* walk as close as possible */ }
    const fresh = bot.entities[animal.id];
    if (!fresh || !fresh.isValid) return { success: false, babies: 0, reason: 'animal moved away' };
    await feedEntity(bot, fresh, foodItem);
    await new Promise(resolve => setTimeout(resolve, 400));
  }

  // Wait for love mode -> baby (population increase), up to ~6 s
  for (let i = 0; i < 12; i++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    const nowCount = countSpeciesNearby(bot, species, 24);
    if (nowCount > before) return { success: true, babies: nowCount - before };
  }
  // Animals may already be on cooldown — not an error worth failing on
  return { success: false, babies: 0, reason: 'no baby yet (cooldown?)' };
}

/**
 * Breed animals: feeds a breeding pair their food until babies spawn.
 * Shares the hunt single-flight guard and 'hunt' coordinator owner so it can
 * never run at the same time as a hunt.
 */
async function breedAnimals(bot, options = {}) {
  const mobFilterRaw = options.mob ? resolveMobName(options.mob) : undefined;
  if (options.mob && mobFilterRaw == null &&
      !['any', 'animal', 'animals', 'some', 'all'].includes(String(options.mob).toLowerCase())) {
    return { success: false, reason: `can't breed "${options.mob}". Breedable: ${Object.keys(BREED_FOODS).join(', ')}` };
  }

  if (bot._huntState?.active) {
    return { success: false, reason: 'hunt/breeding already running' };
  }

  const pairsWanted = Math.max(1, Math.min(parseInt(options.pairs || options.count, 10) || 1, 5));
  const silent = !!options.silent;
  const deadline = Date.now() + (options.maxDurationMs || pairsWanted * 20000 + 10000);

  // Same lock family as hunting (owner 'hunt', priority survive)
  const HUNT_PRIORITY = bot.brainPriorities?.survive || 30;
  let token = null;
  if (bot.brainCoordinator) {
    token = bot.brainCoordinator.acquire('hunt', HUNT_PRIORITY, 12000);
    if (!token) return { success: false, reason: 'brain busy with higher priority task' };
  }

  const initialTask = bot._currentTask;
  bot._huntState = { active: true, targetId: null, kills: 0, startedAt: Date.now(), breeding: true };

  let babiesTotal = 0;
  let lastReason = 'done';

  try {
    for (let i = 0; i < pairsWanted; i++) {
      if (Date.now() > deadline) { lastReason = 'out of time'; break; }
      if (initialTask != null && bot._currentTask !== initialTask) { lastReason = 'cancelled'; break; }
      if (bot.health <= 8) { lastReason = 'low health'; break; }

      if (bot.brainCoordinator && token == null) {
        token = bot.brainCoordinator.acquire('hunt', HUNT_PRIORITY, 12000);
      }

      const species = mobFilterRaw ?? pickBestBreedingSpecies(bot);
      if (!species) { lastReason = 'no breedable animals with food nearby'; break; }
      const food = findBreedFood(bot, species);
      if (!food) { lastReason = `no ${BREED_FOODS[species].join('/')} to breed ${species}s`; break; }

      if (!silent) bot.chat(`Breeding ${species}s with ${food.name}...`);
      const result = await breedPairOnce(bot, species, food);
      babiesTotal += result.babies;
      if (!result.success) {
        lastReason = result.reason;
        if (result.reason === 'need two animals') break;
      } else if (!silent) {
        bot.chat(`❤️ A baby ${species} was born!`);
      }
    }

    if (!silent && babiesTotal === 0 && !['cancelled'].includes(lastReason)) {
      bot.chat(`Breeding stopped: ${lastReason}.`);
    } else if (!silent && babiesTotal > 0) {
      bot.chat(`Breeding done — ${babiesTotal} new bab${babiesTotal > 1 ? 'ies' : 'y'}!`);
    }

    return { success: babiesTotal > 0, babies: babiesTotal, reason: lastReason };
  } finally {
    bot.clearControlStates();
    bot._huntState = { active: false, targetId: null, kills: 0, startedAt: 0 };
    if (token != null) bot.brainCoordinator?.release('hunt', token);
  }
}

function huntReport(bot) {
  const lines = [];
  lines.push(`Hunt Report | Health: ${Math.round(bot.health)}/20 | Food: ${bot.food}/20`);

  const meatCounts = MEAT_NAMES.map(name => `${name} x${countItem(bot, name)}`)
    .filter(part => !part.endsWith('x0'));
  lines.push(meatCounts.length > 0 ? `Meat: ${meatCounts.join(', ')}` : 'Meat: none');

  const nearby = {};
  for (const entity of Object.values(bot.entities)) {
    if (!entity || !entity.isValid || entity.type !== 'mob') continue;
    if (!HUNTABLE_MOBS.includes(entity.name)) continue;
    if (entity.position.distanceTo(bot.entity.position) <= 32) {
      nearby[entity.name] = (nearby[entity.name] || 0) + 1;
    }
  }
  const nearbyText = Object.entries(nearby).map(([name, n]) => `${name} x${n}`).join(', ');
  lines.push(nearbyText ? `Nearby animals: ${nearbyText}` : 'No huntable animals within 32 blocks.');

  return lines.slice(0, 4);
}

/**
 * Hunt passive animals until `count` kills are made.
 * Safe to call from chat commands, LLM actions, or the cortex — all paths
 * share the single-flight guard and lock protocol.
 *
 * @param {import('mineflayer').Bot} bot
 * @param {object} [options]
 * @param {string|null} [options.mob=null] - specific animal or null for any
 * @param {number} [options.count=1] - animals to kill (1-10)
 * @param {boolean} [options.cook=true] - try to cook the meat afterwards
 * @param {boolean} [options.silent=false]
 * @param {number} [options.maxDistance=32]
 * @param {number} [options.maxDurationMs] - hard deadline (default count*25s+15s)
 */
async function huntAnimals(bot, options = {}) {
  const attackBrain = require('./attack');
  const { goals } = require('mineflayer-pathfinder');

  // ── Single-flight guard ──
  if (bot._huntState?.active) {
    return { success: false, reason: 'hunt already running' };
  }

  const mob = resolveMobName(options.mob) || null;
  if (options.mob && resolveMobName(options.mob) === null &&
      !['any', 'animal', 'animals', 'some', 'food', 'meat'].includes(String(options.mob).toLowerCase())) {
    return { success: false, reason: `unknown animal "${options.mob}". Huntable: ${HUNTABLE_MOBS.join(', ')}` };
  }

  const count = Math.max(1, Math.min(parseInt(options.count, 10) || 1, 10));
  const maxDistance = options.maxDistance || 32;
  const cook = options.cook !== false;
  const silent = !!options.silent;
  const deadline = Date.now() + (options.maxDurationMs || count * 25000 + 15000);

  // ── Claim the coordinator as owner 'hunt' ──
  // Priority: above mine(20)/idle chores, below eat(40)/combat(80)/stuck(100),
  // so emergencies always preempt us.
  const HUNT_PRIORITY = bot.brainPriorities?.survive || 30;
  let token = null;
  if (bot.brainCoordinator) {
    token = bot.brainCoordinator.acquire('hunt', HUNT_PRIORITY, 12000);
    if (!token) {
      return { success: false, reason: 'brain busy with higher priority task' };
    }
  }

  const initialTask = bot._currentTask;
  const before = countMeats(bot);
  bot._huntState = { active: true, targetId: null, kills: 0, startedAt: Date.now() };

  let kills = 0;
  let lastReason = 'done';

  try {
    if (!silent) {
      bot.chat(mob ? `Hunting ${mob}${count > 1 ? ` x${count}` : ''}...` : 'Going hunting...');
    }

    while (kills < count) {
      // ── Bail checks before every engagement ──
      if (Date.now() > deadline) { lastReason = 'out of time'; break; }
      if (initialTask != null && bot._currentTask !== initialTask) { lastReason = 'cancelled'; break; }
      if (bot.health <= 8) { lastReason = 'low health'; break; }

      // Re-claim the lock if combat released it after a previous kill
      if (bot.brainCoordinator && token == null) {
        token = bot.brainCoordinator.acquire('hunt', HUNT_PRIORITY, 12000);
      }

      const target = findHuntTarget(bot, { mob, maxDistance });
      if (!target) { lastReason = kills > 0 ? 'no more animals nearby' : 'no huntable animals nearby'; break; }

      // Ecology guard (autonomous hunts): never drive a species extinct —
      // breed a pair instead when the local population is low.
      if (options.ecologyGuard && !mob) {
        const population = countSpeciesNearby(bot, target.name, 32);
        if (population <= ECOLOGY_MIN_POPULATION) {
          const food = findBreedFood(bot, target.name);
          if (food) {
            if (!silent) bot.chat(`${target.name}s are scarce nearby (${population}) — breeding instead of hunting.`);
            const bred = await breedPairOnce(bot, target.name, food);
            if (bred.success && !silent) bot.chat(`❤️ Bred a baby ${target.name} — population recovering.`);
            if (bred.success) continue;
            lastReason = `${target.name} population too low to hunt (${population} left)`;
            break;
          }
        }
      }

      bot._huntState.targetId = target.id;

      const started = await attackBrain.startAttack(bot, target, { allowPassive: true });
      if (!started?.started) {
        lastReason = started?.reason || 'could not engage target';
        break;
      }

      // ── Wait for the kill, polling with graceful-bail checks ──
      const engagedAt = Date.now();
      let interrupted = false;
      while ((target.isValid) && Date.now() - engagedAt < 18000) {
        await sleep(300);

        // Combat was redirected (defense engaged a hostile) — leave it running!
        if (bot._combatState?.target && bot._combatState.target.id !== target.id) {
          lastReason = 'defense took over';
          interrupted = true;
          break;
        }
        if (initialTask != null && bot._currentTask !== initialTask) {
          lastReason = 'cancelled';
          interrupted = true;
          break;
        }
        if (bot.health <= 8) {
          lastReason = 'low health';
          interrupted = true;
          break;
        }
      }

      const killed = !interrupted && !target.isValid;

      if (interrupted) {
        // Never stop a defensive fight that isn't ours; just end the hunt.
        break;
      }

      attackBrain.stopAttack(bot, { silent: true });
      bot._huntState.targetId = null;

      if (killed) {
        kills++;
        bot._huntState.kills = kills;
        await collectDrops(bot, goals, 500, { maxDistance: 14, maxItems: 12, passes: 2 });
      } else {
        lastReason = 'target escaped or timed out';
      }
    }

    // ── Optional cooking through the shared cooking pipeline ──
    let cooked = false;
    if (cook && kills > 0) {
      try {
        const cookController = require('../cook');
        const cookResult = await cookController.cookBestFood(bot);
        cooked = !!(cookResult && cookResult.success);
      } catch (_) { /* cooking is best-effort */ }
    }

    const gained = diffMeats(before, countMeats(bot));

    if (!silent) {
      if (kills > 0) {
        const parts = [`Killed ${kills} animal${kills > 1 ? 's' : ''}`];
        if (gained.length > 0) parts.push(`collected: ${gained.join(', ')}`);
        if (cooked) parts.push('cooked the meat');
        if (lastReason !== 'done' && lastReason !== 'no more animals nearby') parts.push(`(${lastReason})`);
        bot.chat(`${parts.join('; ')}.`);
      } else if (lastReason !== 'cancelled') {
        bot.chat(`Hunt failed: ${lastReason}.`);
      }
    }

    return { success: kills > 0, kills, gained, cooked, reason: lastReason };
  } finally {
    // ── ALWAYS clean up — never leave state or locks behind ──
    // If combat now targets something other than our last animal, defense
    // took over mid-hunt: leave that defensive fight running untouched.
    const combatTargetId = bot._combatState?.target?.id || null;
    const defenseActive = !!(combatTargetId && bot._huntState?.targetId && combatTargetId !== bot._huntState.targetId);
    if (!defenseActive) {
      attackBrain.stopAttack(bot, { silent: true });
    }
    bot._huntState = { active: false, targetId: null, kills, startedAt: 0 };
    if (token != null) {
      bot.brainCoordinator?.release('hunt', token);
    }
  }
}

module.exports = {
  HUNTABLE_MOBS,
  MOB_ALIASES,
  MOB_TO_MEAT,
  MEAT_NAMES,
  BREED_FOODS,
  ECOLOGY_MIN_POPULATION,
  resolveMobName,
  findHuntTarget,
  countNearbyHuntable,
  countSpeciesNearby,
  findBreedFood,
  breedAnimals,
  huntReport,
  huntAnimals,
};
