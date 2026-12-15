import { describe, expect, it } from "vitest";
import { createMemoryStorage, createProgressStore, PROGRESS_KEY } from "./progress";

describe("progress store: defaults", () => {
  it("starts with only L1 unlocked, no best scores, no badge and sound on", () => {
    const store = createProgressStore(createMemoryStorage());
    expect(store.progress).toEqual({
      unlockedUpTo: 1,
      best: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      badge: false,
      muted: false,
    });
    expect(store.isUnlocked(1)).toBe(true);
    expect(store.isUnlocked(2)).toBe(false);
  });

  it.each([
    ["not JSON", "{{nope"],
    ["the wrong shape", JSON.stringify({ unlockedUpTo: "lots", best: 7 })],
    ["null", "null"],
    ["an array", "[1,2,3]"],
    ["an out-of-range level", JSON.stringify({ unlockedUpTo: 99, best: {}, badge: false, muted: false })],
  ])("falls back to the defaults when save data is %s", (_, raw) => {
    const storage = createMemoryStorage({ [PROGRESS_KEY]: raw });
    const store = createProgressStore(storage);
    expect(store.progress.unlockedUpTo).toBe(1);
    expect(store.progress.badge).toBe(false);
    expect(store.progress.best).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  });

  it("keeps the valid parts of partly broken data", () => {
    const raw = JSON.stringify({ unlockedUpTo: 3, best: { 1: 20, 2: "x", 3: -4 }, badge: "yes", muted: true });
    const store = createProgressStore(createMemoryStorage({ [PROGRESS_KEY]: raw }));
    expect(store.progress).toEqual({
      unlockedUpTo: 3,
      best: { 1: 20, 2: 0, 3: 0, 4: 0, 5: 0 },
      badge: false,
      muted: true,
    });
  });

  it("starts fresh when the storage itself throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    const store = createProgressStore(broken);
    expect(store.progress.unlockedUpTo).toBe(1);
    expect(() => store.finishRun(1, 20)).not.toThrow();
    expect(store.isUnlocked(2)).toBe(true);
  });
});

describe("progress store: unlocks", () => {
  it("unlocks the next level when a run scores 15 or more", () => {
    const store = createProgressStore(createMemoryStorage());
    expect(store.finishRun(1, 14).unlocked).toBeNull();
    expect(store.isUnlocked(2)).toBe(false);
    expect(store.finishRun(1, 15).unlocked).toBe(2);
    expect(store.isUnlocked(2)).toBe(true);
    expect(store.finishRun(2, 30).unlocked).toBe(3);
    expect(store.progress.unlockedUpTo).toBe(3);
  });

  it("reports an unlock only the first time", () => {
    const store = createProgressStore(createMemoryStorage());
    store.finishRun(1, 15);
    expect(store.finishRun(1, 22).unlocked).toBeNull();
  });

  it("never re-locks a level after a poor run", () => {
    const store = createProgressStore(createMemoryStorage());
    store.finishRun(1, 15);
    store.finishRun(2, 15);
    store.finishRun(1, 0);
    store.finishRun(2, 3);
    expect(store.progress.unlockedUpTo).toBe(3);
  });

  it("keeps unlocks after a reload", () => {
    const storage = createMemoryStorage();
    createProgressStore(storage).finishRun(1, 15);
    expect(createProgressStore(storage).isUnlocked(2)).toBe(true);
  });
});

describe("progress store: badge", () => {
  it("awards the badge for 15 on L5, and only then", () => {
    const storage = createMemoryStorage();
    const store = createProgressStore(storage);
    for (const n of [1, 2, 3, 4] as const) store.finishRun(n, 15);
    expect(store.finishRun(5, 14).badge).toBe(false);
    expect(store.progress.badge).toBe(false);
    const result = store.finishRun(5, 15);
    expect(result.badge).toBe(true);
    expect(result.unlocked).toBeNull();
    expect(store.progress.unlockedUpTo).toBe(5);
    expect(createProgressStore(storage).progress.badge).toBe(true);
    // Only reported as new the first time.
    expect(store.finishRun(5, 40).badge).toBe(false);
    expect(store.progress.badge).toBe(true);
  });
});

describe("progress store: best scores", () => {
  it("saves the best score per level, which only ever goes up", () => {
    const storage = createMemoryStorage();
    const store = createProgressStore(storage);
    expect(store.finishRun(1, 7)).toMatchObject({ best: 7, newBest: true });
    expect(store.finishRun(1, 3)).toMatchObject({ best: 7, newBest: false });
    expect(store.finishRun(1, 12)).toMatchObject({ best: 12, newBest: true });
    expect(store.progress.best[1]).toBe(12);
    expect(store.progress.best[2]).toBe(0);
    expect(createProgressStore(storage).progress.best[1]).toBe(12);
  });
});

describe("progress store: mute", () => {
  it("saves the mute setting", () => {
    const storage = createMemoryStorage();
    const store = createProgressStore(storage);
    store.setMuted(true);
    expect(store.progress.muted).toBe(true);
    expect(createProgressStore(storage).progress.muted).toBe(true);
    store.setMuted(false);
    expect(createProgressStore(storage).progress.muted).toBe(false);
  });
});

describe("progress store: reset", () => {
  it("returns to only L1 unlocked, with no best scores and no badge", () => {
    const storage = createMemoryStorage();
    const store = createProgressStore(storage);
    for (const n of [1, 2, 3, 4, 5] as const) store.finishRun(n, 20);
    store.reset();
    const fresh = { unlockedUpTo: 1, best: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, badge: false };
    expect(store.progress).toMatchObject(fresh);
    expect(createProgressStore(storage).progress).toMatchObject(fresh);
  });

  it("keeps the mute setting, which is a preference rather than progress", () => {
    const storage = createMemoryStorage();
    const store = createProgressStore(storage);
    store.setMuted(true);
    store.reset();
    expect(createProgressStore(storage).progress.muted).toBe(true);
  });

  it("hands out copies that can't change the store", () => {
    const store = createProgressStore(createMemoryStorage());
    const p = store.progress as { best: Record<number, number> };
    p.best[1] = 99;
    expect(store.progress.best[1]).toBe(0);
  });
});
