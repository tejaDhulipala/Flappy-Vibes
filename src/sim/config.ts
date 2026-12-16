/** The five levels, by number. */
export type LevelNumber = 1 | 2 | 3 | 4 | 5;

/** A [min, max] range a value is picked from at random. */
export type Range = readonly [min: number, max: number];

/**
 * L3's twist: sideways gusts that change how fast the world scrolls.
 * Headwinds slow it only partway, for long enough to fly a pipe or two at the
 * slower pace before it snaps back. Times are seconds; strengths are fractions
 * of the level's scroll speed when the gust is scheduled, so they follow L2's.
 */
export interface WindTwist {
  kind: "wind";
  /** How long before a gust its warning is announced. */
  warningTime: number;
  /** Calm time from the start of a run, or the end of a gust, to the next gust. */
  calmTime: Range;
  /** How long a gust blows. */
  gustDuration: Range;
  /** How much a headwind slows the scrolling. Keep it well under 1, which is a standstill. */
  headwindStrength: Range;
  /** How much a tailwind speeds the scrolling up. */
  tailwindStrength: Range;
}

/**
 * L4's twist. Two things happen to a pipe while it is far from the flapper:
 * its gap really jumps up or down, hitbox and all, and it flickers and jitters
 * on screen, which is only visual. To stay fair, every jump is over by the time
 * the pipe is `settleDistance` away, and the flicker and jitter fade to nothing
 * as it gets close. Distances are horizontal, in px.
 */
export interface GlitchTwist {
  kind: "glitch";
  /** Chance that a pipe's gap jumps at all. */
  jumpChance: number;
  /** Chance that a jumping gap jumps a second time. */
  secondJumpChance: number;
  /** How far a gap jumps, in gap lengths. */
  jumpSize: Range;
  /** Distance at or under which a pipe's gap never moves again. */
  settleDistance: number;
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
 * How a level gets harder as the score climbs. Every value here eases from the
 * level's starting value towards its limit, quickly at first and then ever
 * more slowly, and never passes it.
 */
export interface Ramp {
  /** The score at which the level is halfway to its limits. */
  halfwayScore: number;
  /** The hardest the level ever gets. `twist` must be the level's own kind. */
  limit: Pick<LevelConfig, "scrollSpeed" | "gapSize" | "pipeSpacing"> &
    Partial<Pick<LevelConfig, "maxGapShift" | "twist">>;
}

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
  /** How the level gets harder during a run. Without it, it never changes. */
  ramp?: Ramp;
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

/** L2, Normal: the plain game. L3–L5 are built from it, so changing it changes them too. */
const NORMAL_LEVEL = {
  level: 2,
  twist: { kind: "none" },
  flapperCount: 1,
  floorKills: true,
  ceilingStops: false,
  gravity: 900,
  flapStrength: 260,
  maxFallSpeed: 420,
  scrollSpeed: 83,
  gapSize: 90,
  pipeSpacing: 112,
  pipeWidth: 26,
  gapMargin: 40,
  maxGapShift: 90,
  ramp: { halfwayScore: 15, limit: { scrollSpeed: 172, gapSize: 64, pipeSpacing: 100 } },
} satisfies LevelConfig;

/** L1, Easy: slower than L2, ~30% wider gaps, gentler gravity, more space, safe bounds. */
const EASY_LEVEL: LevelConfig = {
  ...NORMAL_LEVEL,
  level: 1,
  floorKills: false,
  ceilingStops: true,
  gravity: 700,
  flapStrength: 230,
  maxFallSpeed: 360,
  scrollSpeed: 58,
  gapSize: 117,
  pipeSpacing: 136,
  gapMargin: 34,
  maxGapShift: 80,
  ramp: { halfwayScore: 15, limit: { scrollSpeed: 150, gapSize: 74, pipeSpacing: 115 } },
};

/**
 * A level above L2: L2 itself, ramp and all, plus a twist. `limit` is how far
 * the level's own challenge intensifies; everything else always follows L2.
 */
function aboveNormal(
  level: LevelNumber,
  twist: Twist,
  limit: Pick<Ramp["limit"], "twist" | "maxGapShift">,
  flapperCount = 1,
): LevelConfig {
  const ramp = { ...NORMAL_LEVEL.ramp, limit: { ...NORMAL_LEVEL.ramp.limit, ...limit } };
  return { ...NORMAL_LEVEL, level, twist, flapperCount, ramp };
}

/** Every level, in order. */
export const LEVELS: readonly LevelConfig[] = [
  EASY_LEVEL,
  NORMAL_LEVEL,
  aboveNormal(
    3,
    {
      kind: "wind",
      warningTime: 1.2,
      calmTime: [2.5, 4.5],
      gustDuration: [2.5, 4],
      headwindStrength: [0.3, 0.45],
      tailwindStrength: [0.25, 0.45],
    },
    {
      twist: {
        kind: "wind",
        warningTime: 1.2,
        calmTime: [1.3, 2.2],
        gustDuration: [2.5, 4],
        headwindStrength: [0.45, 0.6],
        tailwindStrength: [0.3, 0.5],
      },
    },
  ),
  aboveNormal(
    4,
    {
      kind: "glitch",
      jumpChance: 0.75,
      secondJumpChance: 0,
      jumpSize: [0.68, 1.35],
      settleDistance: 100,
      calmDistance: 30,
      fullDistance: 110,
      maxJitterX: 8,
      maxJitterY: 14,
      flickerChance: 0.25,
    },
    {
      twist: {
        kind: "glitch",
        jumpChance: 1,
        secondJumpChance: 0.8,
        jumpSize: [0.95, 1.35],
        settleDistance: 80,
        calmDistance: 22,
        fullDistance: 70,
        maxJitterX: 16,
        maxJitterY: 19,
        flickerChance: 0.6,
      },
    },
  ),
  aboveNormal(5, { kind: "dual" }, { maxGapShift: 115 }, 2),
];

export function levelConfig(level: LevelNumber): LevelConfig {
  return LEVELS[level - 1];
}

/** How far a level has ramped up at `score`: 0 at the start, nearing 1 but never passing it. */
export function difficultyAt(config: LevelConfig, score: number): number {
  return config.ramp ? 1 - 2 ** (-score / config.ramp.halfwayScore) : 0;
}

/** Eases every number (or range) `to` gives from its value in `from`; keeps everything else. */
function ease<T extends object>(from: T, to: Partial<T>, t: number): T {
  const mix = (a: number, b: number) => a + (b - a) * t;
  const eased = { ...from } as Record<string, unknown>;
  for (const [key, b] of Object.entries(to)) {
    const a = eased[key];
    if (typeof a === "number" && typeof b === "number") eased[key] = mix(a, b);
    else if (Array.isArray(a) && Array.isArray(b)) eased[key] = a.map((v: number, i) => mix(v, b[i]));
  }
  return eased as T;
}

/** The level as it plays at `score`, with its ramp applied. */
export function levelAt(config: LevelConfig, score: number): LevelConfig {
  if (!config.ramp) return config;
  const t = difficultyAt(config, score);
  const { twist, ...physics } = config.ramp.limit;
  return { ...ease(config, physics, t), twist: twist ? ease(config.twist, twist, t) : config.twist };
}
