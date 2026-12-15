/**
 * Level configs are plain data: physics values for one level.
 * Units are low-res world pixels and seconds.
 */
export interface LevelConfig {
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

/** L2, Normal: the plain game at normal speed. */
export const NORMAL_LEVEL: LevelConfig = {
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
