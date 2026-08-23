/**
 * announcer.js — In-Game Task Achievement & Telemetry Announcer
 * Formats and broadcasts clean, engaging milestone announcements in chat.
 */

'use strict';

const ANNOUNCEMENT_COOLDOWNS = {};

function canAnnounce(key, cooldownMs = 10000) {
  const now = Date.now();
  const last = ANNOUNCEMENT_COOLDOWNS[key] || 0;
  if (now - last < cooldownMs) return false;
  ANNOUNCEMENT_COOLDOWNS[key] = now;
  return true;
}

/**
 * Announces a major achievement or milestone in chat.
 */
function announceMilestone(bot, type, details = {}) {
  if (!bot || !bot.chat) return;

  switch (type) {
    case 'tool_upgraded':
      if (canAnnounce(`tool_${details.itemName}`, 15000)) {
        const itemClean = (details.itemName || 'tool').replace(/_/g, ' ');
        bot.chat(`⚡ Upgraded gear: Crafted ${itemClean}!`);
      }
      break;

    case 'building_complete':
      if (canAnnounce(`build_${details.structureName}`, 20000)) {
        bot.chat(`🏗️ Completed structure: ${details.structureName || 'Building'}!`);
      }
      break;

    case 'landmark_saved':
      if (canAnnounce(`landmark_${details.name}`, 10000)) {
        bot.chat(`📍 Remembered location: "${details.name}" at (${details.x}, ${details.y}, ${details.z})`);
      }
      break;

    case 'boss_defeated':
      if (canAnnounce(`mob_${details.mobName}`, 12000)) {
        bot.chat(`⚔️ Defeated threat: ${details.mobName}!`);
      }
      break;

    case 'home_set':
      if (canAnnounce('home_set', 10000)) {
        bot.chat(`🏠 Home spawn recorded!`);
      }
      break;
  }
}

module.exports = {
  announceMilestone
};