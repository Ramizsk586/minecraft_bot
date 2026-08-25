// ─── LLM: Eat Decision ───────────────────────────────────────────────────────
// Replaces the removed mineflayer-auto-eat plugin and the old hardcoded "always
// eat when hungry" reflex with a deliberate LLM-driven decision.
//
// Flow:
//   1. Sanity guards — never decide / act when the bot's status hasn't been
//      reported yet (health/food unknown right after spawn) and never eat when
//      the bar is effectively full. This fixes the "tries to eat at spawn while
//      full" bug.
//   2. When the bot genuinely needs food, it "asks" the LLM with a compact,
//      factual prompt describing health / hunger / inventory / threats / task.
//   3. The LLM answers a strict JSON decision: {"shouldEat": bool, "reason": "..."}.
//   4. A deterministic fallback guarantees the bot never starves if the LLM is
//      unavailable (network error, missing key, etc.).

const {
  resolveApiBase,
  resolveModel,
  buildHeaders,
} = require('../providers');

const MIN_HUNGER_TO_ASK = 18; // above this the bar is effectively full — don't even ask
const URGENT_FALLBACK_HUNGER = 12; // eat regardless of LLM if at/below this and LLM fails

function envValue(name, fallback = '') {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : fallback;
}

function buildLlmCfg() {
  const provider = envValue('PROVIDER', 'openrouter').toLowerCase();
  const rawApiBase = envValue('LLM_API_BASE');
  const rawModel = envValue('LLM_MODEL');
  const apiKey = envValue('MODEL_KEY') || envValue('LLM_API_KEY') || envValue('OPENROUTER_API_KEY');
  return {
    provider,
    apiBase: resolveApiBase(provider, rawApiBase),
    apiKey,
    model: resolveModel(provider, rawModel),
    referer: envValue('OPENROUTER_SITE_URL'),
    title: envValue('OPENROUTER_APP_NAME', 'Minecraft AI Bot'),
  };
}


/**
 * A minimal, self-contained OpenAI-compatible chat completion call used ONLY for
 * the eat decision so the cortex doesn't depend on bot.js internals.
 */
async function chatCompletion(cfg, messages, maxTokens) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const headers = buildHeaders({ provider: cfg.provider, apiKey: cfg.apiKey, referer: cfg.referer, title: cfg.title });
    const body = {
      model: cfg.model,
      max_tokens: maxTokens,
      temperature: 0.1,
      messages,
    };

    let res = await fetch(`${cfg.apiBase}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    // Some providers reject response_format: retry without it.
    if (!res.ok) {
      const text = await res.text();
      if (/json_schema|response_format|structured/i.test(text)) {
        delete body.response_format;
        res = await fetch(`${cfg.apiBase}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`LLM eat request failed (${res.status}): ${text.slice(0, 200)}`);
        }
      } else {
        throw new Error(`LLM eat request failed (${res.status}): ${text.slice(0, 200)}`);
      }
    }

    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || '';
  } finally {
    clearTimeout(timeoutId);
  }
}

const KEY_OPTIONAL_PROVIDERS = ['ollama', 'lmstudio', 'localai', 'vllm', 'custom'];

function listFoodInInventory(bot, limit = 6) {
  const { isFood } = require('../brain/eat');
  const owned = {};
  for (const item of bot.inventory.items()) {
    if (isFood(item.name)) {
      owned[item.name] = (owned[item.name] || 0) + item.count;
    }
  }
  return Object.entries(owned)
    .map(([name, count]) => `${name} x${count}`)
    .slice(0, limit)
    .join(', ') || 'none';
}

function describeThreat(threatLevel) {
  if (!threatLevel) return 'none';
  if (threatLevel.level) return threatLevel.level;
  return String(threatLevel);
}

function buildEatPrompt(bot, opts) {
  const food = Number.isFinite(bot.food) ? bot.food : 'unknown';
  const health = Number.isFinite(bot.health) ? bot.health : 'unknown';
  const saturation = Number.isFinite(bot.foodSaturation) ? bot.foodSaturation : 'unknown';
  const task = bot._currentTask || 'none';

  return [
    'You are the survival brain of a Minecraft bot. Decide whether it should eat RIGHT NOW.',
    '',
    `Health: ${health}/20`,
    `Hunger: ${food}/20`,
    `Saturation: ${saturation}`,
    `Food in inventory: ${listFoodInInventory(bot)}`,
    `Nearby threat level: ${describeThreat(opts.threatLevel)}`,
    `Current task: ${task}`,
    '',
    'Rules:',
    '- Eat if the hunger bar is meaningfully low or the bot is hungry and it is safe.',
    '- Do NOT eat if the hunger bar is high/full (18+) — that wastes food.',
    '- Do NOT eat during active combat unless critically hungry.',
    '- Prefer eating when idle or between tasks over interrupting urgent work.',
    '',
    'Reply with STRICT JSON only: {"shouldEat": true/false, "reason": "short reason"}',
  ].join('\n');
}

function parseDecision(raw) {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (typeof obj.shouldEat === 'boolean') return obj;
  } catch { /* fall through to regex */ }

  // Regex fallback for models that wrap the JSON in text/fences.
  const m = raw.match(/\{\s*"shouldEat"\s*:\s*(true|false)[\s\S]*?"reason"\s*:\s*"([^"]*)"/i);
  if (m) {
    return { shouldEat: m[1] === 'true', reason: m[2] || '' };
  }
  const noWords = /\b(no|not now|don't|do not|unnecessary)\b/i;
  const yesWords = /\b(yes|eat now|should eat|absolutely)\b/i;
  if (yesWords.test(raw) && !noWords.test(raw)) {
    return { shouldEat: true, reason: 'parsed from text' };
  }
  if (noWords.test(raw) && !yesWords.test(raw)) {
    return { shouldEat: false, reason: 'parsed from text' };
  }
  return null;
}

/**
 * Decide whether the bot should eat.
 *
 * @param {import('mineflayer').Bot} bot
 * @param {object} [opts]
 * @param {string|object} [opts.threatLevel='none']
 * @param {boolean} [opts.force=false]  - Assume the caller already wants to eat; only guards apply.
 * @param {boolean} [opts.allowFallback=true] - On LLM failure fall back to a heuristic when urgent.
 * @returns {Promise<{shouldEat: boolean, reason: string, source: 'guard'|'llm'|'fallback'}>}
 */
async function decideShouldEat(bot, opts = {}) {
  const { threatLevel = 'none', force = false, allowFallback = true } = opts;

  // Guard 1: status not yet known (right after spawn). Never judge or act on unknowns.
  if (!Number.isFinite(bot.food) || !Number.isFinite(bot.health)) {
    return { shouldEat: false, reason: 'status unknown (waiting for server health/food)', source: 'guard' };
  }

  // Guard 2: effectively full — don't waste food or make an LLM round trip.
  if (bot.food >= MIN_HUNGER_TO_ASK && !force) {
    return { shouldEat: false, reason: `hunger is fine (${bot.food}/20)`, source: 'guard' };
  }

  const cfg = buildLlmCfg();
  const llmAvaliable = cfg.apiKey || KEY_OPTIONAL_PROVIDERS.includes(cfg.provider);
  if (!force && llmAvaliable) {
    try {
      const raw = await chatCompletion(cfg, [
        { role: 'system', content: 'You are a concise survival decision module. Emit strict JSON only.' },
        { role: 'user', content: buildEatPrompt(bot, { threatLevel }) },
      ], 60);

      const decided = parseDecision(raw);
      if (decided) {
        return { shouldEat: !!decided.shouldEat, reason: decided.reason || 'llm', source: 'llm' };
      }
      console.log(`[EatDecision] LLM returned unparseable decision, using fallback. raw=${raw}`);
    } catch (err) {
      console.log(`[EatDecision] LLM unavailable (${err.message}) — using fallback.`);
    }
  }

  // Deterministic fallback so the bot never starves.
  if (force) {
    return { shouldEat: true, reason: 'forced/procurement path', source: 'fallback' };
  }
  if (allowFallback) {
    const threshold = Number.isFinite(opts.foodThreshold) ? opts.foodThreshold : 14;
    const shouldEatHeuristic = bot.food <= URGENT_FALLBACK_HUNGER || bot.food <= threshold;
    return {
      shouldEat: shouldEatHeuristic,
      reason: shouldEatHeuristic ? `hunger threshold (${bot.food}/20)` : `not hungry enough (${bot.food}/20)`,
      source: 'fallback',
    };
  }
  return { shouldEat: false, reason: 'no LLM and fallback disabled', source: 'fallback' };
}

module.exports = {
  decideShouldEat,
  buildEatPrompt,
  parseDecision,
};


