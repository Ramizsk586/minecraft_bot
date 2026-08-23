// ─── Block Knowledge Actions ─────────────────────────────────────────────────
// Lets the LLM (and chat commands) query the block knowledge base:
//   block_info {block}      — full record: hardness, tool, tier, drops, notes
//   blocks_nearby {category, radius} — scan world for KB blocks of a category
//   tool_for {block}        — requirement + best owned tool + break-time math

const blockKnowledge = require('../library/blockKnowledge');

function register(bot, goals) {

  // ── 1. block_info ────────────────────────────────────────────────────────
  async function blockInfo(action) {
    const name = action.block || action.target || action.item;
    if (!name) {
      bot.chat('Which block? e.g. block_info diamond_ore');
      return { success: false, error: 'missing_block' };
    }
    const lines = blockKnowledge.summarizeForLLM(bot, name);
    for (const line of lines.slice(0, 6)) bot.chat(line);
    return { success: true, report: lines };
  }

  // ── 2. blocks_nearby ─────────────────────────────────────────────────────
  async function blocksNearby(action) {
    const category = (action.category || action.block || '').toLowerCase().replace(/\s+/g, '_');
    const radius = Math.min(Math.max(parseInt(action.radius, 10) || 32, 8), 48);

    let names;
    if (category && category !== 'all') {
      names = blockKnowledge.searchBlocks(category);
      if (names.length === 0) {
        bot.chat(`No known blocks in category "${category}". Categories: ${blockKnowledge.listCategories().join(', ')}`);
        return { success: false, error: 'unknown_category' };
      }
    } else {
      // default: the operationally interesting stuff
      names = [...blockKnowledge.searchBlocks('ore'), ...blockKnowledge.searchBlocks('utility')];
    }

    const found = new Map();
    let lookups = 0;
    for (const name of names) {
      if (lookups >= 60) break;             // cap registry scans per call
      const id = bot.registry?.blocksByName?.[name]?.id;
      if (id == null) continue;
      lookups++;
      try {
        const positions = bot.findBlocks({ matching: id, maxDistance: radius, count: 6 });
        if (positions.length > 0) {
          const nearest = positions.reduce((a, b) =>
            (a.distanceTo(bot.entity.position) <= b.distanceTo(bot.entity.position) ? a : b));
          found.set(name, { count: positions.length, nearest });
        }
      } catch (_) { /* skip unscannable */ }
    }

    if (found.size === 0) {
      bot.chat(`No ${category || 'notable'} blocks within ${radius} blocks.`);
      return { success: true, found: [] };
    }

    const lines = [...found.entries()]
      .sort((a, b) => a[1].nearest.distanceTo(bot.entity.position) - b[1].nearest.distanceTo(bot.entity.position))
      .slice(0, 8)
      .map(([name, data]) =>
        `${name}: ${data.count}${data.count >= 6 ? '+' : ''} within ${radius}m, nearest ${Math.round(data.nearest.distanceTo(bot.entity.position))}m at ${data.nearest.x}, ${data.nearest.y}, ${data.nearest.z}`);
    for (const line of lines) bot.chat(line);
    return { success: true, found: lines };
  }

  // ── 3. tool_for ──────────────────────────────────────────────────────────
  async function toolFor(action) {
    const name = action.block || action.target || action.item;
    if (!name) {
      bot.chat('Which block? e.g. tool_for obsidian');
      return { success: false, error: 'missing_block' };
    }

    const req = blockKnowledge.getRequirement(name);
    const info = blockKnowledge.getBlockInfo(bot, name);
    const lines = [];

    if (!req.tool) {
      lines.push(`${name}: no tool required (hand works).`);
    } else {
      lines.push(`${name} needs a ${req.tool} (min tier: ${req.minTier}).`);

      const best = blockKnowledge.recommendInventoryTool(bot, name);
      if (best) {
        const secs = blockKnowledge.estimateBreakSeconds(name, best.item.name);
        lines.push(`Best in inventory: ${best.item.name}${secs != null ? ` (~${secs}s per block)` : ''}.`);
      } else {
        const handSecs = blockKnowledge.estimateBreakSeconds(name, null);
        lines.push(`None in inventory${handSecs === Infinity ? ' — it is IMPOSSIBLE to harvest by hand!' : ` — hand would take ~${handSecs}s and may drop nothing.`}`);
      }
    }
    if (info.notes) lines.push(`Note: ${info.notes}`);

    for (const line of lines.slice(0, 4)) bot.chat(line);
    return { success: true, report: lines };
  }

  return {
    block_info:    async (action) => await blockInfo(action),
    blocks_nearby: async (action) => await blocksNearby(action),
    tool_for:      async (action) => await toolFor(action),
  };
}

module.exports = { register };
