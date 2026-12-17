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
    ld: state.lastActiveDate,
    g: state.gems,
    st: state.streak,
    rc: state.readyCheckDone ? 1 : 0,
    af: state.affirmationClaimed ? 1 : 0,
    ca: state.completedArenas,
    cp: Object.fromEntries(Object.entries(state.chapterProgress).filter(([id]) => id !== state.weekId)),
    eo: state.eventOverlay,
    cb: state.calendarBanner,
    ra: state.rewardedArenas,
    hr: state.homeworkRewards,
    cc: state.completedChapters,
    ct: state.chapterTrophies,
    up: state.unlockedPets,
    ap: state.activePetId,
    ud: state.unlockedDecor,
    uw: state.unlockedWonders,
    pv: state.prismBlocks,
    hd: state.harvestGemDay,
    hg: state.harvestGemsToday,
    ys: state.yardStations,
    bi: state.blockInventory,
    pb: state.placedBlocks,
    decks: state.savedBuilds,
    vault: state.vaultClaimed,
    crown: state.crownEquipped,
    // v3.0 Pillar 3: waiting Sky-Crates, Wardrobe unlocks + what Violet is wearing, Sky Mood
    crates: state.skyCrates,
    wu: state.wardrobeUnlocked,
    we: state.wardrobeEquipped,
    mood: state.skyMood,
    bp: state.buildPlan,
    bc: state.blueprintsCompleted,
    so: [
      state.signOffs.Mon ? 1 : 0,
      state.signOffs.Tue ? 1 : 0,
      state.signOffs.Wed ? 1 : 0,
      state.signOffs.Thu ? 1 : 0,
    ],
    sk: state.skyMode === 'day' ? 'd' : 'a',
    qt: state.qualityTier,
    rd: state.renderDistance,
    sm: state.sfxMuted ? 1 : 0,
    mx: state.mosaicPixels,
    db: {
      a1t: state.dailyBoards.arena1.soundboardTapped,
      b: [
        state.dailyBoards.arena1.sorterDone ? 1 : 0,
        state.dailyBoards.arena1.forgeDone ? 1 : 0,
        state.dailyBoards.arena2.clockDone ? 1 : 0,
        state.dailyBoards.arena2.coinsDone ? 1 : 0,
        state.dailyBoards.arena3.flashcardsDone ? 1 : 0,
        state.dailyBoards.arena3.expandedDone ? 1 : 0,
        state.dailyBoards.arena3.numberLineDone ? 1 : 0,
        state.dailyBoards.arena4.grammarDone ? 1 : 0,
        state.dailyBoards.arena4.insectDone ? 1 : 0,
        state.dailyBoards.arena4.movementDone ? 1 : 0,
        state.dailyBoards.arena5.readingDone ? 1 : 0,
        state.dailyBoards.arena5.writingDone ? 1 : 0,
        state.dailyBoards.arena5.easelDone ? 1 : 0,
      ],
    },
    cr: state.coachRadar,
    // v6 Weekly Ring: today's ring, the Gem ledger, the Monument board, Trophies and Shop collectibles
    dca: state.dailyCompletedArenas,
    dcc: state.dailyCrownClaimed ? 1 : 0,
    dbt: state.dailyBiomeTreasuresClaimed,
    gld: state.gemLedgerDay,
    gl: state.gemLedger,
    wms: state.weeklyMonumentStage,
    mcd: state.monumentChargeDay,
    wmi: state.weeklyMonumentId,
    wtc: state.weeklyTrophyClaimed ? 1 : 0,
    wt: state.weeklyTrophies,
    so2: state.shopOwned,
    sw: state.shopWorn,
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
    const parsedRaw = JSON.parse(json) as unknown;
    if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
      return { ok: false, error: 'Sync code payload is not a valid save object.' };
    }
    const parsed = parsedRaw as Record<string, unknown>;
    const so = Array.isArray(parsed.so) ? parsed.so : [0, 0, 0, 0];
    const rawDb =
      parsed.db && typeof parsed.db === 'object' && !Array.isArray(parsed.db)
        ? (parsed.db as Record<string, unknown>)
        : null;
    const dbBits = Array.isArray(rawDb?.b) ? rawDb.b : [];
    const dailyBoards: UniverseState['dailyBoards'] | undefined = rawDb
      ? {
          arena1: {
            soundboardTapped: Array.isArray(rawDb.a1t)
              ? (rawDb.a1t as unknown[]).filter((w): w is string => typeof w === 'string')
              : [],
            sorterDone: Boolean(dbBits[0]),
            forgeDone: Boolean(dbBits[1]),
          },
          arena2: {
            clockDone: Boolean(dbBits[2]),
            coinsDone: Boolean(dbBits[3]),
          },
          arena3: {
            flashcardsDone: Boolean(dbBits[4]),
            expandedDone: Boolean(dbBits[5]),
            numberLineDone: Boolean(dbBits[6]),
          },
          arena4: {
            grammarDone: Boolean(dbBits[7]),
            insectDone: Boolean(dbBits[8]),
            movementDone: Boolean(dbBits[9]),
          },
          arena5: {
            readingDone: Boolean(dbBits[10]),
            writingDone: Boolean(dbBits[11]),
            easelDone: Boolean(dbBits[12]),
          },
        }
      : undefined;

    const reconstructed: Partial<UniverseState> = {
      version: 1,
      weekId: typeof parsed.w === 'string' ? parsed.w : undefined,
      lastActiveDate: typeof parsed.ld === 'string' ? parsed.ld : undefined,
      gems: typeof parsed.g === 'number' ? parsed.g : undefined,
      streak: typeof parsed.st === 'number' ? parsed.st : undefined,
      readyCheckDone: Boolean(parsed.rc),
      affirmationClaimed: Boolean(parsed.af),
      completedArenas: Array.isArray(parsed.ca) ? (parsed.ca as number[]) : [],
      chapterProgress: parsed.cp as UniverseState['chapterProgress'],
      eventOverlay: parsed.eo as UniverseState['eventOverlay'],
      calendarBanner: parsed.cb as UniverseState['calendarBanner'],
      rewardedArenas: parsed.ra as UniverseState['rewardedArenas'],
      homeworkRewards: parsed.hr as UniverseState['homeworkRewards'],
      completedChapters: Array.isArray(parsed.cc) ? (parsed.cc as string[]) : [],
      chapterTrophies: Array.isArray(parsed.ct) ? (parsed.ct as string[]) : [],
      unlockedPets: Array.isArray(parsed.up) ? (parsed.up as string[]) : ['pip'],
      activePetId: typeof parsed.ap === 'string' ? parsed.ap : 'pip',
      unlockedDecor: Array.isArray(parsed.ud) ? (parsed.ud as string[]) : [],
      unlockedWonders: parsed.uw as UniverseState['unlockedWonders'],
      prismBlocks: parsed.pv as UniverseState['prismBlocks'],
      harvestGemDay: parsed.hd as UniverseState['harvestGemDay'],
      harvestGemsToday: parsed.hg as UniverseState['harvestGemsToday'],
      yardStations: parsed.ys as UniverseState['yardStations'],
      blockInventory: typeof parsed.bi === 'number' ? parsed.bi : undefined,
      placedBlocks: Array.isArray(parsed.pb) ? (parsed.pb as UniverseState['placedBlocks']) : [],
      savedBuilds: parsed.decks as UniverseState['savedBuilds'],
      vaultClaimed: parsed.vault === true,
      crownEquipped: parsed.crown === true,
      // Older codes carry none of these: sanitizeState defaults them (no crates, empty wardrobe, Auto)
      skyCrates: parsed.crates as UniverseState['skyCrates'],
      wardrobeUnlocked: parsed.wu as UniverseState['wardrobeUnlocked'],
      wardrobeEquipped: parsed.we as UniverseState['wardrobeEquipped'],
      skyMood: parsed.mood as UniverseState['skyMood'],
      buildPlan: parsed.bp as UniverseState['buildPlan'],
      blueprintsCompleted: Array.isArray(parsed.bc) ? (parsed.bc as UniverseState['blueprintsCompleted']) : [],
      signOffs: {
        Mon: Boolean(so[0]),
        Tue: Boolean(so[1]),
        Wed: Boolean(so[2]),
        Thu: Boolean(so[3]),
      },
      skyMode: parsed.sk === 'd' ? 'day' : 'aurora',
      qualityTier: parsed.qt as UniverseState['qualityTier'],
      renderDistance: parsed.rd as UniverseState['renderDistance'],
      sfxMuted: Boolean(parsed.sm),
      mosaicPixels: typeof parsed.mx === 'string' ? parsed.mx : undefined,
      dailyBoards,
      coachRadar: parsed.cr as UniverseState['coachRadar'],
      // Older codes carry none of these: sanitizeState defaults them (frosted ring, Stage 0, no trophies)
      dailyCompletedArenas: parsed.dca as UniverseState['dailyCompletedArenas'],
      dailyCrownClaimed: parsed.dcc === 1,
      dailyBiomeTreasuresClaimed: parsed.dbt as UniverseState['dailyBiomeTreasuresClaimed'],
      gemLedgerDay: parsed.gld as UniverseState['gemLedgerDay'],
      gemLedger: parsed.gl as UniverseState['gemLedger'],
      weeklyMonumentStage: parsed.wms as UniverseState['weeklyMonumentStage'],
      monumentChargeDay: parsed.mcd as UniverseState['monumentChargeDay'],
      weeklyMonumentId: parsed.wmi as UniverseState['weeklyMonumentId'],
      weeklyTrophyClaimed: parsed.wtc === 1,
      weeklyTrophies: parsed.wt as UniverseState['weeklyTrophies'],
      shopOwned: parsed.so2 as UniverseState['shopOwned'],
      shopWorn: parsed.sw as UniverseState['shopWorn'],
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
    const parsed = JSON.parse(rawJson) as unknown;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof (parsed as Record<string, unknown>).gems !== 'number'
    ) {
      return { ok: false, error: 'JSON file is missing expected Universe save data.' };
    }
    return { ok: true, state: sanitizeState(parsed) };
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
}
