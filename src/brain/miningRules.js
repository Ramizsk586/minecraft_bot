// ─── Mining Tool Intelligence ───────────────────────────────────────────────
// Knows which blocks require which tool + minimum tier to drop items.
// Used by the mining action to prevent wasting time breaking blocks bare-handed,
// and to auto-craft replacements when tools break mid-mining.

'use strict';

let currentBot = null;

function init(bot) {
  currentBot = bot;
}

// ─── Tool tier hierarchy (higher level = better) ────────────────────────────
// These are *mining levels* (Minecraft harvest tiers), not craft.js MATERIAL_TIERS
// which uses progression levels (1-6). Both systems are valid for their contexts:
//   mining level: hand=0, wooden/golden=1, stone=2, iron=3, diamond=4, netherite=5
//   craft level:  wooden=1, golden=1, stone=2, iron=4, diamond=5, netherite=6
const TIER_LEVELS = {
  hand:      0,
  wooden:    1,
  golden:    1, // Golden has same mining level as wooden
  stone:     2,
  iron:      3,
  diamond:   4,
  netherite: 5,
};

// Tiers ordered from best to worst (for upgrade checks)
const TIER_ORDER = ['netherite', 'diamond', 'iron', 'stone', 'golden', 'wooden'];

const NEVER_HARVEST_BLOCKS = new Set([
  'air', 'cave_air', 'void_air', 'water', 'lava',
  'bedrock', 'barrier', 'command_block', 'chain_command_block', 'repeating_command_block',
  'end_portal', 'end_portal_frame', 'nether_portal', 'structure_block', 'jigsaw',
]);

const SILK_TOUCH_REQUIRED_BLOCKS = new Set([
  'glass', 'glass_pane', 'tinted_glass',
  'ice', 'packed_ice', 'blue_ice', 'frosted_ice',
  'grass_block', 'mycelium', 'podzol',
  'bookshelf', 'ender_chest',
]);

const SHEARS_REQUIRED_BLOCKS = new Set([
  'vine', 'glow_lichen', 'cobweb',
  'oak_leaves', 'spruce_leaves', 'birch_leaves', 'jungle_leaves',
  'acacia_leaves', 'dark_oak_leaves', 'mangrove_leaves', 'cherry_leaves',
]);

// ─── Block → Required Tool + Minimum Tier ───────────────────────────────────
// If a block is NOT in this table, it can be mined by anything (dirt, wood, etc.)
// Format: { tool: 'pickaxe'|'axe'|'shovel'|'hoe'|'shears', minTier: 'wooden'|'stone'|'iron'|'diamond' }
//
// Minecraft rules:
//   - Blocks with a required tool will NOT drop anything if broken by hand or wrong tool
//   - Blocks with a minTier will NOT drop anything if the tool tier is lower
//   - Breaking still happens, just no drops (wasted time!)

const BLOCK_TOOL_REQUIREMENTS = {
  // ═══════════════════════════════════════════════════════════════════════════
  // PICKAXE REQUIRED — wooden+ tier minimum
  // ═══════════════════════════════════════════════════════════════════════════
  stone:              { tool: 'pickaxe', minTier: 'wooden' },
  cobblestone:        { tool: 'pickaxe', minTier: 'wooden' },
  cobblestone_slab:   { tool: 'pickaxe', minTier: 'wooden' },
  cobblestone_stairs: { tool: 'pickaxe', minTier: 'wooden' },
  cobblestone_wall:   { tool: 'pickaxe', minTier: 'wooden' },
  mossy_cobblestone:  { tool: 'pickaxe', minTier: 'wooden' },
  smooth_stone:       { tool: 'pickaxe', minTier: 'wooden' },
  stone_bricks:       { tool: 'pickaxe', minTier: 'wooden' },
  mossy_stone_bricks: { tool: 'pickaxe', minTier: 'wooden' },
  cracked_stone_bricks: { tool: 'pickaxe', minTier: 'wooden' },
  chiseled_stone_bricks: { tool: 'pickaxe', minTier: 'wooden' },
  bricks:             { tool: 'pickaxe', minTier: 'wooden' },
  sandstone:          { tool: 'pickaxe', minTier: 'wooden' },
  red_sandstone:      { tool: 'pickaxe', minTier: 'wooden' },
  netherrack:         { tool: 'pickaxe', minTier: 'wooden' },
  basalt:             { tool: 'pickaxe', minTier: 'wooden' },
  polished_basalt:    { tool: 'pickaxe', minTier: 'wooden' },
  smooth_basalt:      { tool: 'pickaxe', minTier: 'wooden' },
  blackstone:         { tool: 'pickaxe', minTier: 'wooden' },
  end_stone:          { tool: 'pickaxe', minTier: 'wooden' },
  end_stone_bricks:   { tool: 'pickaxe', minTier: 'wooden' },
  purpur_block:       { tool: 'pickaxe', minTier: 'wooden' },
  purpur_pillar:      { tool: 'pickaxe', minTier: 'wooden' },
  prismarine:         { tool: 'pickaxe', minTier: 'wooden' },
  dark_prismarine:    { tool: 'pickaxe', minTier: 'wooden' },
  terracotta:         { tool: 'pickaxe', minTier: 'wooden' },
  nether_bricks:      { tool: 'pickaxe', minTier: 'wooden' },
  red_nether_bricks:  { tool: 'pickaxe', minTier: 'wooden' },
  furnace:            { tool: 'pickaxe', minTier: 'wooden' },
  blast_furnace:      { tool: 'pickaxe', minTier: 'wooden' },
  smoker:             { tool: 'pickaxe', minTier: 'wooden' },
  stonecutter:        { tool: 'pickaxe', minTier: 'wooden' },
  grindstone:         { tool: 'pickaxe', minTier: 'wooden' },
  brewing_stand:      { tool: 'pickaxe', minTier: 'wooden' },
  cauldron:           { tool: 'pickaxe', minTier: 'wooden' },
  hopper:             { tool: 'pickaxe', minTier: 'wooden' },
  rail:               { tool: 'pickaxe', minTier: 'wooden' },
  powered_rail:       { tool: 'pickaxe', minTier: 'wooden' },
  detector_rail:      { tool: 'pickaxe', minTier: 'wooden' },
  activator_rail:     { tool: 'pickaxe', minTier: 'wooden' },
  lantern:            { tool: 'pickaxe', minTier: 'wooden' },
  soul_lantern:       { tool: 'pickaxe', minTier: 'wooden' },
  chain:              { tool: 'pickaxe', minTier: 'wooden' },
  iron_bars:          { tool: 'pickaxe', minTier: 'wooden' },
  deepslate:          { tool: 'pickaxe', minTier: 'wooden' },
  cobbled_deepslate:  { tool: 'pickaxe', minTier: 'wooden' },
  polished_deepslate: { tool: 'pickaxe', minTier: 'wooden' },
  deepslate_bricks:   { tool: 'pickaxe', minTier: 'wooden' },
  deepslate_tiles:    { tool: 'pickaxe', minTier: 'wooden' },
  tuff:               { tool: 'pickaxe', minTier: 'wooden' },
  calcite:            { tool: 'pickaxe', minTier: 'wooden' },
  dripstone_block:    { tool: 'pickaxe', minTier: 'wooden' },
  pointed_dripstone:  { tool: 'pickaxe', minTier: 'wooden' },
  copper_block:       { tool: 'pickaxe', minTier: 'wooden' },  // dropped by stone+, but breaks with any pickaxe
  cut_copper:         { tool: 'pickaxe', minTier: 'wooden' },

  // Ores — wooden pickaxe tier
  coal_ore:           { tool: 'pickaxe', minTier: 'wooden' },
  deepslate_coal_ore: { tool: 'pickaxe', minTier: 'wooden' },
  nether_quartz_ore:  { tool: 'pickaxe', minTier: 'wooden' },
  nether_gold_ore:    { tool: 'pickaxe', minTier: 'wooden' },

  // ═══════════════════════════════════════════════════════════════════════════
  // PICKAXE REQUIRED — stone+ tier minimum
  // ═══════════════════════════════════════════════════════════════════════════
  iron_ore:               { tool: 'pickaxe', minTier: 'stone' },
  deepslate_iron_ore:     { tool: 'pickaxe', minTier: 'stone' },
  copper_ore:             { tool: 'pickaxe', minTier: 'stone' },
  deepslate_copper_ore:   { tool: 'pickaxe', minTier: 'stone' },
  lapis_ore:              { tool: 'pickaxe', minTier: 'stone' },
  deepslate_lapis_ore:    { tool: 'pickaxe', minTier: 'stone' },
  raw_iron_block:         { tool: 'pickaxe', minTier: 'stone' },
  raw_copper_block:       { tool: 'pickaxe', minTier: 'stone' },
  iron_block:             { tool: 'pickaxe', minTier: 'stone' },
  lapis_block:            { tool: 'pickaxe', minTier: 'stone' },
  lightning_rod:          { tool: 'pickaxe', minTier: 'stone' },

  // ═══════════════════════════════════════════════════════════════════════════
  // PICKAXE REQUIRED — iron+ tier minimum
  // ═══════════════════════════════════════════════════════════════════════════
  gold_ore:               { tool: 'pickaxe', minTier: 'iron' },
  deepslate_gold_ore:     { tool: 'pickaxe', minTier: 'iron' },
  redstone_ore:           { tool: 'pickaxe', minTier: 'iron' },
  deepslate_redstone_ore: { tool: 'pickaxe', minTier: 'iron' },
  diamond_ore:            { tool: 'pickaxe', minTier: 'iron' },
  deepslate_diamond_ore:  { tool: 'pickaxe', minTier: 'iron' },
  emerald_ore:            { tool: 'pickaxe', minTier: 'iron' },
  deepslate_emerald_ore:  { tool: 'pickaxe', minTier: 'iron' },
  gold_block:             { tool: 'pickaxe', minTier: 'iron' },
  raw_gold_block:         { tool: 'pickaxe', minTier: 'iron' },
  diamond_block:          { tool: 'pickaxe', minTier: 'iron' },
  emerald_block:          { tool: 'pickaxe', minTier: 'iron' },
  redstone_block:         { tool: 'pickaxe', minTier: 'iron' },

  // ═══════════════════════════════════════════════════════════════════════════
  // PICKAXE REQUIRED — diamond+ tier minimum
  // ═══════════════════════════════════════════════════════════════════════════
  obsidian:               { tool: 'pickaxe', minTier: 'diamond' },
  crying_obsidian:        { tool: 'pickaxe', minTier: 'diamond' },
  respawn_anchor:         { tool: 'pickaxe', minTier: 'diamond' },
  netherite_block:        { tool: 'pickaxe', minTier: 'diamond' },
  ancient_debris:         { tool: 'pickaxe', minTier: 'diamond' },

  // ═══════════════════════════════════════════════════════════════════════════
  // SHEARS REQUIRED
  // ═══════════════════════════════════════════════════════════════════════════
  cobweb:                 { tool: 'shears', minTier: 'wooden' },

  // ═══════════════════════════════════════════════════════════════════════════
  // AXE speeds it up but hand works too — NO drop restriction
  // These are NOT required, just recommended. Omitted from this table.
  // ═══════════════════════════════════════════════════════════════════════════
};

// Also add terracotta color variants dynamically
const TERRACOTTA_COLORS = [
  'white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink',
  'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black',
];
for (const color of TERRACOTTA_COLORS) {
  BLOCK_TOOL_REQUIREMENTS[`${color}_terracotta`] = { tool: 'pickaxe', minTier: 'wooden' };
  BLOCK_TOOL_REQUIREMENTS[`${color}_glazed_terracotta`] = { tool: 'pickaxe', minTier: 'wooden' };
  BLOCK_TOOL_REQUIREMENTS[`${color}_concrete`] = { tool: 'pickaxe', minTier: 'wooden' };
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Get the tool requirement for a block.
 * @param {string} blockName - The block name (e.g., 'iron_ore')
 * @returns {{ tool: string, minTier: string } | null} - Requirements, or null if no tool needed
 */
/**
 * Determine the best tool type needed for a block (pickaxe/axe/shovel).
 * @param {string} blockName
 * @returns {string|null} - Tool type name, or null if none required
 */
function getRequiredToolType(blockName) {
  if (currentBot && currentBot.registry) {
    const registry = currentBot.registry;
    const blockInfo = registry.blocksByName[blockName.toLowerCase()];
    if (blockInfo && blockInfo.harvestTools) {
      const toolIds = Object.keys(blockInfo.harvestTools);
      if (toolIds.length > 0) {
        const firstToolId = toolIds[0];
        const name = registry.items[firstToolId]?.name || '';
        for (const type of ['pickaxe', 'axe', 'shovel', 'hoe', 'shears']) {
          if (name.endsWith(`_${type}`) || name === type) return type;
        }
      }
    }
  }
  const req = BLOCK_TOOL_REQUIREMENTS[blockName];
  if (req) return req.tool;
  // Final fallback: curated block knowledge base (wiki data + family rules)
  try {
    const kbReq = require('../library/blockKnowledge').getRequirement(blockName);
    if (kbReq && kbReq.tool) return kbReq.tool;
  } catch (_) { /* KB optional */ }
  return null;
}

/**
 * Determine the minimum tier name needed for a block.
 * @param {string} blockName
 * @returns {string|null} - Tier name (e.g., 'stone'), or null if none required
 */
function getMinimumTier(blockName) {
  if (currentBot && currentBot.registry) {
    const registry = currentBot.registry;
    const blockInfo = registry.blocksByName[blockName.toLowerCase()];
    if (blockInfo && blockInfo.harvestTools) {
      const toolIds = Object.keys(blockInfo.harvestTools);
      if (toolIds.length > 0) {
        const toolNames = toolIds.map(id => registry.items[id]?.name).filter(Boolean);
        for (const tier of [...TIER_ORDER].reverse()) {
          if (toolNames.some(name => name.startsWith(`${tier}_`))) {
            return tier;
          }
        }
      }
    }
  }
  const req = BLOCK_TOOL_REQUIREMENTS[blockName];
  if (req) return req.minTier;
  // Final fallback: curated block knowledge base (wiki data + family rules)
  try {
    const kbReq = require('../library/blockKnowledge').getRequirement(blockName);
    if (kbReq && kbReq.tool && kbReq.minTier) return kbReq.minTier;
  } catch (_) { /* KB optional */ }
  return null;
}

/**
 * Get the tool requirement for a block.
 * @param {string} blockName - The block name (e.g., 'iron_ore')
 * @returns {{ tool: string, minTier: string } | null} - Requirements, or null if no tool needed
 */
function getBlockRequirement(blockName) {
  const tool = getRequiredToolType(blockName);
  const minTier = getMinimumTier(blockName);
  if (tool) {
    return { tool, minTier: minTier || 'wooden' };
  }
  return null;
}

/**
 * Get the tier level number for a tool tier name.
 * @param {string} tier - e.g., 'wooden', 'stone', 'iron'
 * @returns {number} - 0 for hand, 1 for wooden, 2 for stone, etc.
 */
function getTierLevel(tier) {
  if (!tier) return 0;
  // Extract tier from tool name like 'stone_pickaxe' → 'stone'
  const tierName = tier.split('_')[0];
  return TIER_LEVELS[tierName] || 0;
}

/**
 * Check if a tool item meets the minimum tier requirement for a block.
 * @param {object|null} toolItem - The inventory item (mineflayer item), or null for hand
 * @param {string} blockName - The block name to mine
 * @returns {{ canMine: boolean, willDrop: boolean, reason: string }}
 */
function checkToolForBlock(toolItem, blockName) {
  if (NEVER_HARVEST_BLOCKS.has(blockName)) {
    return {
      canMine: false,
      willDrop: false,
      reason: `${blockName} should not be mined`,
    };
  }

  if (SILK_TOUCH_REQUIRED_BLOCKS.has(blockName)) {
    const hasSilkTouch = toolItem?.enchants?.some(e => e.name === 'silk_touch');
    if (!hasSilkTouch) {
      return {
        canMine: true,
        willDrop: false,
        reason: `${blockName} needs Silk Touch to drop itself`,
      };
    }
  }

  if (SHEARS_REQUIRED_BLOCKS.has(blockName) && toolItem?.name !== 'shears') {
    return {
      canMine: true,
      willDrop: false,
      reason: `${blockName} needs shears to drop safely`,
    };
  }

  if (currentBot && currentBot.registry) {
    const registry = currentBot.registry;
    const blockInfo = registry.blocksByName[blockName.toLowerCase()];
    if (blockInfo) {
      const Block = require('prismarine-block')(currentBot.version);
      const tempBlock = new Block(blockInfo.id, 0, 0);
      const itemId = toolItem ? toolItem.type : null;
      const willDrop = tempBlock.canHarvest(itemId);
      
      if (!willDrop) {
        return {
          canMine: true,
          willDrop: false,
          reason: `${blockName} requires a stronger tool than ${toolItem ? toolItem.name : 'hand'}`,
        };
      }

      return {
        canMine: true,
        willDrop: true,
        reason: `${toolItem ? toolItem.name : 'hand'} is sufficient`,
      };
    }
  }

  const req = getBlockRequirement(blockName);

  // No requirement → can mine with anything and items will drop
  if (!req) {
    return { canMine: true, willDrop: true, reason: 'no tool required' };
  }

  // No tool equipped
  if (!toolItem) {
    return {
      canMine: true,  // Can break block (slowly)
      willDrop: false, // But NO drops
      reason: `${blockName} requires a ${req.minTier}+ ${req.tool} to drop items`,
    };
  }

  const toolName = toolItem.name;

  // Check tool type match
  const isCorrectTool = toolName.endsWith(`_${req.tool}`) || toolName === req.tool;
  if (!isCorrectTool) {
    return {
      canMine: true,
      willDrop: false,
      reason: `${blockName} requires a ${req.tool}, not ${toolName}`,
    };
  }

  // Check tier level
  const tierName = toolName.replace(`_${req.tool}`, '');
  const toolLevel = TIER_LEVELS[tierName] || 0;
  const reqLevel = TIER_LEVELS[req.minTier] || 0;

  if (toolLevel < reqLevel) {
    return {
      canMine: true,
      willDrop: false,
      reason: `${blockName} requires ${req.minTier}+ ${req.tool}, but ${toolName} is too weak`,
    };
  }

  return {
    canMine: true,
    willDrop: true,
    reason: `${toolName} is sufficient for ${blockName}`,
  };
}

/**
 * Infers the preferred tool type from a block name using name-pattern heuristics.
 * Centralizes the duplicated inference logic used by rateToolForBlock, getNeededToolCraft,
 * and utils.js inferPreferredToolType.
 * @param {string} blockName
 * @returns {string|null} 'pickaxe'|'axe'|'shovel'|'hoe'|'shears'|null
 */
function inferBlockToolType(blockName) {
  const b = (blockName || '').toLowerCase();
  if (b.includes('log') || b.includes('wood') || b.includes('planks') || b.includes('stem') || b.includes('hyphae') || b.includes('chest') || b.includes('table') || b.includes('bookshelf') || b.includes('door') || b.includes('fence')) return 'axe';
  if (b.includes('dirt') || b.includes('grass') || b.includes('sand') || b.includes('gravel') || b.includes('clay') || b.includes('mud') || b.includes('snow') || b.includes('path') || b.includes('podzol')) return 'shovel';
  if (b.includes('leaves') || b.includes('hay') || b.includes('sponge') || b.includes('target') || b.includes('sculk') || b.includes('wart')) return 'hoe';
  if (b.includes('cobweb') || b.includes('vine') || b.includes('lichen') || b.includes('wool') || b.includes('seagrass')) return 'shears';
  if (b.includes('ore') || b.includes('stone') || b.includes('cobble') || b.includes('deepslate') || b.includes('brick') || b.includes('basalt') || b.includes('blackstone') || b.includes('netherrack') || b.includes('obsidian') || b.includes('amethyst')) return 'pickaxe';
  return null;
}

/**
 * Given a held tool (or null), determine the best tool to craft for mining a specific block.
 * Returns null if current tool is sufficient or if no upgrade is possible.
 * @param {object} bot - mineflayer bot
 * @param {string} blockName - Block being mined
 * @param {object|null} currentTool - Currently held tool item
 * @returns {{ toolType: string, reason: string } | null}
 */
function getNeededToolCraft(bot, blockName, currentTool) {
  const req = BLOCK_TOOL_REQUIREMENTS[blockName];

  // Figure out what tool type is needed
  let toolType;
  if (req) {
    toolType = req.tool;
  } else {
    toolType = inferBlockToolType(blockName);
    if (!toolType) return null; // No specific tool needed
  }

  // Can't craft shears through tiered system
  if (toolType === 'shears' || toolType === 'hoe') return null;

  // Check if current tool is the right type
  if (currentTool && currentTool.name.endsWith(`_${toolType}`)) {
    return null; // Already have the right tool type
  }

  return {
    toolType,
    reason: currentTool
      ? `${currentTool.name} broke or is wrong type — need ${toolType}`
      : `no tool equipped — need ${toolType} for ${blockName}`,
  };
}

/**
 * Pointing & Rating Engine for tools: calculates a numerical suitability score (0 - 5000)
 * for a specific tool item relative to a target block.
 * Higher score = more accurate and higher level tool for the job.
 * Non-tool/non-shears items always score 0.
 * @param {Object|null} item - Inventory item
 * @param {string} blockName - Target block
 * @returns {number} score
 */
function rateToolForBlock(item, blockName) {
  if (!item || !blockName) return 0;

  const itemName = item.name.toLowerCase();

  // Early exit: filter out non-tool items (food, blocks, materials, etc.)
  const isToolItem = itemName.endsWith('_pickaxe') || itemName.endsWith('_axe') ||
    itemName.endsWith('_shovel') || itemName.endsWith('_hoe') ||
    itemName.endsWith('_sword') || itemName === 'shears';
  if (!isToolItem) return 0;
  const req = getBlockRequirement(blockName);

  // Preferred tool type — use requirement if available, otherwise infer from block name
  let preferredTool = req ? req.tool : null;
  if (!preferredTool) {
    preferredTool = inferBlockToolType(blockName);
  }

  let score = 0;

  // 1. Tool Type Accuracy Matching
  if (preferredTool === 'shears' && itemName === 'shears') {
    score += 1500;
  } else if (preferredTool && (itemName.endsWith(`_${preferredTool}`) || itemName === preferredTool)) {
    score += 1000;
    if (req) {
      score += 1500; // Required tool bonus
    }
  } else if (preferredTool && !itemName.endsWith(`_${preferredTool}`)) {
    score -= 200; // Penalty for wrong tool category
  }

  // 2. Material Tier Level Points
  const tierName = itemName.split('_')[0];
  const tierLevel = TIER_LEVELS[tierName] || 0;
  score += tierLevel * 100;

  // 3. Minimum Required Tier Enforcement
  if (req && req.minTier) {
    const minLevel = TIER_LEVELS[req.minTier] || 0;
    if (tierLevel < minLevel) {
      score -= 4000; // Heavy penalty if tier is too weak to drop items
    } else {
      score += (tierLevel - minLevel + 1) * 200;
    }
  }

  // 4. Durability Protection Bonus/Penalty
  if (typeof item.durabilityUsed === 'number' && item.durabilityUsed > 0) {
    const maxDurability = item.maxDurability || 100;
    const remaining = maxDurability - item.durabilityUsed;
    if (remaining <= 3) {
      score -= 250;
    } else {
      score += 50;
    }
  } else {
    score += 50;
  }

  // 5. Enchantment Bonuses
  if (Array.isArray(item.enchants)) {
    for (const ench of item.enchants) {
      const eName = (ench.name || '').toLowerCase();
      const lvl = ench.lvl || 1;
      if (eName.includes('efficiency')) score += 40 * lvl;
      if (eName.includes('fortune') && blockName.includes('ore')) score += 60 * lvl;
      if (eName.includes('silk_touch')) score += 80;
    }
  }

  return Math.max(0, score);
}

/**
 * Ranks all available inventory items for a target block using the Pointing Engine.
 * Returns array sorted by highest score first.
 * @param {Object} bot
 * @param {string} blockName
 * @returns {Array<{ item: Object, score: number, name: string }>}
 */
function rankInventoryToolsForBlock(bot, blockName) {
  if (!bot || !bot.inventory) return [];
  const items = bot.inventory.items();

  const rated = items.map(item => {
    const score = rateToolForBlock(item, blockName);
    return {
      item,
      score,
      name: item.name,
    };
  });

  rated.sort((a, b) => b.score - a.score);
  return rated.filter(r => r.score > 0);
}


module.exports = {
  init,
  TIER_LEVELS,
  TIER_ORDER,
  NEVER_HARVEST_BLOCKS,
  SILK_TOUCH_REQUIRED_BLOCKS,
  SHEARS_REQUIRED_BLOCKS,
  BLOCK_TOOL_REQUIREMENTS,
  getBlockRequirement,
  getTierLevel,
  checkToolForBlock,
  getRequiredToolType,
  getMinimumTier,
  getNeededToolCraft,
  inferBlockToolType,
  rateToolForBlock,
  rankInventoryToolsForBlock,
};
