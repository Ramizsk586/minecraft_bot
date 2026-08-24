// ─── Hub Agent Manager (Phase 5) ──────────────────────────────────────────────
// Runs inside the main dashboard process. Spawns additional named bots as
// child processes of src/bot.js (JOIN_HUB=true), tracks their sockets, and
// relays bot↔bot messages Mindserver-style.

const { fork } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const agents = new Map(); // name -> { proc, socket, meta }
let nextAgentId = 1;
let boundIo = null;
let hubToken = null;

const NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;

function serialize() {
  return [...agents.entries()].map(([name, a]) => ({
    name,
    running: !!a.proc && a.proc.exitCode === null,
    online: !!a.socket,
    agentId: a.meta.agentId,
    startedAt: a.meta.startedAt,
    status: a.status || {
      health: null,
      food: null,
      inGame: false,
      position: { x: 0, y: 0, z: 0 },
      currentTask: 'Idle',
      inventory: [],
      viewerPort: 3001 + (a.meta?.agentId || 0)
    }
  }));
}

function broadcastList() {
  if (!boundIo) return;
  boundIo.emit('agents-list', serialize());
  boundIo.of('/hub').emit('agents-list', serialize());
}

function logFor(name, text) {
  console.log(`[${name}] ${text}`);
}

/**
 * Spawn a new named agent as a child process.
 */
function startAgent(name, options = {}) {
  if (!NAME_PATTERN.test(name || '')) {
    return { ok: false, error: 'Agent name must be 3-16 chars (letters/digits/_).' };
  }
  if (agents.has(name) && agents.get(name).proc && agents.get(name).proc.exitCode === null) {
    return { ok: false, error: `"${name}" is already running.` };
  }

  const port = options.port || parseInt(process.env.DASHBOARD_PORT, 10) || 3000;
  const agentId = options.agentId !== undefined ? options.agentId : nextAgentId++;

  const env = {
    ...process.env,
    AGENT_NAME: name,
    AGENT_ID: String(agentId),
    VIEWER_PORT: String(3001 + agentId),
    MC_USERNAME: name,
    MC_AUTO_START: 'true',
    JOIN_HUB: 'true',
    HUB_URL: `http://127.0.0.1:${port}`,
    DASHBOARD_TOKEN: hubToken || process.env.DASHBOARD_TOKEN || '',
    DASHBOARD_PORT: String(port),
  };
  if (options.taskJson) env.MC_TASK = options.taskJson;
  else delete env.MC_TASK;

  const proc = fork(path.join(ROOT, 'src', 'bot.js'), [], {
    env,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  proc.stdout.on('data', (chunk) => {
    String(chunk).split('\n').filter(Boolean).slice(0, 20).forEach(l => logFor(name, l));
  });
  proc.stderr.on('data', (chunk) => {
    String(chunk).split('\n').filter(Boolean).slice(0, 20).forEach(l => console.error(`[${name}] ${l}`));
  });
  proc.on('exit', (code, signal) => {
    logFor(name, `exited (code=${code}, signal=${signal ?? 'none'})`);
    const entry = agents.get(name);
    if (entry) entry.proc = null; // any exit (clean or killed) means not running
    broadcastList();
  });

  agents.set(name, { proc, socket: null, meta: { agentId, startedAt: Date.now() } });
  logFor(name, `spawned (agentId=${agentId})`);
  broadcastList();
  return { ok: true, name, agentId };
}

function stopAgent(name) {
  const entry = agents.get(name);
  const running = entry && entry.proc && entry.proc.exitCode === null;
  if (!entry || (!running && !entry.socket)) {
    return { ok: false, error: `"${name}" is not running.` };
  }
  // Prefer graceful shutdown through the hub socket, then force-kill
  if (entry.socket) {
    try { entry.socket.emit('agent-command', { cmd: 'shutdown' }); } catch {}
  }
  if (running) {
    setTimeout(() => {
      try {
        if (entry.proc && entry.proc.exitCode === null) {
          entry.proc.kill();
        }
      } catch {}
    }, 2500);
  }
  return { ok: true, name };
}

function deleteAgent(name) {
  if (!agents.has(name)) {
    return { ok: false, error: `"${name}" does not exist.` };
  }
  const entry = agents.get(name);
  if (entry && entry.proc && entry.proc.exitCode === null) {
    stopAgent(name);
  }
  agents.delete(name);
  broadcastList();
  return { ok: true, name };
}

function restartAgent(name) {
  const entry = agents.get(name);
  const agentId = entry?.meta?.agentId;
  stopAgent(name);
  setTimeout(() => startAgent(name, { agentId }), 1500);
  return { ok: true, name, restarting: true };
}

/**
 * Relay a chat message between bots through the hub.
 * @param {string} fromName - sender label ('Dashboard' or another agent)
 */
function sendToBot(fromName, toName, message) {
  const entry = agents.get(toName);
  if (!entry || !entry.socket) {
    return { ok: false, error: `"${toName}" is not connected.` };
  }
  entry.socket.emit('relay-message', { from: fromName, message: String(message || '').slice(0, 240) });
  return { ok: true };
}

/**
 * Bind the manager to the dashboard's Socket.IO server.
 */
function bind({ io, token }) {
  boundIo = io;
  hubToken = token;

  const hubNamespace = io.of('/hub');
  hubNamespace.use((socket, next) => {
    if (socket.handshake.auth && socket.handshake.auth.token === token) return next();
    next(new Error('unauthorized'));
  });

  hubNamespace.on('connection', (socket) => {
    const name = socket.handshake.auth && socket.handshake.auth.name;
    if (!name || !NAME_PATTERN.test(name)) {
      socket.disconnect(true);
      return;
    }
    let entry = agents.get(name);
    if (!entry) {
      entry = { proc: null, socket: null, meta: { agentId: parseInt(socket.handshake.auth.agentId, 10) || nextAgentId++, startedAt: Date.now(), external: true } };
      agents.set(name, entry);
    } else if (entry.proc && entry.meta.external !== true) {
      // This socket belongs to the child we spawned — attach it
    }
    entry.socket = socket;
    console.log(`[Hub] Agent "${name}" connected.`);
    broadcastList();

    socket.on('agent-status', (statusData) => {
      if (entry && statusData && typeof statusData === 'object') {
        const posX = Number(statusData.position?.x) || 0;
        const posY = Number(statusData.position?.y) || 0;
        const posZ = Number(statusData.position?.z) || 0;
        const items = Array.isArray(statusData.inventory) ? statusData.inventory.slice(0, 45) : [];

        entry.status = {
          health: typeof statusData.health === 'number' ? Math.max(0, Math.min(20, statusData.health)) : null,
          food: typeof statusData.food === 'number' ? Math.max(0, Math.min(20, statusData.food)) : null,
          inGame: !!statusData.inGame,
          position: { x: Math.round(posX), y: Math.round(posY), z: Math.round(posZ) },
          currentTask: String(statusData.currentTask || 'Idle').slice(0, 200),
          inventory: items,
          viewerPort: typeof statusData.viewerPort === 'number' ? statusData.viewerPort : (3001 + (entry.meta?.agentId || 0))
        };
        broadcastList();
      }
    });

    socket.on('broadcast-landmark', (data) => {
      hubNamespace.emit('landmark-shared', data);
    });

    socket.on('request-resource', (data) => {
      socket.broadcast.emit('resource-requested', data);
    });

    socket.on('disconnect', () => {
      if (entry.socket === socket) entry.socket = null;
      console.log(`[Hub] Agent "${name}" disconnected.`);
      broadcastList();
    });
  });
}

module.exports = {
  bind,
  startAgent,
  stopAgent,
  deleteAgent,
  restartAgent,
  sendToBot,
  list: serialize,
};
