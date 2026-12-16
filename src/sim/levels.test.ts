import { describe, expect, it } from "vitest";
import { FIXED_DT, LEVELS, WORLD, levelAt, levelConfig, type LevelNumber } from "./config";
import { createSimulation, type SimEvent, type Simulation } from "./simulation";

const NO_FLAP = { flaps: [false] };

function stepFor(sim: Simulation, seconds: number, flap = (_i: number) => false): SimEvent[] {
  const events: SimEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) events.push(...sim.step({ flaps: [flap(i)] }));
  return events;
}

describe("level configs", () => {
  it("describes all five levels with their twist tags", () => {
    expect(LEVELS.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
    expect(LEVELS.map((l) => l.twist.kind)).toEqual(["none", "none", "wind", "glitch", "dual"]);
    expect(levelConfig(5).flapperCount).toBe(2);
    for (const n of [1, 2, 3, 4] as const) expect(levelConfig(n).flapperCount).toBe(1);
  });

  it("makes L1 slower, with wider gaps, gentler gravity and more space than L2", () => {
    const l1 = levelConfig(1);
    const l2 = levelConfig(2);
    expect(l1.scrollSpeed).toBeLessThan(l2.scrollSpeed);
    expect(l1.gravity).toBeLessThan(l2.gravity);
    expect(l1.gapSize).toBeGreaterThanOrEqual(l2.gapSize * 1.25);
    expect(l1.pipeSpacing).toBeGreaterThan(l2.pipeSpacing);
  });

  it("keeps L3 and L4 on L2's difficulty, and L5 on L1's, at every score", () => {
    const physics = (n: LevelNumber, score: number) => {
      const { level: _l, twist: _t, flapperCount: _f, ramp: _r, ...rest } = levelAt(levelConfig(n), score);
      return rest;
    };
    for (const score of [0, 5, 15, 30, 100]) {
      for (const n of [3, 4] as const) expect(physics(n, score)).toEqual(physics(2, score));
      expect(physics(5, score)).toEqual(physics(1, score));
    }
  });
});

describe("L1: safe floor and ceiling", () => {
  it("lets the flapper rest on the floor without ending the run", () => {
    const sim = createSimulation(levelConfig(1), 1);
    const events = stepFor(sim, 3);
    expect(events.filter((e) => e.type === "crash")).toEqual([]);
    expect(sim.state.alive).toBe(true);
    const f = sim.state.flappers[0];
    expect(f.y + f.height).toBeCloseTo(WORLD.floorY);
    expect(f.vy).toBe(0);
  });

  it("stops the flapper at the top of the screen", () => {
    const sim = createSimulation(levelConfig(1), 1);
    let minY = Infinity;
    for (let i = 0; i < 90; i++) {
      sim.step({ flaps: [i % 6 === 0] });
      minY = Math.min(minY, sim.state.flappers[0].y);
    }
    expect(sim.state.alive).toBe(true);
    expect(minY).toBe(0);
  });
});

describe("L2–L4: deadly floor, no ceiling", () => {
  for (const n of [2, 3, 4] as const) {
    it(`L${n}: touching the floor ends the run`, () => {
      const sim = createSimulation(levelConfig(n), 1);
      const events = stepFor(sim, 3);
      expect(events).toContainEqual(expect.objectContaining({ type: "crash", cause: "floor" }));
      expect(sim.state.alive).toBe(false);
    });
  }

  it("lets the flapper fly above the screen", () => {
    const sim = createSimulation(levelConfig(2), 1);
    stepFor(sim, 1, (i) => i % 10 === 0);
    expect(sim.state.alive).toBe(true);
    expect(sim.state.flappers[0].y).toBeLessThan(-20);
  });

  it("never lets a flapper skip pipes by flying above the screen", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const sim = createSimulation(levelConfig(2), seed);
      const events = stepFor(sim, 10, (i) => i % 8 === 0);
      expect(sim.state.alive).toBe(false);
      expect(events).toContainEqual({ type: "crash", flapper: 0, cause: "pipe" });
      expect(sim.state.score).toBe(0);
    }
  });
});

void NO_FLAP;
