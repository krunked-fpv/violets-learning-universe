import { sanitizeState, type UniverseState } from './storage';

const SYNC_PREFIX = 'VLU1';

/** Deterministic FNV-1a 32-bit checksum encoded as 8-char hex */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes UniverseState into a compact checksummed base64url Sync Code:
 * `VLU1.<checksum8>.<base64urlPayload>`
 */
export function encodeSyncCode(state: UniverseState): string {
  const compact = {
    v: state.version,
    w: state.weekId,
    g: state.gems,
    st: state.streak,
    rc: state.readyCheckDone ? 1 : 0,
    af: state.affirmationClaimed ? 1 : 0,
    ca: state.completedArenas,
    up: state.unlockedPets,
    ap: state.activePetId,
    ud: state.unlockedDecor,
    so: [
      state.signOffs.Mon ? 1 : 0,
      state.signOffs.Tue ? 1 : 0,
      state.signOffs.Wed ? 1 : 0,
      state.signOffs.Thu ? 1 : 0,
    ],
    sk: state.skyMode === 'day' ? 'd' : 'a',
    qt: state.qualityTier,
    mx: state.mosaicPixels,
    cr: state.coachRadar,
    ts: state.updatedAt,
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  const payload = bytesToBase64Url(bytes);
  const checksum = fnv1aHex(payload);
  return `${SYNC_PREFIX}.${checksum}.${payload}`;
}

export interface DecodeSyncResult {
  ok: true;
  state: UniverseState;
}

export interface DecodeSyncError {
  ok: false;
  error: string;
}

export function decodeSyncCode(code: string): DecodeSyncResult | DecodeSyncError {
  const trimmed = code.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== SYNC_PREFIX) {
    return { ok: false, error: 'Sync code format not recognized. Make sure the whole VLU1 code was pasted.' };
  }
  const [, checksum, payload] = parts;
  if (!/^[0-9a-f]{8}$/i.test(checksum)) {
    return { ok: false, error: 'Sync code checksum is malformed.' };
  }
  const expected = fnv1aHex(payload);
  if (checksum.toLowerCase() !== expected) {
    return {
      ok: false,
      error: 'Sync code checksum mismatch — a character may be missing or changed.',
    };
  }
  try {
    const bytes = base64UrlToBytes(payload);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const so = Array.isArray(parsed.so) ? parsed.so : [0, 0, 0, 0];
    const reconstructed: Partial<UniverseState> = {
      version: 1,
      weekId: typeof parsed.w === 'string' ? parsed.w : undefined,
      gems: typeof parsed.g === 'number' ? parsed.g : undefined,
      streak: typeof parsed.st === 'number' ? parsed.st : undefined,
      readyCheckDone: Boolean(parsed.rc),
      affirmationClaimed: Boolean(parsed.af),
      completedArenas: Array.isArray(parsed.ca) ? (parsed.ca as number[]) : [],
      unlockedPets: Array.isArray(parsed.up) ? (parsed.up as string[]) : ['pip'],
      activePetId: typeof parsed.ap === 'string' ? parsed.ap : 'pip',
      unlockedDecor: Array.isArray(parsed.ud) ? (parsed.ud as string[]) : [],
      signOffs: {
        Mon: Boolean(so[0]),
        Tue: Boolean(so[1]),
        Wed: Boolean(so[2]),
        Thu: Boolean(so[3]),
      },
      skyMode: parsed.sk === 'd' ? 'day' : 'aurora',
      qualityTier: parsed.qt as UniverseState['qualityTier'],
      mosaicPixels: typeof parsed.mx === 'string' ? parsed.mx : undefined,
      coachRadar: parsed.cr as UniverseState['coachRadar'],
      updatedAt: typeof parsed.ts === 'number' ? parsed.ts : Date.now(),
    };
    return { ok: true, state: sanitizeState(reconstructed) };
  } catch {
    return { ok: false, error: 'Could not unpack sync code payload.' };
  }
}

export function exportStateJson(state: UniverseState): string {
  return JSON.stringify(state, null, 2);
}

export function importStateJson(rawJson: string): DecodeSyncResult | DecodeSyncError {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.gems !== 'number') {
      return { ok: false, error: 'JSON file is missing expected Universe save data.' };
    }
    return { ok: true, state: sanitizeState(parsed) };
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
}
