// ─── Brain: Homebase Module ──────────────────────────────────────────────────
// Bed/spawn-point memory. Records where the bot sleeps, survives restarts via
// the vectra long-term memory, and walks the bot home after death.
//
// Overlap safety: walking home claims coordinator owner 'home' (unique) and
// bails instantly if combat/stuck take over — same discipline as hunt/fishing.

'use strict';

const { Vec3 } = require('vec3');

function fmtPos(pos) {
  return `${Math.round(pos.x)}, ${Math.round(pos.y)}, ${Math.round(pos.z)}`;
}

// Called on the mineflayer 'sleep' event.
async function captureBedSpawn(bot) {
  const pos = bot.entity.position.floored();
  bot._bedLocation = new Vec3(pos.x, pos.y, pos.z);
  try {
    const memory = require('./memory');
    await memory.rememberLocation(
      'bed',
      pos,
      `Bot's bed/spawn point (auto-recorded on sleep at x=${pos.x}, y=${pos.y}, z=${pos.z})`
    );
  } catch (_) { /* memory is best-effort */ }
  bot.chat(`🛏️ Spawn point set (${fmtPos(pos)}).`);
}

// Manually set home from a chat command ("set home").
async function setHome(bot) {
  const pos = bot.entity.position.floored();
  bot._bedLocation = new Vec3(pos.x, pos.y, pos.z);
  try {
    const memory = require('./memory');
    await memory.rememberLocation('bed', pos, `Bot's home (set by owner at x=${pos.x}, y=${pos.y}, z=${pos.z})`);
  } catch (_) {}
  bot.chat(`🏠 Home is now ${fmtPos(pos)}.`);
}

async function findKnownBed(bot) {
  // 1. This-session memory
  if (bot._bedLocation) return bot._bedLocation;
  // 2. Long-term memory (survives restarts)
  try {
    const memory = require('./memory');
    const results = await memory.findLocation('bed');
    for (const result of results) {
      const c = result.parsedCoords;
      if (c && Number.isFinite(c.x)) return new Vec3(c.x, c.y, c.z);
    }
  } catch (_) {}
  return null;
}

/**
 * Walk back to the remembered bed/home after death (or on command).
 * Returns { success, reason }.
 */
async function returnToBed(bot, options = {}) {
  const { goals } = require('mineflayer-pathfinder');
  const bedPos = await findKnownBed(bot);

  if (!bedPos) {
    if (!options.silent) bot.chat('I don\'t have a bed yet — sleep in one first or say "set home".');
    return { success: false, reason: 'no known bed' };
  }

  if (bot.entity.position.distanceTo(bedPos) < 4) {
    if (!options.silent) bot.chat(`We're already home (${fmtPos(bedPos)}).`);
    return { success: true, reason: 'already home' };
  }

  // Claim 'home' lock — low priority so combat/stuck always preempt
  const HOME_PRIORITY = bot.brainPriorities?.mine || 20;
  let token = null;
  if (bot.brainCoordinator) {
    token = bot.brainCoordinator.acquire('home', HOME_PRIORITY, 15000);
    if (!token) {
      if (!options.silent) bot.chat('Can\'t go home right now — busy with something more urgent.');
      return { success: false, reason: 'busy' };
    }
  }

  const initialTask = bot._currentTask;

  if (!options.silent) bot.chat(`🏠 Heading home to my bed (${fmtPos(bedPos)})...`);

  try {
    // Walk with periodic lock renewal; bail if combat starts or task cancelled.
    await new Promise((resolve, reject) => {
      let walkTimeout;
      const finish = (err) => { clearTimeout(walkTimeout); clearInterval(renewTimer); err ? reject(err) : resolve(); };
      walkTimeout = setTimeout(() => finish(new Error('walk home timed out')), 90000);
      const renewTimer = setInterval(() => {
        if (bot.brainCoordinator && token != null) {
          bot.brainCoordinator.renew('home', token, 15000);
        }
        if (bot._combatState?.target) return finish(new Error('combat interrupted'));
        if (initialTask != null && bot._currentTask !== initialTask) return finish(new Error('cancelled'));
      }, 4000);
      bot.pathfinder.goto(new goals.GoalNear(bedPos.x, bedPos.y, bedPos.z, 2))
        .then(() => finish())
        .catch(err => finish(err));
    });
    if (!options.silent) bot.chat('🏠 Home safe.');
    return { success: true, reason: 'arrived' };
  } catch (err) {
    if (!options.silent) bot.chat(`Couldn't reach home: ${err.message}`);
    return { success: false, reason: err.message };
  } finally {
    bot.clearControlStates();
    if (token != null) bot.brainCoordinator?.release('home', token);
  }
}

module.exports = {
  captureBedSpawn,
  setHome,
  findKnownBed,
  returnToBed,
};
