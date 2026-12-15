/**
 * Rusty factory pipes: shaded rust bodies with seams, rivets, bolted-on
 * patches and corrosion, caps at the gap, oily drips and steam leaks, plus
 * L4's green code overlay. Purely visual: it draws a pipe where its glitch
 * says to, and never touches the hitbox.
 */
import { WORLD } from "./sim/config";
import type { PipeState } from "./sim/simulation";
import { PALETTE as C, hash } from "./art";
import { steamPuffs } from "./background";

const CAP_H = 8;
const CAP_OVERHANG = 2;
const SEAM_GAP = 28;
const CODE_CELL = 4;

/** Rust shading across a pipe, as runs of [startColumn, width, colour]. */
function shadingBands(width: number): [number, number, string][] {
  const colourAt = (col: number) => {
    if (col === 0 || col === width - 1) return C.rust1;
    const f = col / (width - 1);
    if (f < 0.2) return C.rust4;
    if (f < 0.45) return C.rust3;
    if (f < 0.8) return C.rust2;
    return C.rust1;
  };
  const bands: [number, number, string][] = [];
  for (let col = 0; col < width; col++) {
    const colour = colourAt(col);
    const last = bands[bands.length - 1];
    if (last && last[2] === colour) last[1]++;
    else bands.push([col, 1, colour]);
  }
  return bands;
}

const bandCache = new Map<number, [number, number, string][]>();
function bands(width: number) {
  if (!bandCache.has(width)) bandCache.set(width, shadingBands(width));
  return bandCache.get(width)!;
}

function shaded(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  if (h <= 0) return;
  for (const [col, bw, colour] of bands(w)) {
    g.fillStyle = colour;
    g.fillRect(x + col, y, bw, h);
  }
}

/** A cap at the gap end of a pipe: wider, banded with bolts. */
function cap(g: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  const cw = w + CAP_OVERHANG * 2;
  const cx = x - CAP_OVERHANG;
  shaded(g, cx, y, cw, CAP_H);
  g.fillStyle = C.rust4;
  g.fillRect(cx, y, cw, 1);
  g.fillStyle = C.rust1;
  g.fillRect(cx, y + CAP_H - 1, cw, 1);
  for (let bx = cx + 3; bx < cx + cw - 2; bx += 5) {
    g.fillStyle = C.rust1;
    g.fillRect(bx, y + 4, 1, 1);
    g.fillStyle = C.rustSpot;
    g.fillRect(bx, y + 3, 1, 1);
  }
}

/**
 * Seams, rivets, patches and corrosion along a pipe body from `y0` to `y1`.
 * `anchor` is the body's gap end, so decoration stays put as the pipe moves.
 */
function decorate(g: CanvasRenderingContext2D, p: PipeState, x: number, y0: number, y1: number, anchor: number, side: number): void {
  const w = p.width;
  const dir = anchor <= y0 ? 1 : -1;
  for (let k = 0; ; k++) {
    const sy = anchor + dir * (SEAM_GAP * (k + 1) - 6);
    if (sy < y0 - SEAM_GAP || sy > y1 + SEAM_GAP) break;
    if (sy >= y0 && sy < y1) {
      g.fillStyle = C.rust1;
      g.fillRect(x, sy, w, 1);
      g.fillStyle = C.rust4;
      g.fillRect(x + 2, sy - 2, 1, 1);
      g.fillRect(x + w - 4, sy - 2, 1, 1);
      g.fillRect(x + 2, sy + 2, 1, 1);
      g.fillRect(x + w - 4, sy + 2, 1, 1);
    }
    // A bolted-on patch of grey plate.
    if (hash(p.id, k, side) < 0.4) {
      const px = x + 3 + Math.floor(hash(p.id, k, side + 10) * (w - 13));
      const py = sy + dir * 8 - (dir < 0 ? 8 : 0);
      if (py >= y0 && py + 8 <= y1) {
        g.fillStyle = C.smog2;
        g.fillRect(px, py, 9, 8);
        g.fillStyle = C.smog3;
        g.fillRect(px + 1, py + 1, 7, 6);
        g.fillStyle = C.smog4;
        for (const [dx, dy] of [[1, 1], [7, 1], [1, 6], [7, 6]]) g.fillRect(px + dx, py + dy, 1, 1);
        g.fillStyle = C.rust3;
        g.fillRect(px + 2, py + 5, 3, 1);
      }
    }
    // Rust blooms and green-grey corrosion.
    for (let i = 0; i < 4; i++) {
      const rx = x + 1 + Math.floor(hash(p.id, k * 7 + i, side + 20) * (w - 3));
      const ry = sy + dir * Math.floor(hash(p.id, k * 7 + i, side + 30) * SEAM_GAP);
      if (ry < y0 || ry >= y1 - 1) continue;
      const kind = hash(p.id, k * 7 + i, side + 40);
      g.fillStyle = kind < 0.5 ? C.rustSpot : kind < 0.8 ? C.patina : C.rust1;
      g.fillRect(rx, ry, kind < 0.3 ? 2 : 1, kind > 0.8 ? 2 : 1);
    }
  }
}

/** Oily drops forming on the top pipe's lip and falling through the gap. */
function drips(g: CanvasRenderingContext2D, p: PipeState, x: number, top: number, t: number): void {
  for (let i = 0; i < 2; i++) {
    const dx = x + 3 + Math.floor(hash(p.id, i, 50) * (p.width - 6));
    const u = (t / 1.8 + hash(p.id, i, 51)) % 1;
    g.fillStyle = C.drip;
    if (u < 0.45) {
      g.fillRect(dx, top, 1, u < 0.25 ? 1 : 2);
    } else {
      const fall = (u - 0.45) / 0.55;
      g.fillRect(dx, Math.round(top + 2 + fall * fall * 80), 1, 2);
    }
    g.fillStyle = C.rust1;
    g.fillRect(dx, top - 3, 1, 3);
  }
}

/** Green terminal code scrolling down a glitching pipe, denser the stronger the glitch. */
function codeOverlay(g: CanvasRenderingContext2D, p: PipeState, x: number, top: number, bottom: number, tick: number): void {
  const { intensity } = p.glitch;
  g.fillStyle = `rgba(0, 40, 12, ${0.45 * intensity})`;
  g.fillRect(x, 0, p.width, top);
  g.fillRect(x, bottom, p.width, WORLD.floorY - bottom);
  const scroll = Math.floor(tick / 4);
  for (let cy = 0; cy * CODE_CELL < WORLD.floorY; cy++) {
    const y = cy * CODE_CELL;
    if (y + CODE_CELL > top && y < bottom) continue;
    for (let cx = 0; cx * CODE_CELL < p.width - 1; cx++) {
      const r = hash(p.id, cx, cy - scroll);
      if (r > intensity * 0.7) continue;
      g.fillStyle = hash(p.id, cx, tick >> 2) < 0.5 ? C.code : C.codeDim;
      // Tiny glyphs: a bar, a dot pair, or a block.
      const glyph = Math.floor(hash(p.id, cx * 31, cy - scroll) * 3);
      const gx = x + cx * CODE_CELL;
      if (glyph === 0) g.fillRect(gx, y + 1, 3, 1);
      else if (glyph === 1) {
        g.fillRect(gx, y, 1, 1);
        g.fillRect(gx + 2, y + 2, 1, 1);
      } else g.fillRect(gx, y, 2, 3);
    }
  }
  // A torn scanline every so often.
  if (hash(p.id, tick >> 1, 7) < intensity * 0.4) {
    const ty = Math.floor(hash(p.id, tick, 8) * WORLD.floorY);
    g.fillStyle = C.code;
    g.fillRect(x - 3, ty, p.width + 6, 1);
  }
}

/** Draws one pipe pair. `t` is the ambient clock in seconds; `tick` the simulation step. */
export function drawPipe(g: CanvasRenderingContext2D, p: PipeState, t: number, tick: number): void {
  if (!p.glitch.visible) return;
  const x = Math.round(p.x) + p.glitch.offsetX;
  const top = Math.round(p.gapTop) + p.glitch.offsetY;
  const bottom = Math.round(p.gapBottom) + p.glitch.offsetY;

  // Top pipe reaches up past the screen; bottom pipe stands on the floor.
  shaded(g, x, 0, p.width, top - CAP_H);
  decorate(g, p, x, 0, top - CAP_H, top - CAP_H, 0);
  cap(g, x, top - CAP_H, p.width);
  shaded(g, x, bottom + CAP_H, p.width, WORLD.floorY - bottom - CAP_H);
  decorate(g, p, x, bottom + CAP_H, WORLD.floorY, bottom + CAP_H, 1);
  cap(g, x, bottom, p.width);

  drips(g, p, x, top, t);

  // A steam leak: from a valve on the bottom pipe, or a crack in the top one.
  if (hash(p.id, Math.floor(t / 1.7)) < 0.65) {
    if (p.id % 2 === 0 && bottom + 34 < WORLD.floorY - 6) {
      const vy = bottom + 30;
      g.fillStyle = C.smog3;
      g.fillRect(x + p.width, vy, 3, 4);
      steamPuffs(g, x + p.width + 4, vy, t * 1.4, hash(p.id, 3), 10, C.steam, 3);
    } else if (p.id % 2 === 1 && top - 40 > 8) {
      const vy = top - 40;
      g.fillStyle = C.soot;
      g.fillRect(x, vy, 2, 1);
      steamPuffs(g, x - 2, vy, t * 1.4, hash(p.id, 4), -10, C.steam, 3);
    }
  }

  if (p.glitch.intensity > 0) codeOverlay(g, p, x, top, bottom, tick);
}

/**
 * Light from GPT's cone catching the pipe edges below it: the caps' top
 * lips and the sides of the bottom pipes within the lit area.
 */
export function lightPipeEdges(
  g: CanvasRenderingContext2D,
  pipes: readonly PipeState[],
  coneX: number,
  coneTop: number,
  coneLength: number,
  halfWidthAt: (depth: number) => number,
  strength: number,
): void {
  g.fillStyle = C.white;
  for (const p of pipes) {
    if (!p.glitch.visible) continue;
    const x = Math.round(p.x) + p.glitch.offsetX;
    const capTop = Math.round(p.gapBottom) + p.glitch.offsetY;
    const depth = capTop - coneTop;
    if (depth < 0 || depth > coneLength) continue;
    const half = halfWidthAt(depth);
    const l = Math.max(x - CAP_OVERHANG, coneX - half);
    const r = Math.min(x + p.width + CAP_OVERHANG, coneX + half);
    if (r <= l) continue;
    const near = 1 - depth / coneLength;
    g.globalAlpha = strength * (0.5 + 0.5 * near);
    g.fillRect(l, capTop, r - l, 1);
    g.globalAlpha = strength * 0.35 * near;
    g.fillRect(l, capTop - 1, r - l, 1);
    g.fillRect(l, capTop + 1, r - l, 2);
    // Side edges of the pipe body, lit down to the end of the cone.
    g.globalAlpha = strength * 0.6 * near;
    const lit = Math.max(0, coneLength - depth);
    for (const ex of [x - CAP_OVERHANG, x + p.width + CAP_OVERHANG - 1]) {
      if (ex >= coneX - half && ex <= coneX + half) g.fillRect(ex, capTop, 1, Math.min(lit, CAP_H));
    }
  }
  g.globalAlpha = 1;
}
