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

  socket.on('agent-command', ({ cmd } = {}) => {
    if (cmd === 'shutdown' || cmd === 'stop') process.exit(0);
  });

  socket.on('disconnect', () => {
    console.log('[Hub] Disconnected from hub.');
  });

  // Lightweight status heartbeat
  const statusTimer = setInterval(pushStatus, 5000);
  bot.once('end', () => clearInterval(statusTimer));

  function pushStatus() {
    socket.emit('agent-status', {
      name,
      inGame: !!bot.entity,
      health: bot.health ?? null,
      food: bot.food ?? null,
      currentTask: bot._currentTask || null,
    });
  }

  bot._hubSocket = socket;
}

module.exports = { connectToHub };
