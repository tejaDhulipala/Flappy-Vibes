/**
 * The screens around the game: the boot-terminal loading screen, the
 * "FLAPPY VIBES" title slam, and the level select (five numbered blast
 * doors along a factory catwalk). Purely visual: they draw what they're
 * given and never change progress.
 */
import { UNLOCK_SCORE, WORLD, type LevelNumber } from "./sim/config";
import type { Progress } from "./progress";
import { PALETTE, makeSprite, type ClaudePose, type Sprite } from "./art";
import { drawText, textHeight } from "./font";
import {
  LEVEL_INFO,
  TERMINAL,
  bevel,
  button,
  cursorBlink,
  hazard,
  plate,
  rivets,
  terminal,
  type Rect,
} from "./ui";

/** One line of the boot log: a loading step, finished or still running. */
export interface BootLine {
  label: string;
  done: boolean;
}

/** What the loading screen shows. */
export interface LoadingView {
  /** The steps started so far, in order. */
  lines: readonly BootLine[];
  /** How many boot steps there are in all, for the status lamps. */
  total: number;
  /** Fraction of boot steps finished, 0 to 1. */
  progress: number;
}

/** What the level-select screen shows. */
export interface SelectView {
  progress: Progress;
  /** The highlighted door. */
  cursor: LevelNumber;
  /** Whether the reset-progress confirmation is up. */
  confirmingReset: boolean;
  muted: boolean;
  /** Seconds since a locked door was tried, or Infinity. */
  deniedFor: number;
}

/** Where everything clickable sits on the level-select screen. */
export const SELECT_LAYOUT = {
  door: (level: LevelNumber): Rect => ({ x: 24, y: 54 + (level - 1) * 48, w: 192, h: 40 }),
  mute: { x: 8, y: 334, w: 72, h: 14 } as Rect,
  /** Tucked away small in the bottom corner. */
  reset: { x: 178, y: 336, w: 54, h: 12 } as Rect,
  confirmYes: { x: 44, y: 204, w: 64, h: 16 } as Rect,
  confirmNo: { x: 132, y: 204, w: 64, h: 16 } as Rect,
};

/** How long the title takes to slam down, and how long it stays before the level select, in seconds. */
export const TITLE_SLAM_TIME = 0.22;
export const TITLE_TIME = 2.2;
/** How long an "ACCESS DENIED" message stays up, in seconds. */
const DENIED_TIME = 1.4;
/** Shown in place of a level's name until it's unlocked. */
const LOCKED_NAME = "???";

const BOOT_MONITOR: Rect = { x: 8, y: 20, w: 224, h: 236 };
const CLAUDE_SCALE = 2;

export interface Menus {
  drawLoading(g: CanvasRenderingContext2D, view: LoadingView, t: number): void;
  /**
   * Draws the title slamming in over the finished boot screen, `t` seconds
   * after it started. Returns the screen shake to apply, in world pixels.
   */
  drawTitle(g: CanvasRenderingContext2D, view: LoadingView, t: number): { x: number; y: number };
  drawSelect(g: CanvasRenderingContext2D, view: SelectView, t: number): void;
}

/** Claude's idle kick on menus: a quick kick, then a rest, on a loop. */
function idlePose(t: number, phase = 0): ClaudePose {
  const c = (t + phase) % 0.9;
  if (c < 0.12) return "kickBack";
  if (c < 0.24) return "kickForward";
  return "idle";
}

function padlockSprite(): Sprite {
  return makeSprite(
    [
      "..XXXXX..",
      ".XX...XX.",
      ".X.....X.",
      ".X.....X.",
      "XXXXXXXXX",
      "XHHHHHHHX",
      "XXXXKXXXX",
      "XXXKKKXXX",
      "XXXXKXXXX",
      "XXXXXXXXX",
      ".DDDDDDD.",
    ],
    { X: PALETTE.warning, H: "#e8604e", K: PALETTE.soot, D: PALETTE.warningDim },
  );
}

/** The L5 badge: a gold medal stamped with Claude's asterisk, on a red ribbon. */
function badgeSprite(): Sprite {
  return makeSprite(
    [
      ".RR.....RR.",
      "..RR...RR..",
      "...RR.RR...",
      "...GGGGG...",
      "..GGGGGGG..",
      ".GGOGOGOGG.",
      ".GGGOOOGGG.",
      ".GGOOOOOGG.",
      ".GGGOOOGGG.",
      ".GGOGOGOGG.",
      "..GGGGGGG..",
      "...GGGGG...",
    ],
    { R: PALETTE.warning, G: PALETTE.haze, O: PALETTE.claude },
  );
}

export function createMenus(claude: Record<ClaudePose, Sprite>): Menus {
  const padlock = padlockSprite();
  const badge = badgeSprite();

  function drawClaude(g: CanvasRenderingContext2D, x: number, y: number, t: number, scale = 1): void {
    const sprite = claude[idlePose(t)];
    g.imageSmoothingEnabled = false;
    g.drawImage(sprite, x, y, sprite.width * scale, sprite.height * scale);
  }

  function drawLoading(g: CanvasRenderingContext2D, view: LoadingView, t: number): void {
    g.fillStyle = PALETTE.soot;
    g.fillRect(0, 0, WORLD.width, WORLD.height);
    hazard(g, 0, 0, WORLD.width, 6, Math.floor(t * 8));
    const { text, dim } = TERMINAL.green;

    terminal(g, BOOT_MONITOR, "green", (glass) => {
      const left = glass.x + 6;
      drawText(g, "FLAPPER BIOS V1.5", left, glass.y + 6, { colour: dim });
      g.fillStyle = dim;
      g.fillRect(left, glass.y + 14, 110, 1);

      view.lines.forEach((line, i) => {
        const y = glass.y + 22 + i * 10;
        const status = line.done ? " ... OK" : ` ...${cursorBlink(t)}`;
        drawText(g, `> LOADING ${line.label}${status}`, left, y, { colour: text });
      });
      if (view.progress >= 1) {
        drawText(g, `> READY${cursorBlink(t)}`, left, glass.y + 22 + view.lines.length * 10, { colour: text });
      }

      // Claude, kicking idly beside the log.
      const cx = glass.x + glass.w - 42;
      const cy = glass.y + 30;
      g.fillStyle = "rgba(60, 255, 106, 0.12)";
      g.fillRect(cx - 2, cy + 15 * CLAUDE_SCALE, 16 * CLAUDE_SCALE + 4, 2);
      drawClaude(g, cx, cy, t, CLAUDE_SCALE);

      // The pixel progress bar: one segment per 5%.
      const bar = { x: glass.x + 10, y: glass.y + glass.h - 26, w: glass.w - 20, h: 11 };
      const pct = Math.round(view.progress * 100);
      drawText(g, "BOOT", bar.x, bar.y - 9, { colour: dim });
      drawText(g, `${pct}%`, bar.x + bar.w, bar.y - 9, { colour: text, align: "right" });
      g.fillStyle = text;
      g.fillRect(bar.x, bar.y, bar.w, 1);
      g.fillRect(bar.x, bar.y + bar.h - 1, bar.w, 1);
      g.fillRect(bar.x, bar.y, 1, bar.h);
      g.fillRect(bar.x + bar.w - 1, bar.y, 1, bar.h);
      const segments = 20;
      const inner = bar.w - 4;
      const lit = Math.floor(view.progress * segments + 1e-9);
      for (let i = 0; i < lit; i++) {
        const x0 = bar.x + 2 + Math.round((i * inner) / segments);
        const x1 = bar.x + 2 + Math.round(((i + 1) * inner) / segments);
        g.fillRect(x0, bar.y + 2, x1 - x0 - (i < segments - 1 ? 1 : 0), bar.h - 4);
      }
    });

    // The console under the monitor: one status lamp per boot step.
    const desk = { x: 8, y: 266, w: 224, h: 84 };
    plate(g, desk);
    hazard(g, desk.x + 4, desk.y + 4, desk.w - 8, 4);
    drawText(g, "BOOT STATUS", desk.x + 10, desk.y + 16, { colour: PALETTE.smog4 });
    for (let i = 0; i < view.total; i++) {
      const line = view.lines[i];
      const x = desk.x + 12 + i * 18;
      const y = desk.y + 28;
      g.fillStyle = PALETTE.soot;
      g.fillRect(x - 1, y - 1, 12, 12);
      const blinkOn = Math.floor(t * 6) % 2 === 0;
      g.fillStyle = line?.done ? PALETTE.code : line ? (blinkOn ? PALETTE.haze : PALETTE.hazeDim) : PALETTE.smog1;
      g.fillRect(x, y, 10, 10);
      g.fillStyle = "rgba(255, 255, 255, 0.3)";
      g.fillRect(x + 1, y + 1, 3, 2);
    }
    // Speaker grille.
    for (let i = 0; i < 6; i++) {
      g.fillStyle = PALETTE.soot;
      g.fillRect(desk.x + 150, desk.y + 18 + i * 5, 60, 2);
    }
    drawText(g, "UNIT 01 / CLAUDE", desk.x + 10, desk.y + 62, { colour: PALETTE.smog3 });
  }

  function drawTitle(g: CanvasRenderingContext2D, view: LoadingView, t: number): { x: number; y: number } {
    drawLoading(g, view, t);
    const glass = { x: BOOT_MONITOR.x + 4, y: BOOT_MONITOR.y + 4, w: BOOT_MONITOR.w - 8, h: BOOT_MONITOR.h - 8 };
    // The boot log fades back as the title comes down.
    g.fillStyle = `rgba(6, 18, 10, ${Math.min(0.85, t / TITLE_SLAM_TIME)})`;
    g.fillRect(glass.x, glass.y, glass.w, glass.h);

    const landed = t >= TITLE_SLAM_TIME;
    const scale = landed ? 6 : Math.max(6, Math.round(12 - 6 * (t / TITLE_SLAM_TIME)));
    const cx = WORLD.width / 2;
    const midY = 112;
    const lineGap = scale * 2;
    const style = { scale, colour: PALETTE.claude, outline: PALETTE.soot, shadow: Math.ceil(scale / 3), shadowColour: PALETTE.rust1, align: "center" as const };
    drawText(g, "FLAPPY", cx, midY - textHeight(scale) - lineGap / 2, style);
    drawText(g, "VIBES", cx, midY + lineGap / 2, style);

    const since = t - TITLE_SLAM_TIME;
    if (landed) {
      // Dust kicked out sideways from under the letters.
      for (let i = 0; i < 10; i++) {
        const life = since / 0.5;
        if (life >= 1) break;
        const dir = i % 2 === 0 ? -1 : 1;
        const x = cx + dir * (60 + life * (40 + i * 6));
        const y = midY + 36 - life * (6 + (i % 3) * 4) + (i % 4);
        g.fillStyle = i % 3 === 0 ? PALETTE.smog4 : PALETTE.smog3;
        g.fillRect(Math.round(x), Math.round(y), 2, 2);
      }
      if (since < 0.12) {
        g.fillStyle = `rgba(255, 255, 255, ${0.8 * (1 - since / 0.12)})`;
        g.fillRect(0, 0, WORLD.width, WORLD.height);
      }
      if (since > 0.5 && Math.floor(t * 2.5) % 2 === 0) {
        drawText(g, "PRESS ANY KEY", cx, 196, { colour: TERMINAL.green.text, align: "center" });
      }
    }
    if (!landed || since >= 0.35) return { x: 0, y: 0 };
    const size = 4 * (1 - since / 0.35);
    return { x: Math.round((Math.random() * 2 - 1) * size), y: Math.round((Math.random() * 2 - 1) * size) };
  }

  /** The factory wall behind the catwalk: soot panels, side girders and a blinking beacon. */
  function selectBackdrop(g: CanvasRenderingContext2D, t: number): void {
    g.fillStyle = PALETTE.soot;
    g.fillRect(0, 0, WORLD.width, WORLD.height);
    g.fillStyle = PALETTE.sootLight;
    for (let x = 12; x < WORLD.width; x += 24) g.fillRect(x, 0, 1, WORLD.height);
    for (let y = 30; y < WORLD.height; y += 60) g.fillRect(0, y, WORLD.width, 1);
    for (const x of [0, WORLD.width - 5]) {
      g.fillStyle = PALETTE.smog1;
      g.fillRect(x, 0, 5, WORLD.height);
      g.fillStyle = PALETTE.smog2;
      for (let y = 0; y < WORLD.height; y += 12) {
        for (let i = 0; i < 5; i++) {
          g.fillRect(x + i, y + i, 1, 1);
          g.fillRect(x + 4 - i, y + 6 + i, 1, 1);
        }
      }
    }
    // A red beacon on each girder, slowly pulsing.
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    g.fillStyle = `rgba(200, 48, 42, ${0.15 + 0.25 * pulse})`;
    g.fillRect(0, 46, 10, 6);
    g.fillRect(WORLD.width - 10, 46, 10, 6);
  }

  function header(g: CanvasRenderingContext2D): void {
    const r = { x: 6, y: 4, w: 228, h: 40 };
    plate(g, r);
    hazard(g, r.x + 3, r.y + r.h - 6, r.w - 6, 3);
    drawText(g, "SELECT LEVEL", WORLD.width / 2, r.y + 7, {
      scale: 2,
      colour: PALETTE.haze,
      shadow: 1,
      shadowColour: PALETTE.soot,
      align: "center",
    });
    drawText(g, "UP/DOWN + ENTER   1-5   CLICK", WORLD.width / 2, r.y + 23, { colour: PALETTE.smog4, align: "center" });
  }

  /** The grated walkway under a door, with railings in the gaps either side. */
  function catwalk(g: CanvasRenderingContext2D, door: Rect): void {
    const y = door.y + door.h + 2;
    g.fillStyle = PALETTE.smog2;
    g.fillRect(5, y, WORLD.width - 10, 3);
    g.fillStyle = PALETTE.soot;
    for (let x = 6; x < WORLD.width - 6; x += 3) g.fillRect(x, y + 1, 1, 1);
    g.fillStyle = PALETTE.smog3;
    g.fillRect(5, y, WORLD.width - 10, 1);
    for (const [x0, x1] of [[5, door.x - 3], [door.x + door.w + 3, WORLD.width - 5]]) {
      g.fillRect(x0, y - 11, x1 - x0, 1);
      g.fillRect(x0, y - 6, x1 - x0, 1);
      for (const px of [x0, x1 - 1]) g.fillRect(px, y - 11, 1, 11);
    }
  }

  function door(g: CanvasRenderingContext2D, level: LevelNumber, view: SelectView, t: number): void {
    const r = SELECT_LAYOUT.door(level);
    const { progress } = view;
    const unlocked = level <= progress.unlockedUpTo;
    if (unlocked) {
      // Unlocked doors glow.
      const glow = 0.35 + 0.2 * Math.sin(t * 2.5 + level);
      g.fillStyle = `rgba(201, 187, 85, ${glow})`;
      g.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    }
    // Frame, with a hazard-striped lintel.
    bevel(g, r, PALETTE.smog1, PALETTE.smog3, PALETTE.soot);
    rivets(g, { x: r.x, y: r.y + 4, w: r.w, h: r.h - 4 });
    hazard(g, r.x + 2, r.y + 2, r.w - 4, 3);

    // The stencilled door number.
    g.fillStyle = PALETTE.soot;
    g.fillRect(r.x + 5, r.y + 8, 20, 27);
    drawText(g, String(level), r.x + 15, r.y + 12, {
      scale: 4,
      colour: unlocked ? PALETTE.haze : PALETTE.smog3,
      align: "center",
    });

    // The blast door itself: a heavy leaf with a seam of interlocking teeth.
    const leaf = { x: r.x + 28, y: r.y + 7, w: r.w - 42, h: r.h - 10 };
    bevel(g, leaf, unlocked ? PALETTE.smog3 : PALETTE.smog2, PALETTE.smog4, PALETTE.smog1);
    const seam = leaf.x + Math.floor(leaf.w / 2);
    g.fillStyle = PALETTE.smog1;
    for (let y = leaf.y + 1; y < leaf.y + leaf.h - 1; y += 4) {
      g.fillRect(seam, y, 1, 2);
      g.fillRect(seam + 1, y + 2, 1, 2);
    }
    const mid = leaf.x + leaf.w / 2;
    const info = LEVEL_INFO[level];
    if (unlocked) {
      drawText(g, info.name, mid, leaf.y + 4, { colour: PALETTE.white, outline: PALETTE.soot, align: "center" });
      drawText(g, `BEST ${progress.best[level]}`, mid, leaf.y + 14, {
        scale: 2,
        colour: PALETTE.haze,
        outline: PALETTE.soot,
        align: "center",
      });
      if (level === 5 && progress.badge) g.drawImage(badge, leaf.x + leaf.w - badge.width - 3, leaf.y + 9);
    } else {
      g.drawImage(padlock, leaf.x + 6, leaf.y + 10);
      const tx = leaf.x + 20;
      drawText(g, LOCKED_NAME, tx, leaf.y + 5, { colour: PALETTE.smog4, outline: PALETTE.soot });
      drawText(g, `SCORE ${UNLOCK_SCORE} ON LEVEL ${level - 1}`, tx, leaf.y + 17, {
        colour: PALETTE.warning,
        outline: PALETTE.soot,
      });
    }

    // Status lamp: green when open, red when locked.
    const lampOn = view.cursor !== level || Math.floor(t * 4) % 2 === 0;
    g.fillStyle = PALETTE.soot;
    g.fillRect(r.x + r.w - 11, r.y + 9, 7, 7);
    g.fillStyle = unlocked
      ? lampOn ? PALETTE.code : PALETTE.codeDim
      : lampOn ? PALETTE.warning : PALETTE.warningDim;
    g.fillRect(r.x + r.w - 10, r.y + 10, 5, 5);
  }

  /** Blinking corner brackets around the highlighted door. */
  function cursorBrackets(g: CanvasRenderingContext2D, door: Rect, t: number): void {
    const x0 = door.x - 5;
    const y0 = door.y - 5;
    const x1 = door.x + door.w + 4;
    const y1 = door.y + door.h + 4;
    const len = 7;
    g.fillStyle = Math.floor(t * 3) % 2 === 0 ? PALETTE.white : PALETTE.haze;
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      g.fillRect(dx > 0 ? x : x - len + 1, y, len, 1);
      g.fillRect(x, dy > 0 ? y : y - len + 1, 1, len);
    }
  }

  function infoTerminal(g: CanvasRenderingContext2D, view: SelectView, t: number): void {
    const level = view.cursor;
    const unlocked = level <= view.progress.unlockedUpTo;
    const denied = !unlocked && view.deniedFor < DENIED_TIME;
    const tone = denied ? "red" : "green";
    const { text, dim } = TERMINAL[tone];
    terminal(g, { x: 8, y: 296, w: 224, h: 32 }, tone, (glass) => {
      const name = unlocked ? LEVEL_INFO[level].name : LOCKED_NAME;
      drawText(g, `> LEVEL ${level}: ${name}`, glass.x + 4, glass.y + 4, { colour: text });
      const line = unlocked
        ? `${LEVEL_INFO[level].brief}${cursorBlink(t)}`
        : denied
          ? `ACCESS DENIED${cursorBlink(t)}`
          : `LOCKED: SCORE ${UNLOCK_SCORE} ON LEVEL ${level - 1}`;
      drawText(g, `  ${line}`, glass.x + 4, glass.y + 13, { colour: denied ? text : dim });
    });
  }

  function confirmReset(g: CanvasRenderingContext2D, t: number): void {
    g.fillStyle = "rgba(0, 0, 0, 0.6)";
    g.fillRect(0, 0, WORLD.width, WORLD.height);
    const { text, dim, edge } = TERMINAL.red;
    terminal(g, { x: 24, y: 128, w: 192, h: 104 }, "red", (glass) => {
      g.fillStyle = edge;
      g.fillRect(glass.x, glass.y, glass.w, 11);
      const blink = Math.floor(t * 3) % 2 === 0;
      drawText(g, "!! WARNING !!", glass.x + glass.w / 2, glass.y + 3, {
        colour: blink ? PALETTE.white : PALETTE.haze,
        align: "center",
      });
      drawText(g, "> ERASE ALL PROGRESS?", glass.x + 6, glass.y + 18, { colour: text });
      drawText(g, "> UNLOCKS, BESTS AND BADGE", glass.x + 6, glass.y + 28, { colour: dim });
      drawText(g, `> THIS CAN'T BE UNDONE${cursorBlink(t)}`, glass.x + 6, glass.y + 38, { colour: dim });
    });
    button(g, SELECT_LAYOUT.confirmYes, "Y: YES", { fill: PALETTE.warning });
    button(g, SELECT_LAYOUT.confirmNo, "N: NO");
  }

  function drawSelect(g: CanvasRenderingContext2D, view: SelectView, t: number): void {
    selectBackdrop(g, t);
    header(g);
    for (const n of [1, 2, 3, 4, 5] as const) {
      const r = SELECT_LAYOUT.door(n);
      catwalk(g, r);
      door(g, n, view, t);
    }
    const sel = SELECT_LAYOUT.door(view.cursor);
    cursorBrackets(g, sel, t);
    // Claude waits on the catwalk beside the highlighted door.
    drawClaude(g, 4, sel.y + sel.h + 2 - 16, t);

    infoTerminal(g, view, t);
    button(g, SELECT_LAYOUT.mute, view.muted ? "M: UNMUTE" : "M: MUTE");
    // The reset switch: small, dim and out of the way, behind a hazard strip.
    const reset = SELECT_LAYOUT.reset;
    hazard(g, reset.x, reset.y + reset.h + 1, reset.w, 2);
    button(g, reset, "R: RESET", { fill: PALETTE.smog1, colour: "#a04038" });
    if (view.muted) {
      drawText(g, "SOUND OFF", SELECT_LAYOUT.mute.x + SELECT_LAYOUT.mute.w + 6, SELECT_LAYOUT.mute.y + 4, {
        colour: PALETTE.smog3,
      });
    }
    if (view.confirmingReset) confirmReset(g, t);
  }

  return { drawLoading, drawTitle, drawSelect };
}
