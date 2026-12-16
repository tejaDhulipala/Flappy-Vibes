import { describe, expect, it } from "vitest";
import { FIXED_DT, LEVELS, UNLOCK_SCORE, WORLD, difficultyAt, levelAt, levelConfig, type GlitchTwist, type WindTwist } from "./config";
import { createSimulation, type SimState } from "./simulation";

/** A simple bot: each flapper aims just below the centre of the next gap it hasn't cleared. */
function autopilotInput(state: SimState) {
  return {
    flaps: state.flappers.map((f) => {
      const next = state.pipes.find((p) => p.x + p.width >= f.x);
      const target = next ? (next.gapTop + next.gapBottom) / 2 : WORLD.height / 2;
      return f.y + f.height / 2 > target + 12;
    }),
  };
}

/** Plays a level on autopilot until it crashes or reaches `maxScore`. */
function play(level: (typeof LEVELS)[number], seed: number, maxScore: number): SimState[] {
  const sim = createSimulation(level, seed);
  const states = [sim.state];
  for (let i = 0; i < 600 / FIXED_DT && sim.state.alive && sim.state.score < maxScore; i++) {
    sim.step(autopilotInput(sim.state));
    states.push(sim.state);
  }
  return states;
}

const SCORES = [0, 5, 15, 30, 60, 200];

describe("difficulty ramp: every level", () => {
  for (const config of LEVELS) {
    it(`L${config.level}: gets faster, tighter and closer together, easing towards its limit`, () => {
      const at = SCORES.map((s) => levelAt(config, s));
      for (let i = 1; i < at.length; i++) {
        expect(at[i].scrollSpeed).toBeGreaterThan(at[i - 1].scrollSpeed);
        expect(at[i].gapSize).toBeLessThan(at[i - 1].gapSize);
        expect(at[i].pipeSpacing).toBeLessThan(at[i - 1].pipeSpacing);
      }
      // Starts at the level's own values.
      expect(at[0]).toEqual(config);
      // Never passes the limit, and each stretch of points adds less than the one before.
      const { limit } = config.ramp!;
      const endless = levelAt(config, 1e6);
      expect(endless.scrollSpeed).toBeCloseTo(limit.scrollSpeed);
      expect(endless.gapSize).toBeCloseTo(limit.gapSize);
      expect(endless.pipeSpacing).toBeCloseTo(limit.pipeSpacing);
      const gain = (from: number) => levelAt(config, from + 10).scrollSpeed - levelAt(config, from).scrollSpeed;
      expect(gain(10)).toBeLessThan(gain(0));
      expect(gain(40)).toBeLessThan(gain(10));
    });
  }

  it("is halfway to the limit at the halfway score, and never exceeds 1", () => {
    const { halfwayScore } = levelConfig(2).ramp!;
    expect(difficultyAt(levelConfig(2), 0)).toBe(0);
    expect(difficultyAt(levelConfig(2), halfwayScore)).toBeCloseTo(0.5);
    expect(difficultyAt(levelConfig(2), 1e6)).toBeLessThanOrEqual(1);
  });
});

describe("difficulty ramp: each level's own challenge", () => {
  it("L3: gusts get stronger and more frequent, with the same warning time", () => {
    const start = levelAt(levelConfig(3), 0).twist as WindTwist;
    const later = levelAt(levelConfig(3), 30).twist as WindTwist;
    for (const end of [0, 1] as const) {
      expect(later.headwindStrength[end]).toBeGreaterThan(start.headwindStrength[end]);
      expect(later.tailwindStrength[end]).toBeGreaterThan(start.tailwindStrength[end]);
      expect(later.calmTime[end]).toBeLessThan(start.calmTime[end]);
    }
    expect(later.warningTime).toBe(start.warningTime);
  });

  it("L4: glitching gets wilder and lasts until pipes are nearer, but they still calm down", () => {
    const start = levelAt(levelConfig(4), 0).twist as GlitchTwist;
    const later = levelAt(levelConfig(4), 30).twist as GlitchTwist;
    expect(later.maxJitterX).toBeGreaterThan(start.maxJitterX);
    expect(later.maxJitterY).toBeGreaterThan(start.maxJitterY);
    expect(later.flickerChance).toBeGreaterThan(start.flickerChance);
    expect(later.fullDistance).toBeLessThan(start.fullDistance);
    expect(later.calmDistance).toBeGreaterThanOrEqual(20);
    expect(later.jumpChance).toBeGreaterThan(start.jumpChance);
    expect(later.secondJumpChance).toBeGreaterThan(start.secondJumpChance);
    expect(later.settleDistance).toBeLessThan(start.settleDistance);
  });

  it("L5: gaps jump further from one pipe pair to the next", () => {
    expect(levelAt(levelConfig(5), 30).maxGapShift).toBeGreaterThan(levelConfig(5).maxGapShift);
  });
});

describe("difficulty ramp: in play", () => {
  it("scrolls faster and spawns tighter, closer pipes as the score climbs", () => {
    const states = play(levelConfig(2), 7, 15);
    const last = states[states.length - 1];
    expect(last.score).toBe(15);
    expect(last.scrollSpeed).toBeGreaterThan(states[0].scrollSpeed);
    const gap = (s: SimState) => s.pipes[s.pipes.length - 1].gapBottom - s.pipes[s.pipes.length - 1].gapTop;
    expect(gap(last)).toBeLessThan(gap(states[0]));
    const spacing = (s: SimState) => s.pipes[s.pipes.length - 1].x - s.pipes[s.pipes.length - 2].x;
    const early = states.find((s) => s.pipes.length >= 2)!;
    expect(spacing(last)).toBeLessThan(spacing(early));
  });

  it("never changes the gap of a pipe that has already spawned", () => {
    const seen = new Map<number, number>();
    for (const s of play(levelConfig(2), 7, 20)) {
      for (const p of s.pipes) {
        if (seen.has(p.id)) expect(p.gapTop).toBe(seen.get(p.id));
        seen.set(p.id, p.gapTop);
      }
    }
  });

  for (const config of LEVELS) {
    it(`L${config.level}: even a bot that never plans ahead reaches the unlock score at least half the time`, () => {
      const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
      const reached = seeds.filter((seed) => play(config, seed, UNLOCK_SCORE).at(-1)!.score === UNLOCK_SCORE);
      expect(reached.length).toBeGreaterThanOrEqual(seeds.length * 0.5);
    });
  }
});
