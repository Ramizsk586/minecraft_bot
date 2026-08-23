// ─── Module: Spatial Finder & Complete Tree Feller ────────────────────────────
// Advanced 3D spatial block/item scanning, cluster/vein grouping, and complete
// top-to-bottom whole-tree felling.

'use strict';

const { Vec3 } = require('vec3');
const { goals } = require('mineflayer-pathfinder');
const { sleep, collectDrops } = require('../../utils');
const { resolveItemName } = require('./itemNameResolver');
const miningRules = require('../../brain/miningRules');

const BLOCK_CATEGORIES = {
  ores: [
    'coal_ore', 'deepslate_coal_ore',
    'iron_ore', 'deepslate_iron_ore',
    'gold_ore', 'deepslate_gold_ore', 'nether_gold_ore',
    'diamond_ore', 'deepslate_diamond_ore',
    'copper_ore', 'deepslate_copper_ore',
    'lapis_ore', 'deepslate_lapis_ore',
    'redstone_ore', 'deepslate_redstone_ore',
    'emerald_ore', 'deepslate_emerald_ore',
    'nether_quartz_ore'
  ],
  logs: [
    'oak_log', 'spruce_log', 'birch_log', 'jungle_log',
    'acacia_log', 'dark_oak_log', 'mangrove_log', 'cherry_log',
    'crimson_stem', 'warped_stem',
    'stripped_oak_log', 'stripped_spruce_log', 'stripped_birch_log'
  ],
  crops: [
    'wheat', 'carrots', 'potatoes', 'beetroots',
    'melon', 'pumpkin', 'sugar_cane', 'sweet_berry_bush'
  ],
  workstations: [
    'crafting_table', 'furnace', 'blast_furnace', 'smoker',
    'anvil', 'chipped_anvil', 'damaged_anvil',
    'enchanting_table', 'brewing_stand', 'stonecutter',
    'loom', 'cartography_table', 'smithing_table', 'grindstone'
  ],
  containers: [
    'chest', 'trapped_chest', 'barrel', 'ender_chest',
    'shulker_box', 'white_shulker_box'
  ],
  lights: [
    'torch', 'wall_torch', 'lantern', 'soul_lantern',
    'glowstone', 'sea_lantern'
  ],
  fluids: ['water', 'lava']
};

/**
 * Resolves a query string into candidate block IDs/names.
 */
function resolveQueryBlocks(bot, query) {
  if (!query || !bot || !bot.registry) return [];
  const clean = query.trim().toLowerCase().replace(/\s+/g, '_');

  // Check predefined categories
  if (BLOCK_CATEGORIES[clean]) {
    return BLOCK_CATEGORIES[clean]
      .map(name => bot.registry.blocksByName[name]?.id)
      .filter(id => id != null);
  }

  // Single item/block resolution
  const resolved = resolveItemName(clean);
  const id = bot.registry.blocksByName[resolved]?.id || bot.registry.blocksByName[clean]?.id;
  return id != null ? [id] : [];
}

/**
 * Advanced 3D spatial scan for surrounding blocks and vein/cluster grouping.
 * @param {Object} bot
 * @param {string} query - Category ('ores', 'logs', 'crops') or block name ('iron_ore', 'chest')
 * @param {number} radius - Search radius (default 48)
 * @param {number} maxCount - Max blocks to retrieve (default 64)
 */
function findBlocksAndClusters(bot, query, radius = 48, maxCount = 64) {
  if (!bot || !bot.entity) return { query, totalBlocks: 0, clusters: [], nearestBlock: null };

  const matching = resolveQueryBlocks(bot, query);
  if (matching.length === 0) {
    return { query, totalBlocks: 0, clusters: [], nearestBlock: null };
  }

  const positions = bot.findBlocks({
    matching,
    maxDistance: radius,
    count: maxCount,
  });

  if (positions.length === 0) {
    return { query, totalBlocks: 0, clusters: [], nearestBlock: null };
  }

  const botPos = bot.entity.position;

  // Group positions into 3D contiguous clusters (veins / structures)
  // Uses Set-based O(1) neighbor lookup instead of O(n) iteration per BFS step
  const visited = new Set();
  const positionSet = new Set(positions.map(p => `${p.x},${p.y},${p.z}`));
  const positionMap = new Map(positions.map(p => [`${p.x},${p.y},${p.z}`, p]));
  const clusters = [];

  for (const pos of positions) {
    const key = `${pos.x},${pos.y},${pos.z}`;
    if (visited.has(key)) continue;

    const clusterBlocks = [];
    const queue = [pos];
    visited.add(key);

    while (queue.length > 0) {
      const current = queue.shift();
      clusterBlocks.push(current);

      // 3D 18-neighbor adjacency check (Manhattan distance ≤ 2)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            if (dx === 0 && dy === 0 && dz === 0) continue;
            if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 2) continue;
            const neighborKey = `${current.x + dx},${current.y + dy},${current.z + dz}`;
            if (!visited.has(neighborKey) && positionSet.has(neighborKey)) {
              visited.add(neighborKey);
              queue.push(positionMap.get(neighborKey));
            }
          }
        }
      }
    }

    // Calculate cluster centroid
    let sumX = 0, sumY = 0, sumZ = 0;
    for (const p of clusterBlocks) {
      sumX += p.x;
      sumY += p.y;
      sumZ += p.z;
    }
    const centroid = new Vec3(
      Math.round((sumX / clusterBlocks.length) * 10) / 10,
      Math.round((sumY / clusterBlocks.length) * 10) / 10,
      Math.round((sumZ / clusterBlocks.length) * 10) / 10
    );

    const nearestDistance = Math.round(botPos.distanceTo(centroid) * 10) / 10;
    const blockName = bot.blockAt(pos)?.name || query;

    clusters.push({
      blockName,
      count: clusterBlocks.length,
      centroid,
      nearestDistance,
      positions: clusterBlocks,
      isVein: clusterBlocks.length >= 2,
    });
  }

  // Sort clusters by distance to bot
  clusters.sort((a, b) => a.nearestDistance - b.nearestDistance);

  return {
    query,
    totalBlocks: positions.length,
    totalClusters: clusters.length,
    clusters,
    nearestBlock: positions[0] || null,
  };
}

/**
 * Scans surrounding dropped item entities and categorizes them by value.
 * @param {Object} bot
 * @param {number} radius
 */
function scanSurroundingItems(bot, radius = 24) {
  if (!bot || !bot.entities) return [];

  const botPos = bot.entity.position;
  const items = [];

  for (const entity of Object.values(bot.entities)) {
    if (!entity || entity.name !== 'item' || !entity.position) continue;
    const dist = botPos.distanceTo(entity.position);
    if (dist > radius) continue;

    items.push({
      id: entity.id,
      position: entity.position.clone(),
      distance: Math.round(dist * 10) / 10,
      entity,
    });
  }

  return items.sort((a, b) => a.distance - b.distance);
}

/**
 * 3D graph search to find ALL connected logs belonging to a single tree structure.
 * @param {Object} bot
 * @param {Object} rootBlock
 * @param {Array<string>} logTypes
 */
function findWholeTree3D(bot, rootBlock, logTypes = BLOCK_CATEGORIES.logs) {
  if (!rootBlock) return [];

  const visited = new Set();
  const queue = [rootBlock.position.clone()];
  const found = [];

  while (queue.length > 0 && found.length < 128) {
    const pos = queue.shift();
    const key = `${pos.x},${pos.y},${pos.z}`;
    if (visited.has(key)) continue;
    visited.add(key);

    const block = bot.blockAt(pos);
    if (!block || (!logTypes.includes(block.name) && !BLOCK_CATEGORIES.logs.includes(block.name))) continue;
    found.push(block);

    // 3D 26-neighbor adjacency check
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 2) continue;
          queue.push(pos.offset(dx, dy, dz));
        }
      }
    }
  }

  return found;
}


/**
 * Safely fells a FULL TREE completely (top-to-bottom) without abandoning floating wood.
 * Only aborts if a sudden dangerous threat is detected.
 * @param {Object} bot
 * @param {Object} rootBlock
 * @param {Object} options
 */
async function fellWholeTreeSafely(bot, rootBlock, options = {}) {
  if (!bot || !rootBlock) return { success: false, reason: 'no root block', choppedCount: 0 };

  const mineBrain = require('../../brain/mine');
  const { digSafely } = require('../../utils');

  // Threat check: if high threat, abort
  const initialThreat = mineBrain.scanThreatLevel(bot, options);
  if (initialThreat.level === 'high') {
    return { success: false, reason: 'area too dangerous', choppedCount: 0 };
  }

  const logType = rootBlock.name;
  console.log(`[SpatialFinder] 🪵 Starting FULL TREE felling at ${rootBlock.position} (${logType})...`);

  let totalChopped = 0;
  const maxPasses = 3;

  for (let pass = 1; pass <= maxPasses; pass++) {
    const logs = findWholeTree3D(bot, rootBlock);
    if (logs.length === 0) break;

    // Sort logs from TOP (highest Y) to BOTTOM (lowest Y)
    logs.sort((a, b) => b.position.y - a.position.y);

    let passChopped = 0;

    for (const logBlock of logs) {
      // Re-scan threat during chopping
      const liveThreat = mineBrain.scanThreatLevel(bot, options);
      if (liveThreat.level === 'high') {
        console.log(`[SpatialFinder] Tree felling interrupted by ${liveThreat.level} threat.`);
        return { success: totalChopped > 0, reason: `interrupted by ${liveThreat.level} threat`, choppedCount: totalChopped };
      }

      const freshLog = bot.blockAt(logBlock.position);
      if (!freshLog || (!BLOCK_CATEGORIES.logs.includes(freshLog.name) && freshLog.name !== logType)) continue;

      // Navigate ground position if far away
      const botPos = bot.entity.position;
      const horizDist = Math.sqrt(
        Math.pow(botPos.x - (freshLog.position.x + 0.5), 2) +
        Math.pow(botPos.z - (freshLog.position.z + 0.5), 2)
      );

      if (horizDist > 3.2) {
        try {
          await bot.pathfinder.goto(new goals.GoalNear(freshLog.position.x, botPos.y, freshLog.position.z, 2));
        } catch {}
      }

      // Check height reachability
      const vertDist = freshLog.position.y - botPos.y;
      let scaffoldPlaced = false;
      let scaffoldPos = null;

      if (vertDist > 3.8 && vertDist <= 7.0) {
        const scaffoldItem = bot.inventory.items().find(i => ['dirt', 'cobblestone', 'netherrack', 'oak_planks'].includes(i.name));
        if (scaffoldItem) {
          try {
            const placePos = botPos.floored();
            await bot.equip(scaffoldItem, 'hand');
            bot.setControlState('jump', true);
            await sleep(150);
            await bot.placeBlock(bot.blockAt(placePos.offset(0, -1, 0)), new Vec3(0, 1, 0));
            bot.setControlState('jump', false);
            scaffoldPlaced = true;
            scaffoldPos = placePos;
            await sleep(100);
          } catch {
            bot.setControlState('jump', false);
          }
        }
      }

      // Dig the log block cleanly
      try {
        const digRes = await digSafely(bot, freshLog, { emergency: false, requireDrops: true });
        if (digRes.success) {
          passChopped++;
          totalChopped++;
        }
      } catch (err) {
        console.log(`[SpatialFinder] Log dig error at ${freshLog.position}: ${err.message}`);
      }

      // If scaffolding was placed, clean it up on way down
      if (scaffoldPlaced && scaffoldPos) {
        try {
          const sBlock = bot.blockAt(scaffoldPos);
          if (sBlock && sBlock.name !== 'air') {
            await digSafely(bot, sBlock, { emergency: false, requireDrops: false });
          }
        } catch {}
      }

      if (passChopped % 3 === 0) {
        await collectDrops(bot, goals, 250, { maxDistance: 12, maxItems: 8, passes: 1 });
      }
    }

    if (passChopped === 0) break;
  }

  await collectDrops(bot, goals, 500, { maxDistance: 16, maxItems: 24, passes: 2 });

  console.log(`[SpatialFinder] ✅ Completed full tree felling (${totalChopped} logs chopped).`);
  return { success: totalChopped > 0, reason: totalChopped > 0 ? 'full tree chopped' : 'no logs chopped', choppedCount: totalChopped };
}

module.exports = {
  BLOCK_CATEGORIES,
  resolveQueryBlocks,
  findBlocksAndClusters,
  scanSurroundingItems,
  findWholeTree3D,
  fellWholeTreeSafely,
};

