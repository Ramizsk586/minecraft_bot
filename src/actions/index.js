// ─── Action Dispatcher ────────────────────────────────────────────────────────
// Central hub that imports all action modules and routes actions to handlers.

const { goals } = require('mineflayer-pathfinder');
const actionDocs = require('../llm/actionDocs');

const basicModule = require('./basic');
const buildingModule = require('./building');
const builderModule = require('./builder');
const inventoryModule = require('./inventory');
const miningModule = require('./mining');
const farmingModule = require('./farming');
const tradingModule = require('./trading');
const huntingModule = require('./hunting');
const fishingModule = require('./fishing');
const knowledgeModule = require('./knowledge');

/**
 * Extract handlers from a module's register() result.
 * Supports both { handlers: {...} } and raw { actionName: fn } return styles.
 */
function extractHandlers(registered) {
  if (registered && registered.handlers && typeof registered.handlers === 'object') {
    return registered.handlers;
  }
  // Filter out non-function properties (like setExecutor)
  const handlers = {};
  for (const [key, val] of Object.entries(registered)) {
    if (typeof val === 'function') {
      handlers[key] = val;
    }
  }
  return handlers;
}

/**
 * Initialize all action modules and return a unified executeAction function.
 * @param {import('mineflayer').Bot} bot
 * @returns {Function} executeAction(action) — dispatches any action object
 */
function createExecutor(bot) {
  // Register all modules
  const basic = basicModule.register(bot, goals);
  const building = buildingModule.register(bot, goals);
  const builder = builderModule.register(bot, goals);
  const inventory = inventoryModule.register(bot, goals);
  const mining = miningModule.register(bot, goals);
  const farming = farmingModule.register(bot, goals);
  const trading = tradingModule.register(bot, goals);
  const hunting = huntingModule.register(bot, goals);
  const fishing = fishingModule.register(bot, goals);
  const knowledge = knowledgeModule.register(bot, goals);

  // Merge all handlers into a single map (handles both return patterns)
  const allHandlers = {
    ...extractHandlers(basic),
    ...extractHandlers(building),
    ...extractHandlers(builder),
    ...extractHandlers(inventory),
    ...extractHandlers(mining),
    ...extractHandlers(farming),
    ...extractHandlers(trading),
    ...extractHandlers(hunting),
    ...extractHandlers(fishing),
    ...extractHandlers(knowledge),
  };
  console.log(`📋 Action dispatcher loaded ${Object.keys(allHandlers).length} actions: ${Object.keys(allHandlers).join(', ')}`);

  // ── Repeat-loop guard ──────────────────────────────────────────────────────
  // Detects an LLM re-issuing the exact same plan over and over (Mindcraft's
  // "fast-loop" protection, adapted to identical-payload repetition).
  const REPEAT_WINDOW_MS = 30000;
  const REPEAT_LIMIT = 4;
  let recentRuns = [];

  function loopGuardCheck(action) {
    const now = Date.now();
    recentRuns = recentRuns.filter(run => now - run.t < REPEAT_WINDOW_MS);
    const key = JSON.stringify(action);
    const repeats = recentRuns.filter(run => run.key === key).length;
    if (repeats >= REPEAT_LIMIT - 1) {
      return { blocked: true, key };
    }
    recentRuns.push({ key, t: now });
    return { blocked: false, key };
  }

  function resetLoopGuard() {
    recentRuns = [];
  }

  // The unified executor
  async function executeAction(action) {
    if (!action || typeof action !== 'object' || !action.action) {
      bot.chat('Invalid action plan.');
      return { success: false, error: 'invalid_action_plan' };
    }

    const guard = loopGuardCheck(action);
    if (guard.blocked) {
      console.warn(`[LoopGuard] Identical action repeated ${REPEAT_LIMIT}x in ${REPEAT_WINDOW_MS / 1000}s — blocking:`, guard.key);
      bot.chat('Detected a repeating action loop. Stopping.');
      resetLoopGuard();
      return { success: false, error: 'repeat_loop_detected' };
    }

    console.log('🤖 Executing:', JSON.stringify(action));

    let handler = allHandlers[action.action];
    if (!handler) {
      // Grammar safety net: attempt typo repair against the action registry
      const suggestion = actionDocs.suggestActionName(action.action);
      if (suggestion && suggestion !== action.action) {
        console.log(`[Grammar] Unknown action "${action.action}" auto-corrected to "${suggestion}"`);
        handler = allHandlers[suggestion];
      }
    }

    if (handler) {
      try {
        const result = await handler(action);
        if (result && typeof result === 'object') {
          return result;
        }
        return { success: true };
      } catch (err) {
        console.error(`Action "${action.action}" failed:`, err);
        bot.chat(`Action failed: ${err.message}`);
        return { success: false, error: err.message };
      }
    } else {
      const hint = actionDocs.suggestActionName(action.action);
      bot.chat(`Unknown action: ${action.action}${hint ? ` (did you mean ${hint}?)` : ''}`);
      return { success: false, error: `unknown_action:${action.action}` };
    }
  }

  // Wire up the sequence executor in basic module so it can call executeAction
  if (basic.setExecutor) {
    basic.setExecutor(executeAction);
  }

  executeAction.resetLoopGuard = resetLoopGuard;

  return executeAction;
}

module.exports = { createExecutor };
