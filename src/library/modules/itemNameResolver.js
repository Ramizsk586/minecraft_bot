/**
 * Resolve arbitrary user-provided item/block names and aliases to official Minecraft names.
 * @param {string} name - Input query
 * @returns {string} resolved standard Minecraft name
 */
let currentBot = null;

function init(bot) {
  currentBot = bot;
}

function resolveItemName(name) {
  if (!name) return '';
  const clean = name.trim().toLowerCase().replace(/\s+/g, '_');
  
  const aliases = {
    // Blocks & Stations
    'wood': 'oak_log',
    'log': 'oak_log',
    'logs': 'oak_log',
    'plank': 'oak_planks',
    'planks': 'oak_planks',
    'wooden_plank': 'oak_planks',
    'wooden_planks': 'oak_planks',
    'table': 'crafting_table',
    'workbench': 'crafting_table',
    'work_bench': 'crafting_table',
    'crafting': 'crafting_table',
    'crafting_table': 'crafting_table',
    'chest': 'chest',
    'furnace': 'furnace',
    'smoker': 'smoker',
    'blast_furnace': 'blast_furnace',
    'cobble': 'cobblestone',
    'stone': 'stone',
    'dirt': 'dirt',
    'grass': 'grass_block',
    'sand': 'sand',
    'wool': 'white_wool',
    'white_wool': 'white_wool',
    'bed': 'red_bed',
    'red_bed': 'red_bed',
    'white_bed': 'white_bed',

    // Tools & Explicit Tier Aliases
    'wood_pickaxe': 'wooden_pickaxe',
    'wood_pick': 'wooden_pickaxe',
    'wooden_pick': 'wooden_pickaxe',
    'wood_sword': 'wooden_sword',
    'wood_axe': 'wooden_axe',
    'wood_shovel': 'wooden_shovel',
    'wood_hoe': 'wooden_hoe',

    'stone_pick': 'stone_pickaxe',
    'stone_pickaxe': 'stone_pickaxe',
    'stone_sword': 'stone_sword',
    'stone_axe': 'stone_axe',
    'stone_shovel': 'stone_shovel',

    'iron_pick': 'iron_pickaxe',
    'iron_pickaxe': 'iron_pickaxe',
    'iron_sword': 'iron_sword',
    'iron_axe': 'iron_axe',
    'iron_shovel': 'iron_shovel',

    'diamond_pick': 'diamond_pickaxe',
    'diamond_pickaxe': 'diamond_pickaxe',
    'diamond_sword': 'diamond_sword',
    'diamond_axe': 'diamond_axe',

    'stick': 'stick',
    'sticks': 'stick',
    'torch': 'torch',
    'torches': 'torch',
    'shield': 'shield',
    'bucket': 'bucket',

    'sword': 'iron_sword',
    'pickaxe': 'iron_pickaxe',
    'axe': 'iron_axe',
    'shovel': 'iron_shovel',
    'hoe': 'iron_hoe',

    // Armor Aliases
    'helmet': 'iron_helmet',
    'chestplate': 'iron_chestplate',
    'leggings': 'iron_leggings',
    'boots': 'iron_boots',

    // Items / Materials
    'coal': 'coal',
    'charcoal': 'charcoal',
    'iron': 'iron_ingot',
    'iron_ingot': 'iron_ingot',
    'gold': 'gold_ingot',
    'gold_ingot': 'gold_ingot',
    'diamond': 'diamond',
    'diamonds': 'diamond',
    'raw_iron': 'raw_iron',
    'raw_gold': 'raw_gold',

    // Foods
    'beef': 'cooked_beef',
    'steak': 'cooked_beef',
    'meat': 'cooked_beef',
    'pork': 'cooked_porkchop',
    'porkchop': 'cooked_porkchop',
    'mutton': 'cooked_mutton',
    'chicken': 'cooked_chicken',
    'cod': 'cooked_cod',
    'fish': 'cooked_cod',
    'salmon': 'cooked_salmon',
    'bread': 'bread',
    'carrot': 'carrot',
    'potato': 'potato',
    'apple': 'apple'
  };

  // 1. Check static aliases first
  if (aliases[clean]) return aliases[clean];

  // 2. Query registry if available
  if (currentBot && currentBot.registry) {
    const registry = currentBot.registry;
    if (registry.itemsByName[clean] || registry.blocksByName[clean]) {
      return clean;
    }

    // Exact match with alphanumeric and underscores only
    const replaced = clean.replace(/[^a-z0-9_]/g, '');
    if (registry.itemsByName[replaced] || registry.blocksByName[replaced]) {
      return replaced;
    }

    // Singular/plural adjustment
    if (clean.endsWith('s')) {
      const singular = clean.slice(0, -1);
      if (registry.itemsByName[singular] || registry.blocksByName[singular]) {
        return singular;
      }
    }

    // Fuzzy matching / word overlap
    const allNames = [...Object.keys(registry.itemsByName), ...Object.keys(registry.blocksByName)];
    const parts = clean.split('_');
    let bestMatch = null;
    let maxOverlap = 0;
    
    for (const regName of allNames) {
      let score = 0;
      for (const part of parts) {
        if (regName.includes(part)) score++;
      }
      if (score > maxOverlap) {
        maxOverlap = score;
        bestMatch = regName;
      }
    }

    if (maxOverlap >= parts.length * 0.7 && bestMatch) {
      return bestMatch;
    }
  }

  return clean;
}

module.exports = {
  init,
  resolveItemName
};
