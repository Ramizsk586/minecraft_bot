// ─── Library: Block Knowledge Base ───────────────────────────────────────────
// Curated Minecraft block intelligence (minecraft.wiki data) merged with live
// registry values from mineflayer's minecraft-data.
//
// Layers, in order of construction:
//   1. STATIC_DB    — hand-curated wiki data (blockKnowledge.json)
//   2. DERIVED      — deepslate_* variants cloned from base ores (+1.5 hardness)
//   3. FAMILY RULES — name-pattern defaults (_planks, _wool, _concrete, _leaves…)
//   4. LIVE         — bot.registry fills any missing numeric fields
//
// Consumers: actions/knowledge.js (block_info / blocks_nearby / tool_for),
// brain/index.js chat queries, miningRules.js requirement fallback.

'use strict';

const STATIC_DB = require('./modules/irems/blockKnowledge.json');

// Tool material speed multipliers + harvest levels (minecraft.wiki/Breaking)
const TIER_SPEED = { wooden: 2, golden: 12, stone: 4, iron: 6, diamond: 8, netherite: 9 };
const TIER_LEVEL = { none: 0, wooden: 1, golden: 1, stone: 2, iron: 3, diamond: 4, netherite: 5 };

let _bot = null;

function init(bot) {
  _bot = bot;
}

function normalizeName(raw) {
  return String(raw || '').trim().toLowerCase().replace(/^minecraft:/, '').replace(/\s+/g, '_');
}

// ─── Layer 2: deepslate derivation ───────────────────────────────────────────
function deriveDeepslate(name) {
  if (!name.startsWith('deepslate_')) return null;
  const base = STATIC_DB[name.slice('deepslate_'.length)];
  if (!base || base.hardness == null || base.hardness < 0) return null;
  return { ...base, hardness: base.hardness + 1.5, notes: `${base.notes || ''} (deepslate variant)`.trim() };
}

// ─── Layer 3: family rules for unlisted-but-recognizable names ───────────────
const FAMILY_RULES = [
  { test: n => /_planks$/.test(n), entry: { category: 'wood', hardness: 2, blastResistance: 3, tool: 'axe', minTier: 'none', flammable: true } },
  { test: n => /_log$/.test(n) || /_wood$/.test(n) || /_hyphae$/.test(n), entry: { category: 'wood', hardness: 2, blastResistance: 2, tool: 'axe', minTier: 'none' } },
  { test: n => /_leaves$/.test(n), entry: { category: 'plant', hardness: 0.2, blastResistance: 0.2, tool: null, minTier: 'none', needsSilkTouch: true } },
  { test: n => /_wool$/.test(n), entry: { category: 'decor', hardness: 0.8, blastResistance: 0.8, tool: null, minTier: 'none', flammable: true } },
  { test: n => /_carpet$/.test(n), entry: { category: 'decor', hardness: 0.1, blastResistance: 0.1, tool: null, minTier: 'none', flammable: true } },
  { test: n => /_concrete_powder$/.test(n), entry: { category: 'decor', hardness: 0.5, blastResistance: 0.5, tool: 'shovel', minTier: 'none', gravity: true } },
  { test: n => /_concrete$/.test(n), entry: { category: 'decor', hardness: 1.8, blastResistance: 1.8, tool: 'pickaxe', minTier: 'wooden' } },
  { test: n => /terracotta/.test(n), entry: { category: 'decor', hardness: 1.25, blastResistance: 4.2, tool: 'pickaxe', minTier: 'wooden' } },
  { test: n => /_glass_pane$/.test(n) || /_glass$/.test(n) || /tinted_glass/.test(n), entry: { category: 'glass', hardness: 0.3, blastResistance: 0.3, tool: null, minTier: 'none', drops: [], needsSilkTouch: true } },
  { test: n => /_stairs$|_slab$|_wall$/.test(n) && !/_planks|_log/.test(n), entry: { category: 'stone', hardness: 2, blastResistance: 6, tool: 'pickaxe', minTier: 'wooden' } },
  { test: n => /_ore$/.test(n), entry: { category: 'ore', hardness: 3, blastResistance: 3, tool: 'pickaxe', minTier: 'stone', xp: true } },
  { test: n => /^stripped_.*(_log|_wood|_stem|_hyphae)$/.test(n), entry: { category: 'wood', hardness: 2, blastResistance: 2, tool: 'axe', minTier: 'none' } },
  { test: n => /_sapling$|^propagule$|_fungus$|_sprouts?$/.test(n), entry: { category: 'plant', hardness: 0, tool: null, minTier: 'none' } },
  { test: n => /_door$|_trapdoor$|_fence$|_fence_gate$|_pressure_plate$|_button$/.test(n), entry: { category: 'utility', hardness: 3, blastResistance: 3, tool: 'axe', minTier: 'none' } },
];

// ─── Layer 4: live registry enrichment ──────────────────────────────────────
function enrichFromRegistry(info, regBlock) {
  if (!regBlock) return info;
  const merged = { ...info };
  if (merged.hardness == null && typeof regBlock.hardness === 'number') merged.hardness = regBlock.hardness;
  if (merged.blastResistance == null && typeof regBlock.resistance === 'number') merged.blastResistance = regBlock.resistance;
  if (merged.emitLight == null && typeof regBlock.emitLight === 'number') merged.emitLight = regBlock.emitLight;
  if (merged.drops == null && Array.isArray(regBlock.drops) && regBlock.drops.length > 0 && _bot?.registry?.items) {
    merged.drops = regBlock.drops
      .map(id => _bot.registry.items[id]?.name)
      .filter(Boolean);
  }
  if ((merged.minTier == null || merged.tool == null) && regBlock.harvestTools) {
    const toolNames = Object.keys(regBlock.harvestTools)
      .map(id => _bot?.registry?.items[id]?.name || '')
      .filter(Boolean);
    const tiersInOrder = ['wooden', 'golden', 'stone', 'iron', 'diamond', 'netherite'];
    let bestTier = null;
    for (const tn of toolNames) {
      const tier = tiersInOrder.find(t => tn.startsWith(`${t}_`));
      if (tier && (bestTier == null || TIER_LEVEL[tier] < TIER_LEVEL[bestTier])) bestTier = tier;
    }
    if (merged.minTier == null && bestTier) merged.minTier = bestTier === 'golden' ? 'wooden' : bestTier;
    if (merged.tool == null) {
      for (const type of ['pickaxe', 'axe', 'shovel', 'hoe', 'shears']) {
        if (toolNames.some(tn => tn.endsWith(`_${type}`))) { merged.tool = type; break; }
      }
    }
  }
  merged.live = true;
  return merged;
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Full knowledge record for a block. Never throws; unknown names still get a
 * registry-only or minimal stub so callers can degrade gracefully.
 */
function getBlockInfo(botOrName, maybeName) {
  const bot = maybeName !== undefined ? botOrName : _bot;
  const rawName = maybeName !== undefined ? maybeName : botOrName;
  const name = normalizeName(rawName);

  let info = null;
  let source = 'unknown';

  if (STATIC_DB[name]) {
    info = { ...STATIC_DB[name] };
    source = 'curated';
  } else {
    const derived = deriveDeepslate(name);
    if (derived) {
      info = { ...derived };
      source = 'derived';
    } else {
      for (const rule of FAMILY_RULES) {
        if (rule.test(name)) {
          info = { ...rule.entry };
          source = 'family';
          break;
        }
      }
    }
  }

  // Live registry enrichment / last-resort stub
  const regBlock = bot?.registry?.blocksByName?.[name];
  if (regBlock) {
    info = enrichFromRegistry(info || {}, regBlock);
    if (source === 'unknown') source = 'registry';
  }
  if (!info) {
    info = { category: 'unknown', notes: 'No curated data and not found in the game registry.' };
  }

  return { name, ...info, source };
}

/** Tool requirement in the shape miningRules uses: { tool, minTier }. */
function getRequirement(name) {
  const info = getBlockInfo(name);
  if (info.hardness != null && info.hardness <= 0) return { tool: null, minTier: 'none' }; // instant/unbreakable
  return { tool: info.tool ?? null, minTier: info.minTier ?? 'none' };
}

/**
 * Estimated real-time seconds to break `name` holding `toolItemName`.
 * Formula (minecraft.wiki/Breaking): correct tool type applies its speed
 * multiplier; failing the harvest tier adds the ×5 penalty.
 */
function estimateBreakSeconds(name, toolItemName = null) {
  const info = getBlockInfo(name);
  const hardness = info.hardness;
  if (hardness == null) return null;
  if (hardness < 0) return Infinity;
  if (hardness === 0) return 0;

  let speed = 1;
  let canHarvest = true;
  const reqTool = info.tool;
  const reqTier = TIER_LEVEL[info.minTier ?? 'none'] ?? 0;

  if (toolItemName) {
    const tool = normalizeName(toolItemName);
    const tierKey = Object.keys(TIER_SPEED).find(t => tool.startsWith(`${t}_`)) || null;
    const toolType = ['pickaxe', 'axe', 'shovel', 'hoe', 'shears'].find(t => tool.endsWith(`_${t}`)) || null;
    if (toolType && reqTool && toolType === reqTool) speed = TIER_SPEED[tierKey] || 1;
    if (reqTool && reqTool !== 'shears') {
      canHarvest = tierKey ? (TIER_LEVEL[tierKey] >= reqTier) : (reqTier === 0);
    }
  } else if (reqTool && reqTool !== 'shears') {
    canHarvest = reqTier === 0;
  }

  const seconds = canHarvest
    ? (hardness * 1.5) / speed
    : (hardness * 5) / speed;
  return Math.round(seconds * 100) / 100;
}

/** Best tool currently in inventory for this block (delegates to miningRules). */
function recommendInventoryTool(bot, name) {
  try {
    const miningRules = require('../brain/miningRules');
    const ranked = miningRules.rankInventoryToolsForBlock(bot, normalizeName(name));
    if (ranked.length > 0) return ranked[0];
  } catch (_) { /* fall through */ }
  return null;
}

/** Compact human/LLM-readable summary lines. */
function summarizeForLLM(a, b) {
  let record;
  if (b !== undefined) record = getBlockInfo(a, b);
  else if (a && typeof a === 'object' && a.name && a.category) record = a;
  else record = getBlockInfo(a);

  const lines = [];
  const label = record.displayName || record.name;
  lines.push(`${label} [${record.category}]${record.source !== 'unknown' ? ` (${record.source})` : ''}`);

  if (record.hardness != null) {
    const h = record.hardness < 0 ? 'unbreakable' : record.hardness;
    lines.push(`Hardness: ${h}${record.blastResistance != null ? ` | Blast resist: ${record.blastResistance}` : ''}`);
  }

  const req = getRequirement(record.name);
  lines.push(req.tool
    ? `Tool: ${req.tool} (min tier: ${req.minTier})`
    : 'Tool: none needed (hand works)');

  if (Array.isArray(record.drops) && record.drops.length > 0) {
    const counts = record.dropCount ? ` x${record.dropCount[0]}${record.dropCount[1] !== record.dropCount[0] ? `-${record.dropCount[1]}` : ''}` : '';
    lines.push(`Drops: ${record.drops.join(', ')}${counts}${record.needsSilkTouch ? ' (Silk Touch → block itself)' : ''}`);
  } else if (record.needsSilkTouch) {
    lines.push('Drops nothing without Silk Touch');
  }

  const flags = [];
  if (record.gravity) flags.push('falls (gravity)');
  if (record.flammable) flags.push('flammable');
  if (record.emitLight > 0) flags.push(`light ${record.emitLight}`);
  if (record.xp) flags.push('grants XP');
  if (flags.length) lines.push(`Flags: ${flags.join(', ')}`);

  if (estimateBreakSeconds(record.name) !== null) {
    const hand = estimateBreakSeconds(record.name, null);
    lines.push(`Break time by hand: ${hand === Infinity ? 'never' : `${hand}s`}`);
  }
  if (record.notes) lines.push(`Note: ${record.notes}`);

  return lines;
}

/** Substring/category search over curated + family-known names. */
function searchBlocks(query) {
  const q = normalizeName(query);
  const results = new Set();
  for (const [name, entry] of Object.entries(STATIC_DB)) {
    if (!name.startsWith('_') && (name.includes(q) || entry.category === q)) results.add(name);
  }
  return [...results];
}

function listCategories() {
  const cats = new Set();
  for (const [name, entry] of Object.entries(STATIC_DB)) {
    if (!name.startsWith('_')) cats.add(entry.category);
  }
  return [...cats].sort();
}

module.exports = {
  init,
  getBlockInfo,
  getRequirement,
  estimateBreakSeconds,
  recommendInventoryTool,
  summarizeForLLM,
  searchBlocks,
  listCategories,
  TIER_SPEED,
  TIER_LEVEL,
};
