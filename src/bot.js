require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const { plugin: pvp } = require('mineflayer-pvp');
const armorManager = require('mineflayer-armor-manager');
const { plugin: toolPlugin } = require('mineflayer-tool');

const { normalizeMinecraftVersion, resolveMinecraftVersion, extractJson, sleep, installCompactChat } = require('./utils');
const { getWorldState } = require('./worldState');
const { createExecutor } = require('./actions/index');
const brain = require('./brain/index');
const libraryFunctions = require('./library/functions');
const librarySkills = require('./library/skills');
const libraryWorld = require('./library/world');
const libraryData = require('./library/data');
const libraryCalc = require('./library/modules/calc');
const itemNameResolver = require('./library/modules/itemNameResolver');
const { resolveItemName } = itemNameResolver;
const miningRules = require('./brain/miningRules');
const {
  startDashboardServer,
  updateBotInstance,
  setDashboardStatus,
  registerDashboardControls
} = require('./dashboard/server');
const memory = require('./brain/memory');
const recovery = require('./tasks/recovery');
const modes = require('./brain/modes');
const coder = require('./actions/coder');
const pathfinderHooks = require('./utils/pathfinderHooks');
const HudTracker = require('./brain/hudTracker');
const {
  PROVIDER_CONFIGS,
  getProviderInfo,
  resolveApiBase,
  resolveModel,
  buildHeaders
} = require('./providers');
const actionDocs = require('./llm/actionDocs');
const vision = require('./vision/vision');

function envValue(name, fallback = '') {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : fallback;
}

function buildLlmConfig() {
  const provider = envValue('PROVIDER', 'openrouter').toLowerCase();
  const rawApiBase = envValue('LLM_API_BASE');
  const rawModel = envValue('LLM_MODEL');
  const llmApiBase = resolveApiBase(provider, rawApiBase);
  const llmModel = resolveModel(provider, rawModel);

  return {
    provider,
    llmApiBase,
    llmApiKey: envValue('MODEL_KEY') || envValue('LLM_API_KEY') || envValue('OPENROUTER_API_KEY'),
    llmModel,
    embeddingModel: envValue('LLM_EMBEDDING_MODEL') || (provider === 'ollama' ? 'nomic-embed-text' : 'text-embedding-3-small'),
    autonomyModel: envValue('LLM_AUTONOMY_MODEL') || null,
    llmReferer: envValue('OPENROUTER_SITE_URL'),
    llmTitle: envValue('OPENROUTER_APP_NAME', 'Minecraft AI Bot'),
    aiAutonomyEnabled: envValue('AI_AUTONOMY', 'true').toLowerCase() !== 'false',
    aiAutonomyIntervalMs: parseInt(envValue('AI_AUTONOMY_INTERVAL_MS', '45000'), 10) || 45000,
    aiAutonomyMode: envValue('AI_AUTONOMY_MODE', 'llm').toLowerCase(),
  };
}

// ????????? Config ??????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????????

const llmConfig = buildLlmConfig();

const config = {
  host: envValue('MC_HOST', 'localhost'),
  port: parseInt(envValue('MC_PORT', '25565'), 10) || 25565,
  username: envValue('MC_USERNAME', 'AIBot'),
  auth: envValue('MC_AUTH', 'offline'),
  skinUrl: envValue('SKIN_URL', ''),
  skinModel: envValue('SKIN_MODEL', 'steve'),
  version: normalizeMinecraftVersion(process.env.MC_VERSION),
  owner: envValue('OWNER_USERNAME'),
  provider: llmConfig.provider,
  llmApiBase: llmConfig.llmApiBase,
  llmApiKey: llmConfig.llmApiKey,
  llmModel: llmConfig.llmModel,
  embeddingModel: llmConfig.embeddingModel,
  autonomyModel: llmConfig.autonomyModel,
  llmReferer: llmConfig.llmReferer,
  llmTitle: llmConfig.llmTitle,
  aiAutonomyEnabled: llmConfig.aiAutonomyEnabled,
  aiAutonomyIntervalMs: llmConfig.aiAutonomyIntervalMs,
  aiAutonomyMode: llmConfig.aiAutonomyMode,
};

const MAX_AI_EMPTY_RETRIES = 2;

// ─── State ────────────────────────────────────────────────────────────────────

let bot;
global.conversationHistory = [];
global.autonomyHistory = [];
let isThinking = false;
let executeAction = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let reconnectDelayOverrideMs = null;
let pendingResumeTask = null;
let botStartRequested = false;
let botConnecting = false;
const aiAutonomyState = {
  enabled: config.aiAutonomyEnabled,
  mode: config.aiAutonomyMode || 'llm',
  lastPlanAt: 0,
  lastErrorAt: 0,
  rlStats: {
    totalSteps: 0,
    totalReward: 0,
    lastReward: 0,
    epsilon: 0.15,
    lastAction: null,
    lastState: null
  }
};

function shouldPersistActionPlan(action) {
  if (!action || typeof action !== 'object') return false;
  const resumableActions = new Set([
    'sequence',
    'build_house',
    'house_plan',
    'build',
    'fill',
    'place',
    'mine',
    'strip_mine',
    'chop_tree',
    'gather_wood',
    'farm_cycle',
    'create_farm',
    'harvest',
    'plant',
    'bonemeal',
  ]);
  return resumableActions.has(action.action);
}

function setPendingResumeTask(command, action, meta = {}) {
  if (!shouldPersistActionPlan(action)) {
    pendingResumeTask = null;
    return;
  }

  pendingResumeTask = {
    type: 'action',
    command,
    action,
    createdAt: Date.now(),
    source: meta.source || 'user',
    username: meta.username || null,
  };
}

function clearPendingResumeTask() {
  pendingResumeTask = null;
}

async function resumePendingTaskIfNeeded() {
  if (!pendingResumeTask || !executeAction || !bot) return;
  if (isThinking || bot._resumingTask) return;

  const task = pendingResumeTask;
  bot._resumingTask = true;
  bot._currentTask = `resume:${task.command}`;
  bot.lastInteractionTime = Date.now();
  bot.lastUserInteractionTime = 0;

  try {
    await sleep(2500);
    bot.chat(`Resuming my last task: ${task.command}`);
    await executeAction(task.action);
    clearPendingResumeTask();
  } catch (err) {
    console.error('Resume task failed:', err);
    bot.chat(`I couldn't fully resume "${task.command}".`);
  } finally {
    if (bot && bot._currentTask === `resume:${task.command}`) {
      bot._currentTask = null;
    }
    if (bot) {
      bot._resumingTask = false;
      bot.lastInteractionTime = Date.now();
    }
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}


function refreshDashboardStatus(overrides = {}) {
  const hasBot = !!bot;
  const username = hasBot ? (bot.username || config.username) : config.username;
  setDashboardStatus({
    username,
    host: config.host,
    port: config.port,
    auth: process.env.MC_AUTH || config.auth || 'offline',
    skinUrl: process.env.SKIN_URL || config.skinUrl || '',
    skinModel: process.env.SKIN_MODEL || config.skinModel || 'steve',
    owner: config.owner || 'N/A',
    persona: process.env.PERSONA || 'No custom persona set.',
    provider: process.env.PROVIDER || 'openrouter',
    model: process.env.LLM_MODEL || '',
    apiKey: process.env.MODEL_KEY || process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY || '',
    botConnectionState: botConnecting ? 'connecting' : (hasBot ? 'online' : (botStartRequested ? 'stopped' : 'idle')),
    canStartBot: !botConnecting && !hasBot,
    ...overrides,
  });
}

function scheduleReconnect(reason = 'disconnect', delayMs = 5000) {
  if (!botStartRequested) {
    console.log(`Reconnect skipped (${reason}) because the bot has not been started from the dashboard.`);
    refreshDashboardStatus({
      currentTask: 'Waiting for you to start the bot.',
      botConnectionState: 'idle',
      canStartBot: true
    });
    return;
  }

  if (reconnectTimer) {
    console.log(`Reconnect already scheduled, skipping duplicate request (${reason}).`);
    return;
  }

  reconnectAttempt += 1;
  const finalDelay = reconnectDelayOverrideMs ?? delayMs;
  reconnectDelayOverrideMs = null;

  console.log(`Disconnected (${reason}). Reconnecting in ${Math.round(finalDelay / 1000)}s...`);
  refreshDashboardStatus({
    currentTask: `Disconnected (${reason}). Retrying in ${Math.round(finalDelay / 1000)}s...`,
    botConnectionState: 'stopped',
    canStartBot: false
  });
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    createBot();
  }, finalDelay);
}

// ─── Create Bot ───────────────────────────────────────────────────────────────

async function createBot() {
  if (botConnecting) {
    return;
  }

  clearReconnectTimer();
  botConnecting = true;
  refreshDashboardStatus({
    currentTask: `Connecting to Minecraft server at ${config.host}:${config.port}...`,
    botConnectionState: 'connecting',
    canStartBot: false
  });

  try {
    const targetVer = await resolveMinecraftVersion(config.host, config.port, process.env.MC_VERSION);
    config.version = targetVer;
    console.log(`[AutoVersion] Target server version resolved to: ${config.version} (${config.host}:${config.port})`);
  } catch (err) {
    console.error('[AutoVersion] Error detecting server version, defaulting to 1.20.1:', err.message);
    config.version = '1.20.1';
  }

  if (config.provider) {
    try {
      const { testConnection } = require('./providers');
      console.log(`[Provider] Auto-testing provider '${config.provider}' connection...`);
      const testResult = await testConnection({
        provider: config.provider,
        apiBase: config.llmApiBase,
        model: config.llmModel,
        apiKey: config.llmApiKey
      });
      if (testResult?.success) {
        console.log(`[Provider] Auto-test success: ${testResult.message}`);
      } else {
        console.log(`[Provider] Auto-test notice: ${testResult?.message || 'Check provider configuration'}`);
      }
    } catch (testErr) {
      console.warn(`[Provider] Auto-test skipped: ${testErr.message}`);
    }
  }

  bot = mineflayer.createBot({
    host: config.host,
    port: config.port,
    username: config.username,
    version: config.version,
    auth: config.auth || envValue('MC_AUTH', 'offline'),
  });
  installCompactChat(bot, { maxLength: parseInt(envValue('CHAT_MAX_LENGTH', '96'), 10) || 96 });

  bot.loadPlugin(pathfinder);
  bot.loadPlugin(pvp);
  bot.loadPlugin(armorManager);
  bot.loadPlugin(toolPlugin);

  bot._config = config;
  updateBotInstance(bot);

  // Dynamic override of bot.digTime to prevent server desyncs by forcing isInWater to false
  bot.digTime = function (block) {
    if (!block) return 0;
    let type = null;
    let enchantments = [];
    const currentlyHeldItem = bot.heldItem;
    if (currentlyHeldItem) {
      type = currentlyHeldItem.type;
      enchantments = currentlyHeldItem.enchants || [];
    }
    const headEquipmentSlot = bot.getEquipmentDestSlot('head');
    const headEquippedItem = bot.inventory.slots[headEquipmentSlot];
    if (headEquippedItem) {
      enchantments = enchantments.concat(headEquippedItem.enchants || []);
    }
    const creative = bot.game.gameMode === 'creative';
    return block.digTime(
      type,
      creative,
      false, // isInWater forced to false
      !bot.entity.onGround,
      enchantments,
      bot.entity.effects
    );
  };

  // Custom state property used by action modules
  bot._currentTask = null;
  bot.lastInteractionTime = Date.now();

  bot.once('spawn', () => {
    console.log(`✅ ${config.username} spawned in the world (${config.auth || 'offline'} account)`);
    reconnectAttempt = 0;
    botConnecting = false;

    if (config.skinUrl) {
      try {
        const model = config.skinModel || 'steve';
        if (config.skinUrl.startsWith('http://') || config.skinUrl.startsWith('https://')) {
          bot.chat(`/skin set URL ${model} ${config.skinUrl}`);
        } else {
          bot.chat(`/skin set ${config.skinUrl}`);
        }
        console.log(`[Skin] Custom skin command issued (${model}): ${config.skinUrl}`);
      } catch (skinErr) {
        console.warn(`[Skin] Could not apply skin: ${skinErr.message}`);
      }
    }

    // Start 3D Prismarine Browser Viewer
    const agentIdNum = parseInt(process.env.AGENT_ID || '0', 10);
    const viewerPort = parseInt(process.env.VIEWER_PORT || String(3001 + agentIdNum), 10);
    try {
      const prismarineViewer = require('prismarine-viewer');
      prismarineViewer.mineflayer(bot, { port: viewerPort, firstPerson: true, viewDistance: 6 });
      console.log(`🎥 Started Live 3D Prismarine Viewport for ${config.username} on http://localhost:${viewerPort}`);
      bot._viewerPort = viewerPort;
    } catch (err) {
      console.error(`[Viewer] Could not start 3D viewport on port ${viewerPort}:`, err.message);
    }

    refreshDashboardStatus({
      username: bot.username || config.username,
      currentTask: 'Idle',
      botConnectionState: 'online',
      canStartBot: false,
      viewerPort: bot._viewerPort || viewerPort
    });

    const defaultMove = new Movements(bot);
    defaultMove.canSwim = true;
    defaultMove.allowSprinting = true;
    bot.pathfinder.setMovements(defaultMove);

    // Initialize the action executor with all modules
    executeAction = createExecutor(bot);
    bot.executeAction = executeAction;
    bot.runAIAutonomy = runAIAutonomy;
    bot.aiAutonomy = aiAutonomyState;
    bot.library = {
      functions: libraryFunctions,
      skills: librarySkills,
      world: libraryWorld,
      data: libraryData,
      calc: libraryCalc,
      resolveItemName,
      availableSkills: libraryFunctions.availableSkills,
      availableBuilds: libraryData.listKnownBuilds(),
      executeSkill: (...args) => libraryFunctions.executeSkill(bot, ...args),
    };

    // Initialize the brain (auto-eat, instant command handling, autonomous survival)
    libraryData.init?.(bot);
    miningRules.init?.(bot);
    itemNameResolver.init?.(bot);
    require('./library/blockKnowledge').init?.(bot);
    brain.init(bot, { owner: config.owner });

    // ── Phase 5: hub child wiring (bot↔bot relay) ──
    if (isHubChild && process.env.AGENT_NAME) {
      bot._handleRelayMessage = async (from, message) => {
        // Relayed messages bypass the owner gate but are labeled with their source
        await handleCommand(`[bot]${from}`, String(message));
      };
      require('./hub/client').connectToHub(bot);
    }

    // ── Bed/spawn memory: record sleep position, walk home after death ──
    const homebase = require('./brain/homebase');
    bot.on('sleep', () => {
      homebase.captureBedSpawn(bot).catch(() => {});
    });
    bot.on('respawn', () => {
      // After dying, walk back to the remembered bed (unless something urgent runs)
      setTimeout(() => {
        if (!bot._combatState?.target && !bot._huntState?.active) {
          homebase.returnToBed(bot).catch(() => {});
        }
      }, 2500);
    });

    // Dynamic upgrades initialization
    (async () => {
      bot._llmConfig = llmConfig; // Save config reference
      pathfinderHooks.applyHooks(bot);
      bot._hudTracker = new HudTracker();
      await memory.init(bot);
      recovery.setupAutoRecovery(bot);
      await recovery.loadAndRestoreSnapshot(bot);
      modes.startModesLoop(bot);
    })().catch(err => console.error('[Spawn Init] Error:', err.message));

    // Initialize the Task Manager if task env is set
    if (process.env.MC_TASK) {
      (async () => {
        try {
          const { TaskManager } = require('./tasks/taskManager');
          const taskData = JSON.parse(process.env.MC_TASK);
          bot.taskManager = new TaskManager(bot, taskData);
          await bot.taskManager.initialize();

          const taskInterval = setInterval(async () => {
            if (!bot || !bot.taskManager) {
              clearInterval(taskInterval);
              return;
            }
            try {
              const check = await bot.taskManager.checkCompletion();
              if (check.done) {
                clearInterval(taskInterval);
                bot.chat(`[Task Completed] Score: ${check.score} | Reason: ${check.reason}`);
                await bot.taskManager.teardown();
                setTimeout(() => {
                  bot.quit();
                  process.exit(0);
                }, 1000);
              }
            } catch (err) {
              console.error('Error checking task completion:', err);
            }
          }, 2000);
        } catch (err) {
          console.error('Failed to initialize task manager:', err);
        }
      })();
    }

    bot.chat(`Hello! I'm ${config.username}, your AI assistant. Type !help to see what I can do.`);

    if (pendingResumeTask) {
      setTimeout(() => {
        resumePendingTaskIfNeeded().catch(err => {
          console.error('Deferred resume failed:', err);
        });
      }, 1000);
    }
  });

  bot.on('chat', async (username, message) => {
    if (username === bot.username) return;
    if (config.owner && username !== config.owner) {
      bot.chat(`Sorry ${username}, only ${config.owner} can command me.`);
      return;
    }

    // Any message from the owner resets the idle timer
    bot.lastInteractionTime = Date.now();
    // Bump sequence so in-flight LLM generations for older input get discarded
    incomingSeq++;

    if (!message.startsWith('!')) {
      const handled = await brain.chat.tryHandleChat(bot, username, message);
      if (handled) {
        console.log(`💬 Chat brain handled: "${message}"`);
      }
      return;
    }

    const rawText = message.slice(1).trim();
    if (!rawText) return;

    const parts = rawText.split(/\s+/);
    const firstWord = parts[0];
    const myName = (bot.username || config.username || process.env.AGENT_NAME || '').toLowerCase();

    let otherAgentNames = [];
    try {
      const hubManager = require('./hub/manager');
      otherAgentNames = hubManager.list().map(a => (a.name || '').toLowerCase());
    } catch {}

    let command = '';

    if (firstWord.toLowerCase() === myName) {
      // Explicitly targeted at THIS bot: "! Zara mine 10 iron_ore" or "!Zara mine 10 iron_ore"
      command = parts.slice(1).join(' ').trim();
    } else if (firstWord.toLowerCase() === 'all' || firstWord.toLowerCase() === '*') {
      // Broadcast command for all bots: "!all stop" or "! all stop"
      command = parts.slice(1).join(' ').trim();
    } else if (otherAgentNames.length > 0 && otherAgentNames.includes(firstWord.toLowerCase())) {
      // Explicitly targeted at another bot (e.g. "! Alex mine stone" received by Zara) — skip!
      return;
    } else {
      // Untargeted command (e.g. "!stop", "!help", "!mine 10 iron_ore")
      command = rawText;
    }

    if (!command) return;

    await handleCommand(username, command);
  });

  bot.on('death', () => {
    console.log('💀 Bot died, respawning...');
    bot._currentTask = null;
    global.conversationHistory = [];
    bot.chat('I died! Ready for new commands.');
  });

  bot.on('kicked', (reason) => {
    const reasonText = typeof reason === 'string' ? reason : JSON.stringify(reason);
    console.log('Kicked:', reasonText);

    if (reasonText.includes('multiplayer.disconnect.duplicate_login')) {
      reconnectDelayOverrideMs = 15000;
      console.log('Duplicate login detected. Waiting longer before reconnecting.');
    }
  });
  bot.on('error', (err) => {
    const message = String(err?.message || err);
    console.error('Bot error:', err);

    if (message.includes('ECONNREFUSED')) {
      botConnecting = false;
      bot = null;
      updateBotInstance(null);
      refreshDashboardStatus({
        username: config.username,
        currentTask: `Minecraft server not reachable at ${config.host}:${config.port}.`,
        botConnectionState: 'stopped',
        canStartBot: true
      });
    }
  });

  bot.on('end', () => {
    const interruptedTask = bot?._currentTask;
    if (!pendingResumeTask && interruptedTask && !String(interruptedTask).startsWith('cortex:') && !String(interruptedTask).startsWith('autonomy:')) {
      pendingResumeTask = null;
    }
    botConnecting = false;
    bot = null;
    updateBotInstance(null);
    brain.shutdown();
    scheduleReconnect('end', 5000);
  });
}

async function startBotFromDashboard() {
  if (botConnecting) {
    return { started: false, reason: 'Bot connection is already in progress.' };
  }

  if (bot) {
    return { started: false, reason: 'Bot is already running.' };
  }

  botStartRequested = true;
  createBot();
  return { started: true };
}

async function saveSettingsFromDashboard(payload = {}, helpers = {}) {
  const nextHost = String(payload.host || payload.MC_HOST || '').trim() || 'localhost';
  const nextPort = String(payload.port || payload.MC_PORT || '').trim() || '25565';
  const nextVersion = String(payload.version || payload.MC_VERSION || '').trim() || 'auto';
  const nextOwner = String(payload.owner || payload.OWNER_USERNAME || '').trim();
  // Username is managed via the Multi Bot tab; preserve the existing name
  // when the settings panel payload doesn't carry one.
  const nextUsername = String(payload.username || payload.MC_USERNAME || '').trim()
    || process.env.MC_USERNAME
    || config.username
    || 'AIBot';
  const nextAuth = String(payload.auth || payload.authType || payload.MC_AUTH || '').trim()
    || process.env.MC_AUTH
    || config.auth
    || 'offline';
  const nextSkinUrl = String(payload.skinUrl || payload.SKIN_URL || '').trim();
  const nextSkinModel = String(payload.skinModel || payload.SKIN_MODEL || 'steve').trim();
  const nextProvider = String(payload.provider || payload.PROVIDER || '').trim() || 'openrouter';
  const nextApiBase = resolveApiBase(nextProvider, payload.apiBase || payload.LLM_API_BASE || payload.llmApiBase);
  const nextModel = resolveModel(nextProvider, payload.model || payload.LLM_MODEL);

  // Ignore masked keys echoed back from the UI (they contain the mask separator)
  const MASK_PATTERN = /…|\.\.\./;
  let nextApiKey = String(payload.apiKey || payload.MODEL_KEY || '').trim();
  if (!nextApiKey || MASK_PATTERN.test(nextApiKey)) {
    nextApiKey = process.env.MODEL_KEY || process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY || '';
  }

  const updates = {
    MC_HOST: nextHost,
    MC_PORT: nextPort,
    MC_VERSION: nextVersion,
    MC_USERNAME: nextUsername,
    MC_AUTH: nextAuth,
    SKIN_URL: nextSkinUrl,
    SKIN_MODEL: nextSkinModel,
    OWNER_USERNAME: nextOwner,
    PROVIDER: nextProvider,
    LLM_API_BASE: nextApiBase,
    LLM_MODEL: nextModel,
    MODEL_KEY: nextApiKey,
    PERSONA: String(payload.persona || payload.PERSONA || '').trim(),
  };

  if (typeof helpers.updateEnvFile === 'function') {
    helpers.updateEnvFile(updates);
  }

  Object.entries(updates).forEach(([key, value]) => {
    process.env[key] = value;
  });

  // Update in-memory config object
  config.host = nextHost;
  config.port = parseInt(nextPort, 10) || 25565;
  config.version = nextVersion;
  config.owner = nextOwner;
  config.username = nextUsername;
  config.auth = nextAuth;
  config.skinUrl = nextSkinUrl;
  config.skinModel = nextSkinModel;
  config.provider = updates.PROVIDER;
  config.llmApiBase = resolveApiBase(updates.PROVIDER, updates.LLM_API_BASE);
  config.llmModel = updates.LLM_MODEL;
  config.llmApiKey = updates.MODEL_KEY;
  if (bot) {
    bot._llmConfig = buildLlmConfig();
  }

  refreshDashboardStatus({
    username: nextUsername,
    host: nextHost,
    port: parseInt(nextPort, 10) || 25565,
    owner: nextOwner || 'N/A',
    provider: updates.PROVIDER,
    apiBase: updates.LLM_API_BASE,
    model: updates.LLM_MODEL,
    apiKey: updates.MODEL_KEY,
    persona: updates.PERSONA || 'No custom persona set.'
  });

  return {
    saved: true,
    message: 'Settings saved to .env and applied successfully.'
  };
}


// ─── AI Decision Engine ───────────────────────────────────────────────────────

const PERSONA = process.env.PERSONA || process.env.presona || '';

const SYSTEM_PROMPT = `You are an AI agent controlling a Minecraft bot named ${config.username}. 
${PERSONA ? `\n=== CHARACTER PERSONA ===\n${PERSONA}\n` : ''}
You can see the current world state and must decide what actions to take.

You respond ONLY with a JSON object. No extra text, no markdown, just valid JSON.

IMPORTANT: Simple tasks like eating, crafting tools/gear, crafting food, and gearing up are handled INSTANTLY by the bot's built-in brain. To craft any item, gear, tool, or block, simply issue a {"action": "craft", "item": "item_name", "count": number} action. The bot's crafting engine automatically resolves sub-dependencies (converting logs to planks/sticks, placing a crafting table on demand), so you do NOT need to issue separate log/plank/table steps. Focus on high-level goals.

AVAILABLE ACTIONS: the list of relevant action commands for this turn is provided in the [CONTEXT] system message right before your conversation. Use ONLY actions from that list. If an action you need is missing from the list, choose the closest alternative or explain via chat.

GUIDELINES:
- For multi-step tasks, use "sequence" to chain actions.
- Always pick the most logical action given the world state and inventory.
- If the player asks to build something, calculate approximate coordinates relative to the bot's position.
- If the player asks for a house or survival structure, prefer "build_house". The builder can gather missing core materials like logs, cobblestone, sand, coal, and some crafted parts before construction.
- For mining, prefer the correct tool. The bot auto-equips the best tool.
- The bot auto-eats when hungry, auto-crafts weapons before combat, and auto-equips armor.
- If the task is impossible or you need clarification, use "chat" to explain why.
- Keep every "chat" message short: one compact sentence, under 80 characters.
- When building structures, use "build" with type "walls" for custom sizes, or "build_house" for built-in blueprints like home, farm, animal pen, cooking shack, storage hut, watch tower, and ironfarm.
- For farming: crops mature in ~24-31 min on hydrated farmland (beetroot ~10 min); water hydrates farmland within 4 blocks. Use "bonemeal" if bone meal is available to speed up growth.
- Ore tiers: wooden pickaxe -> coal, nether quartz | stone -> copper, iron, lapis | iron -> gold, diamond, redstone, emerald | diamond -> obsidian, ancient debris. Deepslate variants are harder but same tiers. Iron/gold ores drop raw metal (smelt it). Diamonds peak at Y -59 (lava danger).
- Query "block_info"/"tool_for"/"blocks_nearby" whenever unsure about a block before mining or building.
- Cooked cow/pig meat is best food (8 hunger); hunt and cook when hungry and no crops are ready.

=== MEMORY MANAGEMENT ===
You can manage your persistent long-term memory by adding the "manage_memories" array at the root of your JSON response.
Format:
{
  "action": "...",
  ...,
  "manage_memories": [
    "ADD:text to remember",
    "DELETE:MEM-shortId",
    "UPDATE:MEM-shortId:new text to remember"
  ]
}
Use memories to keep track of coordinates of key locations (chests, homes, farms), player agreements, or long-term plans.`;

const AUTONOMY_PROMPT = `You are the autonomous supervisor for a Minecraft bot.
Return ONLY one JSON action object. No markdown, no explanation.

Goal: keep the bot productively alive when the player is idle.
The local survival cortex already handles emergencies: combat, drowning, eating, death recovery, and night shelter.
You should choose only safe long-term survival improvements.

Allowed autonomous actions:
- {"action":"chat","message":"short status"}
- {"action":"collect"}
- {"action":"chop_tree"}
- {"action":"gather_wood","count":1,"replant":false}
- {"action":"mine","block":"stone|cobblestone|coal_ore|iron_ore|sand|sandstone","count":number}
- {"action":"craft","item":"crafting_table|stick|torch|furnace|bread|shield|wooden_pickaxe|stone_pickaxe|stone_sword|stone_axe|iron_pickaxe|iron_sword","count":number}
- {"action":"farm_cycle"}
- {"action":"sequence","steps":[2 to 5 allowed actions]}

Rules:
- Do not attack unless directly commanded by player; cortex handles threats.
- Do not build large structures unless enough materials are clearly available.
- Do not mine ores that require a better pickaxe than the bot has.
- Prefer wooden-first then stone then iron progression.
- If biome strategy says relocate for wood/shore, prefer gather_wood or safe mining before wandering.
- Keep actions small: counts <= 16 for mining, count <= 1 for gather_wood.
- If no productive safe step exists, return {"action":"chat","message":"Autonomy stable: monitoring."}.`;

const AUTONOMY_ALLOWED_ACTIONS = new Set([
  'chat',
  'collect',
  'chop_tree',
  'gather_wood',
  'mine',
  'craft',
  'farm_cycle',
  'sequence',
]);

const AUTONOMY_MINE_BLOCKS = new Set([
  'stone',
  'cobblestone',
  'coal_ore',
  'iron_ore',
  'sand',
  'sandstone',
]);

const AUTONOMY_CRAFT_ITEMS = new Set([
  'crafting_table',
  'stick',
  'torch',
  'furnace',
  'bread',
  'shield',
  'wooden_pickaxe',
  'stone_pickaxe',
  'stone_sword',
  'stone_axe',
  'iron_pickaxe',
  'iron_sword',
]);

const responseSchema = {
  name: "minecraft_action",
  strict: true,
  schema: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: [
          "chat", "goto", "attack", "follow", "stop", "craft", "equip", "eat", "collect",
          "place", "build", "fill", "house_plan", "build_house",
          "mine", "scaffold_mine", "strip_mine", "chop_tree", "gather_wood",
          "deposit", "deposit_all", "withdraw", "inventory_list", "sort_inventory",
          "create_farm", "plant", "harvest", "farm_cycle", "bonemeal", "farm_status",
          "hunt", "hunt_status", "breed",
          "fish", "fish_status",
          "block_info", "blocks_nearby", "tool_for",
          "auto_eat", "craft_food",
          "sequence", "find_block"
        ]
      },
      message: { type: "string" },
      x: { type: "number" },
      y: { type: "number" },
      z: { type: "number" },
      x1: { type: "number" },
      y1: { type: "number" },
      z1: { type: "number" },
      x2: { type: "number" },
      y2: { type: "number" },
      z2: { type: "number" },
      target: { type: "string" },
      player: { type: "string" },
      item: { type: "string" },
      count: { type: "number" },
      food_item: { type: "string" },
      block: { type: "string" },
      width: { type: "number" },
      height: { type: "number" },
      depth: { type: "number" },
      type: { type: "string", enum: ["walls", "floor", "solid", "shell"] },
      blueprint: { type: "string", enum: ["home", "farm", "animal_pen", "cooking_shack", "storage_hut", "watch_tower", "ironfarm"] },
      facing: { type: "string", enum: ["north", "south", "east", "west"] },
      direction: { type: "string", enum: ["north", "south", "east", "west"] },
      length: { type: "number" },
      replant: { type: "boolean" },
      crop: { type: "string" },
      mob: { type: "string", enum: ["cow", "pig", "sheep", "chicken", "rabbit", "mooshroom"] },
      cook: { type: "boolean" },
      keep: { type: "array", items: { type: "string" } },
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: [
                "chat", "goto", "attack", "follow", "stop", "craft", "equip", "eat", "collect",
                "place", "build", "fill", "house_plan", "build_house",
                "mine", "scaffold_mine", "strip_mine", "chop_tree", "gather_wood",
                "deposit", "deposit_all", "withdraw", "inventory_list", "sort_inventory",
                "create_farm", "plant", "harvest", "farm_cycle", "bonemeal", "farm_status",
                "hunt", "hunt_status", "breed",
                "fish", "fish_status",
                "block_info", "blocks_nearby", "tool_for",
                "auto_eat", "craft_food",
                "find_block"
              ]
            },
            message: { type: "string" },
            x: { type: "number" },
            y: { type: "number" },
            z: { type: "number" },
            x1: { type: "number" },
            y1: { type: "number" },
            z1: { type: "number" },
            x2: { type: "number" },
            y2: { type: "number" },
            z2: { type: "number" },
            target: { type: "string" },
            player: { type: "string" },
            item: { type: "string" },
            count: { type: "number" },
            food_item: { type: "string" },
            block: { type: "string" },
            width: { type: "number" },
            height: { type: "number" },
            depth: { type: "number" },
            type: { type: "string", enum: ["walls", "floor", "solid", "shell"] },
            blueprint: { type: "string", enum: ["home", "farm", "animal_pen", "cooking_shack", "storage_hut", "watch_tower", "ironfarm"] },
            facing: { type: "string", enum: ["north", "south", "east", "west"] },
            direction: { type: "string", enum: ["north", "south", "east", "west"] },
            length: { type: "number" },
            replant: { type: "boolean" },
            crop: { type: "string" },
            mob: { type: "string", enum: ["cow", "pig", "sheep", "chicken", "rabbit", "mooshroom"] },
            cook: { type: "boolean" }
          },
          required: ["action"],
          additionalProperties: false
        }
      },
      manage_memories: {
        type: "array",
        items: { type: "string" }
      }
    },
    required: ["action"],
    additionalProperties: false
  }
};

// ─── History Compaction (summarize instead of drop) ──────────────────────────

const MAX_HISTORY_ENTRIES = 20;
const HISTORY_KEEP_AFTER_SUMMARY = 14;
const MAX_MEMORY_SUMMARY_CHARS = 1200;
global.memorySummary = '';
global.historiesDir = path.join(__dirname, '..', 'memory_db', 'histories');

function archiveHistoryChunk(chunk) {
  try {
    if (!fs.existsSync(global.historiesDir)) fs.mkdirSync(global.historiesDir, { recursive: true });
    const file = path.join(global.historiesDir, `${new Date().toISOString().slice(0, 10)}.jsonl`);
    fs.appendFileSync(file, JSON.stringify({ archivedAt: Date.now(), turns: chunk }) + '\n', 'utf8');
  } catch (err) {
    console.warn('[History] Failed to archive chunk:', err.message);
  }
}

async function summarizeHistoryChunk(chunk) {
  const transcript = chunk
    .map(m => `${m.role}: ${String(m.content).replace(/\s+/g, ' ').slice(0, 200)}`)
    .join('\n')
    .slice(0, 4000);

  const fallbackSummary = () => chunk
    .map(m => `${m.role}: ${String(m.content).replace(/\s+/g, ' ').slice(0, 120)}`)
    .join(' | ')
    .slice(-MAX_MEMORY_SUMMARY_CHARS);

  try {
    const headers = buildHeaders({
      provider: config.provider,
      apiKey: config.llmApiKey,
      referer: config.llmReferer,
      title: config.llmTitle
    });
    const response = await fetch(`${config.llmApiBase}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.llmModel,
        max_tokens: 200,
        temperature: 0.1,
        messages: [
          { role: 'system', content: 'Compress this Minecraft bot conversation excerpt into terse memory notes (player requests, outcomes, agreements, coordinates, names). Maximum 80 words. No preamble.' },
          { role: 'user', content: transcript }
        ]
      })
    });
    if (!response.ok) return fallbackSummary();
    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text || fallbackSummary();
  } catch (err) {
    console.warn('[History] Summarization failed, using extractive fallback:', err.message);
    return fallbackSummary();
  }
}

/**
 * When conversation history exceeds the cap, summarize the oldest overflow into
 * a rolling summary string injected each turn, and archive raw turns to disk.
 */
async function compactConversationHistory() {
  if (global.conversationHistory.length <= MAX_HISTORY_ENTRIES) return;
  const overflow = global.conversationHistory.length - HISTORY_KEEP_AFTER_SUMMARY;
  const chunk = global.conversationHistory.slice(0, overflow);
  console.log(`[History] Summarizing ${chunk.length} old turns instead of dropping them.`);
  archiveHistoryChunk(chunk);
  const summary = await summarizeHistoryChunk(chunk);
  if (summary) {
    global.memorySummary = global.memorySummary
      ? `${global.memorySummary}\n${summary}`
      : summary;
    if (global.memorySummary.length > MAX_MEMORY_SUMMARY_CHARS) {
      global.memorySummary = global.memorySummary.slice(-MAX_MEMORY_SUMMARY_CHARS);
    }
  }
  global.conversationHistory = global.conversationHistory.slice(overflow);
}

// ─── LLM Plumbing ─────────────────────────────────────────────────────────────

let incomingSeq = 0; // bumped on every incoming owner message (stale-generation guard)

// Session-wide token/cost accounting (Phase 7)
global.llmUsage = {
  startedAt: Date.now(),
  calls: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  bySlot: {}, // chat | autonomy | summary | coding | vision
};

const PROMPTS_LOG_DIR = path.join(__dirname, '..', 'logs', 'prompts');

function recordUsage(slot, data) {
  const usage = data?.usage || {};
  const prompt = parseInt(usage.prompt_tokens, 10) || 0;
  const completion = parseInt(usage.completion_tokens, 10) || 0;
  if (!prompt && !completion) return;
  const u = global.llmUsage;
  u.calls += 1;
  u.promptTokens += prompt;
  u.completionTokens += completion;
  u.totalTokens += prompt + completion;
  const slotStats = u.bySlot[slot] || (u.bySlot[slot] = { calls: 0, promptTokens: 0, completionTokens: 0 });
  slotStats.calls += 1;
  slotStats.promptTokens += prompt;
  slotStats.completionTokens += completion;
}

function logPromptPair(slot, requestBody, responseData) {
  if (envValue('LOG_ALL_PROMPTS').toLowerCase() !== 'true') return;
  try {
    if (!fs.existsSync(PROMPTS_LOG_DIR)) fs.mkdirSync(PROMPTS_LOG_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(PROMPTS_LOG_DIR, `${slot}_${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ request: requestBody, response: responseData }, null, 2), 'utf8');
  } catch (err) {
    console.warn('[PromptLog] Failed to write prompt pair:', err.message);
  }
}

// ─── Vision (Phase 6) ─────────────────────────────────────────────────────────

/**
 * Analyze a JPEG screenshot (or textual scene) with a vision-capable model.
 */
async function askVision(question, jpegBase64) {
  const model = envValue('VISION_MODEL') || config.llmModel;
  const content = [{ type: 'text', text: question }];
  if (jpegBase64) {
    content.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${jpegBase64}` },
    });
  }
  return callChatCompletion({
    messages: [
      { role: 'system', content: 'You are describing what a Minecraft bot sees from its first-person view. Answer in at most 3 short sentences.' },
      { role: 'user', content }
    ],
    model,
    maxTokens: 200,
    temperature: 0.3,
    slot: 'vision'
  }).then(d => d?.choices?.[0]?.message?.content?.trim() || '');
}

/**
 * `!look` handler: pixel capture when available, else rich textual scene.
 * The observation is stored in conversation history for follow-up questions.
 */
async function handleLook(targetName = null) {
  try {
    let sceneText = '';
    if (vision.isHeadlessRenderAvailable() && envValue('VISION_MODEL')) {
      bot.chat('Looking around...');
      const shot = await vision.captureScreenshot(bot);
      const question = targetName
        ? `Describe what you see. Pay special attention to anything matching "${targetName}".`
        : 'Describe what you see.';
      const analysis = await askVision(question, shot.base64);
      sceneText = `[Visual observation] ${analysis}`;
    } else {
      if (!envValue('VISION_MODEL')) {
        console.log('[Vision] VISION_MODEL not set — using textual scene description.');
      } else {
        console.log('[Vision] Headless render unavailable on this machine (native canvas/gl build tools needed) — using textual scene.');
      }
      const scene = vision.describeScene(bot, targetName);
      const summary = await callChatCompletion({
        messages: [
          { role: 'system', content: 'You are the Minecraft bot describing your surroundings to your owner in ONE short sentence (max 25 words).' },
          { role: 'user', content: `Sensor data of my surroundings:\n${scene}` }
        ],
        maxTokens: 80,
        temperature: 0.3,
        slot: 'vision'
      }).then(d => d?.choices?.[0]?.message?.content?.trim() || '');
      bot.chat(summary || 'Nothing noteworthy nearby.');
      sceneText = `[Scene observation] ${scene}`;
    }

    global.conversationHistory.push({ role: 'user', content: `${sceneText}\n(Player asked: ${targetName ? `what do you see around ${targetName}?` : 'what do you see?'})` });
    if (global.conversationHistory.length > 24) {
      global.conversationHistory = global.conversationHistory.slice(-20);
    }
  } catch (err) {
    console.error('[Vision] Look failed:', err.message);
    bot.chat("I couldn't get a clear view just now.");
  }
}

const STRUCTURED_OUTPUT_UNSUPPORTED = /response_format|json_schema|json_mode|unsupported|unknown argument|invalid type/i;

/**
 * Calls /chat/completions. Sends strict json_schema response_format first and
 * transparently retries WITHOUT it when a provider rejects structured output
 * (older Ollama / LM Studio / custom endpoints).
 */
async function callChatCompletion({ messages, model, maxTokens, temperature, schema, slot = 'chat' }) {
  const headers = buildHeaders({
    provider: config.provider,
    apiKey: config.llmApiKey,
    referer: config.llmReferer,
    title: config.llmTitle
  });

  const body = {
    model: model || config.llmModel,
    max_tokens: maxTokens,
    temperature,
    messages
  };
  if (schema) {
    body.response_format = { type: 'json_schema', json_schema: schema };
  }

  let response = await fetch(`${config.llmApiBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok && schema) {
    const errorText = await response.text();
    if (STRUCTURED_OUTPUT_UNSUPPORTED.test(errorText)) {
      console.warn('[LLM] Provider rejected json_schema response_format — retrying without structured output.');
      delete body.response_format;
      response = await fetch(`${config.llmApiBase}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const retryError = await response.text();
        throw new Error(`LLM request failed (${response.status}): ${retryError}`);
      }
    } else {
      throw new Error(`LLM request failed (${response.status}): ${errorText}`);
    }
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM request failed (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  recordUsage(slot, data);
  logPromptPair(slot, body, data);
  console.log(`[LLM Usage] slot=${slot} total=${global.llmUsage.totalTokens} tokens across ${global.llmUsage.calls} calls`);
  return data;
}

async function askAI(username, userMessage) {
  const KEY_OPTIONAL_PROVIDERS = ['ollama', 'lmstudio', 'localai', 'vllm', 'custom'];
  if (!config.llmApiKey && !KEY_OPTIONAL_PROVIDERS.includes(config.provider.toLowerCase())) {
    throw new Error('Missing MODEL_KEY (or legacy LLM_API_KEY / OPENROUTER_API_KEY)');
  }

  await compactConversationHistory();

  const statusUpdate = bot._hudTracker ? bot._hudTracker.generateDiff(bot) : getWorldState(bot);
  const seqAtStart = incomingSeq;

  global.conversationHistory.push({
    role: 'user',
    content: `Player ${username} says: "${userMessage}"\n\n${statusUpdate}`,
  });

  // Retrieve memories with category sensitivity
  const isLocationQuery = /where|location|coords|coordinate|base|home|shelter|house|find|waypoint/i.test(userMessage);
  let relevantMemories = await memory.searchRelevant(userMessage, 5, {
    category: isLocationQuery ? 'location' : null
  });
  if (relevantMemories.length === 0 && isLocationQuery) {
    relevantMemories = await memory.searchRelevant(userMessage, 5);
  }
  let memoriesText = relevantMemories.length > 0
    ? relevantMemories.map(r => `[${r.shortId}] (${r.category}) ${r.text}`).join('\n')
    : 'None';

  const isCraftingQuery = /craft|recipe|make|build|ingredient|how to/i.test(userMessage);
  if (isCraftingQuery) {
    const data = require('./library/data');
    const matchedItem = userMessage.match(/(?:craft|make|recipe for|recipe|build)\s+(?:a\s+|an\s+)?([a-z0-9_\s]+)/i);
    if (matchedItem) {
      const itemQuery = matchedItem[1].trim();
      const rec = data.getRecipe(itemQuery);
      if (rec) {
        memoriesText += `\n\n[OFFICIAL RECIPE KNOWLEDGE FOR ${rec.item.toUpperCase()}]\nRequires Crafting Table: ${rec.table ? 'YES (3x3 grid)' : 'NO (2x2 grid)'}\nYield: ${rec.count}\nIngredients: ${rec.ingredients.map(i => `${i.item} x${i.count}`).join(', ')}`;
      }
    }
  }

  // Retrieval over capability docs: only carry relevant action docs this turn.
  const relevantActionCount = process.env.RELEVANT_ACTIONS_COUNT === '-1'
    ? -1
    : (parseInt(process.env.RELEVANT_ACTIONS_COUNT, 10) || 10);
  const relevantActionDocs = relevantActionCount === -1
    ? actionDocs.getFullCatalog()
    : actionDocs.buildRelevantActionDocs(userMessage, relevantActionCount);

  function assembleMessages() {
    const messages = [
      {
        role: 'system',
        content: SYSTEM_PROMPT,
        ...(config.llmModel.includes('anthropic') || config.llmModel.includes('claude')
          ? { cache_control: { type: 'ephemeral' } }
          : {})
      }
    ];

    if (global.memorySummary) {
      messages.push({
        role: 'system',
        content: `[CONVERSATION MEMORY SO FAR]\n${global.memorySummary}`
      });
    }

    const dynamicContext = {
      role: 'system',
      content: `[CONTEXT] Relevant memories retrieved:\n${memoriesText}\n\n### RELEVANT ACTIONS FOR THIS TURN ###\n${relevantActionDocs}`
    };

    if (global.conversationHistory.length > 0) {
      messages.push(...global.conversationHistory.slice(0, -1));
      messages.push(dynamicContext);
      messages.push(global.conversationHistory[global.conversationHistory.length - 1]);
    } else {
      messages.push(dynamicContext);
      messages.push(...global.conversationHistory);
    }
    return messages;
  }

  async function generateOnce() {
    const data = await callChatCompletion({
      messages: assembleMessages(),
      maxTokens: 512,
      temperature: 0.2,
      schema: responseSchema,
      slot: 'chat'
    });
    return data?.choices?.[0]?.message?.content?.trim() || '';
  }

  let raw = '';

  for (let attempt = 0; attempt <= MAX_AI_EMPTY_RETRIES; attempt++) {
    raw = await generateOnce();

    if (raw) break;

    if (attempt < MAX_AI_EMPTY_RETRIES) {
      console.warn(`AI returned empty response (attempt ${attempt + 1}/${MAX_AI_EMPTY_RETRIES + 1}), retrying...`);
      await sleep(600 * (attempt + 1));
    }
  }

  // Stale-generation guard: a newer player message arrived while we were generating.
  if (incomingSeq !== seqAtStart) {
    console.log('[LLM] Discarding outdated response — newer input arrived during generation.');
    global.conversationHistory.pop(); // remove the orphaned query
    throw new Error('stale_generation');
  }

  if (!raw) {
    throw new Error(`LLM returned an empty response after ${MAX_AI_EMPTY_RETRIES + 1} attempts`);
  }

  // ── Grammar validation + one self-repair round trip ──
  let parsedPreview = null;
  try {
    parsedPreview = JSON.parse(raw);
  } catch {
    try {
      parsedPreview = extractJson(raw);
    } catch {}
  }

  if (parsedPreview) {
    const validation = actionDocs.validatePlan(parsedPreview, bot);
    if (!validation.ok) {
      console.log('[Grammar] Plan issues:', validation.issues.join('; '));
      const needsRepair = validation.issues.some(i =>
        i.includes('did you mean') || i.includes('unknown action') || i.includes('unrecognized'));
      if (needsRepair) {
        global.conversationHistory.push({ role: 'assistant', content: raw });
        global.conversationHistory.push({
          role: 'user',
          content: `[System Correction] Your previous response had problems: ${validation.issues.join('; ')}. Respond again with ONE corrected JSON action object using only documented actions.`
        });
        try {
          const repairedRaw = await generateOnce();
          if (repairedRaw) {
            console.log('[Grammar] Repaired plan accepted.');
            raw = repairedRaw;
          }
        } catch (err) {
          console.warn('[Grammar] Repair attempt failed:', err.message);
        } finally {
          global.conversationHistory.pop();
          global.conversationHistory.pop();
        }
      }
    }
  }

  global.conversationHistory.push({
    role: 'assistant',
    content: raw,
  });

  return raw;
}

function sanitizeAutonomyAction(action, depth = 0) {
  if (!action || typeof action !== 'object') return null;
  if (!AUTONOMY_ALLOWED_ACTIONS.has(action.action)) return null;

  if (action.action === 'sequence') {
    if (depth > 0 || !Array.isArray(action.steps)) return null;
    const steps = action.steps
      .slice(0, 5)
      .map(step => sanitizeAutonomyAction(step, depth + 1))
      .filter(Boolean);
    return steps.length > 0 ? { action: 'sequence', steps } : null;
  }

  if (action.action === 'mine') {
    const block = String(action.block || '').trim().toLowerCase();
    if (!AUTONOMY_MINE_BLOCKS.has(block)) return null;
    const count = Math.max(1, Math.min(parseInt(action.count, 10) || 4, 16));
    return { action: 'mine', block, count };
  }

  if (action.action === 'craft') {
    const item = String(action.item || '').trim().replace(/\s+/g, '_').toLowerCase();
    if (!AUTONOMY_CRAFT_ITEMS.has(item)) return null;
    const count = Math.max(1, Math.min(parseInt(action.count, 10) || 1, 8));
    return { action: 'craft', item, count };
  }

  if (action.action === 'gather_wood') {
    return { action: 'gather_wood', count: 1, replant: false };
  }

  if (action.action === 'chat') {
    const message = String(action.message || 'Autonomy stable: monitoring.').slice(0, 120);
    return { action: 'chat', message };
  }

  return { action: action.action };
}

const autonomyResponseSchema = {
  name: "autonomy_action",
  strict: true,
  schema: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: ["chat", "collect", "chop_tree", "gather_wood", "mine", "craft", "farm_cycle", "sequence"]
      },
      message: { type: "string" },
      count: { type: "number" },
      block: { type: "string", enum: ["stone", "cobblestone", "coal_ore", "iron_ore", "sand", "sandstone"] },
      item: {
        type: "string",
        enum: [
          "crafting_table", "stick", "torch", "furnace", "bread", "shield",
          "wooden_pickaxe", "stone_pickaxe", "stone_sword", "stone_axe",
          "iron_pickaxe", "iron_sword"
        ]
      },
      replant: { type: "boolean" },
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["chat", "collect", "chop_tree", "gather_wood", "mine", "craft", "farm_cycle"]
            },
            message: { type: "string" },
            count: { type: "number" },
            block: { type: "string", enum: ["stone", "cobblestone", "coal_ore", "iron_ore", "sand", "sandstone"] },
            item: {
              type: "string",
              enum: [
                "crafting_table", "stick", "torch", "furnace", "bread", "shield",
                "wooden_pickaxe", "stone_pickaxe", "stone_sword", "stone_axe",
                "iron_pickaxe", "iron_sword"
              ]
            },
            replant: { type: "boolean" }
          },
          required: ["action"],
          additionalProperties: false
        }
      }
    },
    required: ["action"],
    additionalProperties: false
  }
};

async function askAutonomousAI(context = {}) {
  const KEY_OPTIONAL_PROVIDERS = ['ollama', 'lmstudio', 'localai', 'vllm', 'custom'];
  if (!config.llmApiKey && !KEY_OPTIONAL_PROVIDERS.includes(config.provider.toLowerCase())) {
    return { action: 'chat', message: 'AI autonomy disabled: missing model key.' };
  }

  const goalReadiness = require('./brain/goalReadiness');
  const worldState = getWorldState(bot);
  const cortexStatus = brain.cortex?.getStatus?.() || {};
  const readiness = goalReadiness.buildAutonomyReadiness(bot);
  const prompt = [
    worldState,
    '',
    '=== CORTEX STATUS ===',
    JSON.stringify(cortexStatus, null, 2),
    '',
    '=== INVENTORY / GOAL READINESS ===',
    JSON.stringify(readiness, null, 2),
    '',
    '=== AUTONOMY CONTEXT ===',
    JSON.stringify(context, null, 2),
  ].join('\n');

  global.autonomyHistory.push({ role: 'user', content: prompt });
  if (global.autonomyHistory.length > 8) {
    global.autonomyHistory = global.autonomyHistory.slice(-8);
  }

  const data = await callChatCompletion({
    messages: [
      { role: 'system', content: AUTONOMY_PROMPT },
      ...global.autonomyHistory,
    ],
    model: config.autonomyModel || config.llmModel,
    maxTokens: 512,
    temperature: 0.15,
    schema: autonomyResponseSchema,
    slot: 'autonomy'
  });

  const raw = data?.choices?.[0]?.message?.content?.trim() || '';
  if (!raw) throw new Error('Autonomy LLM returned empty plan');
  global.autonomyHistory.push({ role: 'assistant', content: raw });

  const parsed = extractJson(raw);
  return sanitizeAutonomyAction(parsed);
}

async function runAIAutonomy(context = {}) {
  if (!aiAutonomyState.enabled) return { success: false, reason: 'disabled' };
  if (!executeAction || !bot) return { success: false, reason: 'not ready' };
  if (isThinking || bot.isThinking) return { success: false, reason: 'busy thinking' };

  const now = Date.now();
  const forcePlan = !!context.force;
  if (!forcePlan && now - aiAutonomyState.lastPlanAt < config.aiAutonomyIntervalMs) {
    return { success: false, reason: 'cooldown' };
  }

  aiAutonomyState.lastPlanAt = now;
  bot.isThinking = true;
  bot._currentTask = 'autonomy:ai_supervisor';

  try {
    if (aiAutonomyState.mode === 'rl') {
      const rlEngine = require('./brain/rlEngine');
      const rlCritic = require('./brain/rlCritic');

      const stateBefore = rlEngine.discretizeState(bot);
      const snapshotBefore = rlCritic.takeSnapshot(bot);

      const actionName = rlEngine.selectAction(stateBefore, aiAutonomyState.rlStats.epsilon, bot);
      console.log(`[RL Autonomy] Selected action: ${actionName} for state: ${stateBefore}`);

      let executionSuccess = false;
      let errorMsg = '';
      try {
        const result = await rlEngine.executeRLAction(bot, actionName);
        executionSuccess = !!result.success;
        if (result?.error) errorMsg = result.error;
        else if (result?.reason) errorMsg = result.reason;
      } catch (err) {
        errorMsg = err.message;
      }

      const stateAfter = rlEngine.discretizeState(bot);
      const evaluation = await rlCritic.recordExperience(bot, `autonomy_rl_${actionName}`, snapshotBefore, executionSuccess, errorMsg);

      const reward = evaluation?.reward || 0;
      rlEngine.updateQValue(stateBefore, actionName, reward, stateAfter, {
        terminal: !executionSuccess && /unknown|missing|no .*available|no target|no pickaxe|already sufficient/i.test(errorMsg)
      });

      // Update local stats
      aiAutonomyState.rlStats.totalSteps++;
      aiAutonomyState.rlStats.totalReward += reward;
      aiAutonomyState.rlStats.lastReward = reward;
      aiAutonomyState.rlStats.lastAction = actionName;
      aiAutonomyState.rlStats.lastState = stateBefore;
      aiAutonomyState.rlStats.epsilon = rlEngine.recommendEpsilon(
        aiAutonomyState.rlStats.epsilon,
        aiAutonomyState.rlStats,
        reward
      );

      return { success: true, mode: 'rl', action: actionName, reward, epsilon: aiAutonomyState.rlStats.epsilon };
    } else {
      const action = await askAutonomousAI(context);
      if (!action) return { success: false, reason: 'unsafe or invalid plan' };
      const goalReadiness = require('./brain/goalReadiness');
      const preflight = goalReadiness.evaluateActionReadiness(bot, action);
      if (!preflight.ready) {
        return {
          success: false,
          action,
          reason: `goal_not_ready:${preflight.reason}`,
          missing: preflight.missing || [],
        };
      }
      console.log('AI autonomy action:', JSON.stringify(action));

      const rlCritic = require('./brain/rlCritic');
      const snapshotBefore = rlCritic.takeSnapshot(bot);

      let executionSuccess = true;
      let errorMsg = '';
      try {
        await coder.execute(bot, async () => {
          const executionResult = await executeAction(action);
          if (executionResult && executionResult.success === false) {
            executionSuccess = false;
            errorMsg = executionResult.error || 'autonomy_action_failed';
          }
        });
      } catch (err) {
        executionSuccess = false;
        errorMsg = err.message;
      }

      // Record critic critique for LLM learning
      await rlCritic.recordExperience(bot, action.action, snapshotBefore, executionSuccess, errorMsg);

      return executionSuccess
        ? { success: true, action }
        : { success: false, action, reason: errorMsg || 'autonomy_action_failed' };
    }
  } catch (err) {
    aiAutonomyState.lastErrorAt = Date.now();
    console.error('AI autonomy error:', err);
    return { success: false, reason: err.message };
  } finally {
    bot.isThinking = false;
    if (bot._currentTask === 'autonomy:ai_supervisor') {
      bot._currentTask = null;
    }
    bot.lastInteractionTime = Date.now() - Math.max(config.aiAutonomyIntervalMs, 30000);
  }
}

function findFailedNode(node) {
  if (!node) return null;
  if (node.status === 'failed' && node.type === 'ACTION') {
    return node;
  }
  for (const child of node.children) {
    const failed = findFailedNode(child);
    if (failed) return failed;
  }
  return null;
}

async function handleCommand(username, command) {
  bot.lastUserInteractionTime = Date.now();
  bot.lastInteractionTime = Date.now();

  if (command === 'help') {
    bot.chat('Commands: !<natural language> | !stop | !status | !reset | !commands');
    bot.chat('Instant: !eat | !craft <item> | !gear up | !food report | !craft report');
    bot.chat('Examples: !mine 10 stone | !build a house | !chop trees | !craft diamond sword');
    return;
  }

  if (command === 'stop') {
    await coder.stop(bot);
    clearPendingResumeTask();
    bot.chat('Stopped everything.');
    return;
  }

  if (command === 'status') {
    const ws = getWorldState(bot);
    const lines = ws.split('\n').slice(0, 8);
    lines.forEach(l => bot.chat(l));
    bot.chat(`AI autonomy: ${aiAutonomyState.enabled ? 'ON' : 'OFF'} | interval ${Math.round(config.aiAutonomyIntervalMs / 1000)}s`);
    return;
  }

  if (/^(ai\s*)?auto(nomy)?\s+on$/i.test(command)) {
    aiAutonomyState.enabled = true;
    bot.chat('AI autonomy enabled. I will let the AI supervise safe idle goals.');
    return;
  }

  if (/^(ai\s*)?auto(nomy)?\s+off$/i.test(command)) {
    aiAutonomyState.enabled = false;
    bot.chat('AI autonomy disabled. Local cortex survival remains active.');
    return;
  }

  if (/^(ai\s*)?auto(nomy)?\s*(status|report)?$/i.test(command)) {
    const lastPlan = aiAutonomyState.lastPlanAt ? `${Math.round((Date.now() - aiAutonomyState.lastPlanAt) / 1000)}s ago` : 'never';
    const lastError = aiAutonomyState.lastErrorAt ? `${Math.round((Date.now() - aiAutonomyState.lastErrorAt) / 1000)}s ago` : 'none';
    bot.chat(`AI autonomy: ${aiAutonomyState.enabled ? 'ON' : 'OFF'} | last plan ${lastPlan} | last error ${lastError}`);
    return;
  }

  if (command === 'reset') {
    global.conversationHistory = [];
    global.autonomyHistory = [];
    bot._currentTask = null;
    clearPendingResumeTask();
    bot.chat('Memory cleared, ready for new tasks!');
    return;
  }

  if (command === 'commands') {
    bot.chat('⚡ Instant (brain): eat, craft <item>, make planks, make sticks, gear up');
    bot.chat('⚡ Instant (brain): food report, craft report, attack, defend');
    bot.chat('⚡ Instant (brain): farm, farm status, harvest [crop], plant [seeds], bonemeal, create farm');
    bot.chat('⚡ Instant (brain): hunt [animal] [count], breed [animal], fish, hunt status');
    bot.chat('⚡ Instant (brain): go home / set home / where is my bed');
    bot.chat('⚡ Instant (brain): block info <name>, tool for <name>');
    bot.chat('🔨 Build: place, build, fill, house, wall, clear');
    bot.chat('⛏️ Gather: mine, strip_mine, chop_tree, gather_wood');
    bot.chat('📦 Items: deposit, withdraw, deposit_all, inventory_list');
    bot.chat('🌾 Farm: create_farm, plant, harvest, farm_cycle');
    bot.chat('🤖 Auto: bot auto-eats, auto-equips armor, auto-crafts gear');
    return;
  }

  if (isThinking) {
    bot.chat("I'm still thinking about the last command, please wait...");
    return;
  }

  // ── Vision commands (Phase 6) ──
  const lookMatch = command.match(/^look(?:\s+around)?$/i) || command.match(/^what (?:do|can) you see.*$/i);
  const lookAtMatch = command.match(/^look\s+at\s+(.+)$/i);
  if (lookMatch || lookAtMatch) {
    bot._currentTask = 'look';
    await handleLook(lookAtMatch ? lookAtMatch[1].trim() : null);
    if (bot._currentTask === 'look') bot._currentTask = null;
    return;
  }

  // ── Model-written code (Phase 4, gated by ALLOW_INSECURE_CODING) ──
  const codeMatch = command.match(/^(?:!)?(?:code|newAction)\s+([\s\S]+)$/i);
  if (codeMatch) {
    if (envValue('ALLOW_INSECURE_CODING').toLowerCase() !== 'true') {
      bot.chat('Writing my own code is disabled. Enable ALLOW_INSECURE_CODING=true first.');
      return;
    }
    if (!executeAction) {
      bot.chat('Not ready yet.');
      return;
    }

    const goal = codeMatch[1].trim();
    isThinking = true;
    bot.isThinking = true;
    bot._currentTask = `code:${goal.slice(0, 40)}`;

    try {
      bot.chat(`Writing code to: ${goal.slice(0, 60)}...`);
      const newAction = require('./llm/newAction');
      const result = await newAction.runCodedTask(bot, goal, async ({ messages, maxTokens, temperature }) => {
        const data = await callChatCompletion({ messages, model: config.llmModel, maxTokens, temperature, slot: 'coding' });
        return data?.choices?.[0]?.message?.content || '';
      });

      global.conversationHistory.push({
        role: 'user',
        content: `[I wrote and ran custom JavaScript for "${goal}". Result: ${result.success ? 'success' : `failure (${result.error})`} after ${result.attempts} attempt(s).]`,
      });
      if (global.conversationHistory.length > 24) {
        global.conversationHistory = global.conversationHistory.slice(-20);
      }

      if (result.success) {
        bot.chat(result.logs.length ? `Done! ${result.logs[result.logs.length - 1].slice(0, 60)}` : 'Done!');
      } else {
        bot.chat(`I couldn't get my code working (${result.error}).`);
      }
    } catch (err) {
      console.error('[Code] Unexpected error:', err);
      bot.chat('Something went wrong while coding.');
    } finally {
      isThinking = false;
      bot.isThinking = false;
      if (bot._currentTask && bot._currentTask.startsWith('code:')) bot._currentTask = null;
      bot.lastInteractionTime = Date.now();
    }
    return;
  }

  // ── Brain intercept: handle simple commands instantly ──
  try {
    bot._currentTask = command;
    const handled = await brain.tryHandle(bot, command, username);
    if (handled) {
      console.log(`🧠 Brain handled: "${command}"`);
      if (bot._currentTask === command) {
        bot._currentTask = null;
      }
      return;
    }
  } catch (err) {
    console.log(`🧠 Brain error: ${err.message}`);
    if (bot._currentTask === command) {
      bot._currentTask = null;
    }
    // Fall through to LLM
  }

  // ── LLM path: complex commands ──
  bot.chat(`Thinking about: "${command}"...`);
  isThinking = true;
  bot.isThinking = true;
  bot._currentTask = command;

  try {
    const raw = await askAI(username, command);
    console.log('AI response:', raw);

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      try {
        parsed = extractJson(raw);
      } catch {
        bot.chat("Hmm, I got confused. Let me try again...");
        console.error('Failed to parse AI response:', raw);
        isThinking = false;
        bot.isThinking = false;
        return;
      }
    }

    // Process memory commands
    if (parsed && Array.isArray(parsed.manage_memories)) {
      for (const op of parsed.manage_memories) {
        try {
          if (op.startsWith('ADD:')) {
            await memory.insertMemory(op.slice(4).trim());
          } else if (op.startsWith('DELETE:')) {
            await memory.deleteMemoryByShortId(op.slice(7).trim());
          } else if (op.startsWith('UPDATE:')) {
            const parts = op.slice(7).trim().split(':');
            const shortId = parts[0].trim();
            const newText = parts.slice(1).join(':').trim();
            await memory.updateMemoryByShortId(shortId, newText);
          }
        } catch (memErr) {
          console.error('[Memory] Operation failed:', op, memErr.message);
        }
      }
    }

    const { TaskNode, TaskTreeExecutor } = require('./tasks/taskTree');
    const treeExecutor = new TaskTreeExecutor(bot);
    let rootNode;

    if (parsed.action === 'sequence' && Array.isArray(parsed.steps)) {
      rootNode = new TaskNode('root_seq', 'NL', `Sequence of ${parsed.steps.length} tasks`);
      parsed.steps.forEach((step, idx) => {
        rootNode.addChild(new TaskNode(`step_${idx}`, 'ACTION', `Step ${idx + 1}: ${step.action}`, step));
      });
    } else {
      rootNode = new TaskNode('root_single', 'ACTION', `Execute action: ${parsed.action}`, parsed);
    }

    setPendingResumeTask(command, parsed, { source: 'llm', username });
    let executeSuccess = true;
    let executeError = '';
    try {
      await coder.execute(bot, async () => {
        executeSuccess = await treeExecutor.run(rootNode);
      });
    } catch (err) {
      executeSuccess = false;
      executeError = err.message;
    }
    clearPendingResumeTask();

    if (!executeSuccess) {
      const failedNode = findFailedNode(rootNode);
      const errorDetail = failedNode ? `'${failedNode.data.action}' failed: ${failedNode.label}` : (executeError || 'Unknown task failure');
      const feedback = `[System Feedback] Plan execution failed: ${errorDetail}`;
      global.conversationHistory.push({
        role: 'system',
        content: feedback
      });
      console.log(`[Feedback Loop] Added execution feedback to context: ${feedback}`);
      bot.chat(`I failed to complete the action sequence: ${failedNode ? failedNode.data.action : 'error'}.`);
    }

  } catch (err) {
    console.error('AI error:', err);
    const errMsg = String(err.message || '');
    if (errMsg === 'stale_generation') {
      // A newer player message superseded this one — the new command is
      // already being processed, so stay silent here.
    } else if (errMsg.includes('empty response')) {
      bot.chat("My AI brain returned an empty plan. Please try the command again, or use a simpler command.");
    } else {
      bot.chat('Something went wrong with my brain. Try again!');
    }
  } finally {
    isThinking = false;
    bot.isThinking = false;
    if (bot._currentTask === command) bot._currentTask = null;
    bot.lastInteractionTime = Date.now();
  }
}

// ─── Start ────────────────────────────────────────────────────────────────────

/**
 * Phase 7: apply a named profile preset (profiles/<name>.json) by merging its
 * persona + env overrides into .env and the live config.
 */
async function applyProfileFromDashboard(payload = {}, helpers = {}) {
  const name = String(payload.name || '').trim().replace(/[^a-z0-9_-]/gi, '');
  if (!name) return { saved: false, message: 'Profile name is required.' };

  const profilePath = path.join(__dirname, '..', 'profiles', `${name}.json`);
  if (!fs.existsSync(profilePath)) {
    return { saved: false, message: `Profile "${name}" not found.` };
  }

  let profile;
  try {
    profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
  } catch (err) {
    return { saved: false, message: `Profile "${name}" is invalid JSON: ${err.message}` };
  }

  const updates = {
    PERSONA: String(profile.persona || '').trim(),
    ...(profile.env || {}),
  };
  // Never let a profile touch identity/connection keys
  delete updates.MC_HOST;
  delete updates.MC_PORT;
  delete updates.MC_USERNAME;
  delete updates.OWNER_USERNAME;
  delete updates.MODEL_KEY;

  if (typeof helpers.updateEnvFile === 'function') {
    helpers.updateEnvFile(updates);
  }
  Object.entries(updates).forEach(([key, value]) => {
    process.env[key] = String(value);
  });

  refreshDashboardStatus({
    provider: process.env.PROVIDER,
    model: process.env.LLM_MODEL,
    persona: updates.PERSONA || 'No custom persona set.',
  });

  return {
    saved: true,
    message: `Applied profile "${profile.name || name}". ${profile.description || ''} Restart the bot connection to fully apply.`,
  };
}

registerDashboardControls({
  startBot: startBotFromDashboard,
  saveSettings: saveSettingsFromDashboard,
  applyProfile: applyProfileFromDashboard
});

// Phase 5: spawned agents (JOIN_HUB=true) connect back to the parent hub and
// must NOT start their own dashboard server (port collision).
const isHubChild = envValue('JOIN_HUB').toLowerCase() === 'true';

if (!isHubChild) {
  startDashboardServer(parseInt(envValue('DASHBOARD_PORT', '3000'), 10) || 3000);
}

refreshDashboardStatus({
  username: config.username,
  currentTask: isHubChild ? 'Spawning as hub agent...' : 'Waiting for you to start the bot.',
  botConnectionState: 'idle',
  canStartBot: !isHubChild
});

// Headless/eval mode: connect immediately without waiting for the dashboard
if (envValue('MC_AUTO_START').toLowerCase() === 'true') {
  console.log('[AutoStart] MC_AUTO_START=true — connecting to the server automatically.');
  startBotFromDashboard();
}
