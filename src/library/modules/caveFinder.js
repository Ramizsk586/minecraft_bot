// ─── Module: Cave, Ravine & Hole Finder & Safe Navigation Engine ─────────────────────
// Specialized in 3D terrain scanning, ravine identification, hole classification,
// safe path generation, detour computing, and ravine bridging/descent helpers.

'use strict';

const { Vec3 } = require('vec3');
const { goals } = require('mineflayer-pathfinder');

// Passable non-solid blocks
const PASSABLE_BLOCKS = new Set([
  'air', 'cave_air', 'void_air', 'water', 'short_grass', 'tall_grass',
  'fern', 'large_fern', 'vine', 'glow_lichen', 'snow', 'torch', 'wall_torch'
]);

const HAZARD_LIQUIDS = new Set(['lava', 'flowing_lava', 'fire', 'soul_fire']);

/**
 * Checks if a block is non-solid / passable.
 * @param {Object} block
 * @returns {boolean}
 */
function isPassable(block) {
  if (!block) return true;
  return PASSABLE_BLOCKS.has(block.name);
}

/**
 * Scans a vertical column downward from (x, y, z) to measure drop distance to solid floor.
 * @param {Object} bot - Mineflayer bot
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} maxScanDepth
 * @returns {{ dropDistance: number, floorBlock: Object|null, isLava: boolean, isVoid: boolean }}
 */
function scanVerticalColumn(bot, x, y, z, maxScanDepth = 25) {
  let dropDistance = 0;
  let floorBlock = null;
  let isLava = false;
  let isVoid = false;

  const minY = bot.game?.minY ?? -64;

  for (let dy = 1; dy <= maxScanDepth; dy++) {
    const checkY = Math.floor(y) - dy;
    if (checkY < minY) {
      isVoid = true;
      break;
    }
    const block = bot.blockAt(new Vec3(Math.floor(x), checkY, Math.floor(z)));
    if (!block || !isPassable(block)) {
      floorBlock = block;
      if (block && HAZARD_LIQUIDS.has(block.name)) {
        isLava = true;
      }
      break;
    }
    dropDistance++;
  }

  return { dropDistance, floorBlock, isLava, isVoid };
}

/**
 * Classifies terrain hazard severity at a specific coordinate.
 * @param {Object} bot
 * @param {Vec3} pos
 * @returns {{ level: 'safe'|'moderate'|'high'|'extreme'|'fatal', reason: string, dropDistance: number }}
 */
function classifyTerrainHazard(bot, pos) {
  if (!bot || !pos) return { level: 'safe', reason: 'none', dropDistance: 0 };
  const bx = Math.floor(pos.x);
  const by = Math.floor(pos.y);
  const bz = Math.floor(pos.z);

  const column = scanVerticalColumn(bot, bx, by, bz, 30);

  if (column.isLava) {
    return { level: 'fatal', reason: 'lava_pit', dropDistance: column.dropDistance };
  }
  if (column.isVoid) {
    return { level: 'fatal', reason: 'void_gap', dropDistance: column.dropDistance };
  }
  if (column.dropDistance >= 8) {
    return { level: 'extreme', reason: 'ravine_chasm', dropDistance: column.dropDistance };
  }
  if (column.dropDistance >= 4) {
    return { level: 'high', reason: 'sheer_cliff', dropDistance: column.dropDistance };
  }
  if (column.dropDistance >= 3) {
    return { level: 'moderate', reason: 'deep_hole', dropDistance: column.dropDistance };
  }

  return { level: 'safe', reason: 'solid_ground', dropDistance: column.dropDistance };
}


/**
 * Comprehensive 3D scan for nearby caves, ravines, and hazard pits around the bot.
 * @param {Object} bot - Mineflayer bot instance
 * @param {number} radius - Search radius (default 24)
 */
function scanCavesAndRavines(bot, radius = 24) {
  if (!bot || !bot.entity) return { ravines: [], caveEntrances: [], deepHoles: [], highRiskCount: 0, safeToSprint: true };

  const botPos = bot.entity.position;
  const bx = Math.floor(botPos.x);
  const by = Math.floor(botPos.y);
  const bz = Math.floor(botPos.z);

  const ravines = [];
  const caveEntrances = [];
  const deepHoles = [];
  let highRiskCount = 0;

  const step = 2; // Step size for performance
  for (let dx = -radius; dx <= radius; dx += step) {
    for (let dz = -radius; dz <= radius; dz += step) {
      const x = bx + dx;
      const z = bz + dz;

      const col = scanVerticalColumn(bot, x, by, z, 30);

      if (col.dropDistance >= 8) {
        highRiskCount++;
        ravines.push({
          position: new Vec3(x, by, z),
          depth: col.dropDistance,
          isLava: col.isLava,
        });
      } else if (col.dropDistance >= 3) {
        deepHoles.push({
          position: new Vec3(x, by, z),
          depth: col.dropDistance,
          isLava: col.isLava,
        });
      }

      // Check for subterranean cave openings (air space below surface with solid roof)
      if (by < 62 && col.dropDistance >= 4) {
        const roofBlock = bot.blockAt(new Vec3(x, by + 2, z));
        if (roofBlock && !isPassable(roofBlock)) {
          caveEntrances.push({
            position: new Vec3(x, by, z),
            depth: col.dropDistance,
          });
        }
      }
    }
  }

  return {
    ravines,
    caveEntrances,
    deepHoles,
    highRiskCount,
    safeToSprint: highRiskCount < 3,
  };
}

/**
 * Evaluates whether a proposed line of movement passes over an unsafe ravine, cliff, or hole.
 * @param {Object} bot
 * @param {Vec3} targetPos
 * @returns {{ safe: boolean, hazardPos: Vec3|null, reason: string }}
 */
function isPathTrajectorySafe(bot, targetPos) {
  if (!bot || !bot.entity || !targetPos) return { safe: true, hazardPos: null, reason: 'none' };

  const start = bot.entity.position;
  const dist = start.distanceTo(targetPos);
  const steps = Math.ceil(dist * 2);

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const checkPos = new Vec3(
      start.x + (targetPos.x - start.x) * t,
      start.y + (targetPos.y - start.y) * t,
      start.z + (targetPos.z - start.z) * t
    );

    const hazard = classifyTerrainHazard(bot, checkPos);
    if (hazard.level === 'extreme' || hazard.level === 'fatal' || hazard.level === 'high') {
      return {
        safe: false,
        hazardPos: checkPos,
        reason: `${hazard.reason} (depth=${hazard.dropDistance})`,
      };
    }
  }

  return { safe: true, hazardPos: null, reason: 'none' };
}

/**
 * Safely navigates around a detected ravine or cliff by finding intermediate perimeter waypoints.
 * @param {Object} bot
 * @param {Vec3} targetPos
 * @param {number} range
 */
async function navigateSafelyAroundRavines(bot, targetPos, range = 2) {
  if (!bot || !targetPos) return false;

  const trajectory = isPathTrajectorySafe(bot, targetPos);
  if (trajectory.safe) {
    const goal = new goals.GoalNear(targetPos.x, targetPos.y, targetPos.z, range);
    try {
      await bot.pathfinder.goto(goal);
      return true;
    } catch {
      return false;
    }
  }

  console.log(`[CaveFinder] Direct path to target contains ${trajectory.reason}. Computing safe detour...`);

  const hazard = trajectory.hazardPos || targetPos;
  const botPos = bot.entity.position;
  const dir = targetPos.minus(botPos).normalize();
  const perpLeft = new Vec3(-dir.z, 0, dir.x).scaled(6);
  const perpRight = new Vec3(dir.z, 0, -dir.x).scaled(6);

  const candidateDetours = [
    botPos.plus(perpLeft),
    botPos.plus(perpRight),
    hazard.plus(perpLeft),
    hazard.plus(perpRight),
  ];

  for (const detour of candidateDetours) {
    const checkDetour = isPathTrajectorySafe(bot, detour);
    if (checkDetour.safe) {
      try {
        console.log(`[CaveFinder] Navigating safe detour waypoint at (${Math.floor(detour.x)}, ${Math.floor(detour.y)}, ${Math.floor(detour.z)})`);
        await bot.pathfinder.goto(new goals.GoalNear(detour.x, detour.y, detour.z, 2));
        await bot.pathfinder.goto(new goals.GoalNear(targetPos.x, targetPos.y, targetPos.z, range));
        return true;
      } catch {}
    }
  }

  try {
    await bot.pathfinder.goto(new goals.GoalNear(targetPos.x, targetPos.y, targetPos.z, range));
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely bridges a narrow gap (1-2 blocks wide) across a ravine or hole using inventory building blocks.
 * @param {Object} bot
 * @param {Vec3} gapPos
 */
async function safeBridgeAcrossGap(bot, gapPos) {
  if (!bot || !gapPos) return false;

  const buildItems = bot.inventory.items().filter(item =>
    ['cobblestone', 'dirt', 'stone', 'netherrack', 'oak_planks', 'spruce_planks'].includes(item.name)
  );

  if (buildItems.length === 0) return false;
  const blockToUse = buildItems[0];

  try {
    await bot.equip(blockToUse, 'hand');
    bot.setControlState('sneak', true);

    await bot.lookAt(gapPos.offset(0, -1, 0), true);
    const referenceBlock = bot.blockAt(gapPos.offset(0, -1, 0));
    if (referenceBlock) {
      await bot.placeBlock(referenceBlock, new Vec3(0, 1, 0));
    }
    bot.setControlState('sneak', false);
    return true;
  } catch {
    bot.setControlState('sneak', false);
    return false;
  }
}

module.exports = {
  isPassable,
  scanVerticalColumn,
  classifyTerrainHazard,
  scanCavesAndRavines,
  isPathTrajectorySafe,
  navigateSafelyAroundRavines,
  safeBridgeAcrossGap,
};
