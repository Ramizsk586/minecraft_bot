// ─── Intelligent High Reach Mining & Scaffolding System ─────────────────────

const { Vec3 } = require('vec3');
const { sleep, digSafely, collectDrops } = require('../utils');

const DISPOSABLE_SCAFFOLD_BLOCKS = [
  'dirt', 'cobblestone', 'stone', 'netherrack', 'sandstone',
  'oak_planks', 'spruce_planks', 'birch_planks', 'jungle_planks',
  'acacia_planks', 'dark_oak_planks', 'mangrove_planks', 'cherry_planks',
  'deepslate_cobblestone', 'granite', 'diorite', 'andesite'
];

/**
 * Find disposable blocks in bot inventory suitable for temporary scaffolding.
 */
function findScaffoldBlockItem(bot) {
  const items = bot.inventory.items();
  for (const name of DISPOSABLE_SCAFFOLD_BLOCKS) {
    const found = items.find(i => i.name === name);
    if (found) return found;
  }
  return null;
}

/**
 * Find a nearby natural higher block position where the bot can stand to reach targetPos.
 */
function findNearbyHighGround(bot, targetPos) {
  const botPos = bot.entity.position.floored();
  let bestSpot = null;
  let minDistanceToBot = Infinity;

  const targetCenter = targetPos.offset(0.5, 0.5, 0.5);

  for (let dx = -4; dx <= 4; dx++) {
    for (let dz = -4; dz <= 4; dz++) {
      for (let dy = 1; dy <= 5; dy++) {
        const x = botPos.x + dx;
        const y = botPos.y + dy;
        const z = botPos.z + dz;

        const standBlockPos = new Vec3(x, y, z);
        const groundBlock = bot.blockAt(standBlockPos.offset(0, -1, 0));
        const feetBlock = bot.blockAt(standBlockPos);
        const headBlock = bot.blockAt(standBlockPos.offset(0, 1, 0));

        // Check if position is safe to stand on
        if (groundBlock && groundBlock.name !== 'air' && groundBlock.name !== 'water' && groundBlock.name !== 'lava' && groundBlock.name !== 'fire') {
          if ((!feetBlock || feetBlock.name === 'air' || feetBlock.name === 'cave_air') &&
              (!headBlock || headBlock.name === 'air' || headBlock.name === 'cave_air')) {
            const standEyePos = standBlockPos.offset(0.5, 1.62, 0.5);
            const reachDist = standEyePos.distanceTo(targetCenter);

            if (reachDist <= 4.3) {
              const distToBot = botPos.distanceTo(standBlockPos);
              if (distToBot < minDistanceToBot) {
                minDistanceToBot = distToBot;
                bestSpot = standBlockPos;
              }
            }
          }
        }
      }
    }
  }

  return bestSpot;
}



/**
 * Intelligent Reach & Mine:
 * 1. Tries direct reach.
 * 2. Tries finding nearby higher ground position.
 * 3. Builds temporary scaffold pillar underfoot if needed.
 * 4. Breaks target block.
 * 5. Cleans up / mines placed temporary scaffold blocks.
 */
async function smartDigHighBlock(bot, targetBlock, options = {}) {
  if (!targetBlock || targetBlock.name === 'air') {
    return { success: false, reason: 'no block to dig' };
  }

  const goals = require('mineflayer-pathfinder').goals;
  const botPos = bot.entity.position.clone();
  const targetPos = targetBlock.position.clone();
  const distance = botPos.distanceTo(targetPos.offset(0.5, 0.5, 0.5));

  // 1. Direct reach check (distance <= 4.5 and can dig)
  if (distance <= 4.5 && bot.canDigBlock(targetBlock)) {
    return await digSafely(bot, targetBlock, options);
  }

  console.log(`[HighReachMining] 🎯 Target block ${targetBlock.name} at ${targetPos} is high/out of reach (dist=${distance.toFixed(1)}m). Initiating intelligent reach strategy...`);

  // 2. High Ground Strategy: find higher natural position
  const highGround = findNearbyHighGround(bot, targetPos);
  if (highGround) {
    console.log(`[HighReachMining] 🏔️ Found higher ground position at ${highGround.x},${highGround.y},${highGround.z}. Moving there...`);
    try {
      await bot.pathfinder.goto(new goals.GoalBlock(highGround.x, highGround.y, highGround.z));
      await sleep(150);
      const freshTarget = bot.blockAt(targetPos);
      if (freshTarget && freshTarget.name !== 'air' && bot.canDigBlock(freshTarget)) {
        const digRes = await digSafely(bot, freshTarget, options);
        if (digRes.success) {
          console.log(`[HighReachMining] ✅ Mined ${targetBlock.name} from high ground!`);
          return digRes;
        }
      }
    } catch (err) {
      console.log(`[HighReachMining] Path to high ground failed: ${err.message}. Switching to scaffolding...`);
    }
  }

  // 3. Scaffolding Strategy: Pillar up using disposable blocks
  const scaffoldItem = findScaffoldBlockItem(bot);
  if (!scaffoldItem) {
    console.log(`[HighReachMining] ⚠️ No disposable blocks in inventory for scaffolding.`);
    try {
      await bot.pathfinder.goto(new goals.GoalNear(targetPos.x, targetPos.y, targetPos.z, 2));
      const freshTarget = bot.blockAt(targetPos);
      if (freshTarget && bot.canDigBlock(freshTarget)) {
        return await digSafely(bot, freshTarget, options);
      }
    } catch {}
    return { success: false, reason: 'out of reach and no scaffold blocks in inventory' };
  }

  const yDiff = targetPos.y - botPos.y;
  const pillarHeight = Math.min(Math.max(1, Math.ceil(yDiff - 3.2)), 4);
  console.log(`[HighReachMining] 🧱 Building temporary scaffold pillar (${pillarHeight} block(s) using ${scaffoldItem.name}) to reach ${targetBlock.name}...`);

  // Move close under or near target
  try {
    await bot.pathfinder.goto(new goals.GoalNear(targetPos.x, botPos.y, targetPos.z, 1));
  } catch {}

  const placedScaffoldPositions = [];
  let currentY = Math.floor(bot.entity.position.y);

  for (let h = 0; h < pillarHeight; h++) {
    const placePos = new Vec3(Math.floor(bot.entity.position.x), currentY + h, Math.floor(bot.entity.position.z));
    try {
      await bot.equip(scaffoldItem, 'hand');
      bot.setControlState('jump', true);
      await sleep(140);
      const groundBlock = bot.blockAt(placePos.offset(0, -1, 0));
      if (groundBlock && groundBlock.name !== 'air') {
        await bot.placeBlock(groundBlock, new Vec3(0, 1, 0));
        placedScaffoldPositions.push(placePos);
      }
      bot.setControlState('jump', false);
      await sleep(150);
    } catch (err) {
      bot.setControlState('jump', false);
      console.log(`[HighReachMining] Scaffold pillar step ${h + 1} notice: ${err.message}`);
    }
  }

  // Mine the high target block
  let digRes = { success: false, reason: 'dig_failed_from_scaffold' };
  try {
    const freshTarget = bot.blockAt(targetPos);
    if (freshTarget && freshTarget.name !== 'air') {
      await bot.lookAt(freshTarget.position.offset(0.5, 0.5, 0.5), true);
      await sleep(100);
      digRes = await digSafely(bot, freshTarget, options);
    }
  } catch (err) {
    console.log(`[HighReachMining] Digging target from scaffold error: ${err.message}`);
  }

  // 4. Clean up temporary scaffold blocks
  console.log(`[HighReachMining] 🧹 Cleaning up ${placedScaffoldPositions.length} temporary scaffold block(s)...`);
  for (let i = placedScaffoldPositions.length - 1; i >= 0; i--) {
    const sPos = placedScaffoldPositions[i];
    try {
      const sBlock = bot.blockAt(sPos);
      if (sBlock && sBlock.name !== 'air' && sBlock.name !== 'bedrock') {
        await bot.lookAt(sBlock.position.offset(0.5, 0.5, 0.5), true);
        await digSafely(bot, sBlock, { emergency: false, requireDrops: false });
        await sleep(100);
      }
    } catch (err) {
      console.log(`[HighReachMining] Cleanup notice at ${sPos}: ${err.message}`);
    }
  }

  try {
    await collectDrops(bot, goals, 300, { maxDistance: 6 });
  } catch {}

  return digRes;
}

module.exports = {
  findScaffoldBlockItem,
  findNearbyHighGround,
  smartDigHighBlock
};
