/**
 * Gemini access for the whole app. This is a thin facade over the encrypted key vault (lib/vault.ts) so the
 * rest of the code keeps one simple API while the key is never stored in plain text.
 *
 * Two ways to authorise requests:
 *  1. A key saved in the vault (AES-256-GCM, passphrase or device bound). It is decrypted into memory only.
 *  2. An optional server proxy (see docs/gemini-proxy-worker.js). The Google key then lives on the server
 *     and the browser holds no key at all; only the proxy URL and an optional shared token are stored here.
 */
import { PROVIDERS, cleanBaseUrl, isLocalUrl, isProviderId, type ProviderId } from '@/config/providers';
import {
  deleteVault,
  findLegacyKeys,
  getKey,
  getVaultSnapshot,
  normalizeApiKey,
  readLegacyKey,
  saveKey,
  subscribeVault,
  tryAutoUnlock,
  wipeLegacyKeys,
} from '@/lib/vault';

const PROXY_URL = 'eih.gemini.proxyUrl';
/** Older versions kept the proxy token here in plain text. It is moved into the encrypted vault at start-up. */
const LEGACY_PROXY_TOKEN = 'eih.gemini.proxyToken';
const LEGACY_PLAINTEXT_KEY = 'eih.gemini.apiKey';
const CHANGE_EVENT = 'eih:apikey-changed';
const ACTIVE_PROVIDER = 'eih.ai.provider';
const BASE_URL_PREFIX = 'eih.ai.baseUrl.';

const read = (k: string): string => {
  try {
    return localStorage.getItem(k)?.trim() ?? '';
  } catch {
    return '';
  }
};

/** The provider all AI calls use. Kept in localStorage (not secret) so it can be read synchronously. */
export function getActiveProvider(): ProviderId {
  const v = read(ACTIVE_PROVIDER);
  return isProviderId(v) ? v : 'gemini';
}

export function setActiveProvider(p: ProviderId): void {
  try {
    localStorage.setItem(ACTIVE_PROVIDER, p);
  } finally {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

/** Endpoint for providers that allow a custom one; falls back to the provider default. */
export function getBaseUrl(p: ProviderId): string {
  if (!PROVIDERS[p].customBaseUrl) return PROVIDERS[p].defaultBaseUrl;
  return cleanBaseUrl(read(BASE_URL_PREFIX + p)) || PROVIDERS[p].defaultBaseUrl;
}

export function setBaseUrl(p: ProviderId, url: string): void {
  const clean = cleanBaseUrl(url);
  if (url.trim() && !clean) throw new Error('The address must start with https:// (http:// is only allowed for localhost).');
  try {
    if (clean && clean !== PROVIDERS[p].defaultBaseUrl) localStorage.setItem(BASE_URL_PREFIX + p, clean);
    else localStorage.removeItem(BASE_URL_PREFIX + p);
  } finally {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

/** The decrypted key for a provider (default: the active one), or '' while locked or missing. Never throws. */
export function getApiKey(provider: ProviderId = getActiveProvider()): string {
  try {
    return getKey(provider);
  } catch {
    return '';
  }
}

/** True when this provider has any stored key (locked or not). */
export function hasStoredKey(provider: ProviderId): boolean {
  return getVaultSnapshot(provider).hasVault;
}

export interface ProxyConfig {
  url: string;
  token: string;
  /** Team workspace the request belongs to, when signed in to one. */
  workspace?: string;
}

/** Set while AI runs through the connector gateway. The token is a short-lived session, so it is kept in memory only. */
let managedProxy: ProxyConfig | null = null;
export function setManagedProxy(next: ProxyConfig | null): void {
  const changed = managedProxy?.url !== next?.url;
  managedProxy = next;
  if (changed) window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function getProxy(): ProxyConfig {
  if (managedProxy) return managedProxy;
  let token = '';
  try {
    token = getKey('proxy');
  } catch {
    /* no token saved */
  }
  return { url: read(PROXY_URL).replace(/\/+$/, ''), token };
}

/** True when a proxy access token is saved (the token itself is never shown again). */
export function hasProxyToken(): boolean {
  return getVaultSnapshot('proxy').hasVault;
}

/**
 * Saves the proxy address and, optionally, its access token. The token is encrypted in the vault, not stored as
 * plain text. Pass an empty token to keep the one already saved; clearing the address removes both.
 */
export async function setProxy(url: string, token: string): Promise<void> {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean && !/^https:\/\//i.test(clean)) throw new Error('The proxy URL must start with https://');
  try {
    if (!clean) {
      localStorage.removeItem(PROXY_URL);
      await deleteVault('proxy');
      return;
    }
    if (token.trim()) await saveKey(token.trim(), 'device', undefined, 'proxy', 8);
    else if (!hasProxyToken()) throw new Error('The proxy requires an access token. Enter the same token you set as PROXY_TOKEN on the server.');
    localStorage.setItem(PROXY_URL, clean);
  } finally {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

/** True when the OpenAI-compatible provider points at a server on this computer, which needs no key. */
export function usesLocalServer(p: ProviderId = getActiveProvider()): boolean {
  return p === 'openai' && isLocalUrl(getBaseUrl(p));
}

/**
 * Truthy when AI calls can be authorised right now: an unlocked key for the active provider, a configured Gemini
 * proxy, or a local OpenAI-compatible server such as the Claude Code bridge (no key needed).
 */
export function getAiAccess(): string {
  const p = getActiveProvider();
  return getApiKey(p) || (p === 'gemini' && getProxy().url ? 'proxy' : '') || (usesLocalServer(p) ? 'local' : '');
}

/** Saves a key into the vault, device bound. Used by backup restore; the settings panel offers passphrase mode. */
export async function setApiKey(key: string, provider: ProviderId = 'gemini'): Promise<void> {
  const clean = normalizeApiKey(key);
  if (!clean) {
    await deleteVault(provider);
    return;
  }
  await saveKey(clean, 'device', undefined, provider, PROVIDERS[provider].minKeyLength);
}

export async function clearApiKey(provider: ProviderId = 'gemini'): Promise<void> {
  await deleteVault(provider);
}

/** For useSyncExternalStore; fires on vault lock/unlock/save/delete and on proxy changes. */
export function subscribeApiKey(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const offVault = subscribeVault(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PROXY_URL || e.key === ACTIVE_PROVIDER || e.key === null) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    offVault();
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export interface KeyStoreInit {
  /** True when an old plain-text key was moved into the encrypted vault during this start. */
  migrated: boolean;
}

/**
 * Call once at start-up. Moves a plain-text key left by older versions into the vault (device bound) and erases
 * the plain-text copy, then silently unlocks device-bound vaults.
 */
export async function initKeyStore(): Promise<KeyStoreInit> {
  let migrated = false;
  try {
    const legacy = findLegacyKeys().filter((h) => h.storage === 'localStorage' && h.name === LEGACY_PLAINTEXT_KEY);
    if (legacy.length) {
      if (!getVaultSnapshot().hasVault) {
        const key = readLegacyKey(legacy[0]);
        if (key) {
          await saveKey(key, 'device');
          migrated = true;
        }
      }
      // Only erase once the key is safely in the vault, or when a vault already exists.
      if (getVaultSnapshot().hasVault) wipeLegacyKeys(legacy);
    }
  } catch {
    /* leave the old key untouched; the settings panel offers a manual import */
  }
  try {
    const oldToken = read(LEGACY_PROXY_TOKEN);
    if (oldToken) {
      if (!getVaultSnapshot('proxy').hasVault) await saveKey(oldToken, 'device', undefined, 'proxy', 8);
      if (getVaultSnapshot('proxy').hasVault) localStorage.removeItem(LEGACY_PROXY_TOKEN);
    }
  } catch {
    /* the old token stays where it was until the next start */
  }
  await tryAutoUnlock();
  return { migrated };
}
