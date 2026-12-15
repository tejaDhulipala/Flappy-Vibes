/** The five levels, by number. */
export type LevelNumber = 1 | 2 | 3 | 4 | 5;

/** A [min, max] range a value is picked from at random. */
export type Range = readonly [min: number, max: number];

/**
 * L3's twist: sideways gusts that change how fast the world scrolls.
 * A headwind subtracts its strength from the scroll speed (never below 0);
 * a tailwind adds it. Times are seconds, strengths px/s.
 */
export interface WindTwist {
  kind: "wind";
  /** How long before a gust its warning is announced. */
  warningTime: number;
  /** Calm time from the start of a run, or the end of a gust, to the next gust. */
  calmTime: Range;
  /** How long a gust blows. */
  gustDuration: Range;
  /** How much a headwind slows the scrolling. */
  headwindStrength: Range;
  /** How much a tailwind speeds the scrolling up. */
  tailwindStrength: Range;
}

/**
 * L4's twist: pipes flicker and jitter on screen, but only visually; their
 * hitboxes never move. Glitching is strongest far from the flapper and fades
 * to nothing as a pipe gets close. Distances are horizontal, in px.
 */
export interface GlitchTwist {
  kind: "glitch";
  /** Distance at or under which a pipe doesn't glitch at all. */
  calmDistance: number;
  /** Distance at or over which a pipe glitches at full intensity. */
  fullDistance: number;
  /** Largest sideways display jitter at full intensity. */
  maxJitterX: number;
  /** Largest vertical display jitter at full intensity. */
  maxJitterY: number;
  /** Chance per step that a pipe at full intensity flickers out of view. */
  flickerChance: number;
}

/**
 * Each level adds at most one twist on top of its physics, chosen by `kind`.
 * L5's `dual` twist has no parameters: it is the L2 baseline with two flappers.
 */
export type Twist =
  | { kind: "none" }
  | WindTwist
  | GlitchTwist
  | { kind: "dual" };

/**
 * Level configs are plain data: physics values for one level, plus its twist.
 * Units are low-res world pixels and seconds.
 */
export interface LevelConfig {
  level: LevelNumber;
  twist: Twist;
  /** How many flappers fly at once. */
  flapperCount: number;
  /** Whether touching the floor ends the run. If not, the flapper rests on it. */
  floorKills: boolean;
  /**
   * Whether the top of the screen stops the flapper. If not, it can fly
   * above the screen, where the top pipes still reach and block it.
   */
  ceilingStops: boolean;
  /** Downward acceleration, px/s². */
  gravity: number;
  /** Upward speed a flap sets, px/s. */
  flapStrength: number;
  /** Terminal falling speed, px/s. */
  maxFallSpeed: number;
  /** How fast pipes scroll right to left, px/s. */
  scrollSpeed: number;
  /** Vertical size of the opening in a pipe pair, px. */
  gapSize: number;
  /** Horizontal distance from one pipe pair to the next (left edge to left edge), px. */
  pipeSpacing: number;
  /** Width of a pipe, px. */
  pipeWidth: number;
  /** Smallest distance kept between a gap and the top of the screen or the floor, px. */
  gapMargin: number;
  /** Largest change in gap centre between one pipe pair and the next, px. */
  maxGapShift: number;
}

/** The fixed low-res world every level is played in. */
export const WORLD = {
  width: 240,
  height: 360,
  /** Top edge of the floor. */
  floorY: 328,
} as const;

/** Physics advances in steps of exactly this many seconds. */
export const FIXED_DT = 1 / 60;

/** Scoring this many in one run of level N unlocks N+1 (or the badge on L5). */
export const UNLOCK_SCORE = 15;

/** L2, Normal: the plain game at normal speed. L3–L5 build on it. */
export const NORMAL_LEVEL: LevelConfig = {
  level: 2,
  twist: { kind: "none" },
  flapperCount: 1,
  floorKills: true,
  ceilingStops: false,
  gravity: 900,
  flapStrength: 260,
  maxFallSpeed: 420,
  scrollSpeed: 60,
  gapSize: 90,
  pipeSpacing: 140,
  pipeWidth: 26,
  gapMargin: 40,
  maxGapShift: 90,
};

/** L1, Easy: slower, ~30% wider gaps, gentler gravity, more space, safe bounds. */
const EASY_LEVEL: LevelConfig = {
  ...NORMAL_LEVEL,
  level: 1,
  floorKills: false,
  ceilingStops: true,
  gravity: 700,
  flapStrength: 230,
  maxFallSpeed: 360,
  scrollSpeed: 42,
  gapSize: 117,
  pipeSpacing: 170,
  gapMargin: 34,
  maxGapShift: 80,
};

/** Every level, in order. */
export const LEVELS: readonly LevelConfig[] = [
  EASY_LEVEL,
  NORMAL_LEVEL,
  {
    ...NORMAL_LEVEL,
    level: 3,
    twist: {
      kind: "wind",
      warningTime: 1.2,
      calmTime: [2.5, 4.5],
      gustDuration: [2, 3.5],
      headwindStrength: [35, 75],
      tailwindStrength: [30, 55],
    },
  },
  {
    ...NORMAL_LEVEL,
    level: 4,
    twist: {
      kind: "glitch",
      calmDistance: 30,
      fullDistance: 110,
      maxJitterX: 6,
      maxJitterY: 10,
      flickerChance: 0.25,
    },
  },
  { ...NORMAL_LEVEL, level: 5, twist: { kind: "dual" }, flapperCount: 2 },
];

export function levelConfig(level: LevelNumber): LevelConfig {
  return LEVELS[level - 1];
}
