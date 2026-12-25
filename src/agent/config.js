import OpenAI from 'openai';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { getGuildConfig } from '../util/storage.js';
import { isPrivateOrLoopbackHost, normalizeHostname } from '../util/network.js';

export { isPrivateOrLoopbackHost } from '../util/network.js';

/**
 * Validate an external AI provider base URL before it is saved via !apiconfig.
 * Requires https (http loopback only with ALLOW_LOCAL_AI_URL=1), rejects URL
 * credentials and private/loopback targets, and DNS-verifies the hostname.
 */
export async function validateExternalBaseURL(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return { ok: false, error: 'Base URL is required.' };

  let url;
  try {
    url = new URL(raw);
  } catch (_) {
    return { ok: false, error: 'Base URL is not a valid URL.' };
  }

  if (url.username || url.password) {
    return { ok: false, error: 'Base URL must not contain credentials.' };
  }

  const hostname = normalizeHostname(url.hostname);
  if (!hostname) return { ok: false, error: 'Base URL must include a hostname.' };

  const allowLocal = process.env.ALLOW_LOCAL_AI_URL === '1';
  const isLoopbackName =
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '::1' ||
    (isIP(hostname) === 4 && hostname.split('.')[0] === '127');

  if (url.protocol !== 'https:') {
    if (!(allowLocal && url.protocol === 'http:' && isLoopbackName)) {
      return { ok: false, error: 'Base URL must use https.' };
    }
  }

  if (isPrivateOrLoopbackHost(hostname)) {
    if (!(allowLocal && isLoopbackName)) {
      return { ok: false, error: 'Base URL must not point to a loopback, private, or link-local address.' };
    }
  }

  // DNS verification: reject unresolvable hosts and any private resolution.
  try {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    if (!addresses || addresses.length === 0) {
      return { ok: false, error: 'Base URL hostname could not be verified.' };
    }
    for (const { address } of addresses) {
      if (isPrivateOrLoopbackHost(address)) {
        if (!(allowLocal && isLoopbackName)) {
          return { ok: false, error: 'Base URL must not resolve to a loopback, private, or link-local address.' };
        }
      }
    }
  } catch (_) {
    return { ok: false, error: 'Base URL hostname could not be verified.' };
  }

  return { ok: true, url: raw };
}

/**
 * Get current AI provider configuration from environment variables or per-guild override.
 */
export function getAIConfig(guildId = null) {
  const baseConfig = {
    apiKey: (process.env.OPENAI_API_KEY || '').trim(),
    baseURL: (process.env.OPENAI_BASE_URL || '').trim(),
    model: (process.env.OPENAI_MODEL || 'deepseek-v4.1-flash-1017').trim(),
    reasoningEffort: (process.env.OPENAI_REASONING_EFFORT || 'none').trim().toLowerCase(),
    hasApiKey: Boolean((process.env.OPENAI_API_KEY || '').trim()),
    isCustom: false
  };

  if (!guildId) return baseConfig;

  try {
    const guildCfg = getGuildConfig(guildId);
    if (guildCfg?.ai_config) {
      const baseURL = (guildCfg.ai_config.baseURL || baseConfig.baseURL).trim();
      // The .env key belongs to the .env provider; never send it to another one.
      const fallbackKey = baseURL === baseConfig.baseURL ? baseConfig.apiKey : '';
      const apiKey = (guildCfg.ai_config.apiKey || fallbackKey).trim();
      return {
        apiKey,
        baseURL,
        model: (guildCfg.ai_config.model || baseConfig.model).trim(),
        reasoningEffort: (guildCfg.ai_config.reasoningEffort || baseConfig.reasoningEffort).trim().toLowerCase(),
        hasApiKey: Boolean(apiKey),
        isCustom: true
      };
    }
  } catch (_) {}

  return baseConfig;
}

const REQUEST_TIMEOUT_MS = 90_000;
const MAX_CACHED_CLIENTS = 20;
const clients = new Map();

/**
 * Return a (reused) OpenAI SDK instance with the effective config for a guild or global.
 */
export function getOpenAIClient(overrides = {}, guildId = null) {
  const current = getAIConfig(guildId);
  const rawKey = overrides.apiKey !== undefined ? overrides.apiKey : current.apiKey;
  const baseURL = overrides.baseURL !== undefined ? overrides.baseURL : current.baseURL;
  const apiKey = rawKey && rawKey.trim() !== '' ? rawKey.trim() : 'not-needed';

  const clientOptions = { apiKey, timeout: REQUEST_TIMEOUT_MS, maxRetries: 2 };
  if (baseURL && baseURL.trim() !== '') {
    clientOptions.baseURL = baseURL.trim();
  }

  const cacheKey = `${clientOptions.baseURL || ''}\n${apiKey}`;
  let client = clients.get(cacheKey);
  if (!client) {
    if (clients.size >= MAX_CACHED_CLIENTS) clients.delete(clients.keys().next().value);
    client = new OpenAI(clientOptions);
    clients.set(cacheKey, client);
  }
  return client;
}
