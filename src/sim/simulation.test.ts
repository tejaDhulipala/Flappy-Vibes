import { describe, expect, it } from "vitest";
import { FIXED_DT, UNLOCK_SCORE, WORLD, levelConfig, type LevelConfig } from "./config";
import {
  createSimulation,
  type SimEvent,
  type SimState,
  type Simulation,
} from "./simulation";

/** L2 without its difficulty ramp, so speeds and sizes stay put; ramp.test.ts covers the ramp. */
const NORMAL_LEVEL: LevelConfig = { ...levelConfig(2), ramp: undefined };

const NO_FLAP = { flaps: [false] };
const FLAP = { flaps: [true] };

function stepFor(sim: Simulation, seconds: number, input = NO_FLAP): SimEvent[] {
  const events: SimEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) events.push(...sim.step(input));
  return events;
}

/** A simple bot that aims for the centre of the next gap it hasn't cleared. */
function autopilotInput(state: SimState) {
  const f = state.flappers[0];
  const next = state.pipes.find((p) => p.x + p.width >= f.x);
  const target = next ? (next.gapTop + next.gapBottom) / 2 : WORLD.height / 2;
  const centre = f.y + f.height / 2;
  return { flaps: [centre > target + 4 && f.vy >= 0] };
}

function runAutopilot(sim: Simulation, seconds: number): SimEvent[] {
  const events: SimEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps && sim.state.alive; i++) {
    events.push(...sim.step(autopilotInput(sim.state)));
  }
  return events;
}

describe("simulation: gravity and flapping", () => {
  it("pulls the flapper down faster and faster without input", () => {
    const sim = createSimulation(NORMAL_LEVEL, 1);
    const y0 = sim.state.flappers[0].y;
    stepFor(sim, 0.1);
    const y1 = sim.state.flappers[0].y;
    const vy1 = sim.state.flappers[0].vy;
    stepFor(sim, 0.1);
    const y2 = sim.state.flappers[0].y;
    expect(y1).toBeGreaterThan(y0);
    expect(vy1).toBeGreaterThan(0);
    expect(y2 - y1).toBeGreaterThan(y1 - y0);
  });

  it("gives a fixed upward push on each flap and reports it", () => {
    const sim = createSimulation(NORMAL_LEVEL, 1);
    stepFor(sim, 0.2);
    const yBefore = sim.state.flappers[0].y;
    const events = sim.step(FLAP);
    expect(events).toContainEqual({ type: "flap", flapper: 0 });
    const vyAfterFirst = sim.state.flappers[0].vy;
    expect(vyAfterFirst).toBeLessThan(0);
    stepFor(sim, 0.1);
    expect(sim.state.flappers[0].y).toBeLessThan(yBefore);

    // A flap gives the same push however fast the flapper was falling.
    const other = createSimulation(NORMAL_LEVEL, 1);
    stepFor(other, 0.4);
    other.step(FLAP);
    expect(other.state.flappers[0].vy).toBeCloseTo(vyAfterFirst);
  });
});

describe("simulation: pipes and scoring", () => {
  it("scrolls pipe pairs in from the right", () => {
    const sim = createSimulation(NORMAL_LEVEL, 3);
    const firstX = sim.state.pipes[0].x;
    expect(firstX).toBeGreaterThanOrEqual(WORLD.width);
    runAutopilot(sim, 1);
    expect(sim.state.pipes[0].x).toBeCloseTo(firstX - NORMAL_LEVEL.scrollSpeed * 1, 0);
  });

  it("scores one point for each pipe pair passed", () => {
    const sim = createSimulation(NORMAL_LEVEL, 7);
    const events = runAutopilot(sim, 30);
    expect(sim.state.alive).toBe(true);
    const scores = events.filter((e) => e.type === "score");
    expect(sim.state.score).toBeGreaterThanOrEqual(8);
    expect(scores).toHaveLength(sim.state.score);
    expect(scores.map((e) => e.type === "score" && e.score)).toEqual(
      scores.map((_, i) => i + 1),
    );
  });
});

describe("simulation: crashing", () => {
  it("ends the run when the flapper hits the floor", () => {
    const sim = createSimulation(NORMAL_LEVEL, 1);
    const events = stepFor(sim, 2);
    expect(events).toContainEqual({ type: "crash", flapper: 0, cause: "floor" });
    expect(sim.state.alive).toBe(false);
    expect(sim.state.flappers[0].alive).toBe(false);
    expect(events.filter((e) => e.type === "crash")).toHaveLength(1);
  });

  it("ends the run when the flapper hits a pipe, even far above the screen", () => {
    const sim = createSimulation(NORMAL_LEVEL, 1);
    // Flap constantly: the flapper flies up off the screen and meets the top pipe.
    const events: SimEvent[] = [];
    for (let i = 0; i < 600 && sim.state.alive; i++) {
      events.push(...sim.step({ flaps: [i % 10 === 0] }));
    }
    expect(sim.state.alive).toBe(false);
    expect(sim.state.flappers[0].y).toBeLessThan(0);
    expect(events).toContainEqual({ type: "crash", flapper: 0, cause: "pipe" });
    expect(sim.state.score).toBe(0);
  });

  it("stops the world and ignores flaps after a crash", () => {
    const sim = createSimulation(NORMAL_LEVEL, 1);
    stepFor(sim, 2);
    const pipesBefore = sim.state.pipes.map((p) => p.x);
    const events = stepFor(sim, 1, FLAP);
    expect(events).toEqual([]);
    expect(sim.state.pipes.map((p) => p.x)).toEqual(pipesBefore);
    expect(sim.state.score).toBe(0);
  });
});

describe("simulation: fair gaps", () => {
  it("keeps every gap the configured size, within the screen and reachable from the last", () => {
    const config: LevelConfig = NORMAL_LEVEL;
    for (let seed = 1; seed <= 20; seed++) {
      const sim = createSimulation(config, seed);
      const seen = new Map<number, { gapTop: number; gapBottom: number }>();
      for (let i = 0; i < 60 / FIXED_DT && sim.state.alive; i++) {
        for (const p of sim.state.pipes) seen.set(p.id, p);
        sim.step(autopilotInput(sim.state));
      }
      const gaps = [...seen.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      expect(gaps.length).toBeGreaterThan(10);
      let lastCentre: number | undefined;
      for (const g of gaps) {
        expect(g.gapBottom - g.gapTop).toBeCloseTo(config.gapSize);
        expect(g.gapTop).toBeGreaterThanOrEqual(config.gapMargin);
        expect(g.gapBottom).toBeLessThanOrEqual(WORLD.floorY - config.gapMargin);
        const centre = (g.gapTop + g.gapBottom) / 2;
        if (lastCentre !== undefined) {
          expect(Math.abs(centre - lastCentre)).toBeLessThanOrEqual(config.maxGapShift);
        }
        lastCentre = centre;
      }
    }
  });
});

describe("simulation: determinism", () => {
  function play(seed: number) {
    const sim = createSimulation(NORMAL_LEVEL, seed);
    const events = runAutopilot(sim, 20);
    return { state: sim.state, events };
  }

  it("gives the same result for the same seed and inputs", () => {
    expect(play(42)).toEqual(play(42));
  });

  it("gives different pipe heights for different seeds", () => {
    const a = createSimulation(NORMAL_LEVEL, 1).state.pipes.map((p) => p.gapTop);
    const b = createSimulation(NORMAL_LEVEL, 2).state.pipes.map((p) => p.gapTop);
    expect(a).not.toEqual(b);
  });
});

describe("simulation: unlock threshold", () => {
  it("emits one unlock event when the score reaches 15, and the run keeps going", () => {
    const sim = createSimulation(NORMAL_LEVEL, 7);
    const events = runAutopilot(sim, 60);
    expect(sim.state.alive).toBe(true);
    expect(sim.state.score).toBeGreaterThan(UNLOCK_SCORE);
    const unlocks = events.filter((e) => e.type === "unlock");
    expect(unlocks).toEqual([{ type: "unlock", score: UNLOCK_SCORE }]);
    // It arrives in the same step as the 15th point.
    const at = events.findIndex((e) => e.type === "unlock");
    expect(events[at - 1]).toEqual({ type: "score", score: UNLOCK_SCORE });
  });

  it("does not emit an unlock event below 15", () => {
    const sim = createSimulation(NORMAL_LEVEL, 7);
    const events = runAutopilot(sim, 20);
    expect(sim.state.score).toBeLessThan(UNLOCK_SCORE);
    expect(events.some((e) => e.type === "unlock")).toBe(false);
  });
});
