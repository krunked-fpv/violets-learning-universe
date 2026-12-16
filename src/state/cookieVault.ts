export const STORAGE_KEY = 'violets_learning_universe_v1';
export const COOKIE_PREFIX = 'vlu_v1_';
export const PULSE_COOKIE = 'krunked_family_pulse';
export const COOKIE_MAX_AGE = 34560000; // 400 days
export const MAX_CHUNK_ENCODED = 3200; // <= 3.2 KB URL-encoded per chunk
export const MAX_CHUNKS = 12;

export interface FamilyPulse {
  v: number;
  w: string;
  g: number;
  s: number;
  r: boolean;
  ts: number;
}

export interface CookieVaultApi {
  version: number;
  storageKey: string;
  healedOnBoot: boolean;
  saveToCookies: (stateObj: unknown) => boolean;
  readFromCookies: () => Record<string, unknown> | null;
  healLocalStorage: () => { healed: boolean; state: Record<string, unknown> | null };
  stripHeavyFields: <T>(obj: T) => T;
  getFamilyPulse: () => FamilyPulse | null;
}

declare global {
  interface Window {
    __KRUNKED_COOKIE_VAULT__?: CookieVaultApi;
  }
}

export function stripHeavyFields<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    if (typeof obj === 'string' && obj.startsWith('data:image/')) {
      return '' as unknown as T;
    }
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => stripHeavyFields(item)) as unknown as T;
  }
  const src = obj as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    const val = src[key];
    if (typeof val === 'string' && val.startsWith('data:image/')) {
      continue;
    }
    if (key === 'canvasDataUrl' || key === 'previewDataUrl') {
      continue;
    }
    out[key] = stripHeavyFields(val);
  }
  return out as T;
}

export function chunkEncodedString(encoded: string, maxChunk = MAX_CHUNK_ENCODED): string[] {
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < encoded.length && chunks.length < MAX_CHUNKS) {
    let end = Math.min(cursor + maxChunk, encoded.length);
    if (end < encoded.length) {
      if (encoded.charAt(end - 1) === '%') {
        end -= 1;
      } else if (encoded.charAt(end - 2) === '%') {
        end -= 2;
      }
    }
    chunks.push(encoded.slice(cursor, end));
    cursor = end;
  }
  return chunks;
}

function parseCookies(cookieString: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieString) return map;
  for (const rawPart of cookieString.split(';')) {
    const item = rawPart.trim();
    if (!item) continue;
    const eq = item.indexOf('=');
    if (eq === -1) continue;
    const name = item.slice(0, eq).trim();
    const val = item.slice(eq + 1).trim();
    map[name] = val;
  }
  return map;
}

function getScopePath(): string {
  try {
    return typeof window !== 'undefined' && window.location?.pathname
      ? window.location.pathname
      : '/';
  } catch {
    return '/';
  }
}

function setDocumentCookie(name: string, value: string, path: string, maxAge: number): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${name}=${value}; max-age=${maxAge}; path=${path}; SameSite=Lax`;
  } catch {
    // Ignore restricted cookie environments
  }
}

export function saveStateToCookies(stateObj: unknown): boolean {
  if (typeof window !== 'undefined' && window.__KRUNKED_COOKIE_VAULT__) {
    return window.__KRUNKED_COOKIE_VAULT__.saveToCookies(stateObj);
  }
  if (!stateObj || typeof stateObj !== 'object' || typeof document === 'undefined') {
    return false;
  }
  const clean = stripHeavyFields(stateObj) as Record<string, unknown>;
  let json = '';
  try {
    json = JSON.stringify(clean);
  } catch {
    return false;
  }
  const encoded = encodeURIComponent(json);
  const chunks = chunkEncodedString(encoded);
  if (chunks.join('').length !== encoded.length) return false;
  const scopePath = getScopePath();
  setDocumentCookie(`${COOKIE_PREFIX}n`, String(chunks.length), scopePath, COOKIE_MAX_AGE);
  for (let i = 0; i < chunks.length; i++) {
    setDocumentCookie(`${COOKIE_PREFIX}${i}`, chunks[i], scopePath, COOKIE_MAX_AGE);
  }
  for (let j = chunks.length; j < MAX_CHUNKS; j++) {
    setDocumentCookie(`${COOKIE_PREFIX}${j}`, '', scopePath, 0);
  }
  const stars = Array.isArray(clean.completedArenas) ? clean.completedArenas.length : 0;
  const pulse: FamilyPulse = {
    v: 1,
    w: typeof clean.weekId === 'string' ? clean.weekId : '2026-12-14',
    g: typeof clean.gems === 'number' ? clean.gems : 0,
    s: stars,
    r: Boolean(clean.readyCheckDone),
    ts: typeof clean.updatedAt === 'number' ? clean.updatedAt : Date.now(),
  };
  setDocumentCookie(PULSE_COOKIE, encodeURIComponent(JSON.stringify(pulse)), '/', COOKIE_MAX_AGE);
  return true;
}

export function readStateFromCookies(): Record<string, unknown> | null {
  if (typeof window !== 'undefined' && window.__KRUNKED_COOKIE_VAULT__) {
    return window.__KRUNKED_COOKIE_VAULT__.readFromCookies();
  }
  if (typeof document === 'undefined') return null;
  const map = parseCookies(document.cookie || '');
  const count = parseInt(map[`${COOKIE_PREFIX}n`] || '0', 10);
  if (!count || Number.isNaN(count) || count < 1 || count > MAX_CHUNKS) {
    return null;
  }
  let joined = '';
  for (let i = 0; i < count; i++) {
    const part = map[`${COOKIE_PREFIX}${i}`];
    if (typeof part !== 'string') return null;
    joined += part;
  }
  try {
    return JSON.parse(decodeURIComponent(joined)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function healLocalStorageFromCookies(): {
  healed: boolean;
  state: Record<string, unknown> | null;
} {
  if (typeof window !== 'undefined' && window.__KRUNKED_COOKIE_VAULT__) {
    return window.__KRUNKED_COOKIE_VAULT__.healLocalStorage();
  }
  if (typeof window === 'undefined') return { healed: false, state: null };
  let existing: Record<string, unknown> | null = null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      existing = JSON.parse(raw) as Record<string, unknown>;
    }
  } catch {
    existing = null;
  }
  if (existing && typeof existing.gems === 'number') {
    return { healed: false, state: existing };
  }
  const fromCookies = readStateFromCookies();
  if (fromCookies) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fromCookies));
    } catch {
      // Ignore quota errors
    }
    return { healed: true, state: fromCookies };
  }
  return { healed: false, state: null };
}

export function getFamilyPulseCookie(): FamilyPulse | null {
  if (typeof window !== 'undefined' && window.__KRUNKED_COOKIE_VAULT__) {
    return window.__KRUNKED_COOKIE_VAULT__.getFamilyPulse();
  }
  if (typeof document === 'undefined') return null;
  const map = parseCookies(document.cookie || '');
  const raw = map[PULSE_COOKIE];
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(raw)) as FamilyPulse;
  } catch {
    return null;
  }
}
