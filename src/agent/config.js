import OpenAI from 'openai';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { getGuildConfig } from '../util/storage.js';

function normalizeHostnameForCheck(hostname) {
  return String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/\.$/, '');
}

/**
 * Report whether a hostname or IP literal is loopback/private/link-local.
 */
export function isPrivateOrLoopbackHost(hostname) {
  const host = normalizeHostnameForCheck(hostname);
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;

  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }

  if (ipVersion === 6) {
    if (host === '::1' || host === '::') return true;
    const firstHextet = host.split(':')[0];
    const first = firstHextet ? parseInt(firstHextet, 16) : NaN;
    if (Number.isFinite(first)) {
      if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
      if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    }
    // IPv4-mapped loopback spellings such as ::ffff:127.0.0.1
    const mapped = host.match(/(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateOrLoopbackHost(mapped[1]);
    return false;
  }

  return false;
}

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

  const hostname = normalizeHostnameForCheck(url.hostname);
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
      return {
        apiKey: (guildCfg.ai_config.apiKey || baseConfig.apiKey).trim(),
        baseURL: (guildCfg.ai_config.baseURL || baseConfig.baseURL).trim(),
        model: (guildCfg.ai_config.model || baseConfig.model).trim(),
        reasoningEffort: (guildCfg.ai_config.reasoningEffort || baseConfig.reasoningEffort).trim().toLowerCase(),
        hasApiKey: Boolean((guildCfg.ai_config.apiKey || baseConfig.apiKey).trim()),
        isCustom: true
      };
    }
  } catch (_) {}

  return baseConfig;
}

/**
 * Create an OpenAI SDK instance with the effective config for a guild or global.
 */
export function getOpenAIClient(overrides = {}, guildId = null) {
  const current = getAIConfig(guildId);
  const rawKey = overrides.apiKey !== undefined ? overrides.apiKey : current.apiKey;
  const baseURL = overrides.baseURL !== undefined ? overrides.baseURL : current.baseURL;
  const apiKey = rawKey && rawKey.trim() !== '' ? rawKey.trim() : 'not-needed';

  const clientOptions = { apiKey };
  if (baseURL && baseURL.trim() !== '') {
    clientOptions.baseURL = baseURL.trim();
  }

  return new OpenAI(clientOptions);
}
