// ─── Hunting Actions ─────────────────────────────────────────────────────────
// Thin wrapper around brain/hunt.js. All locking and loop-overlap safety lives
// in huntBrain.huntAnimals (single-flight guard + coordinator owner 'hunt').

const huntBrain = require('../brain/hunt');

function register(bot, goals) {

  // ── 1. hunt ──────────────────────────────────────────────────────────────
  // action: { mob?: 'cow|pig|sheep|chicken|rabbit|mooshroom', count?, cook?, silent? }
  async function hunt(action) {
    return await huntBrain.huntAnimals(bot, {
      mob: action.mob || action.target || null,
      count: action.count,
      cook: action.cook,
      silent: !!action.silent,
      maxDistance: action.maxDistance,
    });
  }

  // ── 2. breed ─────────────────────────────────────────────────────────────
  // action: { mob?: 'cow|pig|sheep|chicken|rabbit|mooshroom', pairs?: number }
  async function breed(action) {
    return await huntBrain.breedAnimals(bot, {
      mob: action.mob || action.target || null,
      pairs: action.pairs || action.count,
      silent: !!action.silent,
    });
  }

  // ── 3. hunt_status ───────────────────────────────────────────────────────
  async function huntStatus() {
    return { success: true, report: huntBrain.huntReport(bot) };
  }

  return {
    hunt:        async (action) => await hunt(action),
    breed:       async (action) => await breed(action),
    hunt_status: async () => await huntStatus(),
  };
}

module.exports = { register };
