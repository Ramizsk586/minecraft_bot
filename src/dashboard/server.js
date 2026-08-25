const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const memoryBank = require('../brain/memory');

let serverStarted = false;
let botInstance = null;
let io = null;
const logBuffer = [];
const MAX_LOGS = 100;
let dashboardStatus = {
  username: process.env.MC_USERNAME || 'AIBot',
  health: 0,
  food: 0,
  position: { x: 0, y: 0, z: 0 },
  currentTask: 'Waiting for you to start the bot.',
  host: process.env.MC_HOST || 'localhost',
  port: parseInt(process.env.MC_PORT, 10) || 25565,
  version: process.env.MC_VERSION || 'auto',
  owner: process.env.OWNER_USERNAME || 'N/A',
  persona: process.env.PERSONA || 'No custom persona set.',
  provider: process.env.PROVIDER || 'openrouter',
  apiBase: process.env.LLM_API_BASE || '',
  model: process.env.LLM_MODEL || '',
  apiKey: maskApiKey(process.env.MODEL_KEY || process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY || ''),
  botConnectionState: 'idle',
  canStartBot: true
};
let controlHandlers = {
  startBot: null,
  saveSettings: null
};

const envFilePath = path.join(__dirname, '../../.env');

function escapeEnvValue(value) {
  const stringValue = String(value ?? '');
  if (stringValue === '') return '';
  if (/[\s"#'=]/.test(stringValue)) {
    return `"${stringValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return stringValue;
}

function updateEnvFile(updates = {}) {
  const existing = fs.existsSync(envFilePath) ? fs.readFileSync(envFilePath, 'utf8') : '';
  const lines = existing ? existing.split(/\r?\n/) : [];
  const remaining = new Map(Object.entries(updates));
  const nextLines = lines.map((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (!match) return line;
    const key = match[1];
    if (!remaining.has(key)) return line;
    const value = remaining.get(key);
    remaining.delete(key);
    return `${key}=${escapeEnvValue(value)}`;
  });

  for (const [key, value] of remaining.entries()) {
    nextLines.push(`${key}=${escapeEnvValue(value)}`);
  }

  fs.writeFileSync(envFilePath, `${nextLines.join('\n').replace(/\n+$/g, '')}\n`, 'utf8');
}

function pushLog(type, text) {
  const logEntry = { time: new Date().toLocaleTimeString(), type, text };
  logBuffer.push(logEntry);
  if (logBuffer.length > MAX_LOGS) logBuffer.shift();
  if (io) io.emit('log', logEntry);
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// Intercept console.log to show in dashboard
const originalLog = console.log;
console.log = (...args) => {
  originalLog(...args);
  const text = args.map(a => typeof a === 'object' && a !== null ? safeStringify(a) : String(a)).join(' ');
  pushLog('info', text);
};

const originalError = console.error;
console.error = (...args) => {
  originalError(...args);
  const text = args.map(a => typeof a === 'object' && a !== null ? safeStringify(a) : String(a)).join(' ');
  pushLog('error', text);
};

function getBotState() {
  if (!botInstance) {
    return {
      ...dashboardStatus,
      inventory: [],
    };
  }

  const items = (botInstance.inventory && typeof botInstance.inventory.items === 'function')
    ? botInstance.inventory.items().map(i => ({
        name: i.name,
        count: i.count,
        slot: i.slot
      }))
    : [];

  return {
    username: botInstance.username || 'AIBot',
    health: botInstance.health !== undefined ? botInstance.health : 20,
    food: botInstance.food !== undefined ? botInstance.food : 20,
    position: (botInstance.entity && botInstance.entity.position) ? {
      x: Math.round(botInstance.entity.position.x),
      y: Math.round(botInstance.entity.position.y),
      z: Math.round(botInstance.entity.position.z)
    } : { x: 0, y: 0, z: 0 },
    currentTask: botInstance._currentTask || 'Idle',
    inventory: items,
    host: botInstance._config ? botInstance._config.host : (process.env.MC_HOST || 'localhost'),
    port: botInstance._config ? botInstance._config.port : (parseInt(process.env.MC_PORT, 10) || 25565),
    version: botInstance._config ? (botInstance._config.version || 'auto') : (process.env.MC_VERSION || 'auto'),
    owner: botInstance._config ? botInstance._config.owner : (process.env.OWNER_USERNAME || 'N/A'),
    persona: process.env.PERSONA || 'No custom persona set.',
    provider: dashboardStatus.provider,
    apiBase: dashboardStatus.apiBase,
    model: dashboardStatus.model,
    apiKey: dashboardStatus.apiKey,
    botConnectionState: dashboardStatus.botConnectionState,
    canStartBot: dashboardStatus.canStartBot
  };
}

function emitState() {
  if (io) io.emit('state', getBotState());
}

function setDashboardStatus(nextStatus = {}) {
  dashboardStatus = {
    ...dashboardStatus,
    ...nextStatus,
  };
  // Never broadcast the raw API key to connected web clients
  if (dashboardStatus.apiKey) {
    dashboardStatus.apiKey = maskApiKey(dashboardStatus.apiKey);
  }
  emitState();
}

/**
 * Mask an API key for safe display: keep a short prefix/suffix only.
 */
function maskApiKey(key) {
  const value = String(key || '');
  if (!value) return '';
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 5)}…${value.slice(-3)}`;
}

function registerDashboardControls(handlers = {}) {
  controlHandlers = {
    ...controlHandlers,
    ...handlers
  };
}

function updateBotInstance(newBot) {
  if (botInstance) {
    try {
      botInstance.removeAllListeners('physicsTick');
      botInstance.removeAllListeners('chat');
      if (botInstance.inventory) {
        botInstance.inventory.removeAllListeners('updateSlot');
      }
    } catch (e) {}
  }

  botInstance = newBot;
  if (!newBot) return;

  let lastEmit = 0;
  newBot.on('physicsTick', () => {
    const now = Date.now();
    if (now - lastEmit < 500) return;
    lastEmit = now;
    emitState();
  });

  const onSpawn = () => {
    if (newBot.inventory) {
      newBot.inventory.on('updateSlot', () => {
        emitState();
      });
    }
    emitState();
  };

  if (newBot.entity) {
    onSpawn();
  } else {
    newBot.once('spawn', onSpawn);
  }

  newBot.on('chat', (username, message) => {
    pushLog('chat', `<${username}> ${message}`);
  });

  emitState();
}

function startDashboardServer(port = 3000) {
  if (serverStarted) return;
  serverStarted = true;

  const app = express();
  const server = http.createServer(app);
  io = new Server(server);

  // Body parsing must be registered before any JSON POST routes below
  app.use(express.json());

  // ── Live Game Stream API (YouTube Style Live Stream) ──────────────────────────
  const gameStreamer = require('./gameStreamer');
  app.get(['/api/stream/game', '/api/stream/live', '/api/stream/bot/:name'], (req, res) => {
    gameStreamer.handleStreamRequest(req, res);
  });

  app.get('/api/stream/status', (req, res) => {
    res.json(gameStreamer.getStreamStatus());
  });

  // ── Control-plane auth: random per-boot token, delivered same-origin only ──
  const dashboardToken = process.env.DASHBOARD_TOKEN || require('crypto').randomUUID();

  app.get('/api/config', (req, res) => {
    res.json({ authToken: dashboardToken, port });
  });

  app.get('/api/settings-spec', (req, res) => {
    try {
      res.json(require('../config/settingsSpec').getSpec());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/usage', (req, res) => {
    const usage = global.llmUsage || {
      startedAt: Date.now(), calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, bySlot: {},
    };
    res.json({ ...usage, uptimeSeconds: Math.round((Date.now() - usage.startedAt) / 1000) });
  });

  app.get('/api/agents', (req, res) => {
    res.json({ agents: require('../hub/manager').list() });
  });

  app.delete('/api/agents/:name', (req, res) => {
    const result = require('../hub/manager').deleteAgent(req.params.name);
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  app.get('/api/profiles', (req, res) => {
    try {
      const profilesDir = path.join(__dirname, '../../profiles');
      if (!fs.existsSync(profilesDir)) return res.json({ profiles: [] });
      const profiles = fs.readdirSync(profilesDir)
        .filter(f => f.endsWith('.json'))
        .map(f => {
          try {
            const p = JSON.parse(fs.readFileSync(path.join(profilesDir, f), 'utf8'));
            return { id: path.basename(f, '.json'), name: p.name || path.basename(f, '.json'), description: p.description || '' };
          } catch { return null; }
        })
        .filter(Boolean);
      res.json({ profiles });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/profiles/apply', async (req, res) => {
    if (typeof controlHandlers.applyProfile !== 'function') {
      return res.status(501).json({ error: 'Profile handler not registered' });
    }
    try {
      const result = await controlHandlers.applyProfile(req.body || {}, { updateEnvFile });
      pushLog('info', `[Profile] ${result.message}`);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (token === dashboardToken) return next();
    originalLog(`[Dashboard] Rejected socket handshake without valid token (${socket.handshake.address})`);
    next(new Error('unauthorized'));
  });

  // ── Phase 5: multi-agent hub ──
  const hubManager = require('../hub/manager');
  hubManager.bind({ io, token: dashboardToken });

  // Security HTTP Headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });

  app.use(express.static(path.join(__dirname, '../../public')));
  app.use('/assets', express.static(path.join(__dirname, '../../assets')));
  app.use('/asset', express.static(path.join(__dirname, '../../asset')));
  app.use(express.json());

  // Serve Minecraft Block Textures from B:\IMG & local assets
  const imgDirPath = process.env.TEXTURE_DIR || 'B:\\IMG';
  if (fs.existsSync(imgDirPath)) {
    app.use('/textures', express.static(imgDirPath));
  }

  app.get(['/api/textures', '/api/textures/:category', '/api/textures/:category/:name'], (req, res) => {
    try {
      const category = req.params.category || 'main';
      let jsonPath = path.join(__dirname, '../../assets/atlas.json');
      if (category && category !== 'atlas.json' && category !== 'main') {
        if (!/^[a-zA-Z0-9_-]+$/.test(category)) {
          return res.status(400).json({ error: 'Invalid category format' });
        }
        jsonPath = path.join(__dirname, `../../assets/${category}/${category}.json`);
      }
      if (fs.existsSync(jsonPath)) {
        return res.sendFile(jsonPath);
      }
      const mainPath = path.join(__dirname, '../../assets/atlas.json');
      if (fs.existsSync(mainPath)) {
        return res.sendFile(mainPath);
      }
      res.status(404).json({ error: 'Atlas metadata not found' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/provider/test', async (req, res) => {
    try {
      const { testConnection } = require('../providers');
      const payload = { ...(req.body || {}) };
      // If the UI echoed back the masked key, substitute the real one
      if (!payload.apiKey || /…|\.\.\./.test(payload.apiKey)) {
        const realKey = process.env.MODEL_KEY || process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY || '';
        if (realKey) payload.apiKey = realKey;
        else delete payload.apiKey;
      }
      const result = await testConnection(payload);
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // --- API Endpoints ---
  const templatesDir = path.join(__dirname, '../../templates');

  app.get('/api/structures', (req, res) => {
    try {
      if (!fs.existsSync(templatesDir)) {
        return res.json([]);
      }
      const files = fs.readdirSync(templatesDir);
      const structures = [];
      for (const file of files) {
        if (file.endsWith('.json')) {
          const filePath = path.join(templatesDir, file);
          try {
            const content = fs.readFileSync(filePath, 'utf8');
            const blocks = JSON.parse(content);
            if (Array.isArray(blocks)) {
              structures.push({
                name: path.basename(file, '.json'),
                blockCount: blocks.length
              });
            }
          } catch (e) {
            console.error(`Error reading structure file ${file}:`, e.message);
          }
        }
      }
      res.json(structures);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/upload-structure', (req, res) => {
    try {
      const { name, blocks } = req.body;
      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Invalid name' });
      }
      if (!Array.isArray(blocks)) {
        return res.status(400).json({ error: 'Blocks must be a JSON array' });
      }
      const safeName = name.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
      if (!fs.existsSync(templatesDir)) {
        fs.mkdirSync(templatesDir, { recursive: true });
      }
      const filePath = path.join(templatesDir, `${safeName}.json`);
      fs.writeFileSync(filePath, JSON.stringify(blocks, null, 2), 'utf8');
      
      res.json({ success: true, name: safeName });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/rl/status', (req, res) => {
    if (!botInstance || !botInstance.aiAutonomy) {
      return res.json({
        enabled: false,
        mode: 'llm',
        rlStats: { totalSteps: 0, totalReward: 0, lastReward: 0, epsilon: 0.15 }
      });
    }
    res.json(botInstance.aiAutonomy);
  });

  app.post('/api/rl/config', (req, res) => {
    const { mode, epsilon } = req.body;
    if (botInstance && botInstance.aiAutonomy) {
      if (mode && ['llm', 'rl'].includes(mode)) {
        botInstance.aiAutonomy.mode = mode;
      }
      if (typeof epsilon === 'number' && epsilon >= 0 && epsilon <= 1) {
        botInstance.aiAutonomy.rlStats.epsilon = epsilon;
      }
      return res.json({ success: true, config: botInstance.aiAutonomy });
    }
    res.status(400).json({ error: 'Bot is offline or autonomy not initialized' });
  });

  app.post('/api/persona/process', async (req, res) => {
    try {
      const { action, prompt, currentPersona } = req.body;
      const provider = process.env.PROVIDER || 'openrouter';
      const rawApiBase = process.env.LLM_API_BASE || '';
      const apiKey = process.env.MODEL_KEY || process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY || '';
      const model = process.env.LLM_MODEL || (provider === 'ollama' ? 'llama3' : 'openai/gpt-4o-mini');

      const PROVIDER_DEFAULT_BASES = {
        openrouter: 'https://openrouter.ai/api/v1',
        openai: 'https://api.openai.com/v1',
        ollama: 'http://localhost:11434/v1',
        lmstudio: 'http://localhost:1234/v1',
        groq: 'https://api.groq.com/openai/v1',
        together: 'https://api.together.xyz/v1',
        deepseek: 'https://api.deepseek.com/v1',
        localai: 'http://localhost:8080/v1',
        vllm: 'http://localhost:8000/v1',
        mistral: 'https://api.mistral.ai/v1',
        gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/',
        anthropic: 'https://api.anthropic.com/v1',
        xai: 'https://api.x.ai/v1',
        perplexity: 'https://api.perplexity.ai',
      };

      let apiBase = rawApiBase.trim();
      if (!apiBase) {
        apiBase = PROVIDER_DEFAULT_BASES[provider.toLowerCase()] || 'https://openrouter.ai/api/v1';
      }
      apiBase = apiBase.replace(/\/+$/, '');

      const KEY_OPTIONAL_PROVIDERS = ['ollama', 'lmstudio', 'localai', 'vllm', 'custom'];
      if (!apiKey && !KEY_OPTIONAL_PROVIDERS.includes(provider.toLowerCase())) {
        return res.status(400).json({ error: `API key is required for provider "${provider}". Please configure it in LLM Settings.` });
      }

      let systemInstruction = '';
      let userPrompt = '';

      if (action === 'generate') {
        if (!prompt || !prompt.trim()) {
          return res.status(400).json({ error: 'Please enter a persona idea or description.' });
        }
        systemInstruction = `You are an expert AI persona generator for a Minecraft bot. 
The user will describe the persona they want. 
Write a complete, high quality persona prompt that defines the bot's character background, speech style, behavioral quirks, and core rules in Minecraft.
DO NOT include markdown formatting or code blocks or conversational prefixes. Output ONLY the raw persona text directly.`;
        userPrompt = `Create a detailed Minecraft bot persona prompt based on: "${prompt.trim()}"`;
      } else if (action === 'improve') {
        const targetText = (currentPersona && currentPersona !== 'No custom persona set.') ? currentPersona.trim() : (prompt || '').trim();
        if (!targetText) {
          return res.status(400).json({ error: 'Please write a persona prompt first or enter details to improve.' });
        }
        systemInstruction = `You are an expert AI persona prompt engineer for Minecraft bots.
Your job is to enhance, refine, flesh out, and optimize a Minecraft bot persona system prompt. Make it more detailed, vivid, immersive, and clear in terms of personality, dialogue style, and bot behavior.
${prompt ? `Incorporate these extra user instructions: "${prompt.trim()}"\n` : ''}
DO NOT include markdown formatting or code blocks or conversational prefixes. Output ONLY the raw improved persona text directly.`;
        userPrompt = `Improve and expand this persona prompt:\n${targetText}`;
      } else {
        return res.status(400).json({ error: 'Invalid action. Expected "generate" or "improve".' });
      }

      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      if (process.env.OPENROUTER_SITE_URL) headers['HTTP-Referer'] = process.env.OPENROUTER_SITE_URL;
      if (process.env.OPENROUTER_APP_NAME) headers['X-Title'] = process.env.OPENROUTER_APP_NAME;

      const response = await fetch(`${apiBase}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: model,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.7,
          max_tokens: 1000
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        return res.status(500).json({ error: `LLM API Error (${response.status}): ${errText}` });
      }

      const data = await response.json();
      let resultPersona = data?.choices?.[0]?.message?.content?.trim();
      if (!resultPersona) {
        return res.status(500).json({ error: 'LLM returned an empty response.' });
      }

      resultPersona = resultPersona.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim();

      return res.json({ success: true, persona: resultPersona });
    } catch (err) {
      console.error('[Persona Process Error]', err);
      return res.status(500).json({ error: err.message || 'Failed to process persona prompt.' });
    }
  });

  // ── Knowledge / Memory API ─────────────────────────────────────────────
  app.get('/api/knowledge', (req, res) => {
    try {
      const mapPath = path.join(__dirname, '../../memory_db/memory_map.json');
      const indexDir = path.join(__dirname, '../../memory_db/index');
      if (!fs.existsSync(mapPath)) {
        return res.json({ memories: [], total: 0 });
      }
      const mapData = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
      const shortIdMap = mapData.shortIdMap || {};
      // Invert the map: fullId -> shortId
      const invertedMap = {};
      for (const [fullId, shortId] of Object.entries(shortIdMap)) {
        invertedMap[fullId] = shortId;
      }
      // Read the vectra index data.json which stores all items
      const dataFile = path.join(indexDir, 'data.json');
      if (!fs.existsSync(dataFile)) {
        return res.json({ memories: [], total: 0 });
      }
      const indexData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      const items = Array.isArray(indexData) ? indexData : (indexData.items || []);
      const memories = items.map(item => ({
        id: item.id,
        shortId: invertedMap[item.id] || item.id,
        text: item.metadata?.text || '',
        category: item.metadata?.category || 'general',
        importance: item.metadata?.importance || 1,
        coords: item.metadata?.coords || null,
        createdAt: item.metadata?.createdAt || null,
        updatedAt: item.metadata?.updatedAt || null,
      })).filter(m => m.text).reverse();
      res.json({ memories, total: memories.length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/knowledge/:shortId', async (req, res) => {
    try {
      const { shortId } = req.params;
      const mapPath = path.join(__dirname, '../../memory_db/memory_map.json');
      if (!fs.existsSync(mapPath)) {
        return res.status(404).json({ error: 'Memory map not found' });
      }
      const mapData = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
      const shortIdMap = mapData.shortIdMap || {};
      // Find the full vectra UUID for this shortId
      let fullId = null;
      for (const [fId, sId] of Object.entries(shortIdMap)) {
        if (sId === shortId) { fullId = fId; break; }
      }
      if (!fullId) {
        return res.status(404).json({ error: `Memory ${shortId} not found` });
      }
      // Remove from shortIdMap
      delete shortIdMap[fullId];
      mapData.shortIdMap = shortIdMap;
      fs.writeFileSync(mapPath, JSON.stringify(mapData, null, 2), 'utf8');
      // Remove from vectra data.json
      const dataFile = path.join(__dirname, '../../memory_db/index/data.json');
      if (fs.existsSync(dataFile)) {
        const indexData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
        const items = Array.isArray(indexData) ? indexData : (indexData.items || []);
        const filtered = items.filter(item => item.id !== fullId);
        if (Array.isArray(indexData)) {
          fs.writeFileSync(dataFile, JSON.stringify(filtered, null, 2), 'utf8');
        } else {
          fs.writeFileSync(dataFile, JSON.stringify({ ...indexData, items: filtered }, null, 2), 'utf8');
        }
      }
      res.json({ success: true, deleted: shortId });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/knowledge', async (req, res) => {
    try {
      const { text, category, coords, importance } = req.body;
      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Memory text is required' });
      }
      try {
        await memoryBank.init(botInstance);
      } catch {}
      const success = await memoryBank.insertMemory(text.trim(), {
        category: category || 'general',
        coords: coords || null,
        importance: parseInt(importance, 10) || 1
      });
      res.json({ success });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  io.on('connection', (socket) => {
    originalLog(`[Dashboard] Web client connected (${socket.id})`);
    
    socket.emit('init-logs', logBuffer);
    socket.emit('state', getBotState());

    socket.on('start-bot', async () => {
      if (typeof controlHandlers.startBot !== 'function') {
        pushLog('error', 'Cannot start bot: start handler is unavailable');
        return;
      }

      try {
        const result = await controlHandlers.startBot();
        if (result?.started) {
          pushLog('info', `Starting bot connection to ${dashboardStatus.host}:${dashboardStatus.port}...`);
        } else if (result?.reason) {
          pushLog('info', result.reason);
        }
      } catch (err) {
        pushLog('error', `Failed to start bot: ${err.message}`);
      }
    });

    socket.on('save-settings', async (payload = {}) => {
      if (typeof controlHandlers.saveSettings !== 'function') {
        pushLog('error', 'Cannot save settings: settings handler is unavailable');
        return;
      }

      // Validate/coerce against the declarative settings spec before applying.
      // Merge (not replace) so handlers reading legacy UI keys keep working.
      try {
        const { validateSettingsPayload } = require('../config/settingsSpec');
        const check = validateSettingsPayload(payload);
        if (check.errors.length) {
          pushLog('error', `Settings rejected: ${check.errors.join('; ')}`);
          return;
        }
        if (check.ignored.length) {
          pushLog('info', `Ignored unknown setting keys: ${check.ignored.join(', ')}`);
        }
        payload = { ...payload, ...check.updates };
      } catch {}

      try {
        const result = await controlHandlers.saveSettings(payload, { updateEnvFile });
        if (result?.message) {
          pushLog('info', result.message);
        }
      } catch (err) {
        pushLog('error', `Failed to save settings: ${err.message}`);
      }
    });

    socket.on('command', async (cmd) => {
      if (!cmd) return;
      pushLog('command', `[Command Executed] ${cmd}`);
      
      if (!botInstance) {
        pushLog('error', 'Cannot execute command: Bot is offline');
        return;
      }

      if (cmd.startsWith('!')) {
        try {
          const ownerName = process.env.OWNER_USERNAME || 'Owner';
          botInstance.emit('chat', ownerName, cmd);
        } catch (err) {
          pushLog('error', `Command failed: ${err.message}`);
        }
      } else {
        botInstance.chat(cmd);
      }
    });

    socket.on('stop', () => {
      pushLog('info', '[Dashboard] Stopping current task');
      if (!botInstance) return;
      if (botInstance.pathfinder) {
        botInstance.pathfinder.setGoal(null);
      }
      botInstance._currentTask = null;
      emitState();
    });

    // ── Phase 5: agent lifecycle events ──
    socket.emit('agents-list', hubManager.list());

    socket.on('start-agent', ({ name } = {}) => {
      const result = hubManager.startAgent(String(name || '').trim());
      if (!result.ok) pushLog('error', `[Agents] ${result.error}`);
      else { pushLog('info', `[Agents] Starting agent "${result.name}"...`); originalLog(`[Agents] Starting agent "${result.name}" (id=${result.agentId})`); }
    });

    socket.on('stop-agent', ({ name } = {}) => {
      const result = hubManager.stopAgent(String(name || '').trim());
      if (!result.ok) pushLog('error', `[Agents] ${result.error}`);
      else { pushLog('info', `[Agents] Stopping "${name}"...`); originalLog(`[Agents] Stopping "${name}"`); }
    });

    socket.on('restart-agent', ({ name } = {}) => {
      const result = hubManager.restartAgent(String(name || '').trim());
      if (!result.ok) pushLog('error', `[Agents] ${result.error}`);
    });

    socket.on('save-agent-settings', (payload = {}) => {
      const name = String(payload.name || '').trim();
      if (name) {
        hubManager.updateAgentConfig(name, payload);
        pushLog('info', `[Agents] Saved settings for bot "${name}".`);
      }
    });

    socket.on('delete-agent', ({ name } = {}) => {
      const result = hubManager.deleteAgent(String(name || '').trim());
      if (!result.ok) pushLog('error', `[Agents] ${result.error}`);
      else pushLog('info', `[Agents] Deleted agent "${name}".`);
    });

    socket.on('send-to-agent', ({ to, message } = {}) => {
      if (!message) return;
      const result = hubManager.sendToBot('Dashboard', String(to || ''), String(message));
      if (!result.ok) pushLog('error', `[Agents] ${result.error}`);
      else pushLog('command', `[To ${to}] ${message}`);
    });
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      originalError(`\n⚠️  [Dashboard Server Error]: Port ${port} is already in use by another process!`);
      originalError(`Please close any existing Node processes or try a different port.\n`);
    } else {
      originalError(`\n⚠️  [Dashboard Server Error]: ${err.message}\n`);
    }
  });

  const listenHost = process.env.DASHBOARD_HOST || '127.0.0.1';
  server.listen(port, listenHost, () => {
    originalLog(`\n🚀 [Dashboard Server] Professional Dashboard running at http://localhost:${port}\n`);
  });
}

module.exports = {
  startDashboardServer,
  updateBotInstance,
  setDashboardStatus,
  registerDashboardControls
};
