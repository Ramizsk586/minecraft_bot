// ─── Brain: Combat Tactics Module ────────────────────────────────────────────
// Strategic combat layer used by attack.js's tick loop. Implements researched
// Minecraft mechanics:
//
//  Shields (minecraft.wiki/w/Blocking):
//   - Need 5 ticks (0.25 s) to activate; block a 90° front cone.
//   - Block melee, arrows and ALL explosions (creeper blasts included).
//   - While blocking you crawl at sneaking speed and CANNOT swing -> never
//     walk around blocked; raise it only when an impact is imminent.
//   - Axe hits DISABLE the shield for 5 s -> don't rely on it vs axe wielders
//     (vindicators, piglin brutes, axe-holding players).
//
//  Per-mob strategy (minecraft.wiki/w/Tutorial:Combat):
//   - Shooters (skeleton/stray/blaze/ghast/witch/pillager): sprint in unblocked,
//     snap the shield up only when a projectile is actually in flight, crit on
//     arrival, block between swings at close range.
//   - Creepers: strike ONCE, immediately back out past ~3.5 blocks so the
//     1.5 s fuse loses its target; face + block the blast if cornered.
//   - Plain melee: circle-strafe (already in attack.js), block only when hurt.
//
//  Armor: verify the strongest owned piece per slot at fight start and every
//  few ticks (armor-manager handles pickups; this catches deaths/swaps).

'use strict';

// ─── Engagement profiles ─────────────────────────────────────────────────────

const PROFILES = {
  default:    { kind: 'default' },
  melee:      { kind: 'melee', blockWhenHurt: true },
  shooter:    { kind: 'shooter', blockWhenHurt: true, blockCloseRange: true },
  explosive:  { kind: 'explosive', blockBlast: true, hitRun: true, safeDistance: 5.5 },
  axeWielder: { kind: 'axeWielder', blockWhenHurt: false }, // shield gets disabled
};

const MOB_PROFILES = {
  zombie: 'melee', husk: 'melee', drowned: 'melee', zombie_villager: 'melee',
  spider: 'melee', cave_spider: 'melee', silverfish: 'melee', endermite: 'melee',
  slime: 'melee', magma_cube: 'melee', phantom: 'melee', enderman: 'melee',
  piglin: 'melee', hoglin: 'melee', ravager: 'melee', guardian: 'shooter',
  skeleton: 'shooter', stray: 'shooter', pillager: 'shooter', blaze: 'shooter',
  ghast: 'shooter', witch: 'shooter', shulker: 'shooter', breeze: 'shooter',
  creeper: 'explosive',
  vindicator: 'axeWielder', piglin_brute: 'axeWielder', warden: 'axeWielder',
};

// Mobs/moves that disable shields on hit -> shield only helps vs projectiles
const AXE_WIELDER_MOBS = new Set(['vindicator', 'piglin_brute']);

const PROJECTILE_NAMES = new Set([
  'arrow', 'spectral_arrow', 'trident', 'small_fireball', 'fireball',
  'dragon_fireball', 'snowball', 'egg', 'wither_skull', 'shulker_bullet',
]);

function getProfile(entityName, entity = null) {
  if (entity && entity.type === 'player') {
    const held = entity.heldItem?.name || '';
    if (held.endsWith('_axe')) return PROFILES.axeWielder;
    return PROFILES.melee;
  }
  return PROFILES[MOB_PROFILES[entityName]] || PROFILES.default;
}

// ─── Incoming projectile detection ───────────────────────────────────────────

// Returns the closest projectile whose velocity vector points at the bot.
function findIncomingProjectile(bot, maxDistance = 10, maxAngleDeg = 55) {
  let best = null;
  let bestDist = Infinity;
  const cosLimit = Math.cos((maxAngleDeg * Math.PI) / 180);

  for (const entity of Object.values(bot.entities)) {
    if (!entity || !entity.isValid) continue;
    if (!PROJECTILE_NAMES.has(entity.name)) continue;

    const dx = bot.entity.position.x - entity.position.x;
    const dy = (bot.entity.position.y + 1.0) - entity.position.y;
    const dz = bot.entity.position.z - entity.position.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance > maxDistance || distance <= 0.01) continue;

    const v = entity.velocity;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (speed < 0.03) continue; // lying on the ground

    // Is the velocity vector aimed at us?
    const dot = ((v.x * dx) + (v.y * dy) + (v.z * dz)) / (speed * distance);
    if (dot < cosLimit) continue;

    if (distance < bestDist) {
      best = entity;
      bestDist = distance;
    }
  }
  return best;
}

// ─── Shield decision core ────────────────────────────────────────────────────
// Returns { block: boolean, reason: 'projectile'|'explosive'|'hurt'|'close'|null }
// The caller consumes 'projectile'/'explosive' ticks defensively (stand, face,
// raise); 'hurt'/'close' blocks happen BETWEEN swings (strikeMelee lowers it).

function shouldRaiseShield(bot, target, distance) {
  const shieldReady = bot.inventory.slots[45]?.name === 'shield';
  if (!shieldReady) return { block: false, reason: null };

  // 1. Real projectile in flight toward us -> raise RIGHT NOW (0.25 s lead)
  if (findIncomingProjectile(bot)) return { block: true, reason: 'projectile' };

  if (!target || !target.isValid) return { block: false, reason: null };
  const profile = getProfile(target.name, target);

  // 2. Creeper about to pop (or any blast in the face) -> blockable, face it
  if (profile.blockBlast && distance <= 4.5) return { block: true, reason: 'explosive' };

  // 3. Hurt in melee range -> turtling beats trading (except vs axes)
  const axeThreat = AXE_WIELDER_MOBS.has(target.name) ||
    (target.type === 'player' && (target.heldItem?.name || '').endsWith('_axe'));
  if (profile.blockWhenHurt && !axeThreat && bot.health <= 10 && distance <= 3.2) {
    return { block: true, reason: 'hurt' };
  }

  // 4. Shooter in our face -> block between their shots, swing between theirs
  if (profile.blockCloseRange && distance <= 3.2) {
    return { block: true, reason: 'close' };
  }

  return { block: false, reason: null };
}

// ─── Creeper hit-and-run ─────────────────────────────────────────────────────
// Called every tick. When true it CONSUMES the tick: the bot backs away out of
// blast/fuse range instead of approaching again.

function handleHitRun(bot, target, distance, state) {
  const profile = getProfile(target?.name, target);
  if (!profile.hitRun) return false;

  const now = Date.now();
  if (!state.hitRunBackUntil || now >= state.hitRunBackUntil) return false;

  if (distance < profile.safeDistance) {
    bot.setControlState('forward', false);
    bot.setControlState('sprint', false);
    bot.setControlState('left', false);
    bot.setControlState('right', false);
    bot.setControlState('back', true);
  } else {
    bot.clearControlStates(); // safe — resume next tick
  }
  return true;
}

// Call right after a melee swing lands (or is attempted) on the target.
function afterMeleeStrike(target, state) {
  const profile = getProfile(target?.name, target);
  if (profile.hitRun) {
    state.hitRunBackUntil = Date.now() + 850; // retreat during the fuse
  }
}

// ─── Combat loadout (armor + shield verification) ────────────────────────────

const ARMOR_RANK = [
  ['netherite', 6], ['diamond', 5], ['iron', 4], ['chainmail', 3],
  ['golden', 2], ['leather', 1],
];

const ARMOR_SLOTS = [
  { type: 'helmet', dest: 'head', slotId: 5 },
  { type: 'chestplate', dest: 'torso', slotId: 6 },
  { type: 'leggings', dest: 'legs', slotId: 7 },
  { type: 'boots', dest: 'feet', slotId: 8 },
];

function armorRank(itemName) {
  if (!itemName) return 0;
  if (!/_(helmet|chestplate|leggings|boots)$/.test(itemName)) return 0;
  for (const [material, rank] of ARMOR_RANK) {
    if (itemName.startsWith(`${material}_`)) return rank;
  }
  return 0; // unknown material (turtle_helmet etc.)
}

function describeSlot(slotItem) {
  if (!slotItem) return 'none';
  const rank = armorRank(slotItem.name);
  return rank > 0 ? `${slotItem.name.split('_')[0]}(${rank})` : 'other';
}

/**
 * Equip the strongest owned armor per slot + put the shield in the off-hand.
 * Cheap enough to run at fight start and periodically mid-fight.
 */
async function ensureCombatLoadout(bot) {
  const summary = { shield: false, upgrades: [] };

  // Shield to off-hand (slot 45)
  if (bot.inventory.slots[45]?.name !== 'shield') {
    const shield = bot.inventory.items().find(i => i.name === 'shield');
    if (shield) {
      try {
        await bot.equip(shield, 'off-hand');
        summary.shield = true;
        summary.upgrades.push('shield');
      } catch (_) { /* hand full / moving */ }
    }
  } else {
    summary.shield = true;
  }

  // Armor: upgrade any slot where we own strictly better gear than worn
  for (const { type, dest, slotId } of ARMOR_SLOTS) {
    const equipped = bot.inventory.slots[slotId];
    const equippedRank = armorRank(equipped?.name);

    let bestOwned = null;
    let bestRank = equippedRank; // must BEAT what's already worn
    for (const item of bot.inventory.items()) {
      const rank = armorRank(item.name);
      if (rank > bestRank && item.name.endsWith(`_${type}`)) {
        bestOwned = item;
        bestRank = rank;
      }
    }

    if (bestOwned) {
      try {
        await bot.equip(bestOwned, dest);
        summary.upgrades.push(`${type}->${bestOwned.name}`);
      } catch (_) { /* ignore */ }
    }
  }

  // Durability pass: swap nearly-broken shield/armor for healthier spares
  try {
    const durability = require('./durability');
    const gearResult = await durability.checkCombatGear(bot);
    summary.swapped = gearResult.swapped;
    summary.warnings = gearResult.warnings;
  } catch (_) { /* never break combat over bookkeeping */ }

  return summary;
}

function shieldPctText(bot) {
  const shield = bot.inventory.slots[45];
  if (shield?.name !== 'shield') return 'none';
  try {
    const durability = require('./durability');
    const pct = durability.getDurabilityPct(shield);
    return pct == null ? 'on' : `${Math.round(pct)}%`;
  } catch (_) {
    return 'on';
  }
}

function loadoutSummary(bot) {
  const parts = [];
  const held = bot.heldItem?.name || 'fists';
  parts.push(`weapon:${held}`);
  parts.push(`shield:${shieldPctText(bot)}`);
  parts.push(`armor:${describeSlot(bot.inventory.slots[5])}/${describeSlot(bot.inventory.slots[6])}/` +
    `${describeSlot(bot.inventory.slots[7])}/${describeSlot(bot.inventory.slots[8])}`);
  return parts.join(' | ');
}

module.exports = {
  PROFILES,
  MOB_PROFILES,
  getProfile,
  findIncomingProjectile,
  shouldRaiseShield,
  handleHitRun,
  afterMeleeStrike,
  ensureCombatLoadout,
  loadoutSummary,
};
