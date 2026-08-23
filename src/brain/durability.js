// ─── Brain: Durability Manager ───────────────────────────────────────────────
// Watches gear wear and swaps spares BEFORE equipment snaps mid-fight/work.
//
//  - Combat: checkCombatGear() runs inside tactics.ensureCombatLoadout (fight
//    start + every 8th combat tick) — swaps a nearly-broken shield/armor piece
//    for a healthier spare, warns when nothing is left to swap.
//  - Tools: findBestUsable() picks the healthiest hoe/axe/etc. from inventory
//    (used by farming so tilling never stops on a dead hoe).
//
// Mineflayer items expose maxDurability + durabilityUsed (null for stackables).

'use strict';

const MATERIAL_ORDER = ['netherite', 'diamond', 'iron', 'golden', 'stone', 'wooden', 'leather'];

const WARN_PCT = 20;   // chat warning threshold
const SWAP_PCT = 10;   // swap-to-spare threshold

function getDurabilityPct(item) {
  if (!item || !item.maxDurability || item.durabilityUsed == null) return null;
  return Math.max(0, ((item.maxDurability - item.durabilityUsed) / item.maxDurability) * 100);
}

function materialRank(itemName) {
  for (let i = 0; i < MATERIAL_ORDER.length; i++) {
    if (itemName.startsWith(`${MATERIAL_ORDER[i]}_`)) return MATERIAL_ORDER.length - i;
  }
  return 0;
}

// Healthiest spare in main inventory whose name ends with one of `suffixes`.
// Policy: prefer HEALTHY gear (>= HEALTHY_PCT) over nearly-broken pieces, then
// higher material tier, then more remaining durability — so we never burn down
// a nearly-dead piece while a healthier lower-tier spare exists.
const HEALTHY_PCT = 25;

function findBestUsable(bot, suffixes, { minPct = 2 } = {}) {
  let best = null;
  let bestScore = -Infinity;
  for (const item of bot.inventory.items()) {
    if (!suffixes.some(suffix => item.name.endsWith(suffix))) continue;
    const pct = getDurabilityPct(item);
    if (pct != null && pct < minPct) continue; // about to snap — skip
    const healthy = pct == null || pct >= HEALTHY_PCT;
    const score = (healthy ? 1e6 : 0) + materialRank(item.name) * 1000 + (pct == null ? 100 : pct);
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

function warnOnce(bot, key, message, cooldownMs = 90000) {
  bot._durabilityWarnState = bot._durabilityWarnState || {};
  const now = Date.now();
  if (now - (bot._durabilityWarnState[key] || 0) < cooldownMs) return false;
  bot._durabilityWarnState[key] = now;
  bot.chat(message);
  return true;
}

// Swap helper shared by shield + armor handling. `typeToken` is the shared
// name fragment ('shield', 'helmet', ...) — note plain 'shield' has NO material
// prefix, so match exact-or-suffixed instead of blind endsWith.
// Returns true on swap.
async function swapIfWorn(bot, current, slotDest, typeToken, result) {
  if (!current) return false;
  const pct = getDurabilityPct(current);
  if (pct == null || pct >= SWAP_PCT) {
    if (pct != null && pct < WARN_PCT) {
      result.warnings.push(warnOnce(
        bot,
        `${typeToken}_low`,
        `⚠️ My ${typeToken} is wearing out (${Math.round(pct)}%) — watch for a spare.`
      ));
    }
    return false;
  }

  // Nearly broken — look for a strictly healthier spare of the same type
  const matchesType = (name) => name === typeToken || name.endsWith(`_${typeToken}`);
  let spare = null;
  let sparePct = pct;
  for (const item of bot.inventory.items()) {
    if (!matchesType(item.name)) continue;
    const candidatePct = getDurabilityPct(item) ?? 100;
    if (candidatePct > sparePct) {
      spare = item;
      sparePct = candidatePct;
    }
  }

  if (spare) {
    try {
      await bot.equip(spare, slotDest);
      result.swapped.push(`${typeToken}->${spare.name} (${Math.round(sparePct)}%)`);
      return true;
    } catch (_) { /* slot busy */ }
  } else {
    result.warnings.push(warnOnce(
      bot,
      `${typeToken}_critical`,
      `🚨 My ${typeToken} is about to break (${Math.round(pct)}%) and I have no spare!`
    ));
  }
  return false;
}

// Called from the combat loadout refresh — never throws.
async function checkCombatGear(bot) {
  const result = { swapped: [], warnings: [] };

  try {
    await swapIfWorn(bot, bot.inventory.slots[45], 'off-hand', 'shield', result);

    const armorSlots = [
      { token: 'helmet', slotId: 5, dest: 'head' },
      { token: 'chestplate', slotId: 6, dest: 'torso' },
      { token: 'leggings', slotId: 7, dest: 'legs' },
      { token: 'boots', slotId: 8, dest: 'feet' },
    ];
    for (const { token, slotId, dest } of armorSlots) {
      await swapIfWorn(bot, bot.inventory.slots[slotId], dest, token, result);
    }
  } catch (_) { /* gear checks must never break combat */ }

  return result;
}

module.exports = {
  getDurabilityPct,
  findBestUsable,
  checkCombatGear,
  warnOnce,
  SWAP_PCT,
  WARN_PCT,
};
