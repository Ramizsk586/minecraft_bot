const { Vec3 } = require('vec3');

const HAZARD_BLOCK_NAMES = new Set([
  'lava', 'flowing_lava', 'fire', 'soul_fire',
  'cactus', 'sweet_berry_bush', 'powder_snow', 'magma_block'
]);

function isAirBlock(block) {
  if (!block) return true;
  const n = block.name;
  return n === 'air' || n === 'cave_air' || n === 'void_air';
}

/**
 * Applies runtime hooks to mineflayer-pathfinder to prevent stuck loops and avoid hazards.
 * @param {Object} bot - The mineflayer bot instance.
 */
function applyHooks(bot) {
  const stallCounters = new Map(); // key: 'x,y,z' -> { count, timestamp }
  const EXPIRATION_MS = 5 * 60 * 1000; // 5 minutes expiration for stall exclusion area

  /**
   * Records a movement stall at a specific position.
   */
  bot.recordStall = (pos) => {
    if (!pos) return;
    const key = `${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}`;
    const now = Date.now();
    const existing = stallCounters.get(key) || { count: 0, timestamp: now };
    existing.count++;
    existing.timestamp = now;
    stallCounters.set(key, existing);
    console.log(`[PathfinderHooks] Registered stall at ${key} (count: ${existing.count})`);
  };

  // Intercept movements when they are set
  const originalSetMovements = bot.pathfinder.setMovements;
  bot.pathfinder.setMovements = function (movements) {
    originalSetMovements.apply(this, arguments);
    if (movements) {
      if (!Array.isArray(movements.exclusionAreasStep)) {
        movements.exclusionAreasStep = [];
      }
      
      // Clean up previous hooks if any
      movements.exclusionAreasStep = movements.exclusionAreasStep.filter(f => 
        !['stallPenaltyHook', 'mobHazardHook', 'lavaFirePenaltyHook', 'deepHolePenaltyHook', 'ravineCliffPenaltyHook'].includes(f.name)
      );

      // 1. Stall Exclusion Hook
      const stallPenaltyHook = function stallPenaltyHook(block) {
        if (!block || !block.position) return 0;
        const key = `${block.position.x},${block.position.y},${block.position.z}`;
        const entry = stallCounters.get(key);
        if (entry) {
          if (Date.now() - entry.timestamp > EXPIRATION_MS) {
            stallCounters.delete(key);
            return 0;
          }
          return 1000 * entry.count;
        }
        return 0;
      };

      // 2. Mob & Creeper Hazard Hook (enemy proximity penalty)
      const mobHazardHook = function mobHazardHook(block) {
        if (!block || !block.position || !bot.entities) return 0;
        if (bot._combatState?.target || bot._currentTask) return 0;

        let maxPenalty = 0;
        const blockPos = block.position;

        for (const entity of Object.values(bot.entities)) {
          if (!entity || !entity.isValid || entity.id === bot.entity.id) continue;
          if (entity.type !== 'mob' && entity.type !== 'player') continue;

          const mobName = (entity.name || '').toLowerCase();
          const isHostile = ['creeper', 'zombie', 'skeleton', 'spider', 'witch', 'drowned', 'husk', 'phantom', 'warden', 'ravager', 'evoker'].includes(mobName);
          if (!isHostile) continue;

          const dist = entity.position.distanceTo(blockPos);
          if (mobName === 'creeper') {
            if (dist <= 4.0) maxPenalty = Math.max(maxPenalty, 6000 * (5.0 - dist));
          } else if (dist <= 3.0) {
            maxPenalty = Math.max(maxPenalty, 1800 * (4.0 - dist));
          }
        }
        return maxPenalty;
      };

      // 3. Lava, Fire & Environmental Hazard Hook
      const lavaFirePenaltyHook = function lavaFirePenaltyHook(block) {
        if (!block || !block.position) return 0;
        const name = block.name || '';

        if (HAZARD_BLOCK_NAMES.has(name)) {
          return 8000;
        }

        const pos = block.position;
        const offsets = [
          new Vec3(1, 0, 0), new Vec3(-1, 0, 0),
          new Vec3(0, 0, 1), new Vec3(0, 0, -1),
        ];

        for (const off of offsets) {
          const adj = bot.blockAt(pos.plus(off));
          if (adj && HAZARD_BLOCK_NAMES.has(adj.name)) {
            return 3500;
          }
        }
        return 0;
      };

      // 4. Deep Void & Fatal Drop Penalty Hook
      const deepHolePenaltyHook = function deepHolePenaltyHook(block) {
        if (!block || !block.position) return 0;
        const minY = bot.game?.minY ?? -64;
        if (block.position.y <= minY + 1) return 15000; // Void safety
        return 0;
      };

      // 5. Lava & Fire Drop Penalty Hook
      const ravineCliffPenaltyHook = function ravineCliffPenaltyHook(block) {
        if (!block || !block.position) return 0;
        const pos = block.position;
        const bBelow = bot.blockAt(pos.offset(0, -1, 0));
        if (bBelow && HAZARD_BLOCK_NAMES.has(bBelow.name)) {
          return 15000;
        }
        return 0;
      };

      movements.exclusionAreasStep.push(stallPenaltyHook);
      movements.exclusionAreasStep.push(mobHazardHook);
      movements.exclusionAreasStep.push(lavaFirePenaltyHook);
      movements.exclusionAreasStep.push(deepHolePenaltyHook);
      movements.exclusionAreasStep.push(ravineCliffPenaltyHook);

      movements.allowDoors = true;
      movements.allowParkour = true;
      movements.canSwim = true;

      // Protect player structures & utility blocks from destruction during pathfinding
      if (bot.registry) {
        const avoidNames = ['chest', 'crafting_table', 'furnace', 'blast_furnace', 'smoker', 'anvil', 'enchanting_table'];
        for (const n of avoidNames) {
          const id = bot.registry.blocksByName[n]?.id;
          if (id != null) movements.blocksToAvoid.add(id);
        }
      }
    }
  };

  // Track movements to detect stalls
  let lastPos = null;
  let lastPosTime = Date.now();
  
  const checkInterval = setInterval(() => {
    if (!bot || !bot.entity || bot.targetDigBlock) return;
    
    // Reset counters when not moving
    if (!bot.pathfinder || !bot.pathfinder.isMoving()) {
      lastPos = null;
      lastPosTime = Date.now();
      return;
    }

    const currentPos = bot.entity.position;
    if (lastPos && currentPos.distanceTo(lastPos) < 0.15) {
      // Stuck in nearly the exact same position for more than 2.5s while active
      if (Date.now() - lastPosTime > 2500) {
        bot.recordStall(currentPos);
        lastPosTime = Date.now(); // Reset timer to prevent double firing

        // Trigger path recalculation
        try {
          const currentGoal = bot.pathfinder.goal;
          if (currentGoal) {
            console.log('[PathfinderHooks] Bot is stuck. Forcing path recalculation...');
            bot.pathfinder.setGoal(null);
            bot.pathfinder.setGoal(currentGoal);
          }
        } catch (err) {
          console.error('[PathfinderHooks] Force recalculation failed:', err.message);
        }
      }
    } else {
      lastPos = currentPos.clone();
      lastPosTime = Date.now();
    }
  }, 500);

  // Auto-Door & Gate Opener Sensor (triggers while walking)
  const doorSensorInterval = setInterval(() => {
    if (!bot || !bot.entity || bot.targetDigBlock || !bot.pathfinder || !bot.pathfinder.isMoving()) return;

    const pos = bot.entity.position;
    const vel = bot.entity.velocity;
    if (!vel || (Math.abs(vel.x) < 0.02 && Math.abs(vel.z) < 0.02)) return;

    const aheadX = Math.floor(pos.x + Math.sign(vel.x) * 1.2);
    const aheadZ = Math.floor(pos.z + Math.sign(vel.z) * 1.2);
    const feetAhead = bot.blockAt(new Vec3(aheadX, Math.floor(pos.y), aheadZ));
    const headAhead = bot.blockAt(new Vec3(aheadX, Math.floor(pos.y) + 1, aheadZ));

    const isClosedDoorOrGate = (b) => {
      if (!b) return false;
      const isDoor = b.name.endsWith('_door') || b.name.endsWith('_gate') || b.name.endsWith('_trapdoor');
      if (!isDoor) return false;
      return (b.metadata & 0x4) === 0;
    };

    const doorToOpen = isClosedDoorOrGate(feetAhead) ? feetAhead : isClosedDoorOrGate(headAhead) ? headAhead : null;
    if (doorToOpen) {
      try {
        bot.activateBlock(doorToOpen);
        console.log(`[PathfinderHooks] Auto-opened closed ${doorToOpen.name} at ${doorToOpen.position}`);
      } catch {}
    }
  }, 350);

  // Monitor doors/gates to recalculate pathing immediately if opened/closed
  const onBlockUpdate = (oldBlock, newBlock) => {
    if (!oldBlock || !newBlock) return;
    const isDoor = (b) => b.name.endsWith('_door') || b.name.endsWith('_gate');
    if (isDoor(oldBlock) && isDoor(newBlock)) {
      const wasOpen = oldBlock.metadata & 0x4;
      const isOpen = newBlock.metadata & 0x4;
      if (wasOpen !== isOpen) {
        if (bot.pathfinder && bot.pathfinder.isMoving()) {
          const goal = bot.pathfinder.goal;
          if (goal) {
            console.log('[PathfinderHooks] Door state changed. Recalculating pathing...');
            bot.pathfinder.setGoal(null);
            bot.pathfinder.setGoal(goal);
          }
        }
      }
    }
  };
  bot.on('blockUpdate', onBlockUpdate);

  bot.once('end', () => {
    clearInterval(checkInterval);
    clearInterval(doorSensorInterval);
    bot.off('blockUpdate', onBlockUpdate);
  });
}

function configureMovements(bot, options = {}) {
  const { Movements } = require('mineflayer-pathfinder');
  const movements = new Movements(bot);

  const {
    canDig = true,
    dangerLevel = 'none',
    allowSprinting = true,
    allowParkour = true,
  } = options;

  movements.canDig = dangerLevel === 'high' ? false : canDig;
  movements.allowSprinting = allowSprinting;
  movements.allowParkour = allowParkour;
  movements.canSwim = true;

  if (bot.registry) {
    const avoidNames = ['chest', 'crafting_table', 'furnace', 'blast_furnace', 'smoker', 'anvil', 'enchanting_table', 'bed'];
    for (const n of avoidNames) {
      const id = bot.registry.blocksByName[n]?.id;
      if (id != null) movements.blocksToAvoid.add(id);
    }
  }

  bot.pathfinder.setMovements(movements);
  return movements;
}

module.exports = {
  applyHooks,
  configureMovements,
};
