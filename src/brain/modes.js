const ModeController = require('./modeController');
const gestures = require('./gestures');
const eatBrain = require('./eat');
const survivalEngine = require('./survivalEngine');

let controller = null;

/**
 * Initializes and starts the OO Mode Controller for the bot.
 * Registers high-priority reactive survival, self-defense, eating, torching, and human gaze modes.
 * @param {Object} bot - The mineflayer bot instance.
 */
function startModesLoop(bot) {
  if (controller) controller.stop();

  controller = new ModeController(bot);

  // 1. Fire & Lava Emergency Response (Priority 95)
  controller.registerMode({
    name: 'fire_safety',
    priority: 95,
    interrupts: 'all',
    cortexLockName: 'fire_emergency',
    shouldTrigger: async (bot) => {
      const blockAtBot = bot.blockAt(bot.entity.position);
      const headBlock = bot.blockAt(bot.entity.position.offset(0, 1, 0));
      return (
        blockAtBot?.name === 'lava' || headBlock?.name === 'lava' ||
        blockAtBot?.name === 'fire' || headBlock?.name === 'fire'
      );
    },
    execute: async (bot) => {
      console.log('[Modes] Fire Safety: Emergency detected (Lava/Fire)!');
      const waterBucket = bot.inventory.items().find(i => i.name === 'water_bucket');
      if (waterBucket) {
        try {
          await bot.equip(waterBucket, 'hand');
          const block = bot.blockAt(bot.entity.position);
          await bot.placeBlock(block, new bot.registry.Vec3(0, 1, 0));
          return;
        } catch (_) {}
      }
      bot.setControlState('jump', true);
      bot.setControlState('sprint', true);
      bot.setControlState('forward', true);
      setTimeout(() => bot.clearControlStates(), 1500);
    }
  });

  // 2. Drowning Self-Preservation Mode (Priority 90)
  controller.registerMode({
    name: 'self_preservation',
    priority: 90,
    shouldTrigger: async (bot) => {
      const blockAtBot = bot.blockAt(bot.entity.position);
      const headBlock = bot.blockAt(bot.entity.position.offset(0, 1.6, 0));
      const inWater = (blockAtBot?.name === 'water' || headBlock?.name === 'water');
      return inWater && bot.oxygenLevel < 20;
    },
    execute: async (bot) => {
      bot.setControlState('jump', true);
    }
  });

  // 3. Autonomous Smart Eating Mode (Priority 85)
  controller.registerMode({
    name: 'auto_eat',
    priority: 85,
    shouldTrigger: async (bot) => {
      return (bot.food < 14) && (!bot.pathfinder || !bot.pathfinder.isMoving());
    },
    execute: async (bot) => {
      try {
        await eatBrain.smartEat(bot);
      } catch (_) {}
    }
  });

  // 4. Hostile Mob Self-Defense Mode (Priority 80)
  controller.registerMode({
    name: 'self_defense',
    priority: 80,
    interrupts: 'all',
    cortexLockName: 'emergency_combat',
    shouldTrigger: async (bot) => {
      const hostileEntities = Object.values(bot.entities)
        .filter(e => e.type === 'mob' && e.position.distanceTo(bot.entity.position) < 6)
        .filter(e => {
          const name = e.name?.toLowerCase() || '';
          const hostiles = ['zombie', 'skeleton', 'creeper', 'spider', 'witch', 'slime', 'drowned', 'husk', 'enderman', 'phantom'];
          return hostiles.includes(name);
        });
      return hostileEntities.length > 0;
    },
    execute: async (bot) => {
      const hostileEntities = Object.values(bot.entities)
        .filter(e => e.type === 'mob' && e.position.distanceTo(bot.entity.position) < 6)
        .filter(e => {
          const name = e.name?.toLowerCase() || '';
          const hostiles = ['zombie', 'skeleton', 'creeper', 'spider', 'witch', 'slime', 'drowned', 'husk', 'enderman', 'phantom'];
          return hostiles.includes(name);
        });

      if (hostileEntities.length > 0) {
        const target = hostileEntities[0];
        if (bot.pvp && bot.pvp.target !== target) {
          console.log(`[Modes] Defense: Engaging hostile ${target.name} within 6 blocks.`);
          const weapon = bot.inventory.items().find(i => i.name.endsWith('_sword') || i.name.endsWith('_axe'));
          if (weapon) {
            try {
              await bot.equip(weapon, 'hand');
            } catch {}
          }
          bot.pvp.attack(target);
        }
      }
    }
  });

  // 5. Dark Safety & Torch Placement Mode (Priority 30)
  controller.registerMode({
    name: 'dark_safety',
    priority: 30,
    shouldTrigger: async (bot) => {
      if (bot._currentTask || (bot.pathfinder && bot.pathfinder.isMoving())) return false;
      const block = bot.blockAt(bot.entity.position);
      if (!block || block.light >= 7) return false;
      const torch = bot.inventory.items().find(i => i.name === 'torch');
      return !!torch;
    },
    execute: async (bot) => {
      const torch = bot.inventory.items().find(i => i.name === 'torch');
      if (!torch) return;
      try {
        const pos = bot.entity.position.floored();
        const below = bot.blockAt(pos.offset(0, -1, 0));
        if (below && below.name !== 'air' && below.name !== 'water') {
          await bot.equip(torch, 'hand');
          const airBlock = bot.blockAt(pos);
          if (airBlock && airBlock.name === 'air') {
            await bot.placeBlock(below, new bot.registry.Vec3(0, 1, 0));
            gestures.swingArm(bot);
          }
        }
      } catch (_) {}
    }
  });

  // 6. Autonomous Armor & Shield Gear Management Mode (Priority 25)
  controller.registerMode({
    name: 'survival_gear',
    priority: 25,
    shouldTrigger: async (bot) => {
      if (bot._currentTask || (bot.pathfinder && bot.pathfinder.isMoving())) return false;
      return true; // Background maintenance check on gear, shield, and suffocation
    },
    execute: async (bot) => {
      try {
        await survivalEngine.autoEquipBestArmor(bot);
        await survivalEngine.checkShieldProtection(bot);
        await survivalEngine.handleSuffocation(bot);
      } catch (_) {}
    }
  });

  // 7. Dynamic Human Player Gaze & Eye Contact Mode (Priority 20)
  controller.registerMode({
    name: 'player_gaze',
    priority: 20,
    shouldTrigger: async (bot) => {
      if (bot._currentTask || (bot.pathfinder && bot.pathfinder.isMoving())) return false;
      const players = Object.values(bot.players || {})
        .filter(p => p.entity && p.username !== bot.username)
        .filter(p => p.entity.position.distanceTo(bot.entity.position) < 6);
      return players.length > 0;
    },
    execute: async (bot) => {
      const players = Object.values(bot.players || {})
        .filter(p => p.entity && p.username !== bot.username)
        .filter(p => p.entity.position.distanceTo(bot.entity.position) < 6);
      if (players.length > 0) {
        await gestures.lookAt(bot, players[0].entity);
      }
    }
  });

  controller.start();
}

/**
 * Stops the OO Mode Controller loop.
 */
function stopModesLoop() {
  if (controller) {
    controller.stop();
    controller = null;
  }
}

module.exports = {
  startModesLoop,
  stopModesLoop
};
