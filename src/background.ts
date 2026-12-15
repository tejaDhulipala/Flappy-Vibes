/**
 * The factory backdrop: a smoggy sky plus three layers scrolling at
 * different speeds (far skyline, mid assembly line, near conveyor floor),
 * with per-level lighting that gets darker and redder from L1 to L5.
 * Purely visual; it only reads the scroll distance and the clock.
 */
import { WORLD, type LevelNumber } from "./sim/config";
import { PALETTE as C, hash, makeSprite, mix, type Sprite } from "./art";
import { drawText, textWidth } from "./font";

/** How each level is lit, from a bright daytime shift to a night shift lit by alarms. */
interface Lighting {
  skyTop: string;
  skyBottom: string;
  /** How strongly the far skyline fades into the smog. */
  farHaze: number;
  /** Colour laid over the backdrop and pipes to darken them; null for none. */
  shade: string | null;
  /** Opacity of the searchlight beams. */
  beam: number;
  /** Colour of lit windows on the skyline. */
  window: string;
  /** 0 (none) to 1: how hard the red alarm lights pulse. */
  alarm: number;
}

const LIGHTING: Record<LevelNumber, Lighting> = {
  1: { skyTop: "#9a9b78", skyBottom: "#cbc17c", farHaze: 0.45, shade: null, beam: 0.05, window: C.hazeDim, alarm: 0 },
  2: { skyTop: "#6c725f", skyBottom: "#a29b67", farHaze: 0.4, shade: "rgba(16,18,14,0.14)", beam: 0.08, window: C.haze, alarm: 0 },
  3: { skyTop: "#4a524b", skyBottom: "#7a6c50", farHaze: 0.35, shade: "rgba(32,14,10,0.24)", beam: 0.11, window: C.haze, alarm: 0.15 },
  4: { skyTop: "#2a302e", skyBottom: "#553c34", farHaze: 0.3, shade: "rgba(38,8,8,0.34)", beam: 0.14, window: "#c8703a", alarm: 0.5 },
  5: { skyTop: "#120e10", skyBottom: "#46181a", farHaze: 0.25, shade: "rgba(50,0,4,0.44)", beam: 0.17, window: C.warning, alarm: 1 },
};

/** Parallax: how far each layer moves per pixel the pipes scroll. */
const FAR_SPEED = 0.12;
const MID_SPEED = 0.4;
const FAR_W = 480;
const MID_W = 360;

const BEAM_LENGTH = 220;

interface Anchor {
  x: number;
  y: number;
  id: number;
}

/** Things on the far layer that move every frame. */
const SMOKESTACKS: Anchor[] = [
  { x: 44, y: 112, id: 1 },
  { x: 236, y: 128, id: 2 },
  { x: 392, y: 104, id: 3 },
];
const SEARCHLIGHTS: Anchor[] = [
  { x: 196, y: 190, id: 4 },
  { x: 446, y: 178, id: 5 },
];
const YAI_SIGN = { x: 96, y: 116, w: 62, h: 30 };
const GRAK_SCREEN = { x: 286, y: 98, w: 62, h: 54 };

/** Things on the mid layer that move every frame. */
const WELDER_TIPS: Anchor[] = [
  { x: 52, y: 283, id: 11 },
  { x: 142, y: 280, id: 12 },
  { x: 250, y: 284, id: 13 },
];
const VENTS: Anchor[] = [
  { x: 166, y: 246, id: 21 },
  { x: 344, y: 238, id: 22 },
];
const BEACONS: Anchor[] = [
  { x: 92, y: 201, id: 31 },
  { x: 300, y: 201, id: 32 },
];
const ROBOT_XS = [26, 72, 116, 226, 272, 318];
const BELT_Y = 298;

/**
 * Pixel steam: rounded puffs that rise, swell and fade on a loop.
 * `drift` pushes them sideways (px over a puff's life).
 */
export function steamPuffs(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number,
  phase: number,
  drift: number,
  colour: string = C.steam,
  size = 4,
): void {
  g.fillStyle = colour;
  for (let k = 0; k < 4; k++) {
    const age = (t * 0.7 + phase + k / 4) % 1;
    const px = Math.round(x + drift * age);
    const py = Math.round(y - age * 22);
    const r = Math.max(1, Math.round(1 + age * size));
    g.globalAlpha = (1 - age) * 0.55;
    g.fillRect(px - r, py - r + 1, r * 2, r * 2 - 2);
    g.fillRect(px - r + 1, py - r, r * 2 - 2, r * 2);
  }
  g.globalAlpha = 1;
}

/** Welding sparks: a crackling fan of hot pixels that comes and goes in bursts. */
function sparks(g: CanvasRenderingContext2D, x: number, y: number, t: number, id: number): void {
  const cycle = Math.floor(t * 7 + id * 3);
  if (hash(id, cycle) > 0.55) return;
  g.fillStyle = C.sparkHot;
  g.fillRect(x, y, 1, 1);
  for (let i = 0; i < 7; i++) {
    const a = 0.2 + hash(id, cycle, i) * (Math.PI - 0.4);
    const d = 1 + hash(id, cycle, i + 40) * 7;
    g.fillStyle = i % 2 ? C.spark : C.haze;
    g.fillRect(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d * 0.8), 1, 1);
  }
}

/** A pixel ring, drawn one point per degree step. */
function ring(g: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  for (let a = 0; a < Math.PI * 2; a += 0.08) {
    g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
  }
}

/** A 1px pixel line, stepped point by point. */
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) {
    g.fillRect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 1, 1);
  }
}

function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

/** The distant skyline: blocky factory halls, smokestacks, the yAI billboard and the Grak screen. */
function buildFar(): { canvas: HTMLCanvasElement; litWindows: { x: number; y: number }[] } {
  const [c, g] = newCanvas(FAR_W, WORLD.floorY);
  const litWindows: { x: number; y: number }[] = [];
  // Back row of halls.
  for (let x = 0; x < FAR_W; ) {
    const w = 26 + Math.floor(hash(x, 1) * 40);
    const top = 170 + Math.floor(hash(x, 2) * 60);
    g.fillStyle = C.smog2;
    g.fillRect(x, top, Math.min(w, FAR_W - x), WORLD.floorY - top);
    // Sawtooth factory roof on some halls.
    if (hash(x, 3) < 0.5) {
      for (let s = 0; s + 8 <= w && x + s + 8 <= FAR_W; s += 8) {
        for (let i = 0; i < 6; i++) g.fillRect(x + s + i, top - 6 + i, 1, 6 - i);
      }
    }
    // Windows: a grid of slits, some lit (recoloured per level when drawn).
    g.fillStyle = C.smog1;
    for (let wy = top + 6; wy < WORLD.floorY - 10; wy += 6) {
      for (let wx = x + 3; wx < x + w - 3 && wx < FAR_W - 2; wx += 5) {
        g.fillRect(wx, wy, 2, 2);
        if (hash(wx, wy, 9) < 0.12) litWindows.push({ x: wx, y: wy });
      }
    }
    x += w;
  }
  // Smokestacks with rust bands.
  for (const s of SMOKESTACKS) {
    g.fillStyle = C.smog1;
    g.fillRect(s.x - 4, s.y, 9, WORLD.floorY - s.y);
    g.fillStyle = C.rust1;
    for (let y = s.y + 6; y < 220; y += 14) g.fillRect(s.x - 4, y, 9, 2);
    g.fillStyle = C.smog3;
    g.fillRect(s.x - 5, s.y, 11, 2);
  }
  // The yAI billboard frame on two struts (its neon is drawn live so it can flicker).
  const b = YAI_SIGN;
  g.fillStyle = C.smog1;
  g.fillRect(b.x + 10, b.y + b.h, 3, 60);
  g.fillRect(b.x + b.w - 13, b.y + b.h, 3, 60);
  g.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
  g.fillStyle = C.soot;
  g.fillRect(b.x, b.y, b.w, b.h);
  // The Grak screen: a ring with a bent slash, parodying the real mark.
  const s = GRAK_SCREEN;
  g.fillStyle = C.smog1;
  g.fillRect(s.x + s.w / 2 - 2, s.y + s.h, 4, 40);
  g.fillRect(s.x - 2, s.y - 2, s.w + 4, s.h + 4);
  g.fillStyle = C.smogGreen1;
  g.fillRect(s.x, s.y, s.w, s.h);
  g.fillStyle = C.smog4;
  const cx = s.x + s.w / 2;
  ring(g, cx, s.y + 20, 11);
  line(g, cx - 12, s.y + 34, cx + 1, s.y + 20);
  line(g, cx + 1, s.y + 20, cx - 2, s.y + 14);
  line(g, cx - 2, s.y + 14, cx + 12, s.y + 4);
  drawText(g, "GRAK", cx - textWidth("GRAK", 2) / 2, s.y + 38, { scale: 2, colour: C.smog4 });
  g.fillStyle = "rgba(0,0,0,0.3)";
  for (let y = s.y; y < s.y + s.h; y += 2) g.fillRect(s.x, y, s.w, 1);
  // Searchlight housings on the roofs.
  for (const l of SEARCHLIGHTS) {
    g.fillStyle = C.smog1;
    g.fillRect(l.x - 3, l.y, 7, 4);
    g.fillRect(l.x - 1, l.y + 4, 3, WORLD.floorY - l.y);
    g.fillStyle = C.smog4;
    g.fillRect(l.x - 2, l.y - 1, 5, 1);
  }
  return { canvas: c, litWindows };
}

/** A Tesler robot: humanoid shell with a red, deliberately broken T on its chest. */
function robotSprites(): Sprite[] {
  const body = [
    "....HHH....",
    ".BBBBBBBBB.",
    "B.BTTTTTB.B",
    "B.BTBTBTB.B",
    "B.BBBTBBB.B",
    "B.BBBBBBB.B",
    "B.BBBTBBB.B",
    "B..BBBBB..B",
    "G..BBBBB..G",
    "...BBBBB...",
    "...BB.BB...",
    "...BB.BB...",
    "...BB.BB...",
    "...BB.BB...",
    "...BB.BB...",
    "...BB.BB...",
    "...BB.BB...",
    "..BBB.BBB..",
  ];
  const head = ["...HHHHH...", "...HVVVH...", "...HHHHH..."];
  const headless = ["...........", "...........", "..........."];
  const colours = { H: C.smog3, V: C.warning, B: C.smog2, T: C.warning, G: C.smog4 };
  return [makeSprite([...head, ...body], colours), makeSprite([...headless, ...body], colours)];
}

/** The assembly line: gantry, welding arms, conveyor of Tesler robots, vents and the TESLER banner. */
function buildMid(): HTMLCanvasElement {
  const [c, g] = newCanvas(MID_W, WORLD.floorY);
  // Gantry beam with rivets and truss.
  g.fillStyle = C.smog1;
  g.fillRect(0, 196, MID_W, 10);
  g.fillStyle = C.smog3;
  for (let x = 2; x < MID_W; x += 6) g.fillRect(x, 198, 1, 1);
  g.fillStyle = C.soot;
  g.fillRect(0, 206, MID_W, 1);
  g.fillStyle = C.smog1;
  for (let x = 0; x < MID_W; x += 12) {
    line(g, x, 207, x + 6, 213);
    line(g, x + 6, 213, x + 12, 207);
  }
  g.fillRect(0, 213, MID_W, 2);
  // Support columns.
  for (const x of [0, 180]) {
    g.fillStyle = C.sootLight;
    g.fillRect(x, 196, 6, WORLD.floorY - 196);
    g.fillStyle = C.rust1;
    for (let y = 220; y < WORLD.floorY; y += 18) g.fillRect(x, y, 6, 2);
  }
  // TESLER banner hanging from the gantry.
  g.fillStyle = C.smog1;
  g.fillRect(208, 215, 1, 4);
  g.fillRect(256, 215, 1, 4);
  g.fillStyle = C.warningDim;
  g.fillRect(198, 219, 70, 16);
  drawText(g, "TESLER", 233 - textWidth("TESLER", 2) / 2, 222, { scale: 2, colour: C.smog4 });
  // Welding arms: down from the gantry, then angled to the tip.
  for (const tip of WELDER_TIPS) {
    const baseX = tip.x + 14;
    g.fillStyle = C.sootLight;
    g.fillRect(baseX - 2, 215, 5, 3);
    g.fillRect(baseX - 1, 218, 3, 36);
    g.fillStyle = C.smog3;
    g.fillRect(baseX - 2, 254, 4, 4);
    g.fillStyle = C.sootLight;
    line(g, baseX, 256, tip.x + 1, tip.y - 1);
    line(g, baseX + 1, 256, tip.x + 2, tip.y - 1);
  }
  // Steam vents rising from the floor.
  for (const v of VENTS) {
    g.fillStyle = C.smog1;
    g.fillRect(v.x - 3, v.y + 2, 7, WORLD.floorY - v.y);
    g.fillStyle = C.rust2;
    g.fillRect(v.x - 4, v.y, 9, 3);
  }
  // Assembly-line conveyor and its legs.
  g.fillStyle = C.sootLight;
  for (let x = 10; x < MID_W; x += 30) g.fillRect(x, BELT_Y + 6, 3, WORLD.floorY - BELT_Y);
  g.fillStyle = C.smog1;
  g.fillRect(0, BELT_Y, MID_W, 6);
  g.fillStyle = C.smog3;
  for (let x = 0; x < MID_W; x += 5) g.fillRect(x, BELT_Y + 2, 2, 2);
  // Robots on the line; a few are still missing their heads.
  const robots = robotSprites();
  ROBOT_XS.forEach((x, i) => {
    const sprite = robots[hash(i, 77) < 0.3 ? 1 : 0];
    g.drawImage(sprite, x, BELT_Y - sprite.height);
  });
  return c;
}

/** Sky gradient in hard pixel bands, one per level, built on first use. */
function buildSky(light: Lighting): HTMLCanvasElement {
  const [c, g] = newCanvas(WORLD.width, WORLD.floorY);
  const bands = 12;
  const bandH = Math.ceil(WORLD.floorY / bands);
  for (let i = 0; i < bands; i++) {
    g.fillStyle = mix(light.skyTop, light.skyBottom, i / (bands - 1));
    g.fillRect(0, i * bandH, WORLD.width, bandH);
  }
  return c;
}

export interface Background {
  /** Draws the sky, far skyline and mid assembly line, with their live effects. */
  drawBack(g: CanvasRenderingContext2D, level: LevelNumber, scroll: number, t: number): void;
  /** Draws the near layer: the conveyor floor, moving at full scroll speed. */
  drawFloor(g: CanvasRenderingContext2D, scroll: number): void;
  /** Lays the level's lighting over everything drawn so far. */
  drawShade(g: CanvasRenderingContext2D, level: LevelNumber, t: number): void;
}

export function createBackground(): Background {
  const { canvas: far, litWindows } = buildFar();
  const mid = buildMid();
  const skies = new Map<LevelNumber, HTMLCanvasElement>();
  const sky = (level: LevelNumber) => {
    if (!skies.has(level)) skies.set(level, buildSky(LIGHTING[level]));
    return skies.get(level)!;
  };

  /** Calls `fn` with each on-screen x for a point at `x` on a layer tile `w` wide, scrolled by `offset`. */
  function eachCopy(x: number, w: number, offset: number, margin: number, fn: (sx: number) => void): void {
    for (let sx = x - offset; sx < WORLD.width + margin; sx += w) if (sx > -margin) fn(sx);
  }

  function tile(g: CanvasRenderingContext2D, layer: HTMLCanvasElement, offset: number): void {
    for (let x = -offset; x < WORLD.width; x += layer.width) g.drawImage(layer, x, 0);
  }

  function drawBack(g: CanvasRenderingContext2D, level: LevelNumber, scroll: number, t: number): void {
    const light = LIGHTING[level];
    g.drawImage(sky(level), 0, 0);

    // Far layer.
    const farOff = Math.floor(scroll * FAR_SPEED) % FAR_W;
    for (const s of SMOKESTACKS) {
      eachCopy(s.x, FAR_W, farOff, 30, (x) => steamPuffs(g, x, s.y - 2, t * 0.6, s.id * 0.37, -18, C.smog3, 6));
    }
    tile(g, far, farOff);
    // Lit windows: a fixed few of the skyline's window slits, coloured for the shift.
    g.fillStyle = light.window;
    for (const w of litWindows) eachCopy(w.x, FAR_W, farOff, 2, (x) => g.fillRect(x, w.y, 2, 2));
    // yAI neon, which buzzes and flickers.
    const flicker = hash(Math.floor(t * 9), 99) < 0.12;
    eachCopy(YAI_SIGN.x, FAR_W, farOff, YAI_SIGN.w, (x) => {
      const w = textWidth("yAI", 4);
      drawText(g, "yAI", x + (YAI_SIGN.w - w) / 2, YAI_SIGN.y + 3, { scale: 4, colour: flicker ? C.hazeDim : C.haze });
    });
    // Smokestack warning lights blink.
    if (Math.floor(t * 1.5) % 2 === 0) {
      g.fillStyle = C.warning;
      for (const s of SMOKESTACKS) eachCopy(s.x, FAR_W, farOff, 2, (x) => g.fillRect(x - 1, s.y - 2, 2, 2));
    }
    // Smog pushes the far layer back.
    g.globalAlpha = light.farHaze;
    g.fillStyle = light.skyBottom;
    g.fillRect(0, 0, WORLD.width, WORLD.floorY);
    g.globalAlpha = 1;

    // Searchlights sweep the smog, drawn as stepped pixel rows.
    g.fillStyle = `rgba(255, 246, 200, ${light.beam})`;
    for (const l of SEARCHLIGHTS) {
      eachCopy(l.x, FAR_W, farOff, 120, (bx) => {
        const lean = Math.sin(t * 0.45 + l.id * 1.7) * 0.7;
        for (let dy = 1; dy < BEAM_LENGTH; dy += 1) {
          const half = 1 + Math.floor(dy * 0.11);
          g.fillRect(Math.round(bx + dy * lean) - half, l.y - dy, half * 2 + 1, 1);
        }
      });
    }

    // Mid layer.
    const midOff = Math.floor(scroll * MID_SPEED) % MID_W;
    tile(g, mid, midOff);
    for (const v of VENTS) {
      eachCopy(v.x, MID_W, midOff, 20, (x) => {
        if (hash(v.id, Math.floor(t / 2)) < 0.7) steamPuffs(g, x, v.y - 2, t, v.id * 0.21, 6);
      });
    }
    for (const w of WELDER_TIPS) eachCopy(w.x, MID_W, midOff, 10, (x) => sparks(g, x, w.y, t, w.id));
    if (light.alarm > 0) {
      const on = Math.sin(t * 6) > 0;
      for (const b of BEACONS) {
        eachCopy(b.x, MID_W, midOff, 8, (x) => {
          g.fillStyle = on ? C.warning : C.warningDim;
          g.fillRect(x - 1, b.y - 2, 3, 3);
          if (on) {
            g.globalAlpha = 0.35 * light.alarm;
            g.fillRect(x - 4, b.y - 5, 9, 9);
            g.globalAlpha = 1;
          }
        });
      }
    }
  }

  function drawFloor(g: CanvasRenderingContext2D, scroll: number): void {
    const y = WORLD.floorY;
    const off = Math.floor(scroll);
    g.fillStyle = C.soot;
    g.fillRect(0, y, WORLD.width, WORLD.height - y);
    // Belt surface with moving slats.
    g.fillStyle = C.smog1;
    g.fillRect(0, y, WORLD.width, 4);
    g.fillStyle = C.smog3;
    g.fillRect(0, y, WORLD.width, 1);
    g.fillStyle = C.sootLight;
    for (let x = -(off % 8); x < WORLD.width; x += 8) g.fillRect(x, y + 1, 1, 3);
    // Hazard stripes.
    for (let x = -(off % 8) - 8; x < WORLD.width; x += 8) {
      for (let i = 0; i < 4; i++) {
        g.fillStyle = C.hazeDim;
        g.fillRect(x + i, y + 5 + i, 4, 1);
      }
    }
    g.fillStyle = C.soot;
    g.fillRect(0, y + 9, WORLD.width, 1);
    // Rollers.
    for (let x = -(off % 16); x < WORLD.width + 16; x += 16) {
      g.fillStyle = C.smog2;
      g.fillRect(x + 2, y + 12, 8, 8);
      g.fillRect(x + 3, y + 11, 6, 10);
      g.fillStyle = C.smog4;
      g.fillRect(x + 4, y + 13, 2, 1);
      g.fillStyle = C.sootLight;
      g.fillRect(x + 5, y + 15, 2, 2);
    }
    g.fillStyle = C.rust1;
    g.fillRect(0, y + 24, WORLD.width, 2);
  }

  function drawShade(g: CanvasRenderingContext2D, level: LevelNumber, t: number): void {
    const light = LIGHTING[level];
    if (light.shade) {
      g.fillStyle = light.shade;
      g.fillRect(0, 0, WORLD.width, WORLD.height);
    }
    if (light.alarm > 0) {
      // The whole floor throbs red with the alarms.
      const pulse = (Math.sin(t * 6) + 1) / 2;
      g.fillStyle = `rgba(200, 30, 30, ${0.09 * light.alarm * pulse})`;
      g.fillRect(0, 0, WORLD.width, WORLD.height);
    }
  }

  return { drawBack, drawFloor, drawShade };
}
