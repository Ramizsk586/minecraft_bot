const fs = require('fs');
const path = require('path');
const { LocalIndex } = require('vectra');

// Multi-agent support: named agents get their own namespaced data directory.
const DB_DIR = path.join(__dirname, '../../memory_db', process.env.AGENT_NAME || '');
const MAP_PATH = path.join(DB_DIR, 'memory_map.json');
const INDEX_DIR = path.join(DB_DIR, 'index');
const SHORT_ID_PREFIX = 'MEM-';

let index = null;
let shortIdMap = {};
let shortIdCounter = 0;
let currentBot = null;
let knownDimension = null;

function hashString(str, weight, vector, targetDim) {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % targetDim;
  vector[idx] += weight;
}

/**
 * Enhanced Hybrid Local Vector Embedding Generator
 * Features:
 *  - Word unigrams & bigrams for semantic context
 *  - Character 3-grams & 4-grams for fuzzy matching ("house" <-> "home")
 *  - Numeric/coordinate extraction for spatial memory queries
 *  - L2 Normalization
 */
function getLocalEmbedding(text, dimensions = 384) {
  const targetDim = knownDimension || dimensions;
  const vector = new Array(targetDim).fill(0);
  const clean = text.toLowerCase().replace(/[^a-z0-9\s_-]/g, ' ').trim();
  const words = clean.split(/\s+/).filter(Boolean);

  if (words.length === 0) return vector;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    hashString(`w_${word}`, 2.0, vector, targetDim);
    if (i < words.length - 1) {
      hashString(`bi_${word}_${words[i + 1]}`, 1.5, vector, targetDim);
    }
  }

  for (const word of words) {
    if (word.length >= 3) {
      for (let i = 0; i <= word.length - 3; i++) {
        hashString(`tri_${word.slice(i, i + 3)}`, 0.6, vector, targetDim);
      }
    }
    if (word.length >= 4) {
      for (let i = 0; i <= word.length - 4; i++) {
        hashString(`quad_${word.slice(i, i + 4)}`, 0.4, vector, targetDim);
      }
    }
  }

  const numberMatches = text.match(/-?\d+(\.\d+)?/g);
  if (numberMatches) {
    for (const numStr of numberMatches) {
      hashString(`num_${Math.round(parseFloat(numStr))}`, 3.0, vector, targetDim);
    }
  }

  let sumSq = 0;
  for (let i = 0; i < targetDim; i++) sumSq += vector[i] * vector[i];
  const norm = Math.sqrt(sumSq) || 1;
  for (let i = 0; i < targetDim; i++) vector[i] /= norm;

  return vector;
}

async function getEmbedding(text) {
  if (currentBot && currentBot._llmConfig) {
    const config = currentBot._llmConfig;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (config.llmApiKey) {
        headers['Authorization'] = `Bearer ${config.llmApiKey}`;
      }
      
      let embedModel = config.embeddingModel
        || (config.provider === 'ollama' ? 'nomic-embed-text' : 'text-embedding-3-small');
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const apiBase = (config.llmApiBase || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
      const response = await fetch(`${apiBase}/embeddings`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          model: embedModel,
          input: text,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      
      if (response.ok) {
        const resData = await response.json();
        const vector = resData?.data?.[0]?.embedding;
        if (Array.isArray(vector)) {
          if (!knownDimension) knownDimension = vector.length;
          return vector;
        }
      }
    } catch (err) {
      console.log(`[Memory] API embedding failed, using local hybrid embedding fallback: ${err.message}`);
    }
  }
  return getLocalEmbedding(text, knownDimension || 384);
}

function saveMap() {
  try {
    fs.writeFileSync(MAP_PATH, JSON.stringify({
      shortIdCounter,
      shortIdMap,
      knownDimension
    }, null, 2));
  } catch (err) {
    console.error('[Memory] Failed to save memory map:', err);
  }
}

async function init(bot) {
  currentBot = bot;
  
  if (!bot._llmConfig && global.llmConfig) {
    bot._llmConfig = global.llmConfig;
  }

  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }

  if (fs.existsSync(MAP_PATH)) {
    try {
      const data = JSON.parse(fs.readFileSync(MAP_PATH, 'utf8'));
      shortIdCounter = data.shortIdCounter || 0;
      shortIdMap = data.shortIdMap || {};
      knownDimension = data.knownDimension || null;
    } catch (err) {
      console.error('[Memory] Failed to read memory map, resetting:', err);
    }
  }

  index = new LocalIndex(INDEX_DIR);
  if (!fs.existsSync(INDEX_DIR)) {
    await index.createIndex();
  }
  
  console.log('[Memory] Vectra enhanced memory bank initialized successfully.');
}

/**
 * Inserts a new memory into the database with category metadata and automatic deduplication.
 * @param {string} text - Memory text
 * @param {object|string} options - Category string or options object { category, coords, importance, skipDeduplication }
 */
async function insertMemory(text, options = {}) {
  if (!index) return false;

  const opts = typeof options === 'string' ? { category: options } : options;
  const category = opts.category || 'general';
  const coords = opts.coords || null;
  const importance = opts.importance || 1;
  const skipDeduplication = opts.skipDeduplication || false;

  const trimmedText = String(text || '').trim();
  if (!trimmedText) return false;

  // Deduplication check
  if (!skipDeduplication) {
    const existing = await searchRelevant(trimmedText, 3, { minScore: 0.85, category });
    if (existing.length > 0) {
      const match = existing[0];
      console.log(`[Memory] Duplicate memory detected (${match.shortId}). Updating existing.`);
      await updateMemoryByShortId(match.shortId, trimmedText, { category, coords, importance });
      return true;
    }
  }

  shortIdCounter++;
  const shortId = `${SHORT_ID_PREFIX}${shortIdCounter}`;
  const vector = await getEmbedding(trimmedText);
  
  const insertResult = await index.insertItem({
    vector,
    metadata: {
      text: trimmedText,
      category,
      coords,
      importance,
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
  });

  shortIdMap[insertResult.id] = shortId;
  saveMap();

  console.log(`[Memory] Saved memory [${category}]: ${shortId} -> "${trimmedText}"`);
  return true;
}

/**
 * Searches for relevant memories matching query text, filtered by relevance threshold and optional category.
 * @param {string} text - Query text
 * @param {number} limit - Maximum memories to return
 * @param {object} options - Search options { minScore, category }
 */
async function searchRelevant(text, limit = 5, options = {}) {
  if (!index) return [];
  const minScore = options.minScore ?? (knownDimension && knownDimension > 500 ? 0.25 : 0.15);
  const categoryFilter = options.category || null;

  try {
    const vector = await getEmbedding(text);
    const topK = Math.max(limit * 3, 15);
    const results = await index.queryItems(vector, text, topK);

    const mapped = [];
    let changed = false;

    for (const res of results) {
      if (res.score < minScore) continue;

      const fullId = res.item.id;
      const meta = res.item.metadata || {};

      if (categoryFilter && meta.category && meta.category !== categoryFilter) {
        continue;
      }

      let shortId = shortIdMap[fullId];

      if (!shortId) {
        shortIdCounter++;
        shortId = `${SHORT_ID_PREFIX}${shortIdCounter}`;
        shortIdMap[fullId] = shortId;
        changed = true;
      }

      mapped.push({
        text: meta.text || '',
        score: Number(res.score.toFixed(3)),
        shortId,
        category: meta.category || 'general',
        coords: meta.coords || null,
        importance: meta.importance || 1,
        createdAt: meta.createdAt || null
      });

      if (mapped.length >= limit) break;
    }

    if (changed) saveMap();
    return mapped;
  } catch (err) {
    console.error('[Memory] Failed to query memories:', err);
    return [];
  }
}

async function deleteMemoryByShortId(shortId) {
  if (!index) return false;
  try {
    let fullIdToDelete = null;
    for (const [fullId, sId] of Object.entries(shortIdMap)) {
      if (sId === shortId) {
        fullIdToDelete = fullId;
        break;
      }
    }

    if (fullIdToDelete) {
      await index.deleteItem(fullIdToDelete);
      delete shortIdMap[fullIdToDelete];
      saveMap();
      console.log(`[Memory] Deleted memory: ${shortId}`);
      return true;
    }
    return false;
  } catch (err) {
    console.error(`[Memory] Failed to delete memory ${shortId}:`, err);
    return false;
  }
}

async function updateMemoryByShortId(shortId, newText, options = {}) {
  if (!index) return false;
  try {
    let fullIdToDelete = null;
    for (const [fullId, sId] of Object.entries(shortIdMap)) {
      if (sId === shortId) {
        fullIdToDelete = fullId;
        break;
      }
    }

    if (fullIdToDelete) {
      await index.deleteItem(fullIdToDelete);
      delete shortIdMap[fullIdToDelete];

      const vector = await getEmbedding(newText);
      const insertResult = await index.insertItem({
        vector,
        metadata: {
          text: newText,
          category: options.category || 'general',
          coords: options.coords || null,
          importance: options.importance || 1,
          createdAt: Date.now(),
          updatedAt: Date.now()
        }
      });

      shortIdMap[insertResult.id] = shortId;
      saveMap();
      console.log(`[Memory] Updated memory ${shortId} -> "${newText}"`);
      return true;
    }
    return false;
  } catch (err) {
    console.error(`[Memory] Failed to update memory ${shortId}:`, err);
    return false;
  }
}

/**
 * Dedicated helper to save a location waypoint memory.
 */
async function rememberLocation(name, pos, description = '') {
  if (!pos) return false;
  const x = Math.round(pos.x);
  const y = Math.round(pos.y);
  const z = Math.round(pos.z);
  const text = `Location "${name}": x=${x}, y=${y}, z=${z}.${description ? ' ' + description : ''}`;
  
  return insertMemory(text, {
    category: 'location',
    coords: { x, y, z },
    importance: 3,
  });
}

/**
 * Dedicated helper to query locations.
 */
async function findLocation(nameQuery) {
  const results = await searchRelevant(nameQuery, 5, { category: 'location', minScore: 0.1 });
  return results.map(res => {
    const coordsMatch = res.text.match(/x=(-?\d+),\s*y=(-?\d+),\s*z=(-?\d+)/i);
    let coords = res.coords;
    if (!coords && coordsMatch) {
      coords = {
        x: parseInt(coordsMatch[1], 10),
        y: parseInt(coordsMatch[2], 10),
        z: parseInt(coordsMatch[3], 10),
      };
    }
    return {
      ...res,
      parsedCoords: coords,
    };
  });
}

/**
 * Dedicated helper to save facts/rules.
 */
async function rememberFact(fact, category = 'user_fact', importance = 2) {
  return insertMemory(fact, { category, importance });
}

/**
 * Search memories by category filter.
 */
async function searchByCategory(category, query = '', limit = 5) {
  return searchRelevant(query || category, limit, { category, minScore: 0.05 });
}

module.exports = {
  init,
  insertMemory,
  searchRelevant,
  deleteMemoryByShortId,
  updateMemoryByShortId,
  rememberLocation,
  findLocation,
  rememberFact,
  searchByCategory,
  getEmbedding,
  getLocalEmbedding,
};
