/**
 * The simulation: all game rules, with no DOM or canvas.
 *
 * Create it from a level config and a seed, then advance it one fixed
 * timestep (FIXED_DT) at a time with that step's flap inputs. Each step
 * returns the events that happened during it; `state` is a read-only
 * snapshot of the world.
 */
import { FIXED_DT, WORLD, type GlitchTwist, type LevelConfig, type Range, type WindTwist } from "./config";
import { createRng } from "./rng";

export interface FlapperState {
  /** Left edge of the hitbox. */
  x: number;
  /** Top edge of the hitbox. Negative while above the screen. */
  y: number;
  /** Vertical speed, px/s; positive is downward. */
  vy: number;
  width: number;
  height: number;
  alive: boolean;
}

/**
 * How a pipe pair is drawn in L4. Purely visual: collisions never use it.
 * Outside L4 it is always intensity 0, no offset, visible.
 */
export interface PipeGlitch {
  /** 0 (calm) to 1 (full glitch); falls as the pipe nears the flapper. */
  intensity: number;
  /** Whole-pixel display offset from the true position. */
  offsetX: number;
  offsetY: number;
  /** False while the pipe has flickered out of view this step. */
  visible: boolean;
}

const NO_GLITCH: PipeGlitch = { intensity: 0, offsetX: 0, offsetY: 0, visible: true };

/**
 * A pipe pair. The top pipe reaches up forever; the bottom pipe reaches the floor.
 * `x`, `width`, `gapTop` and `gapBottom` are the true hitbox.
 */
export interface PipeState {
  id: number;
  /** Left edge. */
  x: number;
  width: number;
  /** Bottom edge of the top pipe. */
  gapTop: number;
  /** Top edge of the bottom pipe. */
  gapBottom: number;
  /** Whether the flapper has passed this pair and scored for it. */
  passed: boolean;
  /** Visual-only glitch for this step, separate from the hitbox. */
  glitch: PipeGlitch;
}

export type WindDirection = "head" | "tail";

/** A gust blowing right now. */
export interface CurrentGust {
  direction: WindDirection;
  /** How much the gust changes the scroll speed, px/s. */
  strength: number;
  /** Seconds until the gust ends. */
  timeLeft: number;
}

/** The next gust, once its warning has been announced. */
export interface UpcomingGust {
  direction: WindDirection;
  strength: number;
  /** Seconds until the gust starts. */
  startsIn: number;
}

/** Wind in L3. Both are always null in levels without wind. */
export interface WindState {
  current: CurrentGust | null;
  upcoming: UpcomingGust | null;
}

export interface SimState {
  /** Number of steps taken so far. */
  tick: number;
  flappers: readonly FlapperState[];
  pipes: readonly PipeState[];
  /** Current scroll speed, px/s, after wind. Never negative; 0 once the run ends. */
  scrollSpeed: number;
  wind: WindState;
  score: number;
  /** False once the run has ended. */
  alive: boolean;
}

export type CrashCause = "pipe" | "floor";

export type SimEvent =
  | { type: "flap"; flapper: number }
  | { type: "score"; score: number }
  | { type: "crash"; flapper: number; cause: CrashCause }
  | { type: "gustWarning"; direction: WindDirection; strength: number; startsIn: number }
  | { type: "gustStart"; direction: WindDirection; strength: number }
  | { type: "gustEnd"; direction: WindDirection };

/** Inputs for one step: whether each flapper flaps, by index. */
export interface StepInput {
  flaps: readonly boolean[];
}

export interface Simulation {
  /** Advances the world by one FIXED_DT and returns what happened. */
  step(input: StepInput): SimEvent[];
  /** A copy of the current world; changing it does not affect the simulation. */
  readonly state: SimState;
}

const FLAPPER_X = 60;
const FLAPPER_WIDTH = 16;
const FLAPPER_HEIGHT = 12;
const FLAPPER_START_Y = 150;
/** Distance past the right edge of the screen where the first pipe appears. */
const FIRST_PIPE_OFFSET = 60;

/** A gust on the schedule, timed in ticks. */
interface ScheduledGust {
  direction: WindDirection;
  strength: number;
  warnTick: number;
  startTick: number;
  endTick: number;
}

const toTicks = (seconds: number) => Math.round(seconds / FIXED_DT);

/**
 * The wind twist: schedules gusts from the seeded random generator, announces
 * each one `warningTime` ahead and reports how much it changes the scroll speed.
 */
function createWind(twist: WindTwist, random: () => number) {
  const pick = ([min, max]: Range) => min + random() * (max - min);
  const warningTicks = toTicks(twist.warningTime);

  function schedule(after: number): ScheduledGust {
    // Calm always lasts at least the warning time, so warnings never come in the past.
    const startTick = after + Math.max(toTicks(pick(twist.calmTime)), warningTicks + 1);
    const direction: WindDirection = random() < 0.5 ? "head" : "tail";
    const strength = Math.round(
      pick(direction === "head" ? twist.headwindStrength : twist.tailwindStrength),
    );
    return {
      direction,
      strength,
      warnTick: startTick - warningTicks,
      startTick,
      endTick: startTick + toTicks(pick(twist.gustDuration)),
    };
  }

  let gust = schedule(0);
  let tick = 0;

  return {
    /** Advances the wind to `now` and returns any gust events. */
    advance(now: number): SimEvent[] {
      tick = now;
      const { direction, strength } = gust;
      if (now === gust.warnTick) {
        return [{ type: "gustWarning", direction, strength, startsIn: (gust.startTick - now) * FIXED_DT }];
      }
      if (now === gust.startTick) return [{ type: "gustStart", direction, strength }];
      if (now === gust.endTick) {
        gust = schedule(now);
        return [{ type: "gustEnd", direction }];
      }
      return [];
    },
    /** Change to the scroll speed right now, px/s. */
    get speedChange(): number {
      if (tick < gust.startTick) return 0;
      return gust.direction === "head" ? -gust.strength : gust.strength;
    },
    get state(): WindState {
      const { direction, strength } = gust;
      if (tick >= gust.startTick) {
        return { current: { direction, strength, timeLeft: (gust.endTick - tick) * FIXED_DT }, upcoming: null };
      }
      if (tick >= gust.warnTick) {
        return { current: null, upcoming: { direction, strength, startsIn: (gust.startTick - tick) * FIXED_DT } };
      }
      return { current: null, upcoming: null };
    },
  };
}

const NO_WIND = {
  advance: (_now: number): SimEvent[] => [],
  speedChange: 0,
  get state(): WindState {
    return { current: null, upcoming: null };
  },
};

/**
 * The glitch twist: picks a visual-only display offset and flicker for each
 * pipe, scaled by how far the pipe is from the flapper. It never touches hitboxes.
 */
function createGlitch(twist: GlitchTwist, random: () => number) {
  const span = twist.fullDistance - twist.calmDistance;
  return (p: PipeState, f: FlapperState): PipeGlitch => {
    const distance = Math.max(0, p.x - (f.x + f.width), f.x - (p.x + p.width));
    const intensity = Math.min(1, Math.max(0, (distance - twist.calmDistance) / span));
    if (intensity === 0) return { ...NO_GLITCH };
    const jitter = (max: number) => Math.round((random() * 2 - 1) * max * intensity);
    return {
      intensity,
      offsetX: jitter(twist.maxJitterX),
      offsetY: jitter(twist.maxJitterY),
      visible: random() >= twist.flickerChance * intensity,
    };
  };
}

export function createSimulation(config: LevelConfig, seed: number): Simulation {
  const random = createRng(seed);
  // The wind gets its own generator so gusts don't change the pipe layout.
  const wind = config.twist.kind === "wind" ? createWind(config.twist, createRng(seed ^ 0x5eed)) : NO_WIND;
  // So does the glitch, so it can never change anything but how pipes look.
  const glitch = config.twist.kind === "glitch" ? createGlitch(config.twist, createRng(seed ^ 0x611c)) : undefined;

  const minCentre = config.gapMargin + config.gapSize / 2;
  const maxCentre = WORLD.floorY - config.gapMargin - config.gapSize / 2;

  const flapper: FlapperState = {
    x: FLAPPER_X,
    y: FLAPPER_START_Y,
    vy: 0,
    width: FLAPPER_WIDTH,
    height: FLAPPER_HEIGHT,
    alive: true,
  };
  const pipes: PipeState[] = [];
  let nextPipeId = 0;
  let lastCentre: number | undefined;
  let tick = 0;
  let score = 0;
  let alive = true;

  function spawnPipe(x: number): void {
    const lo = lastCentre === undefined ? minCentre : Math.max(minCentre, lastCentre - config.maxGapShift);
    const hi = lastCentre === undefined ? maxCentre : Math.min(maxCentre, lastCentre + config.maxGapShift);
    const centre = lo + random() * (hi - lo);
    lastCentre = centre;
    pipes.push({
      id: nextPipeId++,
      x,
      width: config.pipeWidth,
      gapTop: centre - config.gapSize / 2,
      gapBottom: centre + config.gapSize / 2,
      passed: false,
      glitch: { ...NO_GLITCH },
    });
  }

  /** Keeps one pipe pair waiting just off the right edge, and drops pairs gone off the left. */
  function refillPipes(): void {
    if (pipes.length === 0) spawnPipe(WORLD.width + FIRST_PIPE_OFFSET);
    while (pipes[pipes.length - 1].x < WORLD.width) {
      spawnPipe(pipes[pipes.length - 1].x + config.pipeSpacing);
    }
    while (pipes.length > 0 && pipes[0].x + pipes[0].width < 0) pipes.shift();
  }

  function hitsPipe(f: FlapperState, p: PipeState): boolean {
    const overlapsX = f.x + f.width > p.x && f.x < p.x + p.width;
    const outsideGap = f.y < p.gapTop || f.y + f.height > p.gapBottom;
    return overlapsX && outsideGap;
  }

  function fall(f: FlapperState): void {
    f.vy = Math.min(f.vy + config.gravity * FIXED_DT, config.maxFallSpeed);
    f.y += f.vy * FIXED_DT;
  }

  function scrollSpeed(): number {
    return Math.max(0, config.scrollSpeed + wind.speedChange);
  }

  function step(input: StepInput): SimEvent[] {
    tick++;
    if (!alive) {
      // The world has stopped; the wreck drops to the floor.
      fall(flapper);
      flapper.y = Math.min(flapper.y, WORLD.floorY - flapper.height);
      return [];
    }

    const events: SimEvent[] = wind.advance(tick);

    if (input.flaps[0]) {
      flapper.vy = -config.flapStrength;
      events.push({ type: "flap", flapper: 0 });
    }
    fall(flapper);
    if (config.ceilingStops && flapper.y < 0) {
      flapper.y = 0;
      flapper.vy = Math.max(flapper.vy, 0);
    }

    for (const p of pipes) p.x -= scrollSpeed() * FIXED_DT;
    refillPipes();

    let cause: CrashCause | undefined;
    if (pipes.some((p) => hitsPipe(flapper, p))) cause = "pipe";
    else if (flapper.y + flapper.height >= WORLD.floorY) {
      flapper.y = WORLD.floorY - flapper.height;
      if (config.floorKills) cause = "floor";
      else flapper.vy = 0;
    }

    if (cause) {
      flapper.alive = false;
      alive = false;
      events.push({ type: "crash", flapper: 0, cause });
      return events;
    }

    for (const p of pipes) {
      if (!p.passed && flapper.x > p.x + p.width) {
        p.passed = true;
        score++;
        events.push({ type: "score", score });
      }
    }

    if (glitch) for (const p of pipes) p.glitch = glitch(p, flapper);

    return events;
  }

  refillPipes();

  return {
    step,
    get state(): SimState {
      return {
        tick,
        flappers: [{ ...flapper }],
        pipes: pipes.map((p) => ({ ...p, glitch: { ...p.glitch } })),
        scrollSpeed: alive ? scrollSpeed() : 0,
        wind: alive ? wind.state : { current: null, upcoming: null },
        score,
        alive,
      };
    },
  };
}
