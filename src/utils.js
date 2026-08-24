// ─── Shared Utilities ─────────────────────────────────────────────────────────

const mcProtocol = require('minecraft-protocol');
const minecraftData = require('minecraft-data');
const miningRules = require('./brain/miningRules');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isSupportedMinecraftVersion(ver) {
  if (!ver || typeof ver !== 'string') return false;
  try {
    return !!minecraftData(ver);
  } catch {
    return false;
  }
}

function autoDetectVersion(host, port, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(null);
      }
    }, timeoutMs);

    mcProtocol.ping({ host: host || 'localhost', port: port || 25565, version: '1.20.1' }, (err, response) => {
      if (done) return;
      done = true;
      clearTimeout(timer);

      if (err || !response || !response.version) {
        return resolve(null);
      }

      const protocolVersion = response.version.protocol;
      if (protocolVersion != null) {
        const matchingList = minecraftData.postNettyVersionsByProtocolVersion?.pc?.[protocolVersion];
        if (matchingList && matchingList.length > 0) {
          for (const item of matchingList) {
            if (isSupportedMinecraftVersion(item.minecraftVersion)) {
              return resolve(item.minecraftVersion);
            }
          }
        }
      }

      const name = response.version.name || '';
      const matches = name.match(/((\d+\.)+\d+)/g);
      if (matches) {
        for (const ver of matches) {
          if (isSupportedMinecraftVersion(ver)) {
            return resolve(ver);
          }
        }
      }

      resolve(null);
    });
  });
}

async function resolveMinecraftVersion(host, port, userVersion) {
  const value = (userVersion || '').trim();
  if (value && value.toLowerCase() !== 'auto' && isSupportedMinecraftVersion(value)) {
    return value;
  }

  const detected = await autoDetectVersion(host, port);
  if (detected && isSupportedMinecraftVersion(detected)) {
    return detected;
  }

  return '1.20.1';
}

function normalizeMinecraftVersion(version) {
  const value = (version || '').trim();
  if (!value || value.toLowerCase() === 'auto') return false;
  if (isSupportedMinecraftVersion(value)) return value;
  return false;
}

function extractJson(raw) {
  const clean = raw.replace(/```json|```/g, '').trim();

  try {
    return JSON.parse(clean);
  } catch {
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('No JSON object found in model response');
    return JSON.parse(match[0]);
  }
}

// ─── Tool Selection Helpers ───────────────────────────────────────────────────

function compactChatMessage(message, maxLength = 96) {
  let text = String(message ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .trim();

  const replacements = [
    [/Something went wrong with my brain\. Try again!/i, 'Brain error. Try again.'],
    [/My AI brain returned an empty plan\..*/i, 'AI returned no plan.'],
    [/AI autonomy enabled\..*/i, 'AI autonomy: ON'],
    [/AI autonomy disabled\..*/i, 'AI autonomy: OFF'],
    [/Player is idle\. Cortex engaging autonomous survival mode\./i, 'Idle: survival ON.'],
    [/AI supervisor is choosing a safe autonomous goal\./i, 'AI choosing goal.'],
    [/Collecting dropped items nearby \((\d+) found\)\./i, 'Collecting drops: $1'],
    [/No useful trees nearby here\. Relocating toward a better biome\./i, 'No trees. Relocating.'],
    [/Enough starter materials collected\. Beginning base setup\./i, 'Starter base setup.'],
    [/Critical health \((\d+)\/20\)! Fleeing!/i, 'HP $1/20: fleeing.'],
    [/Crafting and managing armor upgrades\./i, 'Armor upgrade.'],
    [/Crafting a shield for safer combat\./i, 'Crafting shield.'],
    [/Gathering ([^ ]+) for this biome\.\.\./i, 'Gathering $1.'],
    [/No ([^ ]+) nearby.*searching\.\.\./i, 'No $1 nearby. Searching.'],
    [/Started cooking food\./i, 'Cooking food.'],
    [/Running a farming cycle\.\.\./i, 'Farming.'],
    [/Going to sleep\.\.\./i, 'Sleeping.'],
    [/Shelter complete\. Staying inside until dawn\./i, 'Shelter ready.'],
    [/Mining some ([^ ]+) for emergency shelter\.\.\./i, 'Mining $1 for shelter.'],
    [/No pickaxe.*going to chop ([^ ]+)\./i, 'Need pickaxe. Chopping $1.'],
    [/Mining ([^ ]+) to upgrade tools\.\.\./i, 'Mining $1 for tools.'],
    [/Upgrading to (.+)!/i, 'Upgrade: $1.'],
    [/Searching for (coal|iron ore)\.\.\./i, 'Searching: $1.'],
    [/Smelting complete\. Picking up furnace\.\.\./i, 'Smelting done.'],
    [/Morning! Leaving shelter\.\.\./i, 'Morning. Leaving shelter.'],
  ];

  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function installCompactChat(bot, options = {}) {
  if (!bot || bot._compactChatInstalled || typeof bot.chat !== 'function') return;

  const maxLength = Number.isFinite(options.maxLength) ? options.maxLength : 96;
  const originalChat = bot.chat.bind(bot);

  bot._compactChatInstalled = true;
  bot.chat = (message) => {
    const compact = compactChatMessage(message, maxLength);
    if (!compact) return undefined;
    return originalChat(compact);
  };
}

const TOOL_FOR_BLOCK = {
  // Pickaxe blocks
  stone: 'pickaxe', cobblestone: 'pickaxe', deepslate: 'pickaxe', cobbled_deepslate: 'pickaxe',
  granite: 'pickaxe', diorite: 'pickaxe', andesite: 'pickaxe', tuff: 'pickaxe', calcite: 'pickaxe',
  coal_ore: 'pickaxe', iron_ore: 'pickaxe', gold_ore: 'pickaxe',
  diamond_ore: 'pickaxe', emerald_ore: 'pickaxe', lapis_ore: 'pickaxe',
  redstone_ore: 'pickaxe', copper_ore: 'pickaxe', nether_quartz_ore: 'pickaxe', nether_gold_ore: 'pickaxe',
  deepslate_coal_ore: 'pickaxe', deepslate_iron_ore: 'pickaxe',
  deepslate_gold_ore: 'pickaxe', deepslate_diamond_ore: 'pickaxe',
  deepslate_emerald_ore: 'pickaxe', deepslate_lapis_ore: 'pickaxe',
  deepslate_redstone_ore: 'pickaxe', deepslate_copper_ore: 'pickaxe',
  raw_iron_block: 'pickaxe', raw_gold_block: 'pickaxe', raw_copper_block: 'pickaxe',
  iron_block: 'pickaxe', gold_block: 'pickaxe', diamond_block: 'pickaxe', netherite_block: 'pickaxe',
  obsidian: 'pickaxe', crying_obsidian: 'pickaxe', netherrack: 'pickaxe', basalt: 'pickaxe', polished_basalt: 'pickaxe', smooth_basalt: 'pickaxe',
  blackstone: 'pickaxe', polished_blackstone: 'pickaxe',
  sandstone: 'pickaxe', red_sandstone: 'pickaxe',
  bricks: 'pickaxe', nether_bricks: 'pickaxe', stone_bricks: 'pickaxe',
  end_stone: 'pickaxe', purpur_block: 'pickaxe',
  terracotta: 'pickaxe', prismarine: 'pickaxe',
  furnace: 'pickaxe', blast_furnace: 'pickaxe', smoker: 'pickaxe', anvil: 'pickaxe',
  // Axe blocks
  oak_log: 'axe', spruce_log: 'axe', birch_log: 'axe',
  jungle_log: 'axe', acacia_log: 'axe', dark_oak_log: 'axe',
  mangrove_log: 'axe', cherry_log: 'axe', crimson_stem: 'axe', warped_stem: 'axe',
  oak_planks: 'axe', spruce_planks: 'axe', birch_planks: 'axe',
  jungle_planks: 'axe', acacia_planks: 'axe', dark_oak_planks: 'axe',
  mangrove_planks: 'axe', cherry_planks: 'axe', crimson_planks: 'axe', warped_planks: 'axe',
  crafting_table: 'axe', chest: 'axe', barrel: 'axe', trapped_chest: 'axe',
  bookshelf: 'axe', chiseled_bookshelf: 'axe',
  // Shovel blocks
  dirt: 'shovel', grass_block: 'shovel', sand: 'shovel',
  gravel: 'shovel', clay: 'shovel', soul_sand: 'shovel',
  soul_soil: 'shovel', red_sand: 'shovel', podzol: 'shovel',
  mycelium: 'shovel', mud: 'shovel', muddy_mangrove_roots: 'shovel', snow: 'shovel',
  snow_block: 'shovel', farmland: 'shovel', dirt_path: 'shovel',
  // Hoe blocks
  hay_block: 'hoe', dried_kelp_block: 'hoe',
  target: 'hoe', shroomlight: 'hoe', nether_wart_block: 'hoe', warped_wart_block: 'hoe',
  sponge: 'hoe', wet_sponge: 'hoe', sculk: 'hoe', sculk_catalyst: 'hoe', sculk_vein: 'hoe',
  // Shears
  cobweb: 'shears', vine: 'shears', glow_lichen: 'shears',
};

const TOOL_TIERS = ['netherite', 'diamond', 'iron', 'golden', 'stone', 'wooden'];

function inferPreferredToolType(blockName = '') {
  if (TOOL_FOR_BLOCK[blockName]) return TOOL_FOR_BLOCK[blockName];
  return miningRules.inferBlockToolType(blockName);
}

/**
 * Checks if the bot is in a dangerous or emergency situation (drowning, lava, low health, active combat).
 */
function isEmergencySituation(bot, options = {}) {
  if (options.emergency || options.force) return true;
  if (!bot || !bot.entity) return false;

  const isDrowning = typeof bot.oxygenLevel === 'number' && bot.oxygenLevel < 12;
  const isInLava = bot.isInLava || (bot.entity && bot.entity.isInLava);
  const isUnderAttack = !!(bot._combatState?.target || (bot.pvp && bot.pvp.target));
  const lowHealthEmergency = typeof bot.health === 'number' && bot.health <= 6;

  return isDrowning || isInLava || isUnderAttack || lowHealthEmergency;
}

/**
 * Find the best tool in inventory for a given block name using the Work-Based Tool Ranker System.
 * Returns the highest-rated inventory item or null.
 */
function findBestTool(bot, blockName) {
  if (!bot || !blockName) return null;
  const toolRanker = require('./brain/toolRanker');
  const bestTool = toolRanker.getBestToolForWork(bot, 'mining', { blockName });
  if (bestTool) return bestTool;

  const ranked = miningRules.rankInventoryToolsForBlock(bot, blockName);
  if (ranked.length > 0 && ranked[0].score > 0) {
    return ranked[0].item;
  }

  const toolType = inferPreferredToolType(blockName);
  if (toolType) {
    const fallback = bot.inventory.items().find(i => i.name.endsWith(`_${toolType}`) || i.name === toolType);
    if (fallback) return fallback;
  }

  return null;
}

function getSafeMiningCheck(bot, blockName, tool = null, options = {}) {
  const { requireDrops = true } = options;
  const check = miningRules.checkToolForBlock(tool, blockName);
  if (!check.canMine) return check;
  if (requireDrops && !check.willDrop) return check;
  return { ...check, canMine: true };
}

async function equipSafeToolForBlock(bot, blockName, options = {}) {
  let tempBlock = null;
  const registry = bot.registry;
  const blockInfo = registry.blocksByName[blockName.toLowerCase()];
  if (blockInfo) {
    const Block = require('prismarine-block')(bot.version);
    tempBlock = new Block(blockInfo.id, 0, 0);
  }

  if (tempBlock && bot.tool && typeof bot.tool.equipForBlock === 'function') {
    try {
      await bot.tool.equipForBlock(tempBlock);
    } catch (err) {
      console.warn(`[ToolEquip] Failed to auto-equip for ${blockName}:`, err.message);
    }
  } else {
    const tool = findBestTool(bot, blockName);
    if (tool) {
      try {
        await bot.equip(tool, 'hand');
      } catch (err) {
        return {
          tool: null,
          check: { canMine: false, willDrop: false, reason: `failed to equip ${tool.name}: ${err.message}` },
        };
      }
    }
  }

  const tool = bot.heldItem || null;
  const check = getSafeMiningCheck(bot, blockName, tool, options);
  return { tool, check };
}

async function digSafely(bot, block, options = {}) {
  if (!block || block.name === 'air' || block.name === 'cave_air' || block.name === 'void_air') {
    return { success: false, reason: 'no block to dig' };
  }

  const isEmergency = isEmergencySituation(bot, options);

  if (isEmergency) {
    console.log(`[DigSafely] ⚡ Emergency situation detected! Bypassing tool/drop checks for ${block.name}`);
    if (!bot.heldItem) {
      const anyTool = bot.inventory.items().find(i =>
        i.name.includes('pickaxe') || i.name.includes('axe') || i.name.includes('shovel') || i.name.includes('sword')
      );
      if (anyTool) {
        try { await bot.equip(anyTool, 'hand'); } catch {}
      }
    }

    if (!bot.canDigBlock(block)) {
      return { success: false, reason: `${block.name} is not diggable from here`, tool: bot.heldItem };
    }

    try {
      await bot.dig(block, true);
      return { success: true, reason: 'emergency_dig_success', tool: bot.heldItem };
    } catch (err) {
      return { success: false, reason: `emergency dig failed: ${err.message}`, tool: bot.heldItem };
    }
  }

  // Normal mode — proper tool priority & on-demand tool crafting
  let { tool, check } = await equipSafeToolForBlock(bot, block.name, { requireDrops: true, ...options });

  if ((!check.willDrop || !tool) && options.autoCraftTool !== false) {
    try {
      const craftBrain = require('./brain/craft');
      const craftedTool = await craftBrain.ensureToolForBlock(bot, block.name);
      if (craftedTool) {
        const recheck = await equipSafeToolForBlock(bot, block.name, { requireDrops: true, ...options });
        tool = recheck.tool;
        check = recheck.check;
      }
    } catch {}
  }

  if (!check.canMine || (options.requireDrops !== false && !check.willDrop)) {
    return { success: false, reason: check.reason, tool };
  }

  if (!bot.canDigBlock(block)) {
    return { success: false, reason: `${block.name} is not diggable from here`, tool };
  }

  await bot.dig(block, true);
  return { success: true, reason: check.reason, tool };
}

// ─── Food Priority ────────────────────────────────────────────────────────────

const FOOD_PRIORITY = [
  'enchanted_golden_apple', 'golden_apple', 'golden_carrot', 'cooked_sniffer_egg',
  'cooked_beef', 'cooked_porkchop', 'cooked_mutton', 'cooked_salmon',
  'cooked_cod', 'cooked_chicken', 'cooked_rabbit',
  'cooked_carrot', 'baked_apple', 'cooked_rotten_flesh',
  'roasted_pumpkin', 'roasted_poisonous_potato', 'cooked_turtle_egg',
  'roasted_brown_mushroom', 'roasted_red_mushroom',
  'bread', 'baked_potato', 'beetroot_soup', 'mushroom_stew',
  'pumpkin_pie', 'cake', 'cookie', 'melon_slice',
  'fried_egg', 'cooked_sweet_berries', 'cooked_tropical_fish',
  'cooked_spider_eye', 'cooked_beetroot', 'cooked_pufferfish',
  'cooked_glow_berries', 'roasted_melon_slice',
  'sweet_berries', 'apple', 'carrot', 'potato',
  'dried_kelp', 'beetroot',
  'raw_beef', 'raw_porkchop', 'raw_mutton', 'raw_chicken',
  'raw_cod', 'raw_salmon', 'raw_rabbit', 'tropical_fish',
  'rotten_flesh', 'spider_eye', 'egg', 'turtle_egg', 'sniffer_egg',
  'brown_mushroom', 'red_mushroom', 'pumpkin',
];

/**
 * Find the best food item in inventory.
 */
function findBestFood(bot) {
  const items = bot.inventory.items();
  for (const foodName of FOOD_PRIORITY) {
    const found = items.find(i => i.name === foodName);
    if (found) return found;
  }
  return null;
}

/**
 * Wait briefly then collect nearby dropped items by walking to them.
 */
function isDroppedItemEntity(entity) {
  if (!entity || !entity.isValid || !entity.position) return false;
  if (entity.name === 'item') return true;

  // Some mineflayer entity snapshots expose dropped items as generic objects
  // with item payload metadata instead of the literal name "item".
  return entity.type === 'object' && (
    entity.objectType === 'Item Stack' ||
    entity.displayName === 'Item' ||
    entity.username === 'Item' ||
    entity.metadata?.some?.(value => value && typeof value === 'object' && 'itemCount' in value)
  );
}

function getDroppedItemStack(entity, bot = null) {
  if (!isDroppedItemEntity(entity)) return null;

  const metadataEntry = entity.metadata?.find?.(value => value && typeof value === 'object' && 'itemCount' in value);
  if (metadataEntry) {
    const itemId = metadataEntry.itemId ?? metadataEntry.blockId ?? metadataEntry.id;
    const itemName = (bot?.registry?.items?.[itemId]?.name) || metadataEntry.name || entity.droppedItem?.name || null;
    return {
      name: itemName,
      count: metadataEntry.itemCount || metadataEntry.count || 1,
    };
  }

  const droppedItem = entity.droppedItem || entity.item || null;
  if (droppedItem) {
    return {
      name: droppedItem.name || (bot?.registry?.items?.[droppedItem.type]?.name) || null,
      count: droppedItem.count || 1,
    };
  }

  return {
    name: null,
    count: 1,
  };
}

async function collectDrops(bot, goals, waitMs = 600, options = {}) {
  const {
    maxDistance = 12,
    maxItems = 16,
    passes = 2,
  } = options;

  await sleep(waitMs);

  for (let pass = 0; pass < passes; pass++) {
    const nearby = Object.values(bot.entities)
      .filter(e => isDroppedItemEntity(e) && e.position.distanceTo(bot.entity.position) < maxDistance)
      .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position));

    if (nearby.length === 0) break;

    for (const item of nearby.slice(0, maxItems)) {
      try {
        await bot.pathfinder.goto(new goals.GoalNear(
          item.position.x, item.position.y, item.position.z, 1
        ));
      } catch {
        // item may have been picked up already
      }
      await sleep(200);
    }
  }
}

module.exports = {
  sleep,
  isSupportedMinecraftVersion,
  autoDetectVersion,
  resolveMinecraftVersion,
  normalizeMinecraftVersion,
  extractJson,
  compactChatMessage,
  installCompactChat,
  findBestTool,
  getSafeMiningCheck,
  equipSafeToolForBlock,
  digSafely,
  findBestFood,
  collectDrops,
  isDroppedItemEntity,
  getDroppedItemStack,
  TOOL_FOR_BLOCK,
  TOOL_TIERS,
  inferPreferredToolType,
  FOOD_PRIORITY,
};
