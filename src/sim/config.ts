/** The five levels, by number. */
export type LevelNumber = 1 | 2 | 3 | 4 | 5;

/**
 * Each level adds at most one twist on top of its physics, chosen by `kind`.
 * L3–L5 parameters are placeholders until their own tickets tune them.
 */
export type Twist =
  | { kind: "none" }
  | { kind: "wind" }
  | { kind: "glitch" }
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
  { ...NORMAL_LEVEL, level: 3, twist: { kind: "wind" } },
  { ...NORMAL_LEVEL, level: 4, twist: { kind: "glitch" } },
  { ...NORMAL_LEVEL, level: 5, twist: { kind: "dual" }, flapperCount: 2 },
];

export function levelConfig(level: LevelNumber): LevelConfig {
  return LEVELS[level - 1];
}
