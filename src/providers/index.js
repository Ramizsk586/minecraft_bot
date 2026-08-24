const fs = require('fs');

const PROVIDER_CONFIGS = {
  openrouter: {
    name: 'OpenRouter',
    defaultBase: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    requiresKey: true
  },
  openai: {
    name: 'OpenAI',
    defaultBase: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true
  },
  omnirouter: {
    name: 'Omnirouter (Local)',
    defaultBase: 'http://localhost:20128/v1',
    defaultModel: 'default',
    requiresKey: true
  },
  ollama: {
    name: 'Ollama (Local)',
    defaultBase: 'http://localhost:11434/v1',
    defaultModel: 'llama3',
    requiresKey: false
  },
  lmstudio: {
    name: 'LM Studio (Local)',
    defaultBase: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    requiresKey: false
  },
  groq: {
    name: 'Groq Cloud',
    defaultBase: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    requiresKey: true
  },
  anthropic: {
    name: 'Anthropic Claude',
    defaultBase: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-20241022',
    requiresKey: true
  },
  deepseek: {
    name: 'DeepSeek',
    defaultBase: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresKey: true
  },
  together: {
    name: 'Together AI',
    defaultBase: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    requiresKey: true
  },
  localai: {
    name: 'LocalAI (Local)',
    defaultBase: 'http://localhost:8080/v1',
    defaultModel: 'gpt-3.5-turbo',
    requiresKey: false
  },
  vllm: {
    name: 'vLLM (Local)',
    defaultBase: 'http://localhost:8000/v1',
    defaultModel: 'default',
    requiresKey: false
  },
  mistral: {
    name: 'Mistral AI',
    defaultBase: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    requiresKey: true
  },
  gemini: {
    name: 'Google Gemini',
    defaultBase: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    defaultModel: 'gemini-2.0-flash',
    requiresKey: true
  },
  xai: {
    name: 'xAI / Grok',
    defaultBase: 'https://api.x.ai/v1',
    defaultModel: 'grok-beta',
    requiresKey: true
  },
  perplexity: {
    name: 'Perplexity AI',
    defaultBase: 'https://api.perplexity.ai',
    defaultModel: 'sonar',
    requiresKey: true
  },
  custom: {
    name: 'Custom Endpoint',
    defaultBase: '',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false
  }
};

function getProviderInfo(provider) {
  const p = (provider || 'openrouter').toLowerCase().trim();
  return PROVIDER_CONFIGS[p] || {
    name: provider || 'Custom',
    defaultBase: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    requiresKey: true
  };
}

function cleanApiBase(base) {
  let url = (base || '').trim().replace(/\/+$/, '');
  if (url.endsWith('/chat/completions')) {
    url = url.slice(0, -'/chat/completions'.length);
  }
  return url;
}

function resolveApiBase(provider, customBase) {
  const trimmedCustom = typeof customBase === 'string' ? customBase.trim() : '';
  if (trimmedCustom) return cleanApiBase(trimmedCustom);
  const info = getProviderInfo(provider);
  return cleanApiBase(info.defaultBase || 'https://openrouter.ai/api/v1');
}

function resolveModel(provider, customModel) {
  const trimmed = typeof customModel === 'string' ? customModel.trim() : '';
  if (trimmed) return trimmed;
  const info = getProviderInfo(provider);
  return info.defaultModel || 'openai/gpt-4o-mini';
}

function buildHeaders(opts = {}) {
  const { provider, apiKey, referer, title } = opts;
  const headers = { 'Content-Type': 'application/json' };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const p = (provider || '').toLowerCase().trim();
  if (p === 'openrouter') {
    if (referer || process.env.OPENROUTER_SITE_URL) {
      headers['HTTP-Referer'] = referer || process.env.OPENROUTER_SITE_URL;
    }
    if (title || process.env.OPENROUTER_APP_NAME) {
      headers['X-Title'] = title || process.env.OPENROUTER_APP_NAME || 'Minecraft AI Bot';
    }
  } else if (p === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
  }

  return headers;
}

async function testConnection(opts = {}) {
  const provider = (opts.provider || 'openrouter').toLowerCase().trim();
  const rawBase = opts.apiBase || '';
  const cleanBase = resolveApiBase(provider, rawBase);
  const model = resolveModel(provider, opts.model);
  const apiKey = (opts.apiKey || '').trim();
  const info = getProviderInfo(provider);

  const isLocalOrKeyOptional = ['ollama', 'lmstudio', 'localai', 'vllm', 'custom'].includes(provider) || !info.requiresKey;

  if (!apiKey && !isLocalOrKeyOptional) {
    return {
      success: false,
      message: `API Key is required for ${info.name}. Please enter a valid API key.`
    };
  }

  const startTime = Date.now();
  const errors = [];

  // --- Strategy 1: OpenAI Compatible /chat/completions ---
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const headers = buildHeaders({ provider, apiKey, referer: opts.referer, title: opts.title });
    const res = await fetch(`${cleanBase}/chat/completions`, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Ping' }],
        max_tokens: 5,
        temperature: 0.1,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const latency = Date.now() - startTime;

    if (res.ok) {
      const data = await res.json();
      if (data && (data.choices || data.id || data.created)) {
        return {
          success: true,
          latency,
          provider: info.name,
          model,
          endpoint: `${cleanBase}/chat/completions`,
          message: `Verified ${info.name} (${model}) successfully in ${latency}ms!`
        };
      }
    } else {
      const text = await res.text();
      errors.push(`[OpenAI Format HTTP ${res.status}] ${text.slice(0, 180)}`);
    }
  } catch (err) {
    errors.push(`[OpenAI Format Error] ${err.name === 'AbortError' ? 'Timed out after 6s' : err.message}`);
  }

  // --- Strategy 2: Anthropic Native /v1/messages ---
  if (provider === 'anthropic' || cleanBase.includes('anthropic')) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const headers = {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      };

      const anthropicUrl = cleanBase.endsWith('/messages') ? cleanBase : `${cleanBase}/messages`;
      const res = await fetch(anthropicUrl, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Ping' }],
          max_tokens: 5,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const latency = Date.now() - startTime;

      if (res.ok) {
        const data = await res.json();
        if (data && (data.content || data.id || data.type === 'message')) {
          return {
            success: true,
            latency,
            provider: 'Anthropic Claude',
            model,
            endpoint: anthropicUrl,
            message: `Verified Anthropic (${model}) natively in ${latency}ms!`
          };
        }
      } else {
        const text = await res.text();
        errors.push(`[Anthropic Format HTTP ${res.status}] ${text.slice(0, 180)}`);
      }
    } catch (err) {
      errors.push(`[Anthropic Format Error] ${err.message}`);
    }
  }
  // --- Strategy 3: Ollama Native /api/generate ---
  if (provider === 'ollama' || cleanBase.includes('11434')) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const ollamaBase = cleanBase.replace(/\/v1$/, '');
      const headers = { 'Content-Type': 'application/json' };
      const res = await fetch(`${ollamaBase}/api/generate`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          model,
          prompt: 'Ping',
          stream: false,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const latency = Date.now() - startTime;

      if (res.ok) {
        const data = await res.json();
        if (data && (data.response !== undefined || data.created_at)) {
          return {
            success: true,
            latency,
            provider: 'Ollama',
            model,
            endpoint: `${ollamaBase}/api/generate`,
            message: `Verified Ollama (${model}) natively in ${latency}ms!`
          };
        }
      } else {
        const text = await res.text();
        errors.push(`[Ollama Native HTTP ${res.status}] ${text.slice(0, 180)}`);
      }
    } catch (err) {
      errors.push(`[Ollama Native Error] ${err.message}`);
    }
  }

  // --- Strategy 4: GET /models Verification ---
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const headers = buildHeaders({ provider, apiKey });
    const res = await fetch(`${cleanBase}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    const latency = Date.now() - startTime;

    if (res.ok) {
      const data = await res.json();
      if (data && (Array.isArray(data.data) || Array.isArray(data.models))) {
        const modelList = data.data || data.models;
        const found = modelList.some(m => (m.id || m.name || m) === model || (m.id || m.name || '').includes(model));
        return {
          success: true,
          latency,
          provider: info.name,
          model,
          endpoint: `${cleanBase}/models`,
          message: found 
            ? `Verified ${info.name} API & Model (${model}) via /models in ${latency}ms!`
            : `Verified ${info.name} API endpoint in ${latency}ms!`
        };
      }
    }
  } catch (err) {}

  const mainError = errors[0] || 'Unknown verification error';
  return {
    success: false,
    provider: info.name,
    model,
    endpoint: cleanBase,
    message: `Verification failed for ${info.name} (${model}): ${mainError}`
  };
}

module.exports = {
  PROVIDER_CONFIGS,
  getProviderInfo,
  resolveApiBase,
  resolveModel,
  buildHeaders,
  testConnection
};
