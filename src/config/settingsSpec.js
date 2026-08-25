// ─── Settings Spec ────────────────────────────────────────────────────────────
// Loads public/settings_spec.json and provides validation/coercion so the
// dashboard can never write unknown or malformed keys into .env.

const fs = require('fs');
const path = require('path');

const SPEC_PATH = path.join(__dirname, '../../public/settings_spec.json');

let cachedSpec = null;

function getSpec() {
  if (cachedSpec) return cachedSpec;
  try {
    cachedSpec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
  } catch (err) {
    console.error('[SettingsSpec] Failed to load spec:', err.message);
    cachedSpec = { version: 0, settings: [] };
  }
  return cachedSpec;
}

function getSettingDefs() {
  return getSpec().settings || [];
}

/**
 * Validate and coerce an untrusted settings payload against the spec.
 * @returns {{ updates: Object<string,string>, errors: string[], ignored: string[] }}
 */
function validateSettingsPayload(payload = {}) {
  const defs = getSettingDefs();
  const byKey = new Map(defs.map(d => [d.key, d]));
  const updates = {};
  const errors = [];
  const ignored = [];

  for (const [rawKey, rawValue] of Object.entries(payload)) {
    // Accept both spec keys ("MC_HOST") and legacy UI names ("host")
    const aliasMap = {
      host: 'MC_HOST', port: 'MC_PORT', username: 'MC_USERNAME', version: 'MC_VERSION',
      owner: 'OWNER_USERNAME', model: 'LLM_MODEL', apiKey: 'MODEL_KEY',
      apiBase: 'LLM_API_BASE', persona: 'PERSONA',
      provider: 'PROVIDER', auth: 'MC_AUTH', authType: 'MC_AUTH',
      skinUrl: 'SKIN_URL', skinModel: 'SKIN_MODEL',
      aiAutonomy: 'AI_AUTONOMY', autonomy: 'AI_AUTONOMY',
    };
    const key = byKey.has(rawKey) ? rawKey : aliasMap[rawKey];
    if (!key) {
      ignored.push(rawKey);
      continue;
    }
    const def = byKey.get(key);

    let value = rawValue;
    switch (def.type) {
      case 'number': {
        if (value === '' || value === null || value === undefined) {
          if (def.default !== undefined && def.default !== '') value = String(def.default);
          else { ignored.push(rawKey); continue; }
        }
        const n = Number(value);
        if (!Number.isFinite(n)) { errors.push(`${key}: not a number`); continue; }
        if (def.min !== undefined && n < def.min) { errors.push(`${key}: below minimum ${def.min}`); continue; }
        if (def.max !== undefined && n > def.max) { errors.push(`${key}: above maximum ${def.max}`); continue; }
        value = String(n);
        break;
      }
      case 'boolean': {
        value = (value === true || String(value).toLowerCase() === 'true') ? 'true' : 'false';
        break;
      }
      case 'enum': {
        const strValue = String(value).trim();
        if (!(def.options || []).includes(strValue)) {
          errors.push(`${key}: "${strValue}" is not one of ${JSON.stringify(def.options)}`);
          continue;
        }
        value = strValue;
        break;
      }
      case 'secret': {
        // Masked values echoed back from the UI are dropped upstream; here we
        // just pass strings through.
        value = String(value ?? '');
        break;
      }
      default: {
        value = String(value ?? '').trim();
        if (def.pattern) {
          try {
            if (value && !new RegExp(def.pattern).test(value)) {
              errors.push(`${key}: does not match required format`);
              continue;
            }
          } catch {}
        }
        break;
      }
    }

    updates[key] = value;
  }

  return { updates, errors, ignored };
}

module.exports = { getSpec, getSettingDefs, validateSettingsPayload };
