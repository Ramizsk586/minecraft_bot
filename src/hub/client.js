// ─── Hub Client (Phase 5, child side) ─────────────────────────────────────────
// Used by spawned agents (JOIN_HUB=true): connects back to the dashboard hub,
// announces itself, receives relayed bot↔bot messages, and pushes status.

const { io } = require('socket.io-client');

function connectToHub(bot) {
  const name = process.env.AGENT_NAME;
  if (!name || !bot) return;

  const url = process.env.HUB_URL || `http://127.0.0.1:${process.env.DASHBOARD_PORT || '3000'}`;
  const token = process.env.DASHBOARD_TOKEN || '';

  const socket = io(`${url}/hub`, {
    auth: { token, name, agentId: process.env.AGENT_ID || '' },
    reconnection: true,
    reconnectionDelay: 2000,
  });

  socket.on('connect', () => {
    console.log(`[Hub] Connected to dashboard hub at ${url} as "${name}".`);
    pushStatus();
  });

  // Bot-to-bot relay from the hub
  socket.on('relay-message', async ({ from, message } = {}) => {
    if (!from || !message) return;
    console.log(`[Hub] Relay from ${from}: ${message}`);
    try {
      if (typeof bot._handleRelayMessage === 'function') {
        await bot._handleRelayMessage(from, message);
      }
    } catch (err) {
      console.error('[Hub] Relay handling failed:', err.message);
    }
  });

  socket.on('landmark-shared', (data) => {
    if (!data || !data.name || !data.position) return;
    try {
      const landmarks = require('../brain/landmarks');
      landmarks.rememberLandmark(bot.username, data.name, data.position);
    } catch (_) {}
  });

  socket.on('resource-requested', async (data) => {
    if (!data || !data.item || !data.requester || data.requester === name) return;
    if (!bot.inventory || !bot.pathfinder) return;

    const requestedItemName = String(data.item).toLowerCase();
    const matchingItems = bot.inventory.items().filter(i => i.name === requestedItemName);
    if (matchingItems.length === 0) return;

    const totalCount = matchingItems.reduce((acc, i) => acc + i.count, 0);
    const amountToGive = Math.min(data.count || 16, totalCount);
    if (amountToGive <= 0) return;

    if (data.position && data.position.x !== undefined) {
      console.log(`[Hub Collaboration] ${name} fulfilling resource request (${amountToGive}x ${requestedItemName}) for ${data.requester}...`);
      try {
        const { goals } = require('mineflayer-pathfinder');
        const gestures = require('../brain/gestures');
        await bot.pathfinder.goto(new goals.GoalNear(data.position.x, data.position.y, data.position.z, 2));
        
        const targetItem = matchingItems[0];
        await bot.toss(targetItem.type, targetItem.metadata, amountToGive);
        gestures.swingArm(bot);
        bot.chat(`Here are your ${amountToGive}x ${requestedItemName.replace(/_/g, ' ')}, ${data.requester}!`);
      } catch (err) {
        console.error(`[Hub Collaboration] Transfer failed: ${err.message}`);
      }
    }
  });

  socket.on('disconnect', () => {
    console.log('[Hub] Disconnected from hub.');
  });

  // Lightweight status heartbeat
  const statusTimer = setInterval(pushStatus, 5000);
  bot.once('end', () => clearInterval(statusTimer));

  function pushStatus() {
    let inventory = [];
    if (bot.inventory && typeof bot.inventory.items === 'function') {
      inventory = bot.inventory.items().map(i => ({
        name: i.name,
        count: i.count,
        slot: i.slot
      }));
    }
    const pos = (bot.entity && bot.entity.position) ? {
      x: Math.round(bot.entity.position.x),
      y: Math.round(bot.entity.position.y),
      z: Math.round(bot.entity.position.z)
    } : { x: 0, y: 0, z: 0 };

    socket.emit('agent-status', {
      name,
      inGame: !!bot.entity,
      health: bot.health ?? null,
      food: bot.food ?? null,
      position: pos,
      currentTask: bot._currentTask || 'Idle',
      inventory,
      viewerPort: bot._viewerPort || null
    });
  }

  bot._hubSocket = socket;
}

module.exports = { connectToHub };
