/**
 * Shared framing for every menu and panel: CRT terminals with scanlines
 * (green for status, red for alerts), riveted steel control-panel plates,
 * hazard stripes and push buttons. All drawn in code on the low-res grid.
 */
import { PALETTE } from "./art";
import { drawText, textHeight } from "./font";
import type { LevelNumber } from "./sim/config";

/** A rectangle in low-res world pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const inRect = (r: Rect, x: number, y: number) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** Short names and one-line briefings for each level. */
export const LEVEL_INFO: Record<LevelNumber, { name: string; brief: string }> = {
  1: { name: "EASY", brief: "SLOW, WIDE GAPS, SAFE FLOOR" },
  2: { name: "NORMAL", brief: "THE PLAIN GAME. FLOOR KILLS" },
  3: { name: "WIND", brief: "HEADWINDS AND TAILWINDS" },
  4: { name: "GLITCH", brief: "PIPES GLITCH. HITBOXES DON'T" },
  5: { name: "TWO FLAPPERS", brief: "CLAUDE: SPACE   GPT: ↑" },
};

export type Tone = "green" | "red";

/** Colours of a terminal's screen and text, by tone. */
export const TERMINAL: Record<Tone, { screen: string; text: string; dim: string; edge: string }> = {
  green: { screen: "#06120a", text: PALETTE.code, dim: PALETTE.codeDim, edge: PALETTE.smog3 },
  red: { screen: "#1c0605", text: "#ff5a48", dim: "#8a2a22", edge: PALETTE.warning },
};

/** A flat box with a one-pixel highlight on the top and left and shadow on the bottom and right. */
export function bevel(g: CanvasRenderingContext2D, r: Rect, fill: string, light: string, dark: string): void {
  g.fillStyle = fill;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.fillStyle = light;
  g.fillRect(r.x, r.y, r.w, 1);
  g.fillRect(r.x, r.y, 1, r.h);
  g.fillStyle = dark;
  g.fillRect(r.x, r.y + r.h - 1, r.w, 1);
  g.fillRect(r.x + r.w - 1, r.y, 1, r.h);
}

/** A rivet in each corner of `r`, `inset` px in. */
export function rivets(g: CanvasRenderingContext2D, r: Rect, inset = 2): void {
  for (const x of [r.x + inset, r.x + r.w - inset - 2]) {
    for (const y of [r.y + inset, r.y + r.h - inset - 2]) {
      g.fillStyle = PALETTE.soot;
      g.fillRect(x, y, 2, 2);
      g.fillStyle = PALETTE.smog4;
      g.fillRect(x, y, 1, 1);
    }
  }
}

/** Yellow-and-black diagonal hazard stripes filling a strip. */
export function hazard(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, shift = 0): void {
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      g.fillStyle = Math.floor((px + py + shift) / 3) % 2 === 0 ? PALETTE.haze : PALETTE.soot;
      g.fillRect(x + px, y + py, 1, 1);
    }
  }
}

/** Darkens every other row of `r`, like a CRT. */
export function scanlines(g: CanvasRenderingContext2D, r: Rect, alpha = 0.28): void {
  g.fillStyle = `rgba(0, 0, 0, ${alpha})`;
  for (let y = r.y + 1; y < r.y + r.h; y += 2) g.fillRect(r.x, y, r.w, 1);
}

/** A riveted steel control-panel plate. */
export function plate(g: CanvasRenderingContext2D, r: Rect): void {
  g.fillStyle = PALETTE.soot;
  g.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
  bevel(g, r, PALETTE.smog2, PALETTE.smog3, PALETTE.smog1);
  rivets(g, r);
}

/**
 * A CRT terminal in a steel bezel. `content` draws onto the glass (given
 * the glass rect); scanlines and a glare line are laid over it afterwards.
 * Red terminals get a red bezel edge for alerts.
 */
export function terminal(g: CanvasRenderingContext2D, r: Rect, tone: Tone, content: (glass: Rect) => void): void {
  const colours = TERMINAL[tone];
  plate(g, r);
  g.fillStyle = colours.edge;
  g.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
  const glass = { x: r.x + 4, y: r.y + 4, w: r.w - 8, h: r.h - 8 };
  g.fillStyle = colours.screen;
  g.fillRect(glass.x, glass.y, glass.w, glass.h);
  g.save();
  g.beginPath();
  g.rect(glass.x, glass.y, glass.w, glass.h);
  g.clip();
  content(glass);
  g.restore();
  scanlines(g, glass);
  g.fillStyle = "rgba(255, 255, 255, 0.06)";
  g.fillRect(glass.x, glass.y + 1, glass.w, 1);
}

/** A blinking terminal cursor, `_` or nothing, at about 2.5 Hz. */
export const cursorBlink = (t: number) => (Math.floor(t * 2.5) % 2 === 0 ? "_" : " ");

/** A chunky control-panel push button with its label stencilled on. */
export function button(
  g: CanvasRenderingContext2D,
  r: Rect,
  label: string,
  opts: { fill?: string; colour?: string } = {},
): void {
  const { fill = PALETTE.smog2, colour = PALETTE.white } = opts;
  g.fillStyle = PALETTE.soot;
  g.fillRect(r.x, r.y + 1, r.w, r.h);
  bevel(g, { x: r.x, y: r.y, w: r.w, h: r.h - 1 }, fill, PALETTE.smog4, PALETTE.soot);
  drawText(g, label, r.x + r.w / 2, r.y + Math.floor((r.h - 1 - textHeight()) / 2), {
    align: "center",
    colour,
  });
}
