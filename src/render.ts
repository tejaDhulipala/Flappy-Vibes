/**
 * The renderer: draws a simulation snapshot as factory pixel art on the
 * low-res grid and scales it up with sharp pixels. It reads the simulation
 * and never changes it. Visual-only state (asterisks, scroll for parallax,
 * leg kicks, GPT's light cone) lives here.
 */
import { FIXED_DT, UNLOCK_SCORE, WORLD, type LevelNumber } from "./sim/config";
import type { Progress } from "./progress";
import type { FlapperState, SimEvent, SimState, WindDirection } from "./sim/simulation";
import {
  ASTERISK_SIZE,
  PALETTE,
  asteriskSprite,
  claudeSprites,
  gptSprite,
  type ClaudePose,
} from "./art";
import { createBackground } from "./background";
import { drawPipe, lightPipeEdges } from "./pipes";

const COLOURS = {
  floor: "#1e1f1d",
  cone: "rgba(240, 245, 220, 0.28)",
  coneCore: "rgba(255, 252, 230, 0.5)",
  text: "#ffffff",
  textOutline: "#000000",
  headwind: PALETTE.warning,
  headwindDim: PALETTE.warningDim,
  tailwind: PALETTE.tailwind,
  tailwindDim: PALETTE.tailwindDim,
  code: PALETTE.code,
  panel: "rgba(10, 12, 11, 0.82)",
  panelEdge: "#c8302a",
  door: "#4a524e",
  doorLocked: "#2a2e2c",
  doorGlow: "#d9b84a",
  cursor: "#ffffff",
  lock: "#c8302a",
  badge: "#d9b84a",
  dim: "#8a8f8c",
};

/** How long GPT's light cone shines after each flap, in steps. */
const CONE_STEPS = 18;
/** How far GPT's light cone reaches down, px. */
const CONE_LENGTH = 50;
const coneHalfWidth = (depth: number) => 3 + Math.floor(depth / 3);

/** How long one half of Claude's leg kick lasts, in steps. */
const KICK_STEPS = 5;

/** Asterisk fall acceleration, px/s², and most kept at once. */
const ASTERISK_GRAVITY = 520;
const MAX_ASTERISKS = 160;

/** Strength at which the windsock is drawn fully out, px/s. */
const FULL_SOCK_STRENGTH = 75;
const SMOG_STREAKS = 14;

/** What is shown over the game while a level is on screen. */
export type Overlay =
  | { kind: "ready" }
  | { kind: "playing" }
  | { kind: "paused" }
  | {
      kind: "over";
      score: number;
      best: number;
      newBest: boolean;
      /** The level newly unlocked during this run, if any. */
      unlocked: LevelNumber | null;
      /** Whether this run newly earned the badge. */
      badge: boolean;
    };

/** What the level-select screen shows. */
export interface SelectView {
  progress: Progress;
  /** The highlighted door. */
  cursor: LevelNumber;
  /** Whether the reset-progress confirmation is up. */
  confirmingReset: boolean;
}

/** A clickable area on the level-select screen, in low-res world pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where everything clickable sits on the level-select screen. */
export const SELECT_LAYOUT = {
  door: (level: LevelNumber): Rect => ({ x: 24, y: 54 + (level - 1) * 48, w: 192, h: 40 }),
  reset: { x: 70, y: 304, w: 100, h: 16 } as Rect,
  confirmYes: { x: 50, y: 196, w: 60, h: 18 } as Rect,
  confirmNo: { x: 130, y: 196, w: 60, h: 18 } as Rect,
};

export const inRect = (r: Rect, x: number, y: number) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

export interface Renderer {
  /**
   * Takes in a step's events and the state after it, for visual effects
   * that outlive the step. Call once per simulation step.
   */
  notice(events: readonly SimEvent[], state: SimState): void;
  /**
   * Draws a level being played. `banner` is a terminal-style message shown
   * across the play area, such as a new unlock, or null for none.
   */
  draw(state: SimState, overlay: Overlay, level: LevelNumber, banner: string | null): void;
  drawSelect(view: SelectView): void;
  /** Converts a point in the window to low-res world pixels. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
}

/** An orange asterisk dropped by a flap: falling, or landed on the conveyor. */
interface Asterisk {
  x: number;
  y: number;
  vy: number;
  landed: boolean;
}

export function createRenderer(screen: HTMLCanvasElement): Renderer {
  const low = document.createElement("canvas");
  low.width = WORLD.width;
  low.height = WORLD.height;
  const g = low.getContext("2d")!;
  const out = screen.getContext("2d")!;

  const claude = claudeSprites();
  const gpt = gptSprite();
  const asterisk = asteriskSprite();
  const background = createBackground();

  /** Tick of each flapper's last flap: Claude's for the leg kick, GPT's for its light cone. */
  let claudeFlapTick = -Infinity;
  let gptFlapTick = -Infinity;
  /** How far the world has scrolled this run, px, for the floor and parallax. */
  let scroll = 0;
  let asterisks: Asterisk[] = [];

  function resetRun(): void {
    claudeFlapTick = -Infinity;
    gptFlapTick = -Infinity;
    scroll = 0;
    asterisks = [];
  }

  /** Where a falling asterisk at `x` comes to rest: on the floor or on top of the stack below it. */
  function restingY(a: Asterisk): number {
    let rest = WORLD.floorY - ASTERISK_SIZE;
    for (const b of asterisks) {
      if (b.landed && Math.abs(b.x - a.x) < ASTERISK_SIZE - 1) rest = Math.min(rest, b.y - ASTERISK_SIZE + 1);
    }
    return rest;
  }

  function moveAsterisks(scrollStep: number): void {
    for (const a of asterisks) {
      // Everything rides the conveyor with the world.
      a.x -= scrollStep;
      if (a.landed) continue;
      a.vy += ASTERISK_GRAVITY * FIXED_DT;
      a.y += a.vy * FIXED_DT;
      const rest = restingY(a);
      if (a.y >= rest) {
        a.y = rest;
        a.landed = true;
      }
    }
    asterisks = asterisks.filter((a) => a.x > -ASTERISK_SIZE);
    if (asterisks.length > MAX_ASTERISKS) asterisks.splice(0, asterisks.length - MAX_ASTERISKS);
  }

  function notice(events: readonly SimEvent[], state: SimState): void {
    const scrollStep = state.scrollSpeed * FIXED_DT;
    scroll += scrollStep;
    moveAsterisks(scrollStep);
    for (const e of events) {
      if (e.type !== "flap") continue;
      if (e.flapper === 1) gptFlapTick = state.tick;
      if (e.flapper !== 0) continue;
      claudeFlapTick = state.tick;
      const f = state.flappers[0];
      // Nothing may give away where Claude is while it's above the screen.
      if (f.y + f.height <= 0) continue;
      asterisks.push({ x: f.x + f.width / 2 - 2, y: f.y + f.height - 3, vy: 20, landed: false });
    }
  }

  /** Scales the low-res canvas up by the largest whole number that fits the window. */
  function fitToWindow(): void {
    const scale = Math.max(
      1,
      Math.floor(Math.min(window.innerWidth / WORLD.width, window.innerHeight / WORLD.height)),
    );
    screen.width = WORLD.width * scale;
    screen.height = WORLD.height * scale;
    out.imageSmoothingEnabled = false;
  }
  window.addEventListener("resize", fitToWindow);
  fitToWindow();

  function text(s: string, y: number, size: number, x = WORLD.width / 2, colour = COLOURS.text): void {
    g.font = `bold ${size}px monospace`;
    g.textAlign = "center";
    g.textBaseline = "top";
    g.lineWidth = 3;
    g.strokeStyle = COLOURS.textOutline;
    g.strokeText(s, x, y);
    g.fillStyle = colour;
    g.fillText(s, x, y);
  }

  function panel(r: Rect): void {
    g.fillStyle = COLOURS.panel;
    g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = COLOURS.panelEdge;
    g.lineWidth = 1;
    g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  }

  function button(r: Rect, label: string, colour = COLOURS.door): void {
    g.fillStyle = colour;
    g.fillRect(r.x, r.y, r.w, r.h);
    text(label, r.y + Math.round((r.h - 8) / 2), 8, r.x + r.w / 2);
  }

  const windColour = (d: WindDirection) => (d === "head" ? COLOURS.headwind : COLOURS.tailwind);
  const windDim = (d: WindDirection) => (d === "head" ? COLOURS.headwindDim : COLOURS.tailwindDim);

  /**
   * The blinking warning plate at the side the gust blows from, with pixel
   * chevrons: a headwind comes from the right and points left, a tailwind
   * from the left and points right.
   */
  function warningArrow(direction: WindDirection, tick: number): void {
    const head = direction === "head";
    const w = 30;
    const h = 20;
    const x = head ? WORLD.width - w - 4 : 4;
    const y = 140;
    g.fillStyle = PALETTE.soot;
    g.fillRect(x, y, w, h);
    g.fillStyle = windDim(direction);
    g.fillRect(x, y, w, 1);
    g.fillRect(x, y + h - 1, w, 1);
    g.fillRect(x, y, 1, h);
    g.fillRect(x + w - 1, y, 1, h);
    if (Math.floor(tick / 8) % 2 === 1) return;
    g.fillStyle = windColour(direction);
    for (let c = 0; c < 3; c++) {
      const cx = x + 6 + c * 8;
      for (let i = 0; i < 6; i++) {
        const dx = head ? i : 5 - i;
        g.fillRect(cx + dx, y + 4 + i, 2, 1);
        g.fillRect(cx + dx, y + 15 - i, 2, 1);
      }
    }
  }

  /** A striped windsock on a riveted pole in the top-right: points where the wind blows, longer when stronger. */
  function windsock(direction: WindDirection, strength: number, tick: number): void {
    const poleX = WORLD.width - 30;
    const topY = 38;
    g.fillStyle = PALETTE.smog3;
    g.fillRect(poleX, topY - 2, 2, 28);
    g.fillStyle = PALETTE.smog4;
    g.fillRect(poleX, topY - 3, 2, 1);
    g.fillStyle = PALETTE.smog2;
    g.fillRect(poleX - 3, topY + 26, 8, 2);
    const length = Math.max(4, Math.round((Math.min(strength, FULL_SOCK_STRENGTH) / FULL_SOCK_STRENGTH) * 22));
    const flutter = Math.floor(tick / 6) % 2;
    const sign = direction === "head" ? -1 : 1;
    for (let i = 0; i < length; i++) {
      const h = 7 - Math.floor((i / length) * 4);
      const x = poleX + (sign > 0 ? 2 + i : -1 - i);
      const droop = (i > length / 2 ? flutter : 0) + Math.floor(i / 8);
      g.fillStyle = Math.floor(i / 4) % 2 === 0 ? windColour(direction) : PALETTE.white;
      g.fillRect(x, topY + droop + Math.floor((7 - h) / 2), 1, h);
    }
  }

  /** Smog wisps blowing across while a gust lasts, each with a brighter leading edge. */
  function smogStreaks(direction: WindDirection, strength: number, tick: number): void {
    const speed = 2 + strength / 15;
    for (let i = 0; i < SMOG_STREAKS; i++) {
      const y = 20 + ((i * 97) % (WORLD.floorY - 30));
      const len = 14 + ((i * 37) % 20);
      const span = WORLD.width + len;
      const travelled = (tick * speed + i * 53) % span;
      const x = Math.round(direction === "head" ? WORLD.width - travelled : travelled - len);
      g.fillStyle = "rgba(120, 140, 115, 0.35)";
      g.fillRect(x, y, len, 2);
      g.fillStyle = "rgba(190, 200, 175, 0.5)";
      g.fillRect(direction === "head" ? x : x + len - 4, y, 4, 1);
      g.fillRect(x + 3, y + 3, Math.floor(len / 2), 1);
    }
  }

  function claudePose(tick: number): ClaudePose {
    const age = tick - claudeFlapTick;
    if (age >= 0 && age < KICK_STEPS) return "kickBack";
    if (age >= KICK_STEPS && age < KICK_STEPS * 2) return "kickForward";
    return "idle";
  }

  /** Claude never tilts; only its legs kick. */
  function drawClaude(f: FlapperState, tick: number): void {
    g.drawImage(claude[claudePose(tick)], Math.round(f.x), Math.round(f.y));
  }

  function drawGpt(f: FlapperState): void {
    g.drawImage(gpt, Math.round(f.x + (f.width - gpt.width) / 2), Math.round(f.y));
  }

  /**
   * A fading cone of light shining down from GPT's underside after each
   * flap: a dithered pixel bloom around a brighter core, which catches the
   * edges of the pipes below.
   */
  function lightCone(f: FlapperState, state: SimState): void {
    const age = state.tick - gptFlapTick;
    if (age < 0 || age >= CONE_STEPS) return;
    const fade = 1 - age / CONE_STEPS;
    const cx = Math.round(f.x + f.width / 2);
    const top = Math.round(f.y + f.height);
    g.globalAlpha = fade;
    for (let i = 0; i < CONE_LENGTH; i++) {
      const half = coneHalfWidth(i);
      const y = top + i;
      g.fillStyle = COLOURS.cone;
      g.fillRect(cx - half, y, half * 2, 1);
      g.fillStyle = COLOURS.coneCore;
      const core = Math.max(1, Math.floor(half / 2));
      g.fillRect(cx - core, y, core * 2, 1);
      // Bloom: a checkerboard of pixels spilling past the cone's edge.
      g.fillStyle = COLOURS.cone;
      for (let b = 1; b <= 3; b++) {
        if ((i + b) % 2 === 0) {
          g.fillRect(cx - half - b, y, 1, 1);
          g.fillRect(cx + half + b - 1, y, 1, 1);
        }
      }
    }
    g.globalAlpha = 1;
    lightPipeEdges(g, state.pipes, cx, top, CONE_LENGTH, coneHalfWidth, fade);
  }

  function drawAsterisks(): void {
    for (const a of asterisks) g.drawImage(asterisk, Math.round(a.x), Math.round(a.y));
  }

  function draw(state: SimState, overlay: Overlay, level: LevelNumber, banner: string | null): void {
    if (state.tick === 0) resetRun();
    const t = performance.now() / 1000;

    background.drawBack(g, level, scroll, t);
    for (const p of state.pipes) drawPipe(g, p, t, state.tick);
    background.drawFloor(g, scroll);
    background.drawShade(g, level, t);

    // Claude's orange and GPT's light stay bright above the level's gloom.
    drawAsterisks();
    // GPT first, so Claude is drawn on top where they overlap.
    if (state.flappers[1]) {
      lightCone(state.flappers[1], state);
      drawGpt(state.flappers[1]);
    }
    drawClaude(state.flappers[0], state.tick);

    const { current, upcoming } = state.wind;
    if (current) smogStreaks(current.direction, current.strength, state.tick);
    if (upcoming) warningArrow(upcoming.direction, state.tick);
    const sock = current ?? upcoming;
    if (sock) windsock(sock.direction, sock.strength, state.tick);

    text(String(state.score), 12, 24);
    if (banner) {
      panel({ x: 20, y: 52, w: 200, h: 20 });
      text(`> ${banner}`, 58, 9, WORLD.width / 2, COLOURS.code);
    }

    switch (overlay.kind) {
      case "ready":
        text(`LEVEL ${level}`, 190, 12);
        text(state.flappers.length > 1 ? "CLAUDE: SPACE  GPT: UP" : "SPACE / UP / CLICK", 210, 10);
        text("ESC: MENU", 226, 8);
        break;
      case "paused":
        panel({ x: 40, y: 130, w: 160, h: 70 });
        text("PAUSED", 140, 16);
        text("ESC / P: RESUME", 166, 8);
        text("Q: QUIT TO MENU", 180, 8);
        break;
      case "over": {
        panel({ x: 24, y: 110, w: 192, h: 128 });
        text("!! CRASHED !!", 118, 14, WORLD.width / 2, COLOURS.lock);
        text(`SCORE ${overlay.score}`, 142, 10);
        text(`BEST ${overlay.best}${overlay.newBest ? "  NEW!" : ""}`, 158, 10);
        if (overlay.unlocked) text(`LEVEL ${overlay.unlocked} UNLOCKED`, 178, 9, WORLD.width / 2, COLOURS.code);
        else if (overlay.badge) text("BADGE EARNED", 178, 9, WORLD.width / 2, COLOURS.badge);
        text("SPACE: RETRY  ESC: MENU", 214, 8);
        break;
      }
      case "playing":
        break;
    }

    present();
  }

  function drawDoor(level: LevelNumber, view: SelectView): void {
    const r = SELECT_LAYOUT.door(level);
    const { progress } = view;
    const unlocked = level <= progress.unlockedUpTo;
    if (unlocked) {
      // Glow around unlocked doors.
      g.fillStyle = COLOURS.doorGlow;
      g.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    }
    g.fillStyle = unlocked ? COLOURS.door : COLOURS.doorLocked;
    g.fillRect(r.x, r.y, r.w, r.h);
    text(String(level), r.y + 8, 20, r.x + 20, unlocked ? COLOURS.text : COLOURS.dim);
    const mid = r.x + 110;
    if (unlocked) {
      text(`BEST ${progress.best[level]}`, r.y + 15, 10, mid);
      if (level === 5 && progress.badge) {
        g.fillStyle = COLOURS.badge;
        g.fillRect(r.x + r.w - 22, r.y + 6, 14, 14);
        text("BADGE", r.y + 26, 7, r.x + r.w - 15, COLOURS.badge);
      }
    } else {
      // A flat red padlock: shackle and body.
      g.fillStyle = COLOURS.lock;
      g.fillRect(r.x + 44, r.y + 8, 8, 2);
      g.fillRect(r.x + 44, r.y + 8, 2, 7);
      g.fillRect(r.x + 50, r.y + 8, 2, 7);
      g.fillRect(r.x + 42, r.y + 15, 12, 10);
      text(`SCORE ${UNLOCK_SCORE} ON LEVEL ${level - 1}`, r.y + 15, 8, mid + 8, COLOURS.lock);
    }
    if (view.cursor === level) {
      g.strokeStyle = COLOURS.cursor;
      g.lineWidth = 1;
      g.strokeRect(r.x - 4.5, r.y - 4.5, r.w + 9, r.h + 9);
    }
  }

  function drawSelect(view: SelectView): void {
    g.fillStyle = COLOURS.floor;
    g.fillRect(0, 0, WORLD.width, WORLD.height);
    text("SELECT LEVEL", 14, 16);
    text("UP/DOWN + ENTER, 1-5 OR CLICK", 36, 7, WORLD.width / 2, COLOURS.dim);
    for (const n of [1, 2, 3, 4, 5] as const) drawDoor(n, view);
    button(SELECT_LAYOUT.reset, "R: RESET");
    if (view.confirmingReset) {
      panel({ x: 30, y: 140, w: 180, h: 84 });
      text("RESET ALL PROGRESS?", 152, 10, WORLD.width / 2, COLOURS.lock);
      text("UNLOCKS, BESTS AND BADGE", 170, 7);
      button(SELECT_LAYOUT.confirmYes, "Y: YES", COLOURS.lock);
      button(SELECT_LAYOUT.confirmNo, "N: NO");
    }
    present();
  }

  function present(): void {
    out.drawImage(low, 0, 0, screen.width, screen.height);
  }

  function toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = screen.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / r.width) * WORLD.width,
      y: ((clientY - r.top) / r.height) * WORLD.height,
    };
  }

  return { notice, draw, drawSelect, toWorld };
}
