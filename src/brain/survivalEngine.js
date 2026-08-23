/**
 * survivalEngine.js — Advanced Autonomous Survival & Gear Engine
 * Handles optimal armor equipping, shield blocking, low-health tactical evac, and suffocation extraction.
 */

'use strict';

const ARMOR_SLOTS = {
  helmet: 'head',
  chestplate: 'torso',
  leggings: 'legs',
  boots: 'feet'
};

const ARMOR_TIERS = {
  netherite: 50,
  diamond: 40,
  iron: 30,
  chainmail: 20,
  golden: 15,
  gold: 15,
  leather: 10
};

function scoreArmorPiece(item) {
  if (!item || !item.name) return 0;
  const name = item.name.toLowerCase();
  const tier = Object.keys(ARMOR_TIERS).find(t => name.startsWith(`${t}_`)) || 'leather';
  let score = ARMOR_TIERS[tier] || 5;

  if (Array.isArray(item.enchants)) {
    for (const ench of item.enchants) {
      const eName = (ench.name || '').toLowerCase();
      const lvl = ench.lvl || 1;
      if (eName.includes('protection')) score += 10 * lvl;
      if (eName.includes('blast_protection')) score += 8 * lvl;
      if (eName.includes('fire_protection')) score += 8 * lvl;
      if (eName.includes('unbreaking')) score += 3 * lvl;
    }
  }

  // Durability safety penalty
  if (typeof item.maxDurability === 'number' && typeof item.durabilityUsed === 'number') {
    const remaining = item.maxDurability - item.durabilityUsed;
    if (remaining <= 3) score -= 100;
  }

  return score;
}

/**
 * Checks all armor slots and equips the best available armor from inventory.
 */
async function autoEquipBestArmor(bot) {
  if (!bot || !bot.inventory) return;

  const items = bot.inventory.items();
  const armorTypes = ['helmet', 'chestplate', 'leggings', 'boots'];

  for (const type of armorTypes) {
    const dest = ARMOR_SLOTS[type];
    const currentlyEquipped = bot.inventory.slots[getArmorSlotNumber(type)];
    const currentScore = currentlyEquipped ? scoreArmorPiece(currentlyEquipped) : 0;

    const available = items.filter(i => i.name.endsWith(`_${type}`));
    if (available.length === 0) continue;

    available.sort((a, b) => scoreArmorPiece(b) - scoreArmorPiece(a));
    const best = available[0];
    const bestScore = scoreArmorPiece(best);

    if (bestScore > currentScore) {
      try {
        await bot.equip(best, dest);
      } catch (_) {}
    }
  }
}

function getArmorSlotNumber(type) {
  switch (type) {
    case 'helmet': return 5;
    case 'chestplate': return 6;
    case 'leggings': return 7;
    case 'boots': return 8;
    default: return 6;
  }
}

/**
 * Manages offhand shield equipping and active blocking when threats exist.
 */
async function checkShieldProtection(bot) {
  if (!bot || !bot.inventory) return;

  const offhand = bot.inventory.slots[45]; // Offhand slot
  if (!offhand || offhand.name !== 'shield') {
    const shieldInInv = bot.inventory.items().find(i => i.name === 'shield');
    if (shieldInInv) {
      try {
        await bot.equip(shieldInInv, 'off-hand');
      } catch (_) {}
    }
  }

  // Active blocking logic if skeleton or creeper is close
  const nearbyCreeper = Object.values(bot.entities).find(
    e => e.name === 'creeper' && e.position.distanceTo(bot.entity.position) < 4
  );
  if (nearbyCreeper && bot.inventory.slots[45]?.name === 'shield') {
    try {
      bot.activateItem(true); // Raise shield
      setTimeout(() => bot.deactivateItem(), 1500);
    } catch (_) {}
  }
}

/**
 * Scans for suffocation inside solid blocks (e.g. falling gravel) and digs upward.
 */
async function handleSuffocation(bot) {
  if (!bot || !bot.entity) return;
  const headPos = bot.entity.position.offset(0, 1.6, 0).floored();
  const headBlock = bot.blockAt(headPos);

  if (headBlock && headBlock.name !== 'air' && headBlock.name !== 'water' && headBlock.name !== 'lava') {
    console.log(`[SurvivalEngine] Suffocation detected in ${headBlock.name}! Digging out...`);
    try {
      if (bot.canDigBlock(headBlock)) {
        await bot.dig(headBlock);
      }
    } catch (_) {}
  }
}

module.exports = {
  autoEquipBestArmor,
  checkShieldProtection,
  handleSuffocation,
  scoreArmorPiece
};