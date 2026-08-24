// ─── newAction: Model-Written Code Sandbox (Phase 4) ─────────────────────────
// Lets the LLM write its own JavaScript against the bot's action/skill API
// (Mindcraft's !newAction), gated behind ALLOW_INSECURE_CODING=true.
//
// Safety model (pragmatic, like Mindcraft's SES-with-real-refs approach):
//   - Banned identifiers rejected by lint (require/process/fs/net/fetch/...)
//   - Statement-level interrupt injection so !stop works mid-loop
//   - vm context exposing ONLY: bot, actions, skills, world, Vec3, log, sleep
//   - Wall-clock timeout + stop polling
//   - Up to N attempts with lint/runtime errors fed back to the model
// NOTE: vm is an isolation convenience here, NOT a hard security boundary.
// The real containment boundary for hostile code is running the whole app in
// a container/VM.

const vm = require('vm');

const MAX_ATTEMPTS = parseInt(process.env.NEW_ACTION_MAX_ATTEMPTS, 10) || 5;

const BANNED_PATTERNS = [
  /\brequire\s*\(/,
  /\bimport\s*[\s(]/,
  /\bprocess\b/,
  /\bglobalThis\b/,
  /\bglobal\b/,
  /\beval\s*\(/,
  /\bnew\s+Function\b/,
  /\bFunction\s*\(/,
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bchild_process\b/,
  /\bBuffer\b/,
  /\bsetTimeout\s*\(/,
  /\bsetInterval\s*\(/,
  /\bsetImmediate\s*\(/,
  /__proto__/,
  /\bconstructor\b/,
  /\bReflect\b/,
  /\bProxy\b/,
  /\bObject\.getPrototypeOf\b/,
  /\bObject\.setPrototypeOf\b/,
  /\bObject\.defineProperty\b/,
  /\b__defineGetter__\b/,
  /\b__defineSetter__\b/,
];

function stripFences(code) {
  let clean = String(code || '').trim();
  clean = clean.replace(/^```[a-zA-Z]*\s*\n?/, '').replace(/\n?```\s*$/, '');
  return clean.trim();
}

/**
 * Rewrite console.log -> log(bot, ...) and inject an interrupt check after
 * each statement line so `!stop` can halt generated loops.
 */
function transformCode(code) {
  let out = code.replace(/\bconsole\.log\s*\(/g, 'log(');

  const lines = out.split('\n');
  const injected = [];
  for (const line of lines) {
    injected.push(line);
    const trimmed = line.trim();
    const isStatementEnd = trimmed.endsWith(';') && !trimmed.startsWith('//') && !trimmed.startsWith('*');
    const isControlOpen = /^\s*(if|for|while|switch|try)\b.*\{\s*$/.test(line);
    if (isStatementEnd && !isControlOpen) {
      const indent = line.match(/^\s*/)[0];
      injected.push(`${indent}if (bot._newActionStop) return 'interrupted';`);
    }
  }
  return injected.join('\n');
}

function collectApiNames(obj, prefix, errors, code) {
  if (!obj || typeof obj !== 'object') return;
  // Find references like prefix.member( in the code and validate existence
  const re = new RegExp(`${prefix}\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*\\(`, 'g');
  let m;
  while ((m = re.exec(code)) !== null) {
    const member = m[1];
    if (typeof obj[member] !== 'function') {
      errors.push(`unknown ${prefix}.${member}() — not part of the API`);
    }
  }
}

/**
 * Static checks before execution. Returns array of error strings (empty = OK).
 */
function lintCode(code, api) {
  const errors = [];
  for (const pattern of BANNED_PATTERNS) {
    if (pattern.test(code)) {
      errors.push(`forbidden construct detected: ${pattern.source}`);
    }
  }
  collectApiNames(api.skills, 'skills', errors, code);
  collectApiNames(api.world, 'world', errors, code);
  collectApiNames(api.actions, 'actions', errors, code);
  // Unbalanced braces fast-fail (better error message before vm throws)
  const open = (code.match(/{/g) || []).length;
  const close = (code.match(/}/g) || []).length;
  if (open !== close) errors.push('unbalanced braces { }');
  return errors;
}

function signatureOf(fn) {
  try {
    const src = Function.prototype.toString.call(fn);
    const m = src.match(/^(?:async\s+)?(?:function\s*[^(]*)?\(([^)]*)\)/);
    if (m) return `(${m[1].split(',').map(s => s.trim()).filter(Boolean).join(', ')})`;
    const arrow = src.match(/^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
    if (arrow) return `(${arrow[1]})`;
  } catch {}
  return '(...)';
}

function buildApiDocs(bot) {
  const sections = [];

  const describeObj = (obj, title) => {
    if (!obj || typeof obj !== 'object') return '';
    const names = Object.keys(obj).filter(k => typeof obj[k] === 'function').sort();
    if (!names.length) return '';
    return `=== ${title} ===\n${names.map(n => `- ${title.toLowerCase().replace(/s$/, '')} or api: await ${title}.${n}${signatureOf(obj[n])}`).join('\n')}`;
  };

  if (bot.library?.skills) {
    sections.push(describeObj(bot.library.skills, 'skills').replace(/- skills or api: await/g, '-'));
  }
  if (bot.library?.world) {
    sections.push(describeObj(bot.library.world, 'world').replace(/- world or api: await/g, '-'));
  }
  sections.push(
    [
      '=== HELPERS ===',
      '- log(message) — report progress to the output buffer',
      '- await sleep(ms) — wait',
      "- await actions.execute(actionObject) — run any JSON action (same schema as normal plans)",
      '- bot.entity.position (x/y/z), bot.entity.yaw, bot.inventory.items(), bot.health, bot.food',
      '- Vec3 class for coordinates',
    ].join('\n')
  );
  return sections.filter(Boolean).join('\n\n');
}

function buildCodingPrompt(goal, apiDocs, feedback = []) {
  const feedbackText = feedback.length
    ? `\n\n=== PREVIOUS ATTEMPT FEEDBACK ===\n${feedback.map(f => `- ${f}`).join('\n')}`
    : '';
  return `Write an async JavaScript body that accomplishes this goal:\n"${goal}"\n\nRules:
- Output ONLY raw JavaScript statements (the enclosing "async () => { }" wrapper is provided). No markdown fences, no explanation.
- You MUST use only the APIs documented below. Do not import anything, do not access fs/net/process.
- Prefer calling high-level actions via await actions.execute({...}) instead of low-level block placement when possible.
- Use await between steps. Long loops must make steady progress and finish.

${apiDocs}${feedbackText}`;
}

/**
 * Execute generated code inside a constrained vm context.
 * @returns {Promise<{success: boolean, logs: string[], error: ?string}>}
 */
async function executeGeneratedCode(bot, rawCode, timeoutMs = 120000) {
  const logs = [];
  const code = transformCode(stripFences(rawCode));
  const startedAt = Date.now();

  bot._newActionStop = false;
  const stopPoller = setInterval(() => {
    if (bot.interrupt_code) bot._newActionStop = true;
    if (Date.now() - startedAt > timeoutMs) {
      bot._newActionStop = true;
    }
  }, 250);

  const sandbox = {
    bot,
    actions: {
      execute: async (actionObject) => {
        if (!bot.executeAction) throw new Error('executor not ready');
        return bot.executeAction(actionObject);
      },
    },
    skills: bot.library?.skills || {},
    world: bot.library?.world || {},
    Vec3: require('vec3').Vec3,
    log: (...args) => {
      const text = args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
      logs.push(text.slice(0, 300));
      console.log(`[newAction] ${text}`);
    },
    sleep: (ms) => new Promise(resolve => setTimeout(resolve, ms)),
    Math,
    Date,
    JSON,
    console: { log: (...a) => sandbox.log(...a) },
  };
  sandbox.globalThis = sandbox;

  try {
    const script = new vm.Script(`(async () => {\n${code}\n})()`);
    const context = vm.createContext(sandbox);
    const promise = script.runInContext(context, { timeout: 8000 });

    let timedOut = false;
    const watchdog = setTimeout(() => { timedOut = true; bot._newActionStop = true; }, timeoutMs);

    try {
      await promise;
    } finally {
      clearTimeout(watchdog);
    }

    if (bot._newActionStop || bot.interrupt_code) {
      return { success: false, logs, error: 'interrupted by user/timeout' };
    }
    if (timedOut) {
      return { success: false, logs, error: `execution exceeded ${Math.round(timeoutMs / 1000)}s timeout` };
    }
    return { success: true, logs, error: null };
  } catch (err) {
    const msg = bot._newActionStop ? 'interrupted by user/timeout' : err.message;
    return { success: false, logs, error: msg };
  } finally {
    clearInterval(stopPoller);
    bot._newActionStop = false;
  }
}

/**
 * Full loop: prompt the LLM for code, lint, execute, feed errors back.
 * @param {Function} callLLM - async ({messages, maxTokens, temperature}) => raw string
 */
async function runCodedTask(bot, goal, callLLM, options = {}) {
  const apiDocs = buildApiDocs(bot);
  const feedback = [];
  const timeoutMs = (parseFloat(process.env.CODE_TIMEOUT_MINS, 10) || 2) * 60 * 1000;
  const maxAttempts = options.maxAttempts || MAX_ATTEMPTS;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    console.log(`[newAction] Attempt ${attempt}/${maxAttempts} for goal: ${goal}`);

    let rawCode = '';
    try {
      rawCode = await callLLM({
        messages: [
          { role: 'system', content: 'You are an expert Minecraft bot programmer. Respond with raw executable JavaScript only.' },
          { role: 'user', content: buildCodingPrompt(goal, apiDocs, feedback) },
        ],
        maxTokens: 900,
        temperature: 0.2,
      });
    } catch (err) {
      return { success: false, attempts: attempt, error: `LLM error: ${err.message}`, logs: [] };
    }

    const clean = stripFences(rawCode);
    const lintErrors = lintCode(clean, {
      skills: bot.library?.skills || {},
      world: bot.library?.world || {},
      actions: { execute: () => {} },
    });

    if (lintErrors.length > 0) {
      console.warn('[newAction] Lint errors:', lintErrors.join('; '));
      feedback.push(`Attempt ${attempt} was rejected before running. Problems: ${lintErrors.join('; ')}. Fix them and output corrected code.`);
      continue;
    }

    const result = await executeGeneratedCode(bot, clean, timeoutMs);
    if (result.success) {
      return { success: true, attempts: attempt, logs: result.logs, error: null };
    }

    feedback.push(
      `Attempt ${attempt} failed at runtime with error: ${result.error}. Logs so far: ${result.logs.slice(-5).join(' | ') || '(none)'}. Write fixed code.`
    );
  }

  return { success: false, attempts: maxAttempts, error: 'all attempts failed', logs: [] };
}

module.exports = {
  stripFences,
  transformCode,
  lintCode,
  executeGeneratedCode,
  runCodedTask,
  buildCodingPrompt,
};
