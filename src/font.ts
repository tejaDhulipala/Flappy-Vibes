/**
 * The chunky 3×5 pixel font every bit of text in the game is drawn with.
 * Glyphs are character grids in code. Once `loadFont` has run, text is
 * blitted from a pre-built glyph atlas (tinted once per colour); before
 * that, the loading screen's text is drawn pixel by pixel from the grids.
 */

const GLYPH_W = 3;
const GLYPH_H = 5;
/** Horizontal advance per character, in font pixels (glyph plus one pixel of spacing). */
const ADVANCE = GLYPH_W + 1;

const GLYPHS: Record<string, readonly string[]> = {
  A: [".X.", "X.X", "XXX", "X.X", "X.X"],
  B: ["XX.", "X.X", "XX.", "X.X", "XX."],
  C: [".XX", "X..", "X..", "X..", ".XX"],
  D: ["XX.", "X.X", "X.X", "X.X", "XX."],
  E: ["XXX", "X..", "XX.", "X..", "XXX"],
  F: ["XXX", "X..", "XX.", "X..", "X.."],
  G: [".XX", "X..", "X.X", "X.X", ".XX"],
  H: ["X.X", "X.X", "XXX", "X.X", "X.X"],
  I: ["XXX", ".X.", ".X.", ".X.", "XXX"],
  J: ["..X", "..X", "..X", "X.X", ".X."],
  K: ["X.X", "X.X", "XX.", "X.X", "X.X"],
  L: ["X..", "X..", "X..", "X..", "XXX"],
  M: ["X.X", "XXX", "XXX", "X.X", "X.X"],
  N: ["XX.", "X.X", "X.X", "X.X", "X.X"],
  O: [".X.", "X.X", "X.X", "X.X", ".X."],
  P: ["XXX", "X.X", "XXX", "X..", "X.."],
  Q: [".X.", "X.X", "X.X", "XX.", ".XX"],
  R: ["XX.", "X.X", "XX.", "X.X", "X.X"],
  S: [".XX", "X..", ".X.", "..X", "XX."],
  T: ["XXX", ".X.", ".X.", ".X.", ".X."],
  U: ["X.X", "X.X", "X.X", "X.X", "XXX"],
  V: ["X.X", "X.X", "X.X", "X.X", ".X."],
  W: ["X.X", "X.X", "XXX", "XXX", "X.X"],
  X: ["X.X", "X.X", ".X.", "X.X", "X.X"],
  Y: ["X.X", "X.X", ".X.", ".X.", ".X."],
  Z: ["XXX", "..X", ".X.", "X..", "XXX"],
  /** Lowercase y, only for the "yAI" sign. */
  y: ["...", "X.X", "X.X", ".X.", "X.."],
  "0": ["XXX", "X.X", "X.X", "X.X", "XXX"],
  "1": [".X.", "XX.", ".X.", ".X.", "XXX"],
  "2": ["XX.", "..X", ".X.", "X..", "XXX"],
  "3": ["XX.", "..X", ".X.", "..X", "XX."],
  "4": ["X.X", "X.X", "XXX", "..X", "..X"],
  "5": ["XXX", "X..", "XX.", "..X", "XX."],
  "6": [".XX", "X..", "XXX", "X.X", "XXX"],
  "7": ["XXX", "..X", ".X.", ".X.", ".X."],
  "8": ["XXX", "X.X", "XXX", "X.X", "XXX"],
  "9": ["XXX", "X.X", "XXX", "..X", "XX."],
  " ": ["...", "...", "...", "...", "..."],
  "!": [".X.", ".X.", ".X.", "...", ".X."],
  "?": ["XX.", "..X", ".X.", "...", ".X."],
  ".": ["...", "...", "...", "...", ".X."],
  ",": ["...", "...", "...", ".X.", "X.."],
  ":": ["...", ".X.", "...", ".X.", "..."],
  "-": ["...", "...", "XXX", "...", "..."],
  "+": ["...", ".X.", "XXX", ".X.", "..."],
  "/": ["..X", "..X", ".X.", "X..", "X.."],
  ">": ["X..", ".X.", "..X", ".X.", "X.."],
  "<": ["..X", ".X.", "X..", ".X.", "..X"],
  _: ["...", "...", "...", "...", "XXX"],
  "'": [".X.", ".X.", "...", "...", "..."],
  "(": [".X.", "X..", "X..", "X..", ".X."],
  ")": [".X.", "..X", "..X", "..X", ".X."],
  "=": ["...", "XXX", "...", "XXX", "..."],
  "*": ["X.X", ".X.", "XXX", ".X.", "X.X"],
  "%": ["X.X", "..X", ".X.", "X..", "X.X"],
  "#": ["X.X", "XXX", "X.X", "XXX", "X.X"],
  "↑": [".X.", "XXX", ".X.", ".X.", ".X."],
  "↓": [".X.", ".X.", ".X.", "XXX", ".X."],
  /** A solid block, for terminal cursors and progress bars. */
  "█": ["XXX", "XXX", "XXX", "XXX", "XXX"],
};

const CHARS = Object.keys(GLYPHS);
const glyphFor = (ch: string) => GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[" "];

/** White glyph atlas, one glyph per ADVANCE-wide cell; null until loaded. */
let atlas: HTMLCanvasElement | null = null;
const cellOf = new Map<string, number>();
const tinted = new Map<string, HTMLCanvasElement>();

/** Builds the glyph atlas. Text drawn after this is blitted rather than plotted. */
export function loadFont(): void {
  const c = document.createElement("canvas");
  c.width = CHARS.length * ADVANCE;
  c.height = GLYPH_H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  CHARS.forEach((ch, i) => {
    cellOf.set(ch, i);
    GLYPHS[ch].forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === "X") g.fillRect(i * ADVANCE + x, y, 1, 1);
    });
  });
  atlas = c;
  tinted.clear();
}

/** The atlas in one colour, built the first time that colour is used. */
function atlasIn(colour: string): HTMLCanvasElement {
  let c = tinted.get(colour);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = atlas!.width;
  c.height = atlas!.height;
  const g = c.getContext("2d")!;
  g.drawImage(atlas!, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = colour;
  g.fillRect(0, 0, c.width, c.height);
  tinted.set(colour, c);
  return c;
}

/** Width in px of `text` at `scale`. */
export const textWidth = (text: string, scale = 1) => Math.max(0, [...text].length * ADVANCE - 1) * scale;
/** Height in px of a line of text at `scale`. */
export const textHeight = (scale = 1) => GLYPH_H * scale;

/** Draws `text` with its top-left at (x, y), each font pixel `scale` px square. */
function plain(g: CanvasRenderingContext2D, text: string, x: number, y: number, scale: number, colour: string): void {
  const chars = [...text];
  if (atlas) {
    const src = atlasIn(colour);
    chars.forEach((ch, i) => {
      const cell = cellOf.get(ch) ?? cellOf.get(ch.toUpperCase());
      if (cell === undefined || ch === " ") return;
      g.drawImage(src, cell * ADVANCE, 0, GLYPH_W, GLYPH_H, x + i * ADVANCE * scale, y, GLYPH_W * scale, GLYPH_H * scale);
    });
    return;
  }
  g.fillStyle = colour;
  chars.forEach((ch, i) => {
    glyphFor(ch).forEach((row, gy) => {
      for (let gx = 0; gx < row.length; gx++) {
        if (row[gx] === "X") g.fillRect(x + (i * ADVANCE + gx) * scale, y + gy * scale, scale, scale);
      }
    });
  });
}

export interface TextStyle {
  scale?: number;
  colour?: string;
  /** Where `x` sits on the line. Default "left". */
  align?: "left" | "center" | "right";
  /** A 1px outline in this colour all round, or none. */
  outline?: string;
  /** A hard drop shadow this many px down and right, in `shadowColour`. */
  shadow?: number;
  shadowColour?: string;
}

/** Draws a line of text in the pixel font, snapped to whole pixels. */
export function drawText(g: CanvasRenderingContext2D, text: string, x: number, y: number, style: TextStyle = {}): void {
  const { scale = 1, colour = "#ffffff", align = "left", outline, shadow, shadowColour = "#000000" } = style;
  const w = textWidth(text, scale);
  const left = Math.round(align === "center" ? x - w / 2 : align === "right" ? x - w : x);
  const top = Math.round(y);
  g.imageSmoothingEnabled = false;
  if (shadow) plain(g, text, left + shadow, top + shadow, scale, shadowColour);
  if (outline) {
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      plain(g, text, left + dx, top + dy, scale, outline);
    }
  }
  plain(g, text, left, top, scale, colour);
}
