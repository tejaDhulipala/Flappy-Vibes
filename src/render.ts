/**
 * Placeholder renderer: flat coloured blocks only. It reads a simulation
 * snapshot and never changes it. Real art lands in the factory art pass.
 */
import { UNLOCK_SCORE, WORLD, type LevelNumber } from "./sim/config";
import type { Progress } from "./progress";
import type { FlapperState, PipeState, SimEvent, SimState, WindDirection } from "./sim/simulation";

const COLOURS = {
  sky: "#3a4440",
  pipe: "#7a4a2a",
  pipeEdge: "#5a3420",
  floor: "#1e1f1d",
  claude: "#d97757",
  gpt: "#d8dcd6",
  gptMark: "#2a2e2c",
  cone: "rgba(240, 245, 220, 0.35)",
  coneEdge: "rgba(240, 245, 220, 0.6)",
  eye: "#000000",
  text: "#ffffff",
  textOutline: "#000000",
  headwind: "#c8302a",
  tailwind: "#4caf50",
  windPole: "#8a8f8c",
  smog: "rgba(150, 160, 150, 0.45)",
  code: "#3cff6a",
  codeDim: "#1f8a3a",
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

/** Size of one cell in the glitch code overlay, px. */
const CODE_CELL = 4;

/** How long GPT's light cone shines after each flap, in steps. */
const CONE_STEPS = 18;
/** How far GPT's light cone reaches down, px. */
const CONE_LENGTH = 46;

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
  /** Takes in a step's events, for visual effects that outlive the step. */
  notice(events: readonly SimEvent[], tick: number): void;
  /**
   * Draws a level being played. `banner` is a terminal-style message shown
   * across the play area, such as a new unlock, or null for none.
   */
  draw(state: SimState, overlay: Overlay, level: LevelNumber, banner: string | null): void;
  drawSelect(view: SelectView): void;
  /** Converts a point in the window to low-res world pixels. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
}

export function createRenderer(screen: HTMLCanvasElement): Renderer {
  const low = document.createElement("canvas");
  low.width = WORLD.width;
  low.height = WORLD.height;
  const g = low.getContext("2d")!;
  const out = screen.getContext("2d")!;
  /** Tick of GPT's last flap, for its light cone. */
  let gptFlapTick = -Infinity;

  function notice(events: readonly SimEvent[], tick: number): void {
    for (const e of events) if (e.type === "flap" && e.flapper === 1) gptFlapTick = tick;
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

  /**
   * The blinking warning arrow at the side the gust blows from: a headwind
   * comes from the right and points left, a tailwind from the left and points right.
   */
  function warningArrow(direction: WindDirection, tick: number): void {
    if (Math.floor(tick / 8) % 2 === 1) return;
    g.fillStyle = windColour(direction);
    const y = 150;
    const head = direction === "head";
    const tip = head ? WORLD.width - 30 : 30;
    const tail = head ? WORLD.width - 6 : 6;
    g.fillRect(Math.min(tip, tail), y - 3, Math.abs(tail - tip), 6);
    for (let i = 0; i < 10; i++) {
      const x = head ? tip + i : tip - i - 1;
      g.fillRect(x, y - i, 1, i * 2 + 1);
    }
  }

  /** A windsock in the top-right corner: points where the wind blows, longer for stronger wind. */
  function windsock(direction: WindDirection, strength: number, tick: number): void {
    const poleX = WORLD.width - 30;
    const topY = 40;
    g.fillStyle = COLOURS.windPole;
    g.fillRect(poleX, topY, 2, 24);
    const length = Math.max(4, Math.round((Math.min(strength, FULL_SOCK_STRENGTH) / FULL_SOCK_STRENGTH) * 22));
    const flutter = Math.floor(tick / 6) % 2;
    const sign = direction === "head" ? -1 : 1;
    g.fillStyle = windColour(direction);
    for (let i = 0; i < length; i++) {
      const h = 6 - Math.floor((i / length) * 3);
      const x = poleX + (sign > 0 ? 2 + i : -1 - i);
      g.fillRect(x, topY + 1 + (i > length / 2 ? flutter : 0), 1, h);
    }
  }

  /** Horizontal smog streaks blowing across while a gust lasts. */
  function smogStreaks(direction: WindDirection, strength: number, tick: number): void {
    g.fillStyle = COLOURS.smog;
    const speed = 2 + strength / 15;
    for (let i = 0; i < SMOG_STREAKS; i++) {
      const y = 20 + ((i * 97) % (WORLD.floorY - 30));
      const len = 14 + ((i * 37) % 20);
      const span = WORLD.width + len;
      const travelled = (tick * speed + i * 53) % span;
      const x = direction === "head" ? WORLD.width - travelled : travelled - len;
      g.fillRect(Math.round(x), y, len, 1);
    }
  }

  /** A cheap repeatable hash, so the code overlay is stable without storing state. */
  const hash = (a: number, b: number, c: number) => {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  /**
   * Green terminal code scrolling down over a glitching pipe: a grid of tiny
   * glyph blocks, denser and brighter the stronger the glitch.
   */
  function codeOverlay(p: PipeState, x: number, top: number, bottom: number, tick: number): void {
    const { intensity } = p.glitch;
    const scroll = Math.floor(tick / 4);
    for (let cy = 0; cy * CODE_CELL < WORLD.floorY; cy++) {
      const y = cy * CODE_CELL;
      if (y + CODE_CELL > top && y < bottom) continue;
      for (let cx = 0; cx * CODE_CELL < p.width; cx++) {
        const r = hash(p.id, cx, cy - scroll);
        if (r > intensity * 0.6) continue;
        g.fillStyle = hash(p.id, cx, tick >> 2) < 0.5 ? COLOURS.code : COLOURS.codeDim;
        const w = r < intensity * 0.3 ? 3 : 2;
        g.fillRect(x + cx * CODE_CELL, y + 1, w, 2);
      }
    }
  }

  function drawPipe(p: PipeState, tick: number): void {
    if (!p.glitch.visible) return;
    const x = Math.round(p.x) + p.glitch.offsetX;
    const top = Math.round(p.gapTop) + p.glitch.offsetY;
    const bottom = Math.round(p.gapBottom) + p.glitch.offsetY;
    g.fillStyle = COLOURS.pipe;
    g.fillRect(x, 0, p.width, top);
    g.fillRect(x, bottom, p.width, WORLD.floorY - bottom);
    g.fillStyle = COLOURS.pipeEdge;
    g.fillRect(x - 2, top - 6, p.width + 4, 6);
    g.fillRect(x - 2, bottom, p.width + 4, 6);
    if (p.glitch.intensity > 0) codeOverlay(p, x, top, bottom, tick);
  }

  function drawClaude(f: FlapperState): void {
    const x = Math.round(f.x);
    const y = Math.round(f.y);
    g.fillStyle = COLOURS.claude;
    g.fillRect(x, y, f.width, f.height);
    g.fillStyle = COLOURS.eye;
    g.fillRect(x + 4, y + 3, 2, 3);
    g.fillRect(x + f.width - 6, y + 3, 2, 3);
  }

  /** Placeholder GPT: a pale block with a dark ring, clearly not Claude. */
  function drawGpt(f: FlapperState): void {
    const x = Math.round(f.x);
    const y = Math.round(f.y);
    g.fillStyle = COLOURS.gpt;
    g.fillRect(x, y, f.width, f.height);
    g.fillStyle = COLOURS.gptMark;
    g.fillRect(x + 4, y + 2, 8, 2);
    g.fillRect(x + 4, y + f.height - 4, 8, 2);
    g.fillRect(x + 3, y + 3, 2, f.height - 6);
    g.fillRect(x + f.width - 5, y + 3, 2, f.height - 6);
  }

  /** A fading cone of light shining down from GPT's underside after each flap. */
  function lightCone(f: FlapperState, tick: number): void {
    const age = tick - gptFlapTick;
    if (age < 0 || age >= CONE_STEPS) return;
    const fade = 1 - age / CONE_STEPS;
    const cx = Math.round(f.x + f.width / 2);
    const top = Math.round(f.y + f.height);
    g.globalAlpha = fade;
    for (let i = 0; i < CONE_LENGTH; i++) {
      const half = 3 + Math.floor(i / 3);
      g.fillStyle = i % 2 === 0 ? COLOURS.cone : COLOURS.coneEdge;
      g.fillRect(cx - half, top + i, half * 2, 1);
    }
    g.globalAlpha = 1;
  }

  function draw(state: SimState, overlay: Overlay, level: LevelNumber, banner: string | null): void {
    g.fillStyle = COLOURS.sky;
    g.fillRect(0, 0, WORLD.width, WORLD.height);

    for (const p of state.pipes) drawPipe(p, state.tick);

    g.fillStyle = COLOURS.floor;
    g.fillRect(0, WORLD.floorY, WORLD.width, WORLD.height - WORLD.floorY);

    // GPT first, so Claude is drawn on top where they overlap.
    if (state.flappers[1]) {
      lightCone(state.flappers[1], state.tick);
      drawGpt(state.flappers[1]);
    }
    drawClaude(state.flappers[0]);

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
