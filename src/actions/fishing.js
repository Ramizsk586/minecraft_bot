// ─── Fishing Actions ─────────────────────────────────────────────────────────
// Thin wrapper around brain/fishing.js (single-flight + 'fishing' lock owner).

const fishingBrain = require('../brain/fishing');

function register(bot, goals) {

  // ── 1. fish ──────────────────────────────────────────────────────────────
  // action: { count?: number, silent?: boolean }
  async function fish(action) {
    return await fishingBrain.fishNow(bot, {
      count: action.count,
      silent: !!action.silent,
      maxDistance: action.maxDistance,
    });
  }

  // ── 2. fish_status ───────────────────────────────────────────────────────
  async function fishStatus() {
    const spot = fishingBrain.findFishingSpot(bot);
    const fishCounts = fishingBrain.FISH_NAMES
      .map(name => {
        const n = bot.inventory.items().filter(i => i.name === name).reduce((s, i) => s + i.count, 0);
        return `${name} x${n}`;
      })
      .filter(part => !part.endsWith('x0'));
    const lines = [
      `Fish inventory: ${fishCounts.length > 0 ? fishCounts.join(', ') : 'none'}`,
      `Water nearby: ${spot ? 'yes' : 'no'}`,
      `Rod: ${bot.inventory.items().some(i => i.name === 'fishing_rod') || bot.heldItem?.name === 'fishing_rod' ? 'yes' : 'no'}`,
    ];
    return { success: true, report: lines };
  }

  return {
    fish:        async (action) => await fish(action),
    fish_status: async () => await fishStatus(),
  };
}

module.exports = { register };
