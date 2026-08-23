// Brain Controller
// Handles fast local behaviors before falling back to the LLM.
// Uses the unified Cortex loop for all autonomous decisions.

const eatBrain = require('./eat');
const attackBrain = require('./attack');
const defanceBrain = require('./defance');
const craftBrain = require('./craft');
const mineBrain = require('./mine');
const chatBrain = require('./chat');
const stuckBrain = require('./stuck');
const swimBrain = require('./swim');
const cortex = require('./cortex');
const huntBrain = require('./hunt');
const fishingBrain = require('./fishing');
const homebase = require('./homebase');
const blockKnowledge = require('../library/blockKnowledge');
const { resolveItemName } = require('../library/modules/itemNameResolver');

let _brainBot = null;
let _brainOptions = {};

const BRAIN_PRIORITIES = {
  idle: 0,
  mine: 20,
  survive: 30,
  eat: 40,
  combat: 80,
  stuck: 100,
};

function createBrainCoordinator(bot) {
  const state = {
    owner: null,
    token: null,
    priority: 0,
    expiresAt: 0,
  };

  function clearIfExpired() {
    if (state.owner && state.expiresAt > 0 && Date.now() > state.expiresAt) {
      state.owner = null;
      state.token = null;
      state.priority = 0;
      state.expiresAt = 0;
    }
  }

  return {
    canRun(owner, priority = 0) {
      clearIfExpired();
      return !state.owner || state.owner === owner || state.priority <= priority;
    },
    acquire(owner, priority = 0, ttlMs = 15000) {
      clearIfExpired();
      if (state.owner && state.owner !== owner && state.priority > priority) {
        return null;
      }

      const token = `${owner}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      state.owner = owner;
      state.token = token;
      state.priority = priority;
      state.expiresAt = ttlMs > 0 ? Date.now() + ttlMs : 0;
      return token;
    },
    renew(owner, token, ttlMs = 15000) {
      clearIfExpired();
      if (state.owner !== owner || state.token !== token) return false;
      state.expiresAt = ttlMs > 0 ? Date.now() + ttlMs : 0;
      return true;
    },
    release(owner, token) {
      clearIfExpired();
      if (state.owner !== owner) return false;
      if (token && state.token !== token) return false;
      state.owner = null;
      state.token = null;
      state.priority = 0;
      state.expiresAt = 0;
      return true;
    },
    snapshot() {
      clearIfExpired();
      return { ...state };
    },
  };
}

const EAT_PATTERNS = [
  /^eat$/i,
  /^eat\s+(something|food|now|anything)$/i,
  /^eat\s+(.+)$/i,
  /^hungry$/i,
  /^feed\s*(me|yourself|bot)?$/i,
  /^food$/i,
  /^auto[\s-]?eat$/i,
  /^consume$/i,
];

const FOOD_REPORT_PATTERNS = [
  /^food[\s-]?(report|status|list|check|info)$/i,
  /^what.*food.*have/i,
  /^what.*can.*eat/i,
  /^show.*food/i,
  /^check.*food/i,
  /^hunger[\s-]?(status|check|report)?$/i,
];

const ATTACK_PATTERNS = [
  /^attack$/i,
  /^attack\s+(.+)$/i,
  /^fight$/i,
  /^fight\s+(.+)$/i,
  /^defend$/i,
  /^defance$/i,
  /^combat$/i,
];

const COMBAT_REPORT_PATTERNS = [
  /^combat[\s-]?(report|status|check|info)?$/i,
  /^defance[\s-]?(report|status|check|info)?$/i,
  /^attack[\s-]?(report|status|check|info)$/i,
  /^weapon[\s-]?(report|status|check|info)?$/i,
];

const CRAFT_PATTERNS = [
  /^craft\s+(\d+)?\s*(.+)$/i,
  /^make\s+(\d+)?\s*(.+)$/i,
  /^create\s+(\d+)?\s*(.+)$/i,
  /^build\s+(a\s+)?(crafting[\s_]?table)$/i,
];

const CRAFT_SPECIAL_PATTERNS = [
  /^craft[\s-]?(report|status|list|check|info)$/i,
  /^what.*can.*craft/i,
  /^show.*craft/i,
  /^materials?[\s-]?(report|status|check|info)?$/i,
  /^resources?[\s-]?(report|status|check)?$/i,
];

const GEAR_PATTERNS = [
  /^gear\s*up$/i,
  /^equip\s*(best|all|gear)$/i,
  /^arm\s*(me|yourself|up)$/i,
  /^prepare\s*for\s*(combat|fight|battle)$/i,
  /^get\s*(ready|armed|geared)$/i,
  /^craft\s*(all\s*)?(gear|tools|weapons?|armor|equipment)$/i,
  /^make\s*(all\s*)?(gear|tools|weapons?|armor|equipment)$/i,
];

const PLANKS_PATTERNS = [
  /^(make|craft|convert)\s*(all\s*)?(planks?|wood\s*planks?)$/i,
  /^(logs?\s*to\s*planks?|planks?\s*from\s*logs?)$/i,
];

const STICKS_PATTERNS = [
  /^(make|craft)\s*(all\s*)?(sticks?)$/i,
];

const MINE_PATTERNS = [
  /^mine$/i,
  /^mine\s+(.+)$/i,
  /^gather\s+(wood|logs?)$/i,
  /^chop\s+(tree|wood)$/i,
  /^cut\s+(tree|wood)$/i,
  /^auto[\s-]?(mine|mining)$/i,
  /^start\s+(mining|gathering)$/i,
];

const MINE_REPORT_PATTERNS = [
  /^mine[\s-]?(report|status|check|info)?$/i,
  /^threat[\s-]?(report|status|check|info)?$/i,
  /^scan[\s-]?threat/i,
];

const COLLECT_PATTERNS = [
  /^collect$/i,
  /^collect\s+(.+)$/i,
  /^pick\s+up\s+(.+)$/i,
  /^grab\s+(.+)$/i,
];

const FOLLOW_PATTERNS = [
  /^follow\s+me$/i,
  /^follow$/i,
  /^come\s+here$/i,
  /^come\s+to\s+me$/i,
  /^stay\s+with\s+me$/i,
  /^keep\s+following\s+me$/i,
];

const STOP_FOLLOW_PATTERNS = [
  /^stop\s+following$/i,
  /^don't\s+follow\s+me$/i,
  /^unfollow$/i,
  /^stay\s+here$/i,
  /^wait\s+here$/i,
];

const MOB_DROP_INFO_PATTERNS = [
  /^what\s+does\s+(.+)\s+drop$/i,
  /^which\s+animal\s+drops\s+(.+)$/i,
  /^who\s+drops\s+(.+)$/i,
];

const HUNT_DROP_PATTERNS = [
  /^get\s+(\d+)?\s*(.+)$/i,
  /^bring\s+me\s+(\d+)?\s*(.+)$/i,
  /^hunt\s+(\d+)?\s*(.+)$/i,
];

const FARM_CYCLE_PATTERNS = [
  /^farm$/i,
  /^do\s+farm(?:ing)?$/i,
  /^farm\s+(?:the\s+)?crops?$/i,
  /^(?:auto[\s-]?)?farm[\s-]?cycle$/i,
  /^start\s+farming$/i,
];

const FARM_STATUS_PATTERNS = [
  /^farm[\s-]?(report|status|check|info)$/i,
  /^crop[\s-]?status$/i,
  /^crops?[\s-]?(report|check|info)$/i,
  /^how\s+(?:are|is)\s+(?:my|the)\s+crops?/i,
];

const HARVEST_PATTERNS = [
  /^harvest$/i,
  /^(?:harvest|reap)\s+(.+)$/i,
  /^collect\s+crops?$/i,
];

const PLANT_PATTERNS = [
  /^plant$/i,
  /^(?:plant|sow|seed)\s+(?:the\s+)?(.+)$/i,
];

const BONEMEAL_PATTERNS = [
  /^bone[\s-]?meal$/i,
  /^(?:bone[\s-]?meal|fertilize|boost)(?:\s+(?:the\s+)?(.+))?$/i,
];

const CREATE_FARM_PATTERNS = [
  /^(?:create|make|build|start|dig)\s+(?:me\s+)?(?:a\s+)?(?:new\s+)?farm$/i,
];

const HUNT_PATTERNS = [
  /^go\s+hunting$/i,
  /^(?:auto[\s-]?)?hunt(?:ing)?(?:\s+mode)?$/i,
  /^hunt\s+(\d+)?\s*(.*)$/i,
];

const HUNT_REPORT_PATTERNS = [
  /^hunt[\s-]?(report|status|check|info)$/i,
];

const BREED_PATTERNS = [
  /^breed$/i,
  /^(?:breed|mate)\s+(?:the\s+)?(.+)$/i,
];

const FISH_PATTERNS = [
  /^go\s+fishing$/i,
  /^fish(?:\s+(\d+))?$/i,
];

const HOME_GO_PATTERNS = [
  /^(?:go\s+)?(?:home|bed)$/,
  /^return\s+to\s+(?:home|bed)$/i,
];

const HOME_SET_PATTERNS = [
  /^set\s+(?:this\s+)?(?:as\s+)?my\s*home$/i,
  /^set\s+home$/i,
  /^this\s+is\s+home$/i,
];

const HOME_WHERE_PATTERNS = [
  /^where.*(home|bed)/i,
  /^home\s+(status|info)$/i,
];

const BLOCK_INFO_PATTERNS = [
  /^(?:block|mine|ore)\s*info\s+(?:about\s+|for\s+|on\s+)?(?:the\s+)?(.+)$/i,
  /^what\s+is\s+(?:a\s+|an\s+|the\s+)?(.+)\s+block\s*\??$/i,
];

const TOOL_INFO_PATTERNS = [
  /^what\s+(?:tool|pickaxe|axe|shovel)\s+(?:do\s+i\s+)?(?:need|is\s+needed|should\s+i\s+use)\s+(?:for|on|to\s+(?:mine|break|harvest))\s+(.+)$/i,
  /^tool\s+for\s+(.+)$/i,
  /^how\s+long\s+(?:does\s+)?(?:it\s+take\s+to\s+)?(?:mine|break)\s+(.+)$/i,
];


// Normalize a user word into a crop BLOCK name (for harvest/bonemeal)
function resolveCropBlockName(raw) {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, '_');
  const aliases = {
    wheat: 'wheat', wheat_seed: 'wheat', wheat_seeds: 'wheat',
    carrot: 'carrots', carrots: 'carrots',
    potato: 'potatoes', potatoes: 'potatoes',
    beetroot: 'beetroots', beetroots: 'beetroots', beetroot_seed: 'beetroots', beetroot_seeds: 'beetroots',
    netherwart: 'nether_wart', nether_wart: 'nether_wart',
  };
  return aliases[normalized] || normalized;
}

// Normalize a user word into a seed ITEM name (for planting)
function resolveSeedItemName(raw) {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, '_');
  const aliases = {
    wheat: 'wheat_seeds', wheat_seed: 'wheat_seeds', wheat_seeds: 'wheat_seeds', seeds: 'wheat_seeds', seed: 'wheat_seeds',
    carrot: 'carrot', carrots: 'carrot',
    potato: 'potato', potatoes: 'potato',
    beetroot: 'beetroot_seeds', beetroots: 'beetroot_seeds', beetroot_seed: 'beetroot_seeds', beetroot_seeds: 'beetroot_seeds',
    netherwart: 'nether_wart', nether_wart: 'nether_wart',
  };
  return aliases[normalized] || normalized;
}

async function tryHandle(bot, command, username = null) {
  const trimmed = command.trim().toLowerCase();

  const handledChat = await chatBrain.tryHandleChat(bot, _brainOptions.owner || 'Player', command);
  if (handledChat) return true;

  const DROP_PATTERNS = [
    /^(?:!|bot\s+)?(?:drop|toss|throw\s+away|discard)\s+(?:(\d+)\s+)?(.+)$/i,
    /^(?:!|bot\s+)?(?:drop|toss|throw\s+away|discard)$/i
  ];

  for (const pattern of DROP_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) {
      const count = match[1] ? parseInt(match[1], 10) : 64;
      const targetItem = match[2] ? match[2].trim() : 'unneeded';
      if (bot.executeAction) {
        await bot.executeAction({ action: 'drop_items', item: targetItem, count: count });
        return true;
      }
    }
  }
  for (const pattern of EAT_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const specificFood = match[1];
    if (specificFood && !['something', 'food', 'now', 'anything', 'me', 'yourself', 'bot'].includes(specificFood)) {
      return await eatSpecific(bot, specificFood);
    }
    return await eatGeneral(bot);
  }

  for (const pattern of FOOD_REPORT_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    const lines = eatBrain.foodReport(bot);
    for (const line of lines) bot.chat(line);
    return true;
  }

  // ── Farming commands (instant, no LLM needed) ─────────────────────────────

  for (const pattern of FARM_STATUS_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    return await handleFarmStatusCommand(bot);
  }

  for (const pattern of CREATE_FARM_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    return await handleCreateFarmCommand(bot);
  }

  for (const pattern of FARM_CYCLE_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    return await handleFarmCycleCommand(bot);
  }

  for (const pattern of HARVEST_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleHarvestCommand(bot, match[1] || null);
  }

  for (const pattern of PLANT_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handlePlantCommand(bot, match[1] || null);
  }

  for (const pattern of BONEMEAL_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleBonemealCommand(bot, match[1] || null);
  }

  // ── Hunting commands (instant, no LLM needed) ─────────────────────────────

  for (const pattern of HUNT_REPORT_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    const lines = huntBrain.huntReport(bot);
    for (const line of lines) bot.chat(line);
    return true;
  }

  for (const pattern of HUNT_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleHuntCommand(bot, match[2] || null, parseInt(match[1], 10) || 1);
  }

  // ── Breeding / fishing / home commands (instant, no LLM needed) ───────────

  for (const pattern of BREED_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleBreedCommand(bot, match[1] || null);
  }

  for (const pattern of FISH_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    return await handleFishCommand(bot, parseInt(trimmed.match(/\d+/)?.[0], 10) || 3);
  }

  for (const pattern of HOME_SET_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    await homebase.setHome(bot);
    return true;
  }

  for (const pattern of HOME_WHERE_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    const bedPos = await homebase.findKnownBed(bot);
    bot.chat(bedPos ? `🛏️ My bed is at ${Math.round(bedPos.x)}, ${Math.round(bedPos.y)}, ${Math.round(bedPos.z)}.` : 'I don\'t have a bed yet.');
    return true;
  }

  for (const pattern of HOME_GO_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    await homebase.returnToBed(bot);
    return true;
  }

  // ── Block knowledge queries (instant, no LLM needed) ──────────────────────

  for (const pattern of TOOL_INFO_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const blockName = match[1].trim().replace(/\s+/g, '_');
    const req = blockKnowledge.getRequirement(blockName);
    const secs = blockKnowledge.estimateBreakSeconds(blockName, bot.heldItem?.name || null);
    if (req.tool) {
      bot.chat(`${blockName}: needs a ${req.tool}, min tier ${req.minTier}.`);
      const best = blockKnowledge.recommendInventoryTool(bot, blockName);
      if (best) bot.chat(`You have: ${best.item.name}${secs != null ? ` (~${secs}s/block)` : ''}.`);
      else if (secs === Infinity) bot.chat('You cannot harvest this at all with current gear!');
    } else {
      bot.chat(`${blockName}: no tool needed${secs != null ? ` (~${secs}s by hand)` : ''}.`);
    }
    return true;
  }

  for (const pattern of BLOCK_INFO_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const lines = blockKnowledge.summarizeForLLM(bot, match[1]);
    for (const line of lines.slice(0, 5)) bot.chat(line);
    return true;
  }


  for (const pattern of GEAR_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    await craftBrain.gearUp(bot);
    return true;
  }

  for (const pattern of PLANKS_PATTERNS) {
    if (pattern.test(trimmed)) {
      return await handleCraftPlanks(bot);
    }
  }

  for (const pattern of STICKS_PATTERNS) {
    if (pattern.test(trimmed)) {
      return await handleCraftSticks(bot);
    }
  }

  for (const pattern of CRAFT_SPECIAL_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    const lines = craftBrain.craftReport(bot);
    for (const line of lines) bot.chat(line);
    return true;
  }

  for (const pattern of CRAFT_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const count = parseInt(match[1]) || 1;
    let itemName = (match[2] || '').trim();
    if (!itemName && match[2]) itemName = match[2];
    if (itemName) {
      return await handleCraft(bot, itemName, count);
    }
  }

  for (const pattern of ATTACK_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const targetName = match[1];
    if (targetName) {
      return await attackSpecific(bot, targetName);
    }
    return await attackNearest(bot);
  }

  for (const pattern of MINE_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleMineCommand(bot, trimmed, match[1] || null);
  }

  for (const pattern of COLLECT_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleCollectCommand(bot, username, match[1] || null);
  }

  for (const pattern of FOLLOW_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    return await handleFollowPlayer(bot, username);
  }

  for (const pattern of STOP_FOLLOW_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    return await stopFollowing(bot);
  }

  for (const pattern of MOB_DROP_INFO_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleMobDropInfo(bot, match[1] || match[2] || '');
  }

  for (const pattern of HUNT_DROP_PATTERNS) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    return await handleHuntDropCommand(bot, username, match[2] || match[3] || match[1] || '', parseInt(match[1], 10) || 1);
  }

  for (const pattern of COMBAT_REPORT_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    const lines = defanceBrain.defanceReport(bot);
    for (const line of lines) bot.chat(line);
    return true;
  }

  for (const pattern of MINE_REPORT_PATTERNS) {
    if (!pattern.test(trimmed)) continue;
    const lines = mineBrain.mineReport(bot, _brainOptions);
    for (const line of lines) bot.chat(line);
    return true;
  }

  return false;
}

async function eatGeneral(bot) {
  const result = await eatBrain.eat(bot, { silent: false, force: false });
  if (!result.ate && bot.food >= 18) {
    bot.chat(`Not hungry enough to eat (${bot.food}/20).`);
  }
  return true;
}

async function eatSpecific(bot, foodName) {
  const result = await eatBrain.eat(bot, { silent: false, force: true, itemName: foodName });
  if (!result.ate && result.reason === 'item_not_found') {
    bot.chat(`Don't have ${foodName} in inventory.`);
    const best = eatBrain.pickBestFood(bot);
    if (best) {
      bot.chat(`Best available: ${best.item.name} x${best.item.count} (${best.reason})`);
    }
  }

  return true;
}

async function handleCraft(bot, itemName, count) {
  const normalized = itemName.replace(/\s+/g, '_').toLowerCase();

  if (normalized.startsWith('best_') || normalized.startsWith('best ')) {
    const type = normalized.replace(/^best[_ ]/, '');
    await craftBrain.craftBestTiered(bot, type, count);
    return true;
  }

  await craftBrain.craft(bot, normalized, count);
  return true;
}

async function handleCraftPlanks(bot) {
  const ps = craftBrain.plankStatus(bot);
  if (ps.totalLogs === 0) {
    bot.chat('No logs to convert to planks!');
    return true;
  }

  bot.chat(`Converting ${ps.totalLogs} logs -> ${ps.totalLogs * 4} planks...`);
  const result = await craftBrain.craft(bot, 'planks', ps.totalLogs, { silent: true });
  if (result.success) {
    bot.chat(`Made ${ps.totalLogs * 4} planks!`);
  }
  return true;
}

async function handleCraftSticks(bot) {
  const plankCount = craftBrain.countAnyOf(bot, craftBrain.PLANK_TYPES);
  if (plankCount < 2) {
    const ps = craftBrain.plankStatus(bot);
    if (ps.totalLogs > 0) {
      await craftBrain.craft(bot, 'planks', Math.min(ps.totalLogs, 4), { silent: true });
    }
  }

  const available = craftBrain.countAnyOf(bot, craftBrain.PLANK_TYPES);
  if (available < 2) {
    bot.chat('No planks or logs to make sticks!');
    return true;
  }

  const batches = Math.floor(available / 2);
  const result = await craftBrain.craft(bot, 'stick', batches, { silent: true });
  if (result.success) {
    bot.chat(`Made ${batches * 4} sticks!`);
  }
  return true;
}

async function attackNearest(bot) {
  try {
    await craftBrain.ensureWeapon(bot);
  } catch {}

  const target = defanceBrain.findNearestThreat(bot, _brainOptions);
  if (!target) {
    bot.chat('No nearby threat found to attack.');
    return true;
  }

  const result = await attackBrain.startAttack(bot, target, _brainOptions);
  if (!result.started) {
    bot.chat(`Couldn't start combat: ${result.reason}`);
  }
  return true;
}

async function attackSpecific(bot, targetName) {
  try {
    await craftBrain.ensureWeapon(bot);
  } catch {}

  const normalized = targetName.trim().toLowerCase();
  const target = Object.values(bot.entities).find(entity => {
    const name = attackBrain.describeEntity(entity).toLowerCase();
    return name === normalized || name.includes(normalized) || normalized.includes(name);
  });

  if (!target) {
    bot.chat(`Can't find ${targetName} nearby.`);
    return true;
  }

  const result = await attackBrain.startAttack(bot, target, _brainOptions);
  if (!result.started) {
    bot.chat(`Couldn't attack ${targetName}: ${result.reason}`);
  }
  return true;
}

async function handleMineCommand(bot, rawCommand, capturedTarget) {
  const target = capturedTarget?.trim().toLowerCase();

  if (rawCommand === 'mine' || rawCommand === 'auto mine' || rawCommand === 'auto mining' || rawCommand === 'start mining' || rawCommand === 'start gathering') {
    mineBrain.setMiningMode(bot, 'mixed');
    const result = await mineBrain.runMineDecision(bot, _brainOptions);
    bot.chat(result.success ? `Mining brain active: ${result.reason}. Threat=${result.threat}.` : `Mining brain idle: ${result.reason}.`);
    return true;
  }

  if (rawCommand.includes('gather wood') || rawCommand.includes('chop tree') || rawCommand.includes('cut tree') || ['wood', 'tree', 'logs', 'log'].includes(target)) {
    mineBrain.setMiningMode(bot, 'wood');
    const result = await mineBrain.cutTreeSafely(bot, _brainOptions);
    if (!result.success) {
      bot.chat(`Couldn't cut tree: ${result.reason}`);
    } else {
      bot.chat(`Chopped ${result.chopped} logs safely.`);
      await mineBrain.ensureProgression(bot);
    }
    return true;
  }

  mineBrain.setMiningMode(bot, 'mixed');
  const result = await mineBrain.runMineDecision(bot, _brainOptions);
  bot.chat(result.success ? `Mining brain: ${result.reason}. Threat=${result.threat}.` : `Mining brain idle: ${result.reason}.`);
  return true;
}

async function handleFollowPlayer(bot, username) {
  const playerName = username || _brainOptions.owner || null;
  if (!playerName) {
    bot.chat("I don't know who to follow.");
    return true;
  }

  if (!bot.executeAction) {
    bot.chat('Follow action is not ready yet.');
    return true;
  }

  await bot.executeAction({ action: 'follow', player: playerName });
  return true;
}

async function stopFollowing(bot) {
  if (bot.executeAction) {
    await bot.executeAction({ action: 'stop' });
  } else {
    bot.pathfinder.setGoal(null);
    bot._currentTask = null;
  }
  bot.chat('Okay, I will stop following.');
  return true;
}

async function handleCollectCommand(bot, username, targetName) {
  const data = require('../library/data');
  if (!bot.executeAction) {
    bot.chat('Collect action is not ready yet.');
    return true;
  }

  const normalizedTarget = targetName ? resolveItemName(targetName) : null;
  const gatherWoodTargets = new Set(['wood', 'log', 'logs', 'tree', 'trees', 'oak_log', 'spruce_log', 'birch_log', 'jungle_log']);

  if (
    normalizedTarget &&
    (gatherWoodTargets.has(normalizedTarget) ||
      normalizedTarget.includes('wood') ||
      normalizedTarget.includes('log') ||
      normalizedTarget.includes('tree'))
  ) {
    return await handleMineCommand(bot, `gather ${normalizedTarget}`, 'wood');
  }

  if (normalizedTarget) {
    const mobDrops = data.getMobsForDrop(normalizedTarget);
    if (mobDrops.length > 0) {
      return await handleHuntDropCommand(bot, username, normalizedTarget, 1);
    }
  }

  await bot.executeAction({
    action: 'collect',
    item: normalizedTarget,
    player: username || _brainOptions.owner || null,
  });
  return true;
}

async function handleMobDropInfo(bot, itemName) {
  const data = require('../library/data');
  const normalized = resolveItemName(itemName);
  const mobs = data.getMobsForDrop(normalized);
  if (!mobs.length) {
    bot.chat(`I don't know any mob that drops ${normalized}.`);
    return true;
  }

  const summary = mobs.slice(0, 4).map(entry => `${entry.mob} (${entry.type})`).join(', ');
  bot.chat(`${normalized} can drop from: ${summary}.`);
  return true;
}

async function handleHuntDropCommand(bot, username, itemName, count = 1) {
  const data = require('../library/data');
  const normalized = resolveItemName(itemName);
  const mobs = data.getMobsForDrop(normalized);
  if (!mobs.length) {
    return false;
  }

  const result = await eatBrain.huntMobForDrop(bot, normalized, count, { silent: false });
  if (result.success) {
    bot.chat(`Collected ${result.collected} ${result.item}.`);
    if (username && bot.executeAction) {
      await bot.executeAction({ action: 'collect', item: normalized, player: username });
    }
  } else {
    bot.chat(`Couldn't get ${normalized}: ${result.reason}.`);
  }
  return true;
}

async function handleFarmCycleCommand(bot) {
  if (!bot.executeAction) {
    bot.chat('Farm action is not ready yet.');
    return true;
  }
  await bot.executeAction({ action: 'farm_cycle' });
  return true;
}

async function handleHarvestCommand(bot, rawTarget) {
  if (!bot.executeAction) {
    bot.chat('Harvest action is not ready yet.');
    return true;
  }
  const crop = rawTarget ? resolveCropBlockName(rawTarget) : 'all';
  await bot.executeAction({ action: 'harvest', crop, replant: true });
  return true;
}

async function handlePlantCommand(bot, rawTarget) {
  if (!bot.executeAction) {
    bot.chat('Plant action is not ready yet.');
    return true;
  }
  const crop = rawTarget ? resolveSeedItemName(rawTarget) : 'all';
  await bot.executeAction({ action: 'plant', crop });
  return true;
}

async function handleBonemealCommand(bot, rawTarget) {
  if (!bot.executeAction) {
    bot.chat('Bonemeal action is not ready yet.');
    return true;
  }
  const crop = rawTarget ? resolveCropBlockName(rawTarget) : 'all';
  await bot.executeAction({ action: 'bonemeal', crop });
  return true;
}

async function handleCreateFarmCommand(bot) {
  if (!bot.executeAction) {
    bot.chat('Create farm action is not ready yet.');
    return true;
  }
  // Defaults to a 9x9 farm (one water source hydrates the whole plot)
  await bot.executeAction({ action: 'create_farm' });
  return true;
}

async function handleFarmStatusCommand(bot) {
  if (!bot.executeAction) {
    bot.chat('Farm status is not ready yet.');
    return true;
  }
  const result = await bot.executeAction({ action: 'farm_status' });
  if (result && Array.isArray(result.report)) {
    for (const line of result.report.slice(0, 6)) bot.chat(line);
  } else {
    bot.chat('Could not read farm status right now.');
  }
  return true;
}

async function handleHuntCommand(bot, rawTarget, count) {
  if (!bot.executeAction) {
    bot.chat('Hunt action is not ready yet.');
    return true;
  }

  const target = rawTarget ? rawTarget.trim() : null;
  let mob = null;
  if (target) {
    mob = huntBrain.resolveMobName(target);
    if (!mob && !['any', 'animal', 'animals', 'some', 'food', 'meat'].includes(target.toLowerCase())) {
      bot.chat(`I can hunt: ${huntBrain.HUNTABLE_MOBS.join(', ')}.`);
      return true;
    }
  }

  await bot.executeAction({ action: 'hunt', mob, count });
  return true;
}

async function handleBreedCommand(bot, rawTarget) {
  if (!bot.executeAction) {
    bot.chat('Breed action is not ready yet.');
    return true;
  }
  const target = rawTarget ? rawTarget.trim().toLowerCase() : null;
  let mob = null;
  if (target && !['animals', 'animal', 'any', 'all', 'some'].includes(target)) {
    mob = huntBrain.resolveMobName(target);
    if (!mob || !huntBrain.BREED_FOODS[mob]) {
      bot.chat(`I can breed: ${Object.keys(huntBrain.BREED_FOODS).join(', ')}.`);
      return true;
    }
  }
  await bot.executeAction({ action: 'breed', mob });
  return true;
}

async function handleFishCommand(bot, count) {
  if (!bot.executeAction) {
    bot.chat('Fish action is not ready yet.');
    return true;
  }
  await bot.executeAction({ action: 'fish', count });
  return true;
}


// Old autonomyTick, startAutonomy, stopAutonomy removed.
// All autonomous behavior is now handled by the Cortex unified loop.

function init(bot, options = {}) {
  _brainBot = bot;
  _brainOptions = options;
  console.log('Brain initializing with Cortex unified loop...');

  bot.brainCoordinator = createBrainCoordinator(bot);
  bot.brainPriorities = BRAIN_PRIORITIES;
  bot.isStuckRecovering = false;
  bot._swimState = {
    active: false,
    target: null,
    startedAt: 0,
    emergency: false,
  };
  bot.on('stuckRecovered', reason => {
    bot.isStuckRecovering = false;
    console.log(`Brain:Stuck recovered from ${reason}`);
  });
  bot.on('stuckGiveUp', reason => {
    bot.isStuckRecovering = false;
    console.log(`Brain:Stuck gave up on ${reason}`);
  });

  // Event-driven defense (reacts to damage instantly — not a loop)
  defanceBrain.startAutoDefance(bot, options);

  // Stuck detection safety net (2s watchdog — independent for safety)
  stuckBrain.startMonitoring(bot, options.stuck || {});

  // ★ Cortex: the ONE unified brain loop that handles everything
  cortex.start(bot, options);

  console.log('Brain online — Cortex unified loop active');
  console.log('Subsystems: cortex (unified), defance (event-driven), stuck (safety-net)');
}

function shutdown() {
  // Stop cortex first
  cortex.stop();

  // Stop safety-net subsystems
  stuckBrain.stopMonitoring();
  if (_brainBot) {
    swimBrain.clearSwimState(_brainBot);
    defanceBrain.stopAutoDefance(_brainBot);
    _brainBot.isStuckRecovering = false;
    _brainBot.brainCoordinator?.release('stuck');
    _brainBot.brainCoordinator?.release('combat');
  }
  _brainBot = null;
  _brainOptions = {};
  console.log('Brain shutdown');
}

module.exports = {
  tryHandle,
  init,
  shutdown,
  eat: eatBrain,
  attack: attackBrain,
  defance: defanceBrain,
  craft: craftBrain,
  mine: mineBrain,
  chat: chatBrain,
  stuck: stuckBrain,
  swim: swimBrain,
  hunt: huntBrain,
  fishing: fishingBrain,
  homebase: homebase,
  blocks: blockKnowledge,
  cortex,
};
