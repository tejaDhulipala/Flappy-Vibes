/**
 * App shell: a small state machine of screens (level select → playing ⇄
 * paused → game over), the fixed-timestep loop and input wiring. Physics
 * always advances in FIXED_DT steps, whatever the frame rate.
 */
import { FIXED_DT, levelConfig, type LevelNumber } from "./sim/config";
import { createSimulation, type SimEvent, type Simulation } from "./sim/simulation";
import { browserStorage, createProgressStore } from "./progress";
import { createRenderer, inRect, SELECT_LAYOUT, type Overlay } from "./render";
import { createAudio } from "./audio";

/** Longest frame gap the loop will catch up on (e.g. after a tab switch). */
const MAX_FRAME_TIME = 0.25;
/** Delay after a crash before Space can restart, so a panicked flap doesn't. */
const RETRY_DELAY = 0.4;
/** How long the unlock banner stays up, in seconds. */
const BANNER_TIME = 2.5;
/** How long the crash effects and tumble play before the game-over panel, in seconds. */
const CRASH_TIME = 1.1;

const screen = document.getElementById("screen") as HTMLCanvasElement;
const renderer = createRenderer(screen);
const store = createProgressStore(browserStorage());
const audio = createAudio(store.progress.muted);

type Screen =
  | { kind: "select"; cursor: LevelNumber; confirmingReset: boolean }
  /** A level is on screen: waiting for the first flap, flying, paused or crashed. */
  | { kind: "play"; overlay: Overlay };

let current: Screen = { kind: "select", cursor: 1, confirmingReset: false };
let level: LevelNumber = 1;
let sim: Simulation;
/** Seconds since the crash, for the crash effects and then the retry delay. */
let overFor = 0;
/** The game-over panel to show once the crash effects have played. */
let pendingOver: Extract<Overlay, { kind: "over" }> | null = null;
/** Flaps waiting for the next step, by flapper index. */
let flapsQueued: boolean[] = [];
/** Best score for the level when this run started, to spot a new best. */
let bestBefore = 0;
/** What this run newly unlocked, recorded the moment the score reached 15. */
let runUnlocked: LevelNumber | null = null;
let runBadge = false;
let banner: string | null = null;
let bannerLeft = 0;

const LEVEL_NUMBERS: readonly LevelNumber[] = [1, 2, 3, 4, 5];

function startLevel(n: LevelNumber): void {
  if (!store.isUnlocked(n)) return;
  level = n;
  newRun();
}

function newRun(): void {
  sim = createSimulation(levelConfig(level), (Math.random() * 2 ** 32) >>> 0);
  current = { kind: "play", overlay: { kind: "ready" } };
  flapsQueued = [];
  bestBefore = store.progress.best[level];
  runUnlocked = null;
  runBadge = false;
  banner = null;
}

function toMenu(): void {
  current = { kind: "select", cursor: level, confirmingReset: false };
}

/**
 * Ends the run: saves it to progress straight away, then lets the crash
 * effects play before the game-over panel appears.
 */
function endRun(): void {
  const score = sim.state.score;
  const result = store.finishRun(level, score);
  pendingOver = {
    kind: "over",
    score,
    best: result.best,
    newBest: score > bestBefore,
    unlocked: runUnlocked ?? result.unlocked,
    badge: runBadge || result.badge,
  };
  current = { kind: "play", overlay: { kind: "crashed" } };
  overFor = 0;
}

function toggleMute(): void {
  audio.muted = !audio.muted;
  store.setMuted(audio.muted);
}

/**
 * Reaching 15 saves the unlock straight away, so it isn't lost if the tab
 * closes mid-run, and puts up a banner while the run keeps going.
 */
function onUnlock(): void {
  const result = store.finishRun(level, sim.state.score);
  runUnlocked = result.unlocked;
  runBadge = result.badge;
  if (result.unlocked) banner = `LEVEL ${result.unlocked} UNLOCKED`;
  else if (result.badge) banner = "BADGE EARNED";
  if (banner) bannerLeft = BANNER_TIME;
}

function pause(): void {
  if (current.kind === "play" && current.overlay.kind === "playing") {
    current = { kind: "play", overlay: { kind: "paused" } };
  }
}

function resume(): void {
  if (current.kind === "play" && current.overlay.kind === "paused") {
    current = { kind: "play", overlay: { kind: "playing" } };
    resetClock();
  }
}

/** Quits a run part-way: what was scored still counts towards progress. */
function quitRun(): void {
  store.finishRun(level, sim.state.score);
  toMenu();
}

function flap(flapper: number): void {
  if (current.kind !== "play") return;
  const { overlay } = current;
  if (overlay.kind === "ready") current = { kind: "play", overlay: { kind: "playing" } };
  else if (overlay.kind !== "playing") return;
  flapsQueued[flapper] = true;
}

/**
 * Which flapper a flap input controls, or undefined if it controls none.
 * One flapper: Space, ↑ and click all flap it. L5: Space is Claude (0),
 * ↑ is GPT (1), and a click flaps neither.
 */
function flapperFor(input: "Space" | "ArrowUp" | "click"): number | undefined {
  if (levelConfig(level).flapperCount === 1) return 0;
  if (input === "Space") return 0;
  if (input === "ArrowUp") return 1;
  return undefined;
}

function selectKey(code: string, s: Extract<Screen, { kind: "select" }>): void {
  if (s.confirmingReset) {
    if (code === "KeyY" || code === "Enter") {
      store.reset();
      current = { kind: "select", cursor: 1, confirmingReset: false };
    } else if (code === "KeyN" || code === "Escape") {
      s.confirmingReset = false;
    }
    return;
  }
  const digit = code.startsWith("Digit") ? Number(code.slice(5)) : NaN;
  if (LEVEL_NUMBERS.includes(digit as LevelNumber)) {
    s.cursor = digit as LevelNumber;
    startLevel(s.cursor);
  } else if (code === "ArrowUp") {
    s.cursor = Math.max(1, s.cursor - 1) as LevelNumber;
  } else if (code === "ArrowDown") {
    s.cursor = Math.min(5, s.cursor + 1) as LevelNumber;
  } else if (code === "Enter" || code === "Space") {
    startLevel(s.cursor);
  } else if (code === "KeyR") {
    s.confirmingReset = true;
  }
}

function playKey(code: string, overlay: Overlay): void {
  switch (overlay.kind) {
    case "ready":
      if (code === "Escape") toMenu();
      break;
    case "playing":
      if (code === "Escape" || code === "KeyP") pause();
      break;
    case "paused":
      if (code === "Escape" || code === "KeyP") resume();
      else if (code === "KeyQ") quitRun();
      return;
    case "crashed":
      return;
    case "over":
      if (code === "Space" && overFor >= RETRY_DELAY) newRun();
      else if (code === "Escape") toMenu();
      return;
  }
  if (code === "Space" || code === "ArrowUp") {
    const flapper = flapperFor(code);
    if (flapper !== undefined) flap(flapper);
  }
}

window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "ArrowDown") e.preventDefault();
  if (e.repeat) return;
  audio.wake();
  if (e.code === "KeyM") {
    toggleMute();
    return;
  }
  if (current.kind === "select") selectKey(e.code, current);
  else playKey(e.code, current.overlay);
});

window.addEventListener("mousemove", (e) => {
  if (current.kind !== "select" || current.confirmingReset) return;
  const { x, y } = renderer.toWorld(e.clientX, e.clientY);
  const hovered = LEVEL_NUMBERS.find((n) => inRect(SELECT_LAYOUT.door(n), x, y));
  if (hovered) current.cursor = hovered;
});

window.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  audio.wake();
  if (current.kind === "play") {
    const flapper = flapperFor("click");
    if (flapper !== undefined) flap(flapper);
    return;
  }
  const s = current;
  const { x, y } = renderer.toWorld(e.clientX, e.clientY);
  if (s.confirmingReset) {
    if (inRect(SELECT_LAYOUT.confirmYes, x, y)) selectKey("KeyY", s);
    else if (inRect(SELECT_LAYOUT.confirmNo, x, y)) selectKey("KeyN", s);
    return;
  }
  if (inRect(SELECT_LAYOUT.reset, x, y)) {
    s.confirmingReset = true;
    return;
  }
  if (inRect(SELECT_LAYOUT.mute, x, y)) {
    toggleMute();
    return;
  }
  const clicked = LEVEL_NUMBERS.find((n) => inRect(SELECT_LAYOUT.door(n), x, y));
  if (clicked) {
    s.cursor = clicked;
    startLevel(clicked);
  }
});

// Never lose a run by switching away.
window.addEventListener("blur", pause);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});

let last = performance.now();
let accumulator = 0;

function resetClock(): void {
  last = performance.now();
  accumulator = 0;
}

function handle(events: readonly SimEvent[]): void {
  for (const e of events) {
    if (e.type === "flap") audio.flap(e.flapper);
    if (e.type === "score") audio.score();
    if (e.type === "unlock") {
      audio.unlock();
      onUnlock();
    }
    // In L5 both flappers can crash in one step; the run ends once.
    if (e.type === "crash" && current.kind === "play" && current.overlay.kind === "playing") {
      audio.crash();
      endRun();
    }
  }
}

function frame(now: number): void {
  accumulator += Math.min((now - last) / 1000, MAX_FRAME_TIME);
  last = now;

  while (accumulator >= FIXED_DT) {
    accumulator -= FIXED_DT;
    if (current.kind !== "play") continue;
    const kind = current.overlay.kind;
    if (kind === "ready" || kind === "paused") continue;
    const events = sim.step({ flaps: flapsQueued });
    flapsQueued = [];
    renderer.notice(events, sim.state);
    handle(events);
    if (current.overlay.kind === "crashed") {
      overFor += FIXED_DT;
      if (overFor >= CRASH_TIME && pendingOver) {
        current = { kind: "play", overlay: pendingOver };
        pendingOver = null;
        overFor = 0;
      }
    } else if (current.overlay.kind === "over") overFor += FIXED_DT;
    if (bannerLeft > 0) {
      bannerLeft -= FIXED_DT;
      if (bannerLeft <= 0) banner = null;
    }
  }

  if (current.kind === "select") {
    renderer.drawSelect({
      progress: store.progress,
      cursor: current.cursor,
      confirmingReset: current.confirmingReset,
      muted: audio.muted,
    });
  } else {
    renderer.draw(sim.state, current.overlay, level, banner, audio.muted);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
