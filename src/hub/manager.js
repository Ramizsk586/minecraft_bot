// ─── Hub Agent Manager (Phase 5) ──────────────────────────────────────────────
// Runs inside the main dashboard process. Spawns additional named bots as
// child processes of src/bot.js (JOIN_HUB=true), tracks their sockets, and
// relays bot↔bot messages Mindserver-style.

const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const AGENTS_FILE = path.join(ROOT, 'memory_db', 'agents.json');
const agents = new Map(); // name -> { proc, socket, meta }
const agentConfigs = new Map(); // name -> { provider, apiBase, model, apiKey, persona }
let nextAgentId = 1;
let boundIo = null;
let hubToken = null;

const NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;

function saveAgentsToDisk() {
  try {
    const list = [...agents.entries()].map(([name, a]) => ({
      name,
      agentId: a.meta?.agentId || 1,
      config: agentConfigs.get(name) || {}
    }));
    fs.mkdirSync(path.dirname(AGENTS_FILE), { recursive: true });
    fs.writeFileSync(AGENTS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    console.error('[Hub] Failed to save agents.json:', err.message);
  }
}

function loadAgentsFromDisk() {
  try {
    if (!fs.existsSync(AGENTS_FILE)) return;
    const raw = fs.readFileSync(AGENTS_FILE, 'utf8');
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      for (const item of list) {
        if (!item.name || !NAME_PATTERN.test(item.name)) continue;
        const agentId = Number.isInteger(item.agentId) ? item.agentId : nextAgentId++;
        if (agentId >= nextAgentId) nextAgentId = agentId + 1;

        if (item.config && typeof item.config === 'object') {
          agentConfigs.set(item.name, item.config);
        }

        if (!agents.has(item.name)) {
          agents.set(item.name, {
            proc: null,
            socket: null,
            meta: { agentId, startedAt: null }
          });
        }
      }
      console.log(`[Hub] Loaded ${agents.size} saved agent(s) from ${AGENTS_FILE}`);
    }
  } catch (err) {
    console.error('[Hub] Failed to load agents.json:', err.message);
  }
}

loadAgentsFromDisk();

function updateAgentConfig(name, config = {}) {
  if (!name || !NAME_PATTERN.test(name)) return {};
  const current = agentConfigs.get(name) || {};
  const updated = { ...current, ...config };
  agentConfigs.set(name, updated);

  if (!agents.has(name)) {
    const existingIds = [...agents.values()].map(a => a.meta?.agentId || 0);
    const agentId = existingIds.length > 0 ? Math.max(...existingIds) + 1 : nextAgentId++;
    agents.set(name, {
      proc: null,
      socket: null,
      meta: { agentId, startedAt: null }
    });
  }

  saveAgentsToDisk();
  broadcastList();
  return updated;
}

function getAgentConfig(name) {
  return agentConfigs.get(name) || {};
}

function serialize() {
  return [...agents.entries()].map(([name, a]) => ({
    name,
    running: !!a.proc && a.proc.exitCode === null,
    online: !!a.socket,
    agentId: a.meta.agentId,
    startedAt: a.meta.startedAt,
    config: agentConfigs.get(name) || {},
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
  const existing = agents.get(name);
  const agentId = options.agentId !== undefined ? options.agentId : (existing?.meta?.agentId || nextAgentId++);

  const cfg = updateAgentConfig(name, options);

  const env = {
    ...process.env,
    AGENT_NAME: name,
    AGENT_ID: String(agentId),
    VIEWER_PORT: String(3001 + agentId),
    MC_USERNAME: name,
    MC_AUTH: cfg.auth || process.env.MC_AUTH || 'offline',
    MC_AUTO_START: 'true',
    JOIN_HUB: 'true',
    HUB_URL: `http://127.0.0.1:${port}`,
    DASHBOARD_TOKEN: hubToken || process.env.DASHBOARD_TOKEN || '',
    DASHBOARD_PORT: String(port),
  };
  if (cfg.provider) { env.PROVIDER = cfg.provider; env.MODEL_PROVIDER = cfg.provider; }
  if (cfg.apiBase) { env.LLM_API_BASE = cfg.apiBase; env.LLM_BASE_URL = cfg.apiBase; }
  if (cfg.model) { env.LLM_MODEL = cfg.model; env.VISION_MODEL = cfg.model; }
  if (cfg.apiKey) env.MODEL_KEY = cfg.apiKey;
  if (cfg.persona) env.PERSONA = cfg.persona;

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
  saveAgentsToDisk();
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
  agentConfigs.delete(name);
  saveAgentsToDisk();
  broadcastList();
  return { ok: true, name };
}

function restartAgent(name) {
  const entry = agents.get(name);
  const agentId = entry?.meta?.agentId;
  const cfg = agentConfigs.get(name) || {};
  stopAgent(name);
  setTimeout(() => startAgent(name, { agentId, ...cfg }), 1500);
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
  updateAgentConfig,
  getAgentConfig,
  list: serialize,
};
