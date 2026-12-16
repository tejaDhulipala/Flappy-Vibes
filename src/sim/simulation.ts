/**
 * The simulation: all game rules, with no DOM or canvas.
 *
 * Create it from a level config and a seed, then advance it one fixed
 * timestep (FIXED_DT) at a time with that step's flap inputs. Each step
 * returns the events that happened during it; `state` is a read-only
 * snapshot of the world.
 */
import { FIXED_DT, UNLOCK_SCORE, WORLD, levelAt, type GlitchTwist, type LevelConfig, type Range, type WindTwist } from "./config";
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
 * The gap's real jumps move `gapTop` and `gapBottom` instead.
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
 * `x`, `width`, `gapTop` and `gapBottom` are the true hitbox. In L4 the gap can
 * jump while the pair is still far from the flapper.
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
  /** Whether every flapper has passed this pair, so it has scored. */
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
  /** The score just reached the unlock threshold. The run keeps going. */
  | { type: "unlock"; score: number }
  | { type: "crash"; flapper: number; cause: CrashCause }
  | { type: "gustWarning"; direction: WindDirection; strength: number; startsIn: number }
  | { type: "gustStart"; direction: WindDirection; strength: number }
  | { type: "gustEnd"; direction: WindDirection };

/**
 * Inputs for one step: whether each flapper flaps, by index. Flapper 0 is
 * Claude; in L5, flapper 1 is GPT.
 */
export interface StepInput {
  flaps: readonly boolean[];
}

export interface Simulation {
  /** Advances the world by one FIXED_DT and returns what happened. */
  step(input: StepInput): SimEvent[];
  /** A copy of the current world; changing it does not affect the simulation. */
  readonly state: SimState;
}

const FLAPPER_WIDTH = 16;
const FLAPPER_HEIGHT = 12;
/**
 * Where each flapper starts, by index. A lone flapper starts at the first spot.
 * In L5 GPT is slightly ahead of Claude but still overlaps it horizontally, so
 * both fly the same lane and can pass through each other. It starts well above
 * Claude rather than below, where it would have less time before the floor.
 */
const FLAPPER_STARTS = [
  { x: 60, y: 150 },
  { x: 70, y: 90 },
] as const;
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
 * Each gust is picked from the twist's values at the moment it's scheduled.
 */
function createWind(currentTwist: () => WindTwist, currentSpeed: () => number, random: () => number) {
  const pick = ([min, max]: Range) => min + random() * (max - min);

  function schedule(after: number): ScheduledGust {
    const twist = currentTwist();
    const warningTicks = toTicks(twist.warningTime);
    // Calm always lasts at least the warning time, so warnings never come in the past.
    const startTick = after + Math.max(toTicks(pick(twist.calmTime)), warningTicks + 1);
    const direction: WindDirection = random() < 0.5 ? "head" : "tail";
    const strength = Math.round(
      pick(direction === "head" ? twist.headwindStrength : twist.tailwindStrength) * currentSpeed(),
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
function createGlitch(currentTwist: () => GlitchTwist, random: () => number) {
  return (p: PipeState, f: FlapperState): PipeGlitch => {
    const twist = currentTwist();
    const span = twist.fullDistance - twist.calmDistance;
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

/** Furthest distance from the flapper a gap jumps at, so the jump happens in view. */
const JUMP_DISTANCE = 155;

/** A gap's next jump: where its centre goes once the pipe is `distance` away. */
interface GapJump {
  distance: number;
  centre: number;
}

/**
 * The glitch twist's real gap jumps. Given where a pipe's gap must end up, plans
 * where it starts and the jumps that take it there, all before it settles.
 */
function createGapJumps(currentTwist: () => GlitchTwist, random: () => number) {
  return (final: number, gapSize: number, minCentre: number, maxCentre: number): { start: number; jumps: GapJump[] } => {
    const twist = currentTwist();
    if (random() >= twist.jumpChance) return { start: final, jumps: [] };
    const [minSize, maxSize] = twist.jumpSize;

    /** Somewhere a jump away from `centre`, in whichever direction has room. */
    function jumpFrom(centre: number): number {
      const size = (minSize + random() * (maxSize - minSize)) * gapSize;
      const up = centre - size;
      const down = centre + size;
      if (up < minCentre && down > maxCentre) return centre - minCentre > maxCentre - centre ? minCentre : maxCentre;
      if (up < minCentre) return down;
      if (down > maxCentre) return up;
      return random() < 0.5 ? up : down;
    }

    // Planned backwards from the final position. With two jumps, each gets half the
    // stretch, and keeps clear of the other so they can't blur into one.
    const count = random() < twist.secondJumpChance ? 2 : 1;
    const stretch = (JUMP_DISTANCE - twist.settleDistance) / count;
    const jumps: GapJump[] = [];
    let centre = final;
    for (let i = 0; i < count; i++) {
      jumps.unshift({ distance: twist.settleDistance + (i + random() * 0.7) * stretch, centre });
      centre = jumpFrom(centre);
    }
    return { start: centre, jumps };
  };
}

export function createSimulation(config: LevelConfig, seed: number): Simulation {
  const random = createRng(seed);
  // The level as it plays right now: it ramps up each time a point is scored.
  let now = config;
  // The wind gets its own generator so gusts don't change the pipe layout.
  const wind = config.twist.kind === "wind" ? createWind(() => now.twist as WindTwist, () => now.scrollSpeed, createRng(seed ^ 0x5eed)) : NO_WIND;
  // So does each half of the glitch, so neither changes where gaps end up.
  const planJumps =
    config.twist.kind === "glitch" ? createGapJumps(() => now.twist as GlitchTwist, createRng(seed ^ 0x9a9)) : undefined;
  /** Jumps still to come, by pipe id. */
  const gapJumps = new Map<number, GapJump[]>();
  const glitch = config.twist.kind === "glitch" ? createGlitch(() => now.twist as GlitchTwist, createRng(seed ^ 0x611c)) : undefined;

  // Flappers never interact with each other: each only meets pipes and bounds.
  const flappers: FlapperState[] = FLAPPER_STARTS.slice(0, config.flapperCount).map(({ x, y }) => ({
    x,
    y,
    vy: 0,
    width: FLAPPER_WIDTH,
    height: FLAPPER_HEIGHT,
    alive: true,
  }));
  const pipes: PipeState[] = [];
  let nextPipeId = 0;
  let lastCentre: number | undefined;
  let tick = 0;
  let score = 0;
  let alive = true;

  function spawnPipe(x: number): void {
    const { gapMargin, gapSize, maxGapShift } = now;
    const minCentre = gapMargin + gapSize / 2;
    const maxCentre = WORLD.floorY - gapMargin - gapSize / 2;
    const lo = lastCentre === undefined ? minCentre : Math.max(minCentre, lastCentre - maxGapShift);
    const hi = lastCentre === undefined ? maxCentre : Math.min(maxCentre, lastCentre + maxGapShift);
    const centre = lo + random() * (hi - lo);
    lastCentre = centre;
    const id = nextPipeId++;
    const plan = planJumps?.(centre, gapSize, minCentre, maxCentre);
    if (plan) gapJumps.set(id, plan.jumps);
    const start = plan ? plan.start : centre;
    pipes.push({
      id,
      x,
      width: config.pipeWidth,
      gapTop: start - gapSize / 2,
      gapBottom: start + gapSize / 2,
      passed: false,
      glitch: { ...NO_GLITCH },
    });
  }

  /** Keeps one pipe pair waiting just off the right edge, and drops pairs gone off the left. */
  function refillPipes(): void {
    if (pipes.length === 0) spawnPipe(WORLD.width + FIRST_PIPE_OFFSET);
    while (pipes[pipes.length - 1].x < WORLD.width) {
      spawnPipe(pipes[pipes.length - 1].x + now.pipeSpacing);
    }
    while (pipes.length > 0 && pipes[0].x + pipes[0].width < 0) gapJumps.delete(pipes.shift()!.id);
  }

  /** Moves the gaps of pipes that have come close enough for their next jump. */
  function jumpGaps(): void {
    const front = Math.max(...flappers.map((f) => f.x + f.width));
    for (const p of pipes) {
      const jumps = gapJumps.get(p.id);
      while (jumps?.length && p.x - front <= jumps[0].distance) {
        const half = (p.gapBottom - p.gapTop) / 2;
        const { centre } = jumps.shift()!;
        p.gapTop = centre - half;
        p.gapBottom = centre + half;
      }
    }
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
    return Math.max(0, now.scrollSpeed + wind.speedChange);
  }

  function step(input: StepInput): SimEvent[] {
    tick++;
    if (!alive) {
      // The world has stopped; the wrecks drop to the floor.
      for (const f of flappers) {
        fall(f);
        f.y = Math.min(f.y, WORLD.floorY - f.height);
      }
      return [];
    }

    const events: SimEvent[] = wind.advance(tick);

    flappers.forEach((f, i) => {
      if (input.flaps[i]) {
        f.vy = -config.flapStrength;
        events.push({ type: "flap", flapper: i });
      }
      fall(f);
      if (config.ceilingStops && f.y < 0) {
        f.y = 0;
        f.vy = Math.max(f.vy, 0);
      }
    });

    for (const p of pipes) p.x -= scrollSpeed() * FIXED_DT;
    refillPipes();
    jumpGaps();

    // Any one flapper crashing ends the run.
    flappers.forEach((f, i) => {
      let cause: CrashCause | undefined;
      if (pipes.some((p) => hitsPipe(f, p))) cause = "pipe";
      else if (f.y + f.height >= WORLD.floorY) {
        f.y = WORLD.floorY - f.height;
        if (config.floorKills) cause = "floor";
        else f.vy = 0;
      }
      if (cause) {
        f.alive = false;
        alive = false;
        events.push({ type: "crash", flapper: i, cause });
      }
    });
    if (!alive) return events;

    // A pair scores once every flapper is past it.
    for (const p of pipes) {
      if (!p.passed && flappers.every((f) => f.x > p.x + p.width)) {
        p.passed = true;
        score++;
        now = levelAt(config, score);
        events.push({ type: "score", score });
        if (score === UNLOCK_SCORE) events.push({ type: "unlock", score });
      }
    }

    if (glitch) for (const p of pipes) p.glitch = glitch(p, flappers[0]);

    return events;
  }

  refillPipes();

  return {
    step,
    get state(): SimState {
      return {
        tick,
        flappers: flappers.map((f) => ({ ...f })),
        pipes: pipes.map((p) => ({ ...p, glitch: { ...p.glitch } })),
        scrollSpeed: alive ? scrollSpeed() : 0,
        wind: alive ? wind.state : { current: null, upcoming: null },
        score,
        alive,
      };
    },
  };
}
