// ─── Action Docs Registry ─────────────────────────────────────────────────────
// Single source of truth for the LLM-facing action catalog (Mindcraft-style):
//  - Declarative specs with types, summaries and examples
//  - Catalog text generated from specs (can never drift from code)
//  - Embedding-based retrieval so prompts only carry relevant docs per turn
//  - Grammar validation: typo repair + item/block id checks + count clamping

const { getLocalEmbedding } = require('../brain/memory');

// ─── Specs ────────────────────────────────────────────────────────────────────
// params: ordered [name, type] pairs. type ∈ str|num|bool|enum:<a|b>|list
const ACTION_SPECS = {
  // BASIC
  chat:        { group: 'BASIC', summary: 'say something in game', params: [['message', 'str']] },
  goto:        { group: 'BASIC', summary: 'walk to coordinates', params: [['x', 'num'], ['y', 'num'], ['z', 'num']] },
  follow:      { group: 'BASIC', summary: 'follow a player until stopped', params: [['player', 'str']] },
  stop:        { group: 'BASIC', summary: 'stop current activity', params: [] },
  attack:      { group: 'BASIC', summary: 'attack an entity by name', params: [['target', 'str']] },
  craft:       { group: 'BASIC', summary: 'craft any item; dependencies (logs/planks/table) auto-resolve', params: [['item', 'item'], ['count', 'num']], defaults: { count: 1 } },
  equip:       { group: 'BASIC', summary: 'equip an item from inventory', params: [['item', 'item']] },
  eat:         { group: 'BASIC', summary: 'eat a food item from inventory', params: [['food_item', 'item']] },
  collect:     { group: 'BASIC', summary: 'collect nearby dropped items', params: [] },
  find_block:  { group: 'BASIC', summary: 'search nearby for a block type and report location', params: [['block', 'block']] },
  sequence:    { group: 'META', summary: 'chain multiple actions in order', params: [['steps', 'list']] },

  // BUILDING
  place:       { group: 'BUILDING', summary: 'place a single block at coordinates', params: [['block', 'block'], ['x', 'num'], ['y', 'num'], ['z', 'num']] },
  build:       { group: 'BUILDING', summary: 'build a parametric box of blocks', params: [['block', 'block'], ['x', 'num'], ['y', 'num'], ['z', 'num'], ['width', 'num'], ['height', 'num'], ['depth', 'num'], ['type', 'enum:walls|floor|solid|shell']], defaults: { type: 'walls' } },
  fill:        { group: 'BUILDING', summary: 'fill a cuboid region with a block', params: [['block', 'block'], ['x1', 'num'], ['y1', 'num'], ['z1', 'num'], ['x2', 'num'], ['y2', 'num'], ['z2', 'num']] },
  house_plan:  { group: 'BUILDING', summary: 'report blueprint name and required materials without building', params: [['blueprint', 'enum:home|farm|animal_pen|cooking_shack|storage_hut|watch_tower|ironfarm']] },
  build_house: { group: 'BUILDING', summary: 'build a full JSON blueprint structure (auto-gathers materials)', params: [['blueprint', 'enum:home|farm|animal_pen|cooking_shack|storage_hut|watch_tower|ironfarm'], ['x', 'num'], ['y', 'num'], ['z', 'num'], ['facing', 'enum:north|south|east|west']] },

  // MINING & WOOD
  mine:          { group: 'MINING', summary: 'mine blocks of a type (auto tool swap & high-reach scaffolding for high blocks)', params: [['block', 'block'], ['count', 'num']], defaults: { count: 1 } },
  scaffold_mine: { group: 'MINING', summary: 'mine high/elevated blocks by finding high ground or placing temporary scaffold blocks underfoot & cleaning up afterwards', params: [['block', 'block'], ['count', 'num']], defaults: { count: 1 } },
  strip_mine:    { group: 'MINING', summary: 'dig a tunnel in a direction at a y-level', params: [['direction', 'enum:north|south|east|west'], ['length', 'num'], ['y', 'num']] },
  chop_tree:   { group: 'MINING', summary: 'chop the nearest tree', params: [] },
  gather_wood: { group: 'MINING', summary: 'collect logs from trees (with replanting)', params: [['count', 'num'], ['replant', 'bool']], defaults: { count: 1, replant: true } },

  // INVENTORY & CHESTS
  deposit:         { group: 'INVENTORY', summary: 'deposit items into a nearby chest', params: [['item', 'item'], ['count', 'num']] },
  deposit_all:     { group: 'INVENTORY', summary: 'deposit everything into a chest, keeping essentials', params: [['keep', 'list']] },
  inventory_cleanup:{ group: 'INVENTORY', summary: 'clean inventory by depositing or tossing surplus items', params: [] },
  drop_items:      { group: 'INVENTORY', summary: 'drop specific items or unneeded surplus items from inventory', params: [['item', 'str'], ['count', 'num'], ['unneeded_only', 'bool']], defaults: { count: 64, unneeded_only: false } },
  withdraw:        { group: 'INVENTORY', summary: 'take items from a nearby chest', params: [['item', 'item'], ['count', 'num']] },
  inventory_list:  { group: 'INVENTORY', summary: 'report current inventory contents', params: [] },
  sort_inventory:  { group: 'INVENTORY', summary: 'organize inventory slots', params: [] },

  // FARMING
  create_farm: { group: 'FARMING', summary: 'create a hydrated farm (9x9 default, one water source per 9x9)', params: [['x', 'num'], ['y', 'num'], ['z', 'num'], ['width', 'num'], ['length', 'num'], ['crop', 'enum:wheat_seeds|carrot|potato|beetroot_seeds']] },
  plant:       { group: 'FARMING', summary: 'plant seeds on existing farmland', params: [['crop', 'item']] },
  harvest:     { group: 'FARMING', summary: 'harvest mature crops (optionally replant)', params: [['crop', 'str'], ['replant', 'bool']], defaults: { crop: 'all', replant: true } },
  farm_cycle:  { group: 'FARMING', summary: 'full cycle: harvest + replant + craft bread if possible', params: [] },
  bonemeal:    { group: 'FARMING', summary: 'accelerate growing crops with bone meal', params: [['crop', 'str']] },
  farm_status: { group: 'FARMING', summary: 'report mature/growing crops and hydration', params: [] },

  // HUNTING & FOOD
  hunt:        { group: 'FOOD', summary: 'kill passive animals for meat (optionally cook it)', params: [['mob', 'enum:cow|pig|sheep|chicken|rabbit|mooshroom'], ['count', 'num'], ['cook', 'bool']], defaults: { count: 1, cook: true } },
  hunt_status: { group: 'FOOD', summary: 'report nearby huntable animals and meat inventory', params: [] },
  breed:       { group: 'FOOD', summary: 'feed two animals to breed babies (sustainable food)', params: [['mob', 'enum:cow|pig|sheep|chicken|rabbit'], ['count', 'num']] },
  fish:        { group: 'FOOD', summary: 'fish near water (needs rod or sticks+string)', params: [['count', 'num']], defaults: { count: 1 } },
  fish_status: { group: 'FOOD', summary: 'report fishing capability and catch history', params: [] },
  auto_eat:    { group: 'FOOD', summary: 'eat the best available food now', params: [] },
  craft_food:  { group: 'FOOD', summary: 'craft food items (bread etc.)', params: [['item', 'item'], ['count', 'num']] },

  // KNOWLEDGE
  block_info:    { group: 'KNOWLEDGE', summary: 'full data record for a block (hardness, tool tier, drops)', params: [['block', 'block']] },
  tool_for:      { group: 'KNOWLEDGE', summary: 'required tool/tier + best owned tool + seconds per block', params: [['block', 'block']] },
  blocks_nearby: { group: 'KNOWLEDGE', summary: 'scan world for a category of blocks', params: [['category', 'enum:ore|wood|crop|utility|stone|ground|light|glass|nether|plant'], ['radius', 'num']], defaults: { radius: 32 } },
};

const GROUP_ORDER = ['BASIC', 'META', 'BUILDING', 'MINING', 'INVENTORY', 'FARMING', 'FOOD', 'KNOWLEDGE'];

// Always injected regardless of retrieval results.
const CORE_ACTIONS = new Set([
  'chat', 'goto', 'stop', 'craft', 'sequence',
  'mine', 'chop_tree', 'gather_wood',
  'build_house', 'hunt', 'auto_eat', 'inventory_list', 'drop_items',
]);

// Fields that reference game ids and should be validated/typo-repaired.
const NAME_FIELDS = new Set(['item', 'food_item', 'block', 'crop']);
const COUNT_FIELDS = new Set(['count', 'radius']);

// Generic terms handlers accept but that are not real registry ids.
const GENERIC_NAMES = new Set(['all', 'any', 'none', 'planks', 'log', 'logs', 'wood', 'food', 'seeds']);

// ─── Catalog rendering ────────────────────────────────────────────────────────

function renderExample(name) {
  const spec = ACTION_SPECS[name];
  if (!spec) return null;
  const fields = [];
  for (const [param, type] of spec.params) {
    let value;
    if (type.startsWith('enum:')) value = type.slice(5).split('|')[0];
    else if (type === 'num') value = (spec.defaults && spec.defaults[param] !== undefined) ? spec.defaults[param] : 0;
    else if (type === 'bool') value = (spec.defaults && spec.defaults[param] !== undefined) ? spec.defaults[param] : true;
    else if (type === 'list') value = (name === 'deposit_all') ? '["item1","item2"]' : ['<step1>', '<step2>'];
    else if (param === 'message') value = '<text>';
    else if (type === 'item') value = '<item_name>';
    else if (type === 'block') value = '<block_name>';
    else value = `<${param}>`;
    const key = param === 'message' ? 'message' : param;
    fields.push(typeof value === 'string' ? `"${key}": "${value}"` : `"${key}": ${JSON.stringify(value)}`);
  }
  return `{"action": "${name}"${fields.length ? ', ' + fields.join(', ') : ''}}`;
}

function renderDoc(name) {
  const spec = ACTION_SPECS[name];
  if (!spec) return null;
  return `- ${renderExample(name)} — ${spec.summary}`;
}

function getDocsForActions(names) {
  return names.map(renderDoc).filter(Boolean).join('\n');
}

function getCoreActionDocs() {
  return getDocsForActions([...CORE_ACTIONS]);
}

function getFullCatalog() {
  const sections = [];
  for (const group of GROUP_ORDER) {
    const names = Object.keys(ACTION_SPECS).filter(n => ACTION_SPECS[n].group === group);
    if (!names.length) continue;
    sections.push(`=== ${group} ===\n${getDocsForActions(names)}`);
  }
  return sections.join('\n\n');
}

function getActionNames() {
  return new Set(Object.keys(ACTION_SPECS));
}

// ─── Retrieval ────────────────────────────────────────────────────────────────

let docEmbeddings = null;

function docText(name) {
  const spec = ACTION_SPECS[name];
  return `${name} ${spec.summary} ${spec.group} ${spec.params.map(p => p[0]).join(' ')}`;
}

function ensureDocEmbeddings() {
  if (docEmbeddings) return docEmbeddings;
  docEmbeddings = {};
  for (const name of Object.keys(ACTION_SPECS)) {
    docEmbeddings[name] = getLocalEmbedding(docText(name), 384);
  }
  return docEmbeddings;
}

function cosine(a, b) {
  let dot = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return dot;
}

function wordOverlap(queryWords, text) {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const w of queryWords) {
    if (w.length > 2 && lower.includes(w)) hits += 1;
  }
  return queryWords.length ? hits / Math.sqrt(queryWords.length) : 0;
}

/**
 * Select the most relevant action docs for a user query.
 * @returns {string[]} action names: core set ∪ top-N retrieved extras
 */
function selectRelevantActions(query, max = 10) {
  ensureDocEmbeddings();
  const clean = String(query || '').toLowerCase().replace(/[^a-z0-9\s_-]/g, ' ').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const qVec = getLocalEmbedding(clean, 384);

  const scored = Object.keys(ACTION_SPECS)
    .filter(n => !CORE_ACTIONS.has(n))
    .map(n => ({
      name: n,
      score: 0.6 * cosine(qVec, docEmbeddings[n]) + 0.4 * wordOverlap(words, docText(n)),
    }))
    .sort((a, b) => b.score - a.score);

  const selected = [...CORE_ACTIONS];
  for (const entry of scored) {
    if (selected.length >= CORE_ACTIONS.size + max) break;
    selected.push(entry.name);
  }
  return selected;
}

/**
 * Full per-turn doc block: always-shown core + retrieved extras.
 */
function buildRelevantActionDocs(query, max = 10) {
  return getDocsForActions(selectRelevantActions(query, max));
}

// ─── Validation / grammar repair ──────────────────────────────────────────────

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = curr;
  }
  return prev[n];
}

function normalizeName(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^a\s+|^an\s+|^some\s+/, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

/**
 * Try to correct an item/block name against the bot registry.
 * Returns { value, corrected } — corrected=false means name verified as-is.
 * Returns null when no registry is available or nothing matches.
 */
function resolveGameName(rawName, registry, kind = 'both') {
  if (!rawName) return null;
  const candidates = [normalizeName(rawName)];
  // naive singular/plural repair ("oak_plank" -> "oak_planks")
  if (!candidates[0].endsWith('s')) candidates.push(`${candidates[0]}s`);
  else candidates.push(candidates[0].slice(0, -1));

  const tables = [];
  if (registry) {
    if (kind !== 'block' && registry.itemsByName) tables.push(registry.itemsByName);
    if (kind !== 'item' && registry.blocksByName) tables.push(registry.blocksByName);
  }
  if (!tables.length) return null;

  for (const candidate of candidates) {
    for (const table of tables) {
      if (table[candidate]) return { value: candidate, corrected: candidate !== normalizeName(rawName) };
    }
  }

  // Fuzzy pass over all known names (bounded cost: only when direct lookup failed)
  const allNames = new Set();
  for (const table of tables) allNames.add(Object.keys(table));
  let best = null;
  let bestDist = Infinity;
  const base = candidates[0];
  for (const nameSet of allNames) {
    for (const known of nameSet) {
      const d = levenshtein(base, known);
      if (d < bestDist) {
        bestDist = d;
        best = known;
      }
    }
  }
  if (best && bestDist <= Math.max(2, Math.floor(base.length / 3))) {
    return { value: best, corrected: true };
  }
  return null;
}

function suggestActionName(actionName) {
  const names = Object.keys(ACTION_SPECS);
  let best = null;
  let bestDist = Infinity;
  for (const known of names) {
    const d = levenshtein(String(actionName), known);
    if (d < bestDist) {
      bestDist = d;
      best = known;
    }
  }
  return bestDist <= 3 ? best : null;
}

function clampCount(value, max = 64) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(n, max));
}

/**
 * Validate and repair a parsed plan (root action + nested sequence steps).
 * @param {object} plan - parsed LLM response
 * @param {object} bot - mineflayer bot (for registry lookups); optional
 * @returns {{ ok: boolean, issues: string[], plan: object }}
 */
function validatePlan(plan, bot = null) {
  const issues = [];
  if (!plan || typeof plan !== 'object') {
    return { ok: false, issues: ['response is not a JSON object'], plan };
  }

  const validNames = getActionNames();
  const steps = plan.action === 'sequence' && Array.isArray(plan.steps) ? plan.steps : [plan];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const actionName = step.action;

    if (!validNames.has(actionName)) {
      const suggestion = suggestActionName(actionName);
      if (suggestion) {
        issues.push(`unknown action "${actionName}" — did you mean "${suggestion}"?`);
        step.action = suggestion;
      } else {
        issues.push(`unknown action "${actionName}"`);
        continue;
      }
    }

    const spec = ACTION_SPECS[step.action];
    if (!spec) continue;

    // Repair game-id fields against registry
    for (const field of NAME_FIELDS) {
      if (step[field] === undefined || step[field] === null) continue;
      if (typeof step[field] !== 'string') {
        step[field] = String(step[field]);
      }
      const rawLower = step[field].trim().toLowerCase();
      if (GENERIC_NAMES.has(rawLower)) continue;
      const kind = field === 'block' || field === 'crop' ? 'block' : 'item';
      const resolved = resolveGameName(step[field], bot?.registry, kind === 'item' ? 'item' : 'both');
      if (resolved && resolved.corrected) {
        issues.push(`renamed ${field} "${step[field]}" -> "${resolved.value}"`);
        step[field] = resolved.value;
      } else if (!resolved && bot?.registry) {
        // No exact/fuzzy match found: flag it so the model can pick another target
        issues.push(`unrecognized ${field} name "${step[field]}"`);
      }
    }

    // Clamp numeric counts
    for (const field of COUNT_FIELDS) {
      if (step[field] === undefined) continue;
      const clamped = clampCount(step[field], field === 'count' ? 64 : 128);
      if (clamped === null) {
        issues.push(`non-numeric ${field}, applying default`);
        step[field] = (spec.defaults && spec.defaults[field] !== undefined) ? spec.defaults[field] : 1;
      } else if (clamped !== step[field]) {
        issues.push(`clamped ${field} to ${clamped}`);
        step[field] = clamped;
      }
    }

    // Coordinate sanity: force finite numbers where present
    for (const coord of ['x', 'y', 'z', 'x1', 'y1', 'z1', 'x2', 'y2', 'z2']) {
      if (step[coord] === undefined) continue;
      const n = Number(step[coord]);
      if (!Number.isFinite(n)) {
        issues.push(`invalid coordinate ${coord}; remove this action parameter`);
        delete step[coord];
      } else {
        step[coord] = n;
      }
    }

    // Enum coercion for common string enums
    if ((step.action === 'build' || step.type) && step.type && !['walls', 'floor', 'solid', 'shell'].includes(step.type)) {
      issues.push(`invalid build type "${step.type}", using "walls"`);
      step.type = 'walls';
    }
  }

  if (Array.isArray(plan.steps)) {
    plan.steps = plan.steps.filter(s => s && typeof s === 'object' && validNames.has(s.action));
  }

  return { ok: issues.length === 0, issues, plan };
}

module.exports = {
  ACTION_SPECS,
  CORE_ACTIONS,
  getActionNames,
  getCoreActionDocs,
  getFullCatalog,
  getDocsForActions,
  selectRelevantActions,
  buildRelevantActionDocs,
  validatePlan,
  resolveGameName,
  suggestActionName,
  normalizeName,
  levenshtein,
};
