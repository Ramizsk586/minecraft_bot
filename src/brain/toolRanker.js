/**
 * toolRanker.js — Work-Based Dynamic Tool Ranking & Selection Engine
 * Evaluates and ranks inventory tools based on current work context (mining, combat, farming, shearing).
 */

'use strict';

const TIER_RATINGS = {
  netherite: 100,
  diamond: 85,
  iron: 70,
  stone: 50,
  golden: 40,
  gold: 40,
  wooden: 30,
  wood: 30
};

const BLOCK_MIN_TIER = {
  obsidian: 'diamond',
  crying_obsidian: 'diamond',
  ancient_debris: 'diamond',
  diamond_ore: 'iron',
  deepslate_diamond_ore: 'iron',
  emerald_ore: 'iron',
  deepslate_emerald_ore: 'iron',
  gold_ore: 'iron',
  deepslate_gold_ore: 'iron',
  redstone_ore: 'iron',
  deepslate_redstone_ore: 'iron',
  lapis_ore: 'stone',
  deepslate_lapis_ore: 'stone',
  iron_ore: 'stone',
  deepslate_iron_ore: 'stone',
  copper_ore: 'stone',
  deepslate_copper_ore: 'stone',
  coal_ore: 'wood',
  deepslate_coal_ore: 'wood'
};

const BLOCK_TOOL_TYPES = {
  stone: 'pickaxe',
  cobblestone: 'pickaxe',
  granite: 'pickaxe',
  diorite: 'pickaxe',
  andesite: 'pickaxe',
  deepslate: 'pickaxe',
  sandstone: 'pickaxe',
  dirt: 'shovel',
  coarse_dirt: 'shovel',
  grass_block: 'shovel',
  sand: 'shovel',
  red_sand: 'shovel',
  gravel: 'shovel',
  clay: 'shovel',
  soul_sand: 'shovel',
  soul_soil: 'shovel',
  mud: 'shovel',
  snow: 'shovel',
  oak_log: 'axe',
  spruce_log: 'axe',
  birch_log: 'axe',
  jungle_log: 'axe',
  acacia_log: 'axe',
  dark_oak_log: 'axe',
  mangrove_log: 'axe',
  cherry_log: 'axe',
  oak_planks: 'axe',
  spruce_planks: 'axe',
  birch_planks: 'axe',
  crafting_table: 'axe',
  chest: 'axe',
  cobweb: 'sword'
};

/**
 * Calculates a suitablity score for a specific item for a given work context.
 * @param {Object} item - Mineflayer Item object
 * @param {string} workType - 'mining' | 'combat' | 'farming' | 'shearing'
 * @param {Object} options - { blockName, targetEntity, distance }
 */
function scoreToolForWork(item, workType = 'mining', options = {}) {
  if (!item || !item.name) return { item, score: -10000, reason: 'Invalid item' };

  const name = item.name.toLowerCase();
  let score = 0;
  let reasons = [];

  let remainingDurability = 1000;
  if (typeof item.maxDurability === 'number' && typeof item.durabilityUsed === 'number') {
    remainingDurability = item.maxDurability - item.durabilityUsed;
  }
  if (remainingDurability <= 4) {
    return { item, score: -8000, reason: 'Nearly broken (durability safety)' };
  } else if (remainingDurability <= 15) {
    score -= 300;
    reasons.push('Low durability penalty');
  }

  if (workType === 'mining') {
    const blockName = (options.blockName || 'stone').toLowerCase();
    const inferredType = BLOCK_TOOL_TYPES[blockName] || (blockName.includes('ore') || blockName.includes('stone') ? 'pickaxe' : null);
    
    if (inferredType && (name.endsWith(`_${inferredType}`) || name === inferredType)) {
      score += 1500;
      reasons.push(`Correct tool category (${inferredType})`);
    } else if (inferredType && !name.endsWith(`_${inferredType}`)) {
      score -= 800;
      reasons.push(`Wrong tool category for ${blockName}`);
    }

    const tier = getMaterialTier(name);
    const tierScore = getTierLevel(tier);
    score += tierScore * 10;

    const requiredMinTier = BLOCK_MIN_TIER[blockName];
    if (requiredMinTier) {
      const minLevel = getTierLevel(requiredMinTier);
      if (tierScore < minLevel) {
        score -= 9000;
        reasons.push(`Insufficient tier for ${blockName} drops (requires ${requiredMinTier})`);
      } else {
        score += (tierScore - minLevel + 1) * 300;
      }
    }

    if (Array.isArray(item.enchants)) {
      for (const ench of item.enchants) {
        const eName = (ench.name || '').toLowerCase();
        const lvl = ench.lvl || 1;
        if (eName.includes('efficiency')) score += 150 * lvl;
        if (eName.includes('fortune') && blockName.includes('ore')) score += 200 * lvl;
        if (eName.includes('silk_touch')) score += 180;
        if (eName.includes('unbreaking')) score += 50 * lvl;
      }
    }
  } else if (workType === 'combat') {
    const dist = options.distance || 2;
    const targetName = (options.targetEntity?.name || options.targetName || '').toLowerCase();

    if (dist > 6 && (name === 'bow' || name === 'crossbow' || name === 'trident')) {
      score += 3000;
    } else if (name.endsWith('_sword')) {
      score += 2000;
    } else if (name.endsWith('_axe')) {
      score += 1600;
    } else if (name === 'trident' || name === 'mace') {
      score += 1800;
    } else {
      score -= 1000;
    }

    const tier = getMaterialTier(name);
    score += getTierLevel(tier) * 15;

    if (Array.isArray(item.enchants)) {
      for (const ench of item.enchants) {
        const eName = (ench.name || '').toLowerCase();
        const lvl = ench.lvl || 1;
        if (eName.includes('sharpness')) score += 200 * lvl;
        if (eName.includes('smite') && (targetName.includes('zombie') || targetName.includes('skeleton'))) score += 250 * lvl;
        if (eName.includes('fire_aspect')) score += 200 * lvl;
        if (eName.includes('power') && (name === 'bow' || name === 'crossbow')) score += 200 * lvl;
      }
    }
  } else if (workType === 'farming') {
    if (name.endsWith('_hoe')) {
      score += 3000 + getTierLevel(getMaterialTier(name)) * 10;
    } else {
      score -= 2000;
    }
  } else if (workType === 'shearing') {
    if (name === 'shears') score += 4000;
    else score -= 2000;
  }

  return { item, score, reason: reasons.join(', ') };
}

function rankToolsForWork(bot, workType = 'mining', options = {}) {
  if (!bot || !bot.inventory) return [];
  const items = bot.inventory.items();
  const scored = items.map(item => scoreToolForWork(item, workType, options));
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function getBestToolForWork(bot, workType = 'mining', options = {}) {
  const ranked = rankToolsForWork(bot, workType, options);
  if (ranked.length > 0 && ranked[0].score > 0) {
    return ranked[0].item;
  }
  return null;
}

async function equipBestToolForWork(bot, workType = 'mining', options = {}) {
  const bestTool = getBestToolForWork(bot, workType, options);
  if (bestTool) {
    const destination = (options.hand === 'offhand') ? 'off-hand' : 'hand';
    try {
      await bot.equip(bestTool, destination);
      return bestTool;
    } catch (_) {}
  }
  return null;
}

/**
 * Checks if a higher-ranked tool variant (e.g. stone_axe -> iron_axe -> diamond_axe) can be easily crafted from inventory materials,
 * crafts it if possible, and returns the upgraded item.
 */
async function checkAndCraftBetterTool(bot, toolCategory = 'pickaxe') {
  if (!bot || !bot.inventory) return null;
  const craftBrain = require('./craft');

  const owned = bot.inventory.items().filter(i => i.name.endsWith(`_${toolCategory}`));
  let bestOwnedTierLevel = 0;
  for (const item of owned) {
    const tier = getMaterialTier(item.name);
    const lvl = getTierLevel(tier);
    if (lvl > bestOwnedTierLevel) bestOwnedTierLevel = lvl;
  }

  const matCost = (toolCategory === 'shovel') ? 1 : (toolCategory === 'hoe') ? 2 : 3;

  // Check Diamond
  if (getTierLevel('diamond') > bestOwnedTierLevel) {
    const diamonds = craftBrain.countItem(bot, 'diamond');
    if (diamonds >= matCost) {
      console.log(`[toolRanker] Crafting upgrade: diamond_${toolCategory}`);
      const res = await craftBrain.craft(bot, `diamond_${toolCategory}`, 1, { silent: true });
      if (res.success) return bot.inventory.items().find(i => i.name === `diamond_${toolCategory}`);
    }
  }

  // Check Iron
  if (getTierLevel('iron') > bestOwnedTierLevel) {
    const ironIngots = craftBrain.countItem(bot, 'iron_ingot');
    if (ironIngots >= matCost) {
      console.log(`[toolRanker] Crafting upgrade: iron_${toolCategory}`);
      const res = await craftBrain.craft(bot, `iron_${toolCategory}`, 1, { silent: true });
      if (res.success) return bot.inventory.items().find(i => i.name === `iron_${toolCategory}`);
    }
  }

  // Check Stone
  if (getTierLevel('stone') > bestOwnedTierLevel) {
    const cobble = craftBrain.countAnyOf(bot, ['cobblestone', 'stone', 'deepslate_cobblestone', 'cobbled_deepslate']);
    if (cobble >= matCost) {
      console.log(`[toolRanker] Crafting upgrade: stone_${toolCategory}`);
      const res = await craftBrain.craft(bot, `stone_${toolCategory}`, 1, { silent: true });
      if (res.success) return bot.inventory.items().find(i => i.name === `stone_${toolCategory}`);
    }
  }

  // Check Wooden (if no tool owned at all)
  if (bestOwnedTierLevel === 0) {
    const woodCount = craftBrain.countAnyOf(bot, craftBrain.LOG_TYPES || []) + craftBrain.countAnyOf(bot, craftBrain.PLANK_TYPES || []);
    if (woodCount >= 2) {
      console.log(`[toolRanker] Crafting starter tool: wooden_${toolCategory}`);
      const res = await craftBrain.craft(bot, `wooden_${toolCategory}`, 1, { silent: true });
      if (res.success) return bot.inventory.items().find(i => i.name === `wooden_${toolCategory}`);
    }
  }

  return null;
}

/**
 * Ensures the highest possible ranked tool is present (crafting an upgraded variant if easy to make), then equips it.
 */
async function ensureBestToolAvailable(bot, workType = 'mining', options = {}) {
  let bestTool = getBestToolForWork(bot, workType, options);
  
  // Infer tool category
  let category = 'pickaxe';
  if (workType === 'mining') {
    const blockName = (options.blockName || 'stone').toLowerCase();
    category = BLOCK_TOOL_TYPES[blockName] || (blockName.includes('ore') || blockName.includes('stone') ? 'pickaxe' : 'pickaxe');
  } else if (workType === 'combat') {
    category = 'sword';
  } else if (workType === 'farming') {
    category = 'hoe';
  } else if (workType === 'shearing') {
    category = 'shears';
  }

  if (category !== 'shears') {
    const upgraded = await checkAndCraftBetterTool(bot, category);
    if (upgraded) bestTool = upgraded;
  }

  if (!bestTool) bestTool = getBestToolForWork(bot, workType, options);

  if (bestTool) {
    const destination = (options.hand === 'offhand') ? 'off-hand' : 'hand';
    try {
      await bot.equip(bestTool, destination);
      return bestTool;
    } catch (_) {}
  }
  return null;
}

module.exports = {
  scoreToolForWork,
  rankToolsForWork,
  getBestToolForWork,
  equipBestToolForWork,
  checkAndCraftBetterTool,
  ensureBestToolAvailable
};