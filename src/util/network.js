import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]
]) blocked.addSubnet(net, prefix, 'ipv6');

export function normalizeHostname(hostname) {
  return String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/\.$/, '');
}

/**
 * Report whether a hostname or IP literal is loopback, private, link-local or
 * otherwise not a public address. IPv4-mapped IPv6 is checked as IPv4.
 */
export function isPrivateOrLoopbackHost(hostname) {
  const host = normalizeHostname(hostname);
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true;
  const version = isIP(host);
  if (version === 0) return false;
  return blocked.check(host, version === 4 ? 'ipv4' : 'ipv6');
}

async function assertPublicHttps(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('That is not a valid URL.');
  }
  if (url.protocol !== 'https:') throw new Error('Only https:// links are allowed.');
  if (url.username || url.password) throw new Error('Links must not contain credentials.');
  const host = normalizeHostname(url.hostname);
  if (isPrivateOrLoopbackHost(host)) throw new Error('That link points to a private address.');
  const addresses = await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new Error('That link could not be resolved.');
  if (addresses.some(({ address }) => isPrivateOrLoopbackHost(address))) {
    throw new Error('That link points to a private address.');
  }
  return url;
}

/**
 * Download a user-supplied file into memory. discord.js would otherwise accept
 * local file paths and internal addresses, so uploads must go through here.
 */
export async function fetchRemoteFile(rawUrl, { maxBytes = 512 * 1024 } = {}) {
  if (/^data:/i.test(rawUrl)) {
    const base64 = /^data:[\w/+.-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawUrl)?.[1];
    const data = Buffer.from(base64 || '', 'base64');
    if (data.length === 0) throw new Error('That data URI is not valid base64.');
    if (data.length > maxBytes) throw new Error(`File is larger than ${Math.round(maxBytes / 1024)} KB.`);
    return data;
  }
  let url = await assertPublicHttps(rawUrl);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel();
      url = await assertPublicHttps(new URL(res.headers.get('location'), url).href);
      continue;
    }
    if (!res.ok) throw new Error(`Download failed with status ${res.status}.`);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) throw new Error(`File is larger than ${Math.round(maxBytes / 1024)} KB.`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw new Error('Too many redirects.');
}
