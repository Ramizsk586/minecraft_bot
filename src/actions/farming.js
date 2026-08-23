// ─── Farming & Food Automation ───────────────────────────────────────────────
// Mechanics reference (Minecraft wiki):
//  - Crops grow on random ticks. Wheat/carrots/potatoes: age 0-7, beetroot &
//    nether wart: age 0-3.
//  - Average seed->maturity on hydrated farmland in rows: ~24 min (wheat/
//    carrots/potatoes), ~10 min beetroot; ~48 min in solid fields; hours if dry.
//  - Water hydrates farmland within 4 blocks horizontally (diagonals count),
//    at the same Y or one above -> a single source covers a 9x9 field.
//  - Tools: hoe tills dirt/grass into farmland; crops break instantly by hand;
//    bone meal can be applied to growing crops to advance their age.

const { Vec3 } = require('vec3');
const { sleep, findBestFood, collectDrops, digSafely } = require('../utils');

// ─── Constants ───────────────────────────────────────────────────────────────

const HOE_NAMES = [
  'netherite_hoe', 'diamond_hoe', 'iron_hoe', 'golden_hoe', 'stone_hoe', 'wooden_hoe',
];

const CROP_MATURITY = {
  wheat: 7,
  carrots: 7,
  potatoes: 7,
  beetroots: 3,
  nether_wart: 3,
};

// Maps a crop BLOCK name to the seed/item used to replant it
const CROP_TO_SEED = {
  wheat: 'wheat_seeds',
  carrots: 'carrot',
  potatoes: 'potato',
  beetroots: 'beetroot_seeds',
  nether_wart: 'nether_wart',
};

// Maps a seed ITEM name to the crop BLOCK it grows
const SEED_TO_CROP = {
  wheat_seeds: 'wheat',
  carrot: 'carrots',
  potato: 'potatoes',
  beetroot_seeds: 'beetroots',
  nether_wart: 'nether_wart',
};

// Soil block each seed must be planted on
const SEED_TO_SOIL = {
  wheat_seeds: 'farmland',
  carrot: 'farmland',
  potato: 'farmland',
  beetroot_seeds: 'farmland',
  nether_wart: 'soul_sand',
};

// Short human-readable growth-time estimates used in status reports
const GROWTH_TIME_SHORT = {
  wheat: '~24-31 min hydrated',
  carrots: '~24-31 min hydrated',
  potatoes: '~24-31 min hydrated',
  beetroots: '~10 min hydrated',
  nether_wart: '~34 min',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function findHoe(bot) {
  // Durability-aware: prefer higher tier + healthiest hoe; skip nearly-broken ones
  try {
    const durability = require('../brain/durability');
    const usable = durability.findBestUsable(bot, ['_hoe']);
    if (usable) return usable;
  } catch (_) { /* fall through to legacy scan */ }
  const items = bot.inventory.items();
  for (const hoeName of HOE_NAMES) {
    const found = items.find(i => i.name === hoeName);
    if (found) return found;
  }
  return null;
}

// Tries to craft a hoe from what we own (planks/sticks or better tiers)
async function craftHoeIfPossible(bot) {
  try {
    const craftBrain = require('../brain/craft');
    await craftBrain.craftBestTiered(bot, 'hoe', 1, { silent: true });
  } catch (_) { /* best effort */ }
  return findHoe(bot);
}

function findItemByName(bot, name) {
  return bot.inventory.items().find(i => i.name === name) || null;
}

function countItemByName(bot, name) {
  return bot.inventory.items()
    .filter(i => i.name === name)
    .reduce((sum, i) => sum + i.count, 0);
}

async function navigateNear(bot, goals, pos, range = 3) {
  try {
    await bot.pathfinder.goto(new goals.GoalNear(pos.x, pos.y, pos.z, range));
  } catch (err) {
    console.log(`[farming] Navigation warning: ${err.message}`);
  }
}

// Crop age from the "age" block state property, falling back to legacy metadata
function getCropAge(block) {
  try {
    if (typeof block.getProperties === 'function') {
      const props = block.getProperties();
      if (props && typeof props.age === 'number') return props.age;
    }
  } catch (_) { /* fall through */ }
  return typeof block.metadata === 'number' ? block.metadata : 0;
}

function isWaterBlock(block) {
  return !!block && (block.name === 'water' || block.name === 'flowing_water');
}

// Water hydrates farmland within 4 blocks horizontally (diagonals included),
// at the same Y level as the farmland or one above it.
// `cache` is an optional Map keyed by "x,y,z" to memoize results per action run.
function isFarmlandHydrated(bot, pos, cache = null) {
  const key = `${pos.x},${pos.y},${pos.z}`;
  if (cache && cache.has(key)) return cache.get(key);

  let hydrated = false;
  outer:
  for (let dy = 0; dy <= 1; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        const b = bot.blockAt(new Vec3(pos.x + dx, pos.y + dy, pos.z + dz));
        if (isWaterBlock(b)) {
          hydrated = true;
          break outer;
        }
      }
    }
  }

  if (cache) cache.set(key, hydrated);
  return hydrated;
}

// Centered water-line offsets so each source hydrates its full 9-wide band:
// size 9 -> [4]; size 18 -> [4,13]; size 27 -> [4,13,22]
function computeWaterLines(size) {
  const lines = [];
  const count = Math.max(1, Math.ceil(size / 9));
  const spacing = size / count;
  for (let i = 0; i < count; i++) {
    lines.push(Math.min(size - 1, Math.floor(spacing * (i + 0.5))));
  }
  return lines;
}

async function equipSeedsAndPlant(bot, soilBlock, seedName) {
  const seeds = findItemByName(bot, seedName);
  if (!seeds) return false;
  await bot.equip(seeds, 'hand');
  await bot.placeBlock(soilBlock, new Vec3(0, 1, 0));
  return true;
}

// ─── Action Handlers ─────────────────────────────────────────────────────────

function register(bot, goals) {

  // ── 1. create_farm ───────────────────────────────────────────────────────

  async function createFarm(action) {
    const startX = action.x ?? Math.floor(bot.entity.position.x);
    const startY = action.y ?? Math.floor(bot.entity.position.y);
    const startZ = action.z ?? Math.floor(bot.entity.position.z);
    const width  = action.width  || 9;
    const length = action.length || 9;
    const crop   = action.crop   || null;

    bot.chat(`Creating a ${width}x${length} farm at ${startX}, ${startY}, ${startZ}...`);

    // Navigate to the farm area
    await navigateNear(bot, goals, new Vec3(startX, startY, startZ), 4);

    // Find and equip a hoe (auto-craft one if we have none usable)
    let hoe = findHoe(bot);
    if (!hoe) {
      bot.chat('No usable hoe — trying to craft one...');
      hoe = await craftHoeIfPossible(bot);
    }
    if (!hoe) {
      bot.chat('I don\'t have and can\'t craft a hoe to till the soil!');
      return;
    }
    await bot.equip(hoe, 'hand');

    let tilledCount = 0;
    const initialTask = bot._currentTask;

    // Till the soil
    for (let dx = 0; dx < width; dx++) {
      if (bot._currentTask !== initialTask) break;
      for (let dz = 0; dz < length; dz++) {
        if (bot._currentTask !== initialTask) break;
        const blockPos = new Vec3(startX + dx, startY - 1, startZ + dz);
        const block = bot.blockAt(blockPos);
        if (!block) continue;

        if (block.name === 'dirt' || block.name === 'grass_block') {
          try {
            await navigateNear(bot, goals, blockPos, 3);
            // Re-equip hoe in case something changed
            const currentHoe = findHoe(bot);
            if (currentHoe) await bot.equip(currentHoe, 'hand');
            const freshBlock = bot.blockAt(blockPos);
            if (freshBlock && (freshBlock.name === 'dirt' || freshBlock.name === 'grass_block')) {
              await bot.activateBlock(freshBlock);
              tilledCount++;
              await sleep(200);
            }
          } catch (err) {
            console.log(`[farming] Till error at ${blockPos}: ${err.message}`);
          }
        }
      }
    }

    // Water placement — one source hydrates a 9x9 area (radius 4 horizontally),
    // so place centered water lines every 9 blocks instead of every 4.
    const waterBucket = findItemByName(bot, 'water_bucket');
    if (waterBucket) {
      const xLines = computeWaterLines(width);
      const zLines = computeWaterLines(length);

      for (const dx of xLines) {
        if (bot._currentTask !== initialTask) break;
        for (const dz of zLines) {
          if (bot._currentTask !== initialTask) break;
          const waterPos = new Vec3(startX + dx, startY - 1, startZ + dz);
          try {
            const current = bot.blockAt(waterPos);
            if (!current || isWaterBlock(current)) continue; // already water

            await navigateNear(bot, goals, waterPos, 3);
            const fresh = bot.blockAt(waterPos);
            if (!fresh || isWaterBlock(fresh)) continue;

            const digResult = await digSafely(bot, fresh, { requireDrops: true });
            if (!digResult.success) {
              console.log(`[Farming] Skipped unsafe water-channel dig for ${fresh.name}: ${digResult.reason}`);
              continue;
            }
            await sleep(200);

            // Place water into the dug hole (the block below the hole's position)
            const bucket = findItemByName(bot, 'water_bucket');
            if (bucket) {
              await bot.equip(bucket, 'hand');
              const belowBlock = bot.blockAt(new Vec3(waterPos.x, waterPos.y - 1, waterPos.z));
              if (belowBlock) {
                await bot.placeBlock(belowBlock, new Vec3(0, 1, 0));
                await sleep(200);
              }
            }
          } catch (err) {
            console.log(`[farming] Water placement error: ${err.message}`);
          }
        }
      }
    } else {
      bot.chat('No water bucket — crops will grow slowly without hydration.');
    }

    // Plant crops if specified
    let plantedCount = 0;
    if (crop) {
      const expectedSoil = SEED_TO_SOIL[crop] || 'farmland';
      const seedItem = findItemByName(bot, crop);
      if (seedItem) {
        for (let dx = 0; dx < width; dx++) {
          if (bot._currentTask !== initialTask) break;
          for (let dz = 0; dz < length; dz++) {
            if (bot._currentTask !== initialTask) break;
            const blockPos = new Vec3(startX + dx, startY - 1, startZ + dz);
            const block = bot.blockAt(blockPos);
            if (!block || block.name !== expectedSoil) continue;

            // Check if the block above is air (nothing planted yet)
            const aboveBlock = bot.blockAt(new Vec3(blockPos.x, blockPos.y + 1, blockPos.z));
            if (aboveBlock && aboveBlock.name !== 'air') continue;

            try {
              await navigateNear(bot, goals, blockPos, 3);
              const soilBlock = bot.blockAt(blockPos);
              if (soilBlock && soilBlock.name === expectedSoil) {
                const ok = await equipSeedsAndPlant(bot, soilBlock, crop);
                if (!ok) {
                  bot.chat('Ran out of seeds!');
                  break;
                }
                plantedCount++;
                await sleep(200);
              }
            } catch (err) {
              console.log(`[farming] Planting error at ${blockPos}: ${err.message}`);
            }
          }
        }
      } else {
        bot.chat(`I don't have any ${crop} to plant.`);
      }
    }

    bot.chat(`Created ${width}x${length} farm, tilled ${tilledCount} blocks, planted ${plantedCount} crops.`);
  }

  // ── 2. plant ─────────────────────────────────────────────────────────────

  // Plants one seed type on empty soil near the bot.
  // Prioritizes hydrated farmland (crops grow ~2x faster near water).
  async function plantSeedType(seedName, quiet = false) {
    const cropBlock = SEED_TO_CROP[seedName] || seedName;
    const soilName = SEED_TO_SOIL[seedName] || 'farmland';
    const soilEntry = bot.registry.blocksByName[soilName];
    if (!soilEntry) {
      if (!quiet) bot.chat(`Could not find ${soilName} in registry.`);
      return 0;
    }

    let positions = bot.findBlocks({
      matching: soilEntry.id,
      maxDistance: 32,
      count: 100,
    });

    if (positions.length === 0) {
      if (!quiet) bot.chat(`No ${soilName} found nearby!`);
      return 0;
    }

    // Hydrated farmland first (growth probability roughly doubles vs dry)
    let hydrationCache = null;
    if (soilName === 'farmland') {
      hydrationCache = new Map();
      positions = positions.slice().sort((a, b) =>
        (isFarmlandHydrated(bot, b, hydrationCache) ? 1 : 0) -
        (isFarmlandHydrated(bot, a, hydrationCache) ? 1 : 0)
      );
    }

    let planted = 0;
    const initialTask = bot._currentTask;

    for (const pos of positions) {
      if (bot._currentTask !== initialTask) break;
      // Check if the block above is air
      const aboveBlock = bot.blockAt(pos.offset(0, 1, 0));
      if (!aboveBlock || aboveBlock.name !== 'air') continue;

      if (countItemByName(bot, seedName) === 0) {
        if (!quiet) bot.chat(`Ran out of ${seedName}!`);
        break;
      }

      try {
        await navigateNear(bot, goals, pos, 3);
        const soilBlock = bot.blockAt(pos);
        if (soilBlock && soilBlock.name === soilName) {
          const ok = await equipSeedsAndPlant(bot, soilBlock, seedName);
          if (!ok) break;
          planted++;
          await sleep(200);
        }
      } catch (err) {
        console.log(`[farming] Plant error at ${pos}: ${err.message}`);
      }
    }

    return planted;
  }

  async function plant(action) {
    let seedTypes;
    if (!action.crop || action.crop === 'all') {
      // Plant everything we have seeds for
      seedTypes = Object.keys(SEED_TO_CROP).filter(name => countItemByName(bot, name) > 0);
      if (seedTypes.length === 0) {
        bot.chat('I don\'t have any seeds to plant.');
        return;
      }
    } else {
      seedTypes = [action.crop];
      if (countItemByName(bot, action.crop) === 0) {
        bot.chat(`I don't have any ${action.crop}.`);
        return;
      }
    }

    if (!action.crop || action.crop === 'all') bot.chat('Planting all available seeds...');
    else bot.chat(`Planting ${action.crop} on nearby farmland...`);

    let total = 0;
    const initialTask = bot._currentTask;
    const isAll = !action.crop || action.crop === 'all';
    for (const seedName of seedTypes) {
      if (bot._currentTask !== initialTask) break;
      total += await plantSeedType(seedName, isAll);
    }

    bot.chat(total > 0 ? `Planted ${total} crops.` : 'Nothing was planted (no empty soil reachable).');
  }

  // ── 3. harvest ───────────────────────────────────────────────────────────

  // Harvests one crop type. Returns { harvested, replanted, found }.
  async function harvestCropType(cropName, replant, quiet) {
    const maxAge = CROP_MATURITY[cropName];
    if (maxAge == null) {
      if (!quiet) bot.chat(`Unknown crop: ${cropName}. Supported: ${Object.keys(CROP_MATURITY).join(', ')}.`);
      return { harvested: 0, replanted: 0, found: 0 };
    }

    const cropBlockEntry = bot.registry.blocksByName[cropName];
    if (!cropBlockEntry) {
      if (!quiet) bot.chat(`Could not find block type for "${cropName}" in registry.`);
      return { harvested: 0, replanted: 0, found: 0 };
    }

    const cropPositions = bot.findBlocks({
      matching: cropBlockEntry.id,
      maxDistance: 32,
      count: 100,
    });

    if (cropPositions.length === 0) {
      if (!quiet) bot.chat(`No ${cropName} found nearby.`);
      return { harvested: 0, replanted: 0, found: 0 };
    }

    let harvested = 0;
    let replanted = 0;
    const seedName = CROP_TO_SEED[cropName];
    const soilName = SEED_TO_SOIL[seedName] || 'farmland';
    const initialTask = bot._currentTask;

    for (const pos of cropPositions) {
      if (bot._currentTask !== initialTask) break;
      const block = bot.blockAt(pos);
      if (!block || block.name !== cropName) continue;

      // Check maturity via the "age" block state
      const age = getCropAge(block);
      if (age < maxAge) continue;

      try {
        await navigateNear(bot, goals, pos, 3);
        const freshBlock = bot.blockAt(pos);
        if (!freshBlock || freshBlock.name !== cropName) continue;
        if (getCropAge(freshBlock) < maxAge) continue;

        await bot.dig(freshBlock);
        harvested++;
        await collectDrops(bot, goals, 400);

        // Replant if requested
        if (replant && seedName) {
          const seeds = findItemByName(bot, seedName);
          if (seeds) {
            // The soil block sits directly below where the crop was
            const soilPos = new Vec3(pos.x, pos.y - 1, pos.z);
            const soilBlock = bot.blockAt(soilPos);
            if (soilBlock && soilBlock.name === soilName) {
              await bot.equip(seeds, 'hand');
              await bot.placeBlock(soilBlock, new Vec3(0, 1, 0));
              replanted++;
              await sleep(200);
            }
          }
        }
      } catch (err) {
        console.log(`[farming] Harvest error at ${pos}: ${err.message}`);
      }
    }

    return { harvested, replanted, found: cropPositions.length };
  }

  async function harvest(action) {
    const replant = action.replant !== undefined ? action.replant : true;
    const requested = action.crop;

    // No specific crop (or "all") -> harvest every mature crop type
    if (!requested || requested === 'all') {
      bot.chat('Harvesting all mature crops...');
      let totalHarvested = 0;
      let totalReplanted = 0;
      const perCrop = [];
      const initialTask = bot._currentTask;

      for (const cropName of Object.keys(CROP_MATURITY)) {
        if (bot._currentTask !== initialTask) break;
        const result = await harvestCropType(cropName, replant, true);
        if (result.harvested > 0) {
          totalHarvested += result.harvested;
          totalReplanted += result.replanted;
          perCrop.push(`${cropName}: ${result.harvested}`);
        }
      }

      bot.chat(
        totalHarvested > 0
          ? `Harvested ${totalHarvested} crops (${perCrop.join(', ')})${replant ? `, replanted ${totalReplanted}` : ''}.`
          : 'No mature crops found nearby.'
      );
      return;
    }

    if (CROP_MATURITY[requested] == null) {
      bot.chat(`Unknown crop: ${requested}. Supported: ${Object.keys(CROP_MATURITY).join(', ')}.`);
      return;
    }

    bot.chat(`Harvesting mature ${requested}...`);
    const result = await harvestCropType(requested, replant, false);

    if (result.found === 0) return; // message already sent
    bot.chat(
      result.harvested > 0
        ? `Harvested ${result.harvested} ${requested}${replant ? `, replanted ${result.replanted}` : ''}.`
        : `No mature ${requested} yet — they need ${GROWTH_TIME_SHORT[requested]} after planting.`
    );
  }

  // ── 4. bonemeal ──────────────────────────────────────────────────────────

  // Applies bone meal to growing (immature) crops to skip growth stages.
  async function bonemeal(action) {
    const requested = action.crop;
    if (requested && requested !== 'all' && CROP_MATURITY[requested] == null) {
      bot.chat(`Unknown crop: ${requested}. Supported: ${Object.keys(CROP_MATURITY).join(', ')}.`);
      return;
    }

    let boneMealCount = countItemByName(bot, 'bone_meal');
    if (boneMealCount === 0) {
      // Craft bone meal from bones (1 bone -> 3 bone meal)
      const bones = countItemByName(bot, 'bone');
      if (bones > 0) {
        try {
          const craftBrain = require('../brain/craft');
          await craftBrain.craft(bot, 'bone_meal', bones, { silent: true });
        } catch (_) { /* best effort */ }
        boneMealCount = countItemByName(bot, 'bone_meal');
      }
    }
    if (boneMealCount === 0) {
      bot.chat('I don\'t have any bone meal (kill skeletons for bones to craft it).');
      return;
    }

    const typesToBoost = requested && requested !== 'all'
      ? [requested]
      : Object.keys(CROP_MATURITY);

    const targets = [];
    for (const cropName of typesToBoost) {
      const entry = bot.registry.blocksByName[cropName];
      if (!entry) continue;
      const positions = bot.findBlocks({ matching: entry.id, maxDistance: 32, count: 100 });
      for (const pos of positions) {
        const block = bot.blockAt(pos);
        if (block && block.name === cropName && getCropAge(block) < CROP_MATURITY[cropName]) {
          targets.push({ pos, name: cropName });
        }
      }
    }

    if (targets.length === 0) {
      bot.chat('No growing crops to boost nearby.');
      return;
    }

    bot.chat(`Applying bone meal to ${targets.length} growing crops...`);

    let used = 0;
    const initialTask = bot._currentTask;

    for (const target of targets) {
      if (bot._currentTask !== initialTask) break;
      if (countItemByName(bot, 'bone_meal') === 0) break;

      try {
        await navigateNear(bot, goals, target.pos, 3);
        const fresh = bot.blockAt(target.pos);
        if (!fresh || fresh.name !== target.name) continue;
        if (getCropAge(fresh) >= CROP_MATURITY[target.name]) continue; // already mature

        const meal = findItemByName(bot, 'bone_meal');
        if (!meal) break;
        await bot.equip(meal, 'hand');
        await bot.activateBlock(fresh);
        used++;
        await sleep(150);
      } catch (err) {
        console.log(`[farming] Bonemeal error at ${target.pos}: ${err.message}`);
      }
    }

    bot.chat(used > 0 ? `Used ${used} bone meal on crops.` : 'Couldn\'t apply any bone meal.');
  }

  // ── 5. farm_status ───────────────────────────────────────────────────────

  // Reports field state: mature/growing counts per crop, empty farmland and
  // how much of it is hydrated, plus seeds in inventory and growth estimates.
  async function farmStatus() {
    const lines = [];
    const cache = new Map();
    let totalMature = 0;
    let totalGrowing = 0;

    for (const cropName of Object.keys(CROP_MATURITY)) {
      const entry = bot.registry.blocksByName[cropName];
      if (!entry) continue;
      const positions = bot.findBlocks({ matching: entry.id, maxDistance: 32, count: 200 });
      if (positions.length === 0) continue;

      let mature = 0;
      for (const pos of positions) {
        const block = bot.blockAt(pos);
        if (block && block.name === cropName && getCropAge(block) >= CROP_MATURITY[cropName]) mature++;
      }
      const growing = positions.length - mature;
      totalMature += mature;
      totalGrowing += growing;
      lines.push(`${cropName}: ${mature} mature, ${growing} growing (matures in ${GROWTH_TIME_SHORT[cropName]})`);
    }

    const farmlandEntry = bot.registry.blocksByName['farmland'];
    if (farmlandEntry) {
      const farmlandPositions = bot.findBlocks({ matching: farmlandEntry.id, maxDistance: 32, count: 200 });
      let empty = 0;
      let emptyHydrated = 0;
      for (const pos of farmlandPositions) {
        const above = bot.blockAt(pos.offset(0, 1, 0));
        if (above && above.name === 'air') {
          empty++;
          if (isFarmlandHydrated(bot, pos, cache)) emptyHydrated++;
        }
      }
      if (empty > 0) {
        lines.push(`Empty farmland: ${empty} (${emptyHydrated} hydrated${emptyHydrated < empty ? `, ${empty - emptyHydrated} dry` : ''})`);
      }
    }

    const seedCounts = Object.keys(SEED_TO_CROP)
      .map(name => `${name} x${countItemByName(bot, name)}`)
      .filter(part => !part.endsWith('x0'));
    lines.push(seedCounts.length > 0 ? `Seeds: ${seedCounts.join(', ')}` : 'No seeds in inventory.');

    if (lines.length <= 1) {
      lines.unshift('No crops or farmland found within 32 blocks.');
    } else {
      lines.unshift(`Farm status: ${totalMature} ready to harvest, ${totalGrowing} still growing.`);
    }

    return { success: true, report: lines };
  }

  // ── 6. farm_cycle ────────────────────────────────────────────────────────

  async function farmCycle(action) {
    bot.chat('Starting farm cycle...');
    const summary = [];
    const initialTask = bot._currentTask;

    // Step 1: Harvest all mature crops with replant
    for (const cropName of Object.keys(CROP_MATURITY)) {
      if (bot._currentTask !== initialTask) return;
      const cropBlockEntry = bot.registry.blocksByName[cropName];
      if (!cropBlockEntry) continue;

      const positions = bot.findBlocks({
        matching: cropBlockEntry.id,
        maxDistance: 32,
        count: 100,
      });

      if (positions.length > 0) {
        const result = await harvestCropType(cropName, true, true);
        if (result.harvested > 0) {
          summary.push(`Harvested ${result.harvested} ${cropName}${result.replanted ? ` (replanted ${result.replanted})` : ''}`);
        } else {
          summary.push(`${cropName}: all still growing (${GROWTH_TIME_SHORT[cropName]})`);
        }
      }
    }

    // Step 2: Plant every seed type we own on any empty suitable soil
    if (bot._currentTask !== initialTask) return;
    for (const seedName of Object.keys(SEED_TO_CROP)) {
      if (bot._currentTask !== initialTask) break;
      if (countItemByName(bot, seedName) === 0) continue;
      const planted = await plantSeedType(seedName, true);
      if (planted > 0) summary.push(`Planted ${planted} ${seedName}`);
    }

    // Step 3: Check food level and eat if needed
    if (bot._currentTask !== initialTask) return;
    if (bot.food < 14) {
      const food = findBestFood(bot);
      if (food) {
        try {
          await bot.equip(food, 'hand');
          await bot.consume();
          summary.push(`Ate ${food.name} (food level: ${bot.food})`);
        } catch (err) {
          console.log(`[farming] Eat error: ${err.message}`);
        }
      }
    }

    // Step 4: If we have >= 3 wheat, try to craft bread
    if (bot._currentTask !== initialTask) return;
    const wheatCount = countItemByName(bot, 'wheat');
    if (wheatCount >= 3) {
      try {
        const breadId = bot.registry.itemsByName['bread']?.id;
        if (breadId) {
          // Find a crafting table nearby
          const craftingTableId = bot.registry.blocksByName['crafting_table']?.id;
          if (craftingTableId != null) {
            const tablePositions = bot.findBlocks({
              matching: craftingTableId,
              maxDistance: 32,
              count: 1,
            });

            if (tablePositions.length > 0) {
              await navigateNear(bot, goals, tablePositions[0], 3);
              const tableBlock = bot.blockAt(tablePositions[0]);
              if (tableBlock) {
                const breadCount = Math.floor(wheatCount / 3);
                const recipes = bot.recipesFor(breadId, null, 1, tableBlock);
                if (recipes.length > 0) {
                  await bot.craft(recipes[0], breadCount, tableBlock);
                  summary.push(`Crafted ${breadCount} bread`);
                }
              }
            }
          }
        }
      } catch (err) {
        console.log(`[farming] Craft bread error: ${err.message}`);
      }
    }

    bot.chat(`Farm cycle complete: ${summary.length > 0 ? summary.join(', ') : 'nothing to do'}.`);
  }

  // ── 7. auto_eat ──────────────────────────────────────────────────────────

  async function autoEat(action) {
    const food = findBestFood(bot);
    if (!food) {
      bot.chat('No food in inventory!');
      return;
    }

    try {
      await bot.equip(food, 'hand');
      await bot.consume();
      bot.chat(`Ate ${food.name}. Food level: ${bot.food}/20.`);
    } catch (err) {
      bot.chat(`Failed to eat: ${err.message}`);
      console.log(`[farming] auto_eat error: ${err.message}`);
    }
  }

  // ── 8. craft_food ────────────────────────────────────────────────────────

  async function craftFood(action) {
    const item  = action.item  || 'bread';
    const count = action.count || 1;

    bot.chat(`Crafting ${count}x ${item}...`);

    const itemEntry = bot.registry.itemsByName[item];
    if (!itemEntry) {
      bot.chat(`Unknown item: ${item}`);
      return;
    }

    // Check if this is a smeltable item (cooked_*)
    const smeltableItems = [
      'cooked_beef', 'cooked_porkchop', 'cooked_mutton',
      'cooked_chicken', 'cooked_rabbit', 'cooked_salmon',
      'cooked_cod', 'baked_potato', 'dried_kelp',
    ];

    if (smeltableItems.includes(item)) {
      // Try furnace approach
      const furnaceId = bot.registry.blocksByName['furnace']?.id;
      if (furnaceId != null) {
        const furnacePositions = bot.findBlocks({
          matching: furnaceId,
          maxDistance: 32,
          count: 1,
        });

        if (furnacePositions.length > 0) {
          try {
            await navigateNear(bot, goals, furnacePositions[0], 3);
            const furnaceBlock = bot.blockAt(furnacePositions[0]);
            if (furnaceBlock) {
              const furnaceWindow = await bot.openContainer(furnaceBlock);

              // Determine raw item name
              const rawMapping = {
                cooked_beef: 'raw_beef',
                cooked_porkchop: 'raw_porkchop',
                cooked_mutton: 'raw_mutton',
                cooked_chicken: 'raw_chicken',
                cooked_rabbit: 'raw_rabbit',
                cooked_salmon: 'raw_salmon',
                cooked_cod: 'raw_cod',
                baked_potato: 'potato',
                dried_kelp: 'kelp',
              };

              const rawName = rawMapping[item];
              const rawItem = findItemByName(bot, rawName);

              if (rawItem) {
                // Slot 0 is input in furnace
                await furnaceWindow.deposit(rawItem.type, null, Math.min(rawItem.count, count));
                // Try to add fuel
                const fuelNames = ['coal', 'charcoal', 'oak_planks', 'spruce_planks', 'birch_planks'];
                for (const fuelName of fuelNames) {
                  const fuel = findItemByName(bot, fuelName);
                  if (fuel) {
                    await furnaceWindow.deposit(fuel.type, null, Math.min(fuel.count, Math.ceil(count / 8) + 1), 1);
                    break;
                  }
                }
                bot.chat(`Placed items in furnace. Smelting will take time — check back later.`);
              } else {
                bot.chat(`I don't have any raw ${rawName} to smelt.`);
              }

              furnaceWindow.close();
            }
          } catch (err) {
            bot.chat(`Furnace interaction failed: ${err.message}. You may need to smelt manually.`);
            console.log(`[farming] Furnace error: ${err.message}`);
          }
        } else {
          bot.chat('No furnace found nearby. Please place a furnace or smelt manually.');
        }
      }
      return;
    }

    // Craftable items (bread, etc.)
    // Find a crafting table
    const craftingTableId = bot.registry.blocksByName['crafting_table']?.id;
    if (craftingTableId == null) {
      bot.chat('Crafting table not found in block registry.');
      return;
    }

    const tablePositions = bot.findBlocks({
      matching: craftingTableId,
      maxDistance: 32,
      count: 1,
    });

    if (tablePositions.length === 0) {
      bot.chat('No crafting table found nearby!');
      return;
    }

    try {
      await navigateNear(bot, goals, tablePositions[0], 3);
      const tableBlock = bot.blockAt(tablePositions[0]);
      if (!tableBlock) {
        bot.chat('Could not access crafting table.');
        return;
      }

      const recipes = bot.recipesFor(itemEntry.id, null, 1, tableBlock);
      if (recipes.length === 0) {
        bot.chat(`No recipe found for ${item}, or missing ingredients.`);
        return;
      }

      await bot.craft(recipes[0], count, tableBlock);
      bot.chat(`Crafted ${count}x ${item}.`);
    } catch (err) {
      bot.chat(`Failed to craft ${item}: ${err.message}`);
      console.log(`[farming] craft_food error: ${err.message}`);
    }
  }

  // ── Return action map ────────────────────────────────────────────────────

  return {
    create_farm: async (action) => await createFarm(action),
    plant:       async (action) => await plant(action),
    harvest:     async (action) => await harvest(action),
    bonemeal:    async (action) => await bonemeal(action),
    farm_status: async () => await farmStatus(),
    farm_cycle:  async (action) => await farmCycle(action),
    auto_eat:    async (action) => await autoEat(action),
    craft_food:  async (action) => await craftFood(action),
  };
}

module.exports = { register };
