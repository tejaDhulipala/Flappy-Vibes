/**
 * The progress store: which levels are unlocked, the best score per level,
 * the L5 badge and the mute setting, saved through a small storage interface
 * (localStorage in the game, in-memory in tests). Missing or broken save
 * data falls back to the defaults, and storage errors never crash the game.
 */
import { UNLOCK_SCORE, type LevelNumber } from "./sim/config";

/** The part of the Web Storage API the store needs. */
export interface ProgressStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Progress {
  /** Highest unlocked level; every level up to it can be played. */
  unlockedUpTo: LevelNumber;
  /** Best score per level, 0 if never scored. */
  best: Readonly<Record<LevelNumber, number>>;
  /** Whether L5 has been beaten (15 in one run). */
  badge: boolean;
  muted: boolean;
}

/** What finishing a run changed. */
export interface RunResult {
  /** Best score for the level after this run. */
  best: number;
  /** Whether this run set a new best. */
  newBest: boolean;
  /** The level this run newly unlocked, if any. */
  unlocked: LevelNumber | null;
  /** Whether this run newly earned the L5 badge. */
  badge: boolean;
}

export interface ProgressStore {
  /** A copy of the current progress. */
  readonly progress: Progress;
  isUnlocked(level: LevelNumber): boolean;
  /** Records a finished run: updates the best score and applies the unlock rule. */
  finishRun(level: LevelNumber, score: number): RunResult;
  setMuted(muted: boolean): void;
  /** Wipes unlocks, best scores and the badge. Keeps the mute setting. */
  reset(): void;
}

export const PROGRESS_KEY = "flappy-vibes:progress";

const LEVEL_NUMBERS: readonly LevelNumber[] = [1, 2, 3, 4, 5];

const defaults = (muted = false): Progress => ({
  unlockedUpTo: 1,
  best: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  badge: false,
  muted,
});

const isLevel = (n: unknown): n is LevelNumber => LEVEL_NUMBERS.includes(n as LevelNumber);
const isScore = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/** Reads saved progress, keeping each part that is valid and defaulting the rest. */
function parse(raw: string | null): Progress {
  const fresh = defaults();
  if (raw === null) return fresh;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return fresh;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return fresh;
  const d = data as Record<string, unknown>;
  const best = { ...fresh.best };
  if (typeof d.best === "object" && d.best !== null) {
    const savedBest = d.best as Record<string, unknown>;
    for (const n of LEVEL_NUMBERS) if (isScore(savedBest[n])) best[n] = savedBest[n];
  }
  return {
    unlockedUpTo: isLevel(d.unlockedUpTo) ? d.unlockedUpTo : 1,
    best,
    badge: d.badge === true,
    muted: d.muted === true,
  };
}

function safeRead(storage: ProgressStorage): string | null {
  try {
    return storage.getItem(PROGRESS_KEY);
  } catch {
    return null;
  }
}

export function createProgressStore(storage: ProgressStorage): ProgressStore {
  let state = parse(safeRead(storage));

  function save(next: Progress): void {
    state = next;
    try {
      storage.setItem(PROGRESS_KEY, JSON.stringify(state));
    } catch {
      // Saving is best effort; the game keeps this session's progress in memory.
    }
  }

  return {
    get progress(): Progress {
      return { ...state, best: { ...state.best } };
    },

    isUnlocked(level) {
      return level <= state.unlockedUpTo;
    },

    finishRun(level, score) {
      const oldBest = state.best[level];
      const newBest = score > oldBest;
      const best = { ...state.best, [level]: Math.max(oldBest, score) };
      const beaten = score >= UNLOCK_SCORE;
      const next = level < 5 ? ((level + 1) as LevelNumber) : null;
      const unlocked = beaten && next !== null && next > state.unlockedUpTo ? next : null;
      const badge = beaten && level === 5 && !state.badge;
      save({
        ...state,
        best,
        unlockedUpTo: unlocked ?? state.unlockedUpTo,
        badge: state.badge || badge,
      });
      return { best: best[level], newBest, unlocked, badge };
    },

    setMuted(muted) {
      save({ ...state, muted });
    },

    reset() {
      save(defaults(state.muted));
    },
  };
}

/** Storage kept in memory, for tests. */
export function createMemoryStorage(initial: Record<string, string> = {}): ProgressStorage {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** The browser's localStorage, or in-memory storage if it can't be reached. */
export function browserStorage(): ProgressStorage {
  try {
    return window.localStorage;
  } catch {
    return createMemoryStorage();
  }
}
