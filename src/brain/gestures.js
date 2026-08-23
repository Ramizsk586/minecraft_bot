/**
 * gestures.js — Human-like Body Language & Micro-Gestures Engine
 * Provides expressive physical behaviors to make the bot look and feel like a real human player.
 */

'use strict';

/**
 * Smoothly turns the bot's head to look at a target position or entity.
 */
async function lookAt(bot, targetPos, force = false) {
  if (!bot || !bot.entity || !targetPos) return;
  try {
    const pos = targetPos.x !== undefined ? targetPos : targetPos.position;
    if (!pos) return;
    const eyeHeight = targetPos.height ? targetPos.height * 0.85 : 1.6;
    const targetVector = new bot.registry.Vec3(pos.x, pos.y + eyeHeight, pos.z);
    await bot.lookAt(targetVector, force);
  } catch (_) {}
}

/**
 * Swings the bot's main arm (hand gesture for greeting, pointing, or starting a task).
 */
function swingArm(bot) {
  if (!bot || !bot.entity) return;
  try {
    bot.swingArm('right');
  } catch (_) {}
}

/**
 * Perform a brief crouch / sneak gesture (human nod / acknowledgment).
 * @param {Object} bot - Mineflayer bot
 * @param {number} durationMs - Duration to hold sneak state (default 350ms)
 */
async function crouchNod(bot, durationMs = 350) {
  if (!bot || !bot.entity) return;
  try {
    bot.setControlState('sneak', true);
    await new Promise(res => setTimeout(res, durationMs));
    bot.setControlState('sneak', false);
  } catch (_) {}
}

/**
 * Greets a nearby player with head alignment, arm swing, and brief nod.
 */
async function greetPlayer(bot, playerEntity) {
  if (!bot || !playerEntity) return;
  await lookAt(bot, playerEntity);
  swingArm(bot);
  await crouchNod(bot, 300);
}

module.exports = {
  lookAt,
  swingArm,
  crouchNod,
  greetPlayer
};