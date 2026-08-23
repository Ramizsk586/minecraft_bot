// ─── Brain: Fishing Module ───────────────────────────────────────────────────
// Casts a fishing rod into nearby water, reels on timeout, collects drops.
//
// Loop-overlap safety (same discipline as hunt.js):
//  - Single-flight guard via bot._fishingState
//  - Coordinator owner 'fishing' (unique string), renewed every cast
//  - Cancellation via bot._currentTask + deadline + health bail-outs
//
// Mechanics: cast = right-click with rod (bot.activateItem), fish bites after
// ~5-25 s, reel = activateItem again. Catch: cod/salmon (+treasure/junk).

'use strict';

const FISH_NAMES = ['cod', 'salmon', 'tropical_fish', 'pufferfish'];

function countFish(bot) {
  const counts = {};
  for (const name of FISH_NAMES) {
    counts[name] = bot.inventory.items()
      .filter(i => i.name === name)
      .reduce((sum, i) => sum + i.count, 0);
  }
  return counts;
}

function diffCounts(before, after) {
  const gained = [];
  for (const [name, count] of Object.entries(after)) {
    const delta = count - (before[name] || 0);
    if (delta > 0) gained.push(`${name} x${delta}`);
  }
  return gained;
}

// Finds a usable fishing spot: water block with air above it.
function findFishingSpot(bot, maxDistance = 32) {
  const waterId = bot.registry.blocksByName['water']?.id;
  if (waterId == null) return null;
  const positions = bot.findBlocks({ matching: waterId, maxDistance, count: 40 });
  for (const pos of positions) {
    const above = bot.blockAt(pos.offset(0, 1, 0));
    if (above && above.name === 'air') return pos;
  }
  return null;
}

async function ensureRod(bot) {
  let rod = bot.inventory.items().find(i => i.name === 'fishing_rod');
  if (rod) return rod;
  try {
    const craftBrain = require('./craft');
    await craftBrain.craft(bot, 'fishing_rod', 1, { silent: true });
  } catch (_) { /* best effort */ }
  return bot.inventory.items().find(i => i.name === 'fishing_rod') || null;
}

/**
 * Fish `count` times from the nearest water.
 * Safe to call from chat commands, LLM actions, or the cortex.
 */
async function fishNow(bot, options = {}) {
  const { goals } = require('mineflayer-pathfinder');
  const { collectDrops } = require('../utils');

  // ── Single-flight guard ──
  if (bot._fishingState?.active) {
    return { success: false, reason: 'already fishing' };
  }

  const count = Math.max(1, Math.min(parseInt(options.count, 10) || 3, 10));
  const silent = !!options.silent;
  const deadline = Date.now() + (options.maxDurationMs || count * 25000 + 15000);

  const spotPos = findFishingSpot(bot, options.maxDistance || 32);
  if (!spotPos) {
    return { success: false, reason: 'no water with open sky nearby' };
  }

  const rod = await ensureRod(bot);
  if (!rod) {
    return { success: false, reason: 'no fishing rod (need 3 sticks + 2 string)' };
  }

  // ── Claim the coordinator as owner 'fishing' ──
  const FISH_PRIORITY = bot.brainPriorities?.survive || 30;
  let token = null;
  if (bot.brainCoordinator) {
    token = bot.brainCoordinator.acquire('fishing', FISH_PRIORITY, 12000);
    if (!token) return { success: false, reason: 'brain busy with higher priority task' };
  }

  const initialTask = bot._currentTask;
  bot._fishingState = { active: true, startedAt: Date.now(), casts: 0 };

  const before = countFish(bot);
  let casts = 0;
  let lastReason = 'done';

  try {
    try {
      await bot.pathfinder.goto(new goals.GoalNear(spotPos.x, spotPos.y, spotPos.z, 4));
    } catch (_) { /* get as close as we can */ }

    const waterBlock = bot.blockAt(spotPos);
    if (!waterBlock) return { success: false, reason: 'water disappeared' };

    if (!silent) bot.chat('🎣 Casting...');

    while (casts < count) {
      // ── Bail checks before every cast ──
      if (Date.now() > deadline) { lastReason = 'out of time'; break; }
      if (initialTask != null && bot._currentTask !== initialTask) { lastReason = 'cancelled'; break; }
      if (bot.health <= 10) { lastReason = 'low health'; break; }

      if (bot.brainCoordinator && token == null) {
        token = bot.brainCoordinator.acquire('fishing', FISH_PRIORITY, 12000);
      }

      const freshWater = bot.blockAt(spotPos);
      if (!freshWater || freshWater.name !== 'water') { lastReason = 'water gone'; break; }

      try { await bot.lookAt(freshWater.position.offset(0.5, 0.8, 0.5), true); } catch {}
      try {
        await bot.equip(rod, 'hand');
        await bot.activateItem(); // cast the bobber
      } catch (err) {
        lastReason = `cast failed: ${err.message}`;
        break;
      }
      casts++;
      bot._fishingState.casts = casts;

      // Wait for a bite — random window like real fishing
      const waitMs = 5000 + Math.floor(Math.random() * 11000);
      const castStart = Date.now();
      let bailed = false;
      while (Date.now() - castStart < waitMs) {
        await new Promise(resolve => setTimeout(resolve, 300));
        if (initialTask != null && bot._currentTask !== initialTask) { lastReason = 'cancelled'; bailed = true; break; }
        if (bot.health <= 10) { lastReason = 'low health'; bailed = true; break; }
        // Combat took over → drop everything immediately
        if (bot._combatState?.target) { lastReason = 'combat interrupted'; bailed = true; break; }
        if (Date.now() > deadline) { lastReason = 'out of time'; bailed = true; break; }
      }

      // Reel in
      try { bot.deactivateItem(); } catch {}
      await new Promise(resolve => setTimeout(resolve, 400));
      await collectDrops(bot, goals, 600, { maxDistance: 6, maxItems: 6, passes: 2 });

      if (bailed) break;
    }

    const gained = diffCounts(before, countFish(bot));

    if (!silent) {
      if (casts > 0 && gained.length > 0) {
        bot.chat(`🎣 ${casts} cast${casts > 1 ? 's' : ''}, caught: ${gained.join(', ')}.`);
      } else if (casts > 0) {
        bot.chat(`🎣 ${casts} cast${casts > 1 ? 's' : ''}, nothing edible yet.`);
      } else {
        bot.chat(`Fishing failed: ${lastReason}.`);
      }
    }

    return { success: casts > 0 && gained.length > 0, casts, gained, reason: lastReason };
  } finally {
    try { bot.deactivateItem(); } catch {} // never leave the rod "in use"
    bot.clearControlStates();
    bot._fishingState = { active: false, startedAt: 0, casts: 0 };
    if (token != null) bot.brainCoordinator?.release('fishing', token);
  }
}

module.exports = {
  FISH_NAMES,
  findFishingSpot,
  fishNow,
};
