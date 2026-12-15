/**
 * Shared pixel-art building blocks: the palette, pixel sprites defined as
 * string grids, a tiny pixel font for factory signage, and helpers. Every
 * sprite is drawn in code; there are no image files.
 */

/**
 * The gloomy factory palette: smog greys and greens, soot black, rust,
 * sickly yellow haze and red warning lights. Claude's orange is the only
 * warm colour that isn't a warning.
 */
export const PALETTE = {
  soot: "#121413",
  sootLight: "#1c201e",
  smog1: "#2a302d",
  smog2: "#3b423e",
  smog3: "#555d57",
  smog4: "#78807a",
  smogGreen1: "#2d3a2f",
  smogGreen2: "#43543f",
  smogGreen3: "#5f7357",
  rust1: "#4a2414",
  rust2: "#6e3820",
  rust3: "#8e4f2c",
  rust4: "#a9683c",
  rustSpot: "#b5733a",
  patina: "#5a6b4c",
  haze: "#c9bb55",
  hazeDim: "#8f8640",
  warning: "#c8302a",
  warningDim: "#7a1c18",
  claude: "#d97757",
  claudeShade: "#b85f42",
  eye: "#000000",
  gpt: "#d8dcd6",
  gptShade: "#8d958f",
  white: "#f0f2e8",
  spark: "#fff3a0",
  sparkHot: "#ffffff",
  steam: "#b9c0b8",
  drip: "#6f7a4a",
  code: "#3cff6a",
  codeDim: "#1f8a3a",
  tailwind: "#4caf50",
  tailwindDim: "#2c6e30",
} as const;

/** A cheap repeatable hash in [0, 1), so decoration is stable without storing state. */
export function hash(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Blends two #rrggbb colours; t = 0 gives `a`, 1 gives `b`. */
export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => {
    const ca = (pa >> shift) & 255;
    const cb = (pb >> shift) & 255;
    return Math.round(ca + (cb - ca) * t);
  };
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

export type Sprite = HTMLCanvasElement;

/** Turns a grid of characters into a sprite; `.` is transparent. */
export function makeSprite(rows: readonly string[], colours: Record<string, string>): Sprite {
  const c = document.createElement("canvas");
  c.width = rows[0].length;
  c.height = rows.length;
  const g = c.getContext("2d")!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const colour = colours[row[x]];
      if (!colour) continue;
      g.fillStyle = colour;
      g.fillRect(x, y, 1, 1);
    }
  });
  return c;
}

/**
 * The Claude mascot, 16×12 to match its hitbox: a wide orange body, two
 * black square eyes, a small arm on each side and four short legs. It never
 * tilts; only the legs move.
 */
const CLAUDE_BODY = [
  "..OOOOOOOOOOOO..",
  "..OOOOOOOOOOOO..",
  "..OOOOOOOOOOOO..",
  "OOOOKKOOOOKKOOOO",
  "OOOOKKOOOOKKOOOO",
  "..OOOOOOOOOOOO..",
  "..OOOOOOOOOOOO..",
  "..DDDDDDDDDDDD..",
];
const BLANK_ROW = "................";
const CLAUDE_LEGS = {
  /** Legs hanging straight down. */
  idle: ["...O.O....O.O...", "...O.O....O.O...", "...O.O....O.O...", BLANK_ROW],
  /** First half of a kick: legs swing back. */
  kickBack: ["...O.O....O.O...", "..O.O....O.O....", ".O.O....O.O.....", BLANK_ROW],
  /** Second half: legs snap forward and tuck up. */
  kickForward: ["...O.O....O.O...", "....O.O....O.O..", BLANK_ROW, BLANK_ROW],
};
export type ClaudePose = keyof typeof CLAUDE_LEGS;

export function claudeSprites(): Record<ClaudePose, Sprite> {
  const colours = { O: PALETTE.claude, D: PALETTE.claudeShade, K: PALETTE.eye };
  const pose = (p: ClaudePose) => makeSprite([...CLAUDE_BODY, ...CLAUDE_LEGS[p]], colours);
  return { idle: pose("idle"), kickBack: pose("kickBack"), kickForward: pose("kickForward") };
}

/**
 * The GPT flapper: a 12×12 parody of the knot logo. It's an interlaced ring,
 * but with one loop come undone and poking out at the top right, so it's
 * obviously a knockoff and never the real mark.
 */
export function gptSprite(): Sprite {
  return makeSprite(
    [
      "....PPPP..PP",
      "..PP.PP.PP.P",
      ".P..P..P..P.",
      ".P.P.SS.P.P.",
      "P.P.S..S.P.P",
      "PP.S....S.PP",
      "PP.S....S.PP",
      "P.P.S..S.P.P",
      ".P.P.SS.P.P.",
      ".P..P..P..P.",
      "..PP.PP.PP..",
      "....PPPP....",
    ],
    { P: PALETTE.gpt, S: PALETTE.gptShade },
  );
}

/** The orange pixel asterisk Claude drops on every flap, 5×5. */
export const ASTERISK_SIZE = 5;
export function asteriskSprite(): Sprite {
  return makeSprite(["O.O.O", ".OOO.", "OOOOO", ".OOO.", "O.O.O"], { O: PALETTE.claude });
}

/** A 3×5 pixel font, just big enough for the factory's signage. */
const GLYPHS: Record<string, readonly string[]> = {
  A: [".X.", "X.X", "XXX", "X.X", "X.X"],
  E: ["XXX", "X..", "XX.", "X..", "XXX"],
  G: [".XX", "X..", "X.X", "X.X", ".XX"],
  I: ["XXX", ".X.", ".X.", ".X.", "XXX"],
  K: ["X.X", "X.X", "XX.", "X.X", "X.X"],
  L: ["X..", "X..", "X..", "X..", "XXX"],
  R: ["XX.", "X.X", "XX.", "X.X", "X.X"],
  S: [".XX", "X..", ".X.", "..X", "XX."],
  T: ["XXX", ".X.", ".X.", ".X.", ".X."],
  y: ["...", "X.X", "X.X", ".X.", "X.."],
  " ": ["...", "...", "...", "...", "..."],
};

/** Width in px of `text` drawn with `pixelText` at `scale`. */
export const pixelTextWidth = (text: string, scale: number) => (text.length * 4 - 1) * scale;

/** Draws signage text in the pixel font, each font pixel `scale` px square. */
export function pixelText(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  scale: number,
  colour: string,
): void {
  g.fillStyle = colour;
  [...text].forEach((ch, i) => {
    const glyph = GLYPHS[ch] ?? GLYPHS[" "];
    glyph.forEach((row, gy) => {
      for (let gx = 0; gx < row.length; gx++) {
        if (row[gx] === "X") g.fillRect(x + (i * 4 + gx) * scale, y + gy * scale, scale, scale);
      }
    });
  });
}
