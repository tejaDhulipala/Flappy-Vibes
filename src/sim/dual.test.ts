import { describe, expect, it } from "vitest";
import { FIXED_DT, WORLD, levelConfig } from "./config";
import { createSimulation, type SimEvent, type SimState, type Simulation } from "./simulation";

/** L5 without its difficulty ramp, so the simple bot below can keep up; ramp.test.ts covers the ramp. */
const L5 = { ...levelConfig(5), ramp: undefined };

/** Flap flapper `i` when its centre is below the next gap it hasn't cleared. */
function aim(state: SimState, i: number): boolean {
  const f = state.flappers[i];
  const next = state.pipes.find((p) => p.x + p.width >= f.x);
  const target = next ? (next.gapTop + next.gapBottom) / 2 : WORLD.height / 2;
  return f.y + f.height / 2 > target + 4 && f.vy >= 0;
}

const bothAim = (s: SimState) => ({ flaps: [aim(s, 0), aim(s, 1)] });

function run(sim: Simulation, seconds: number, input: (s: SimState) => { flaps: boolean[] }): SimEvent[] {
  const events: SimEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps && sim.state.alive; i++) events.push(...sim.step(input(sim.state)));
  return events;
}

describe("L5 two flappers", () => {
  it("starts with two live flappers in the same lane", () => {
    const { flappers } = createSimulation(L5, 1).state;
    expect(flappers).toHaveLength(2);
    expect(flappers.every((f) => f.alive)).toBe(true);
    // Same lane: they overlap horizontally, so they fly through the same gaps.
    const [a, b] = flappers;
    expect(a.x < b.x + b.width && b.x < a.x + a.width).toBe(true);
    // GPT is ahead, and they start far apart in height.
    expect(b.x).toBeGreaterThan(a.x);
    expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(50);
  });

  it("flaps each flapper only from its own input", () => {
    const sim = createSimulation(L5, 1);
    sim.step({ flaps: [false, false] });
    const before = sim.state.flappers;

    const claudeOnly = sim.step({ flaps: [true, false] });
    expect(claudeOnly.filter((e) => e.type === "flap")).toEqual([{ type: "flap", flapper: 0 }]);
    expect(sim.state.flappers[0].vy).toBeLessThan(0);
    expect(sim.state.flappers[1].vy).toBeGreaterThan(before[1].vy);

    const gptOnly = sim.step({ flaps: [false, true] });
    expect(gptOnly.filter((e) => e.type === "flap")).toEqual([{ type: "flap", flapper: 1 }]);
    expect(sim.state.flappers[1].vy).toBeLessThan(0);
  });

  it("scores a pipe pair only once both flappers have passed it", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const sim = createSimulation(L5, seed);
      const leader = sim.state.flappers.reduce((a, b) => (a.x > b.x ? a : b));
      const trailer = sim.state.flappers.reduce((a, b) => (a.x < b.x ? a : b));
      let sawLeaderAheadUnscored = false;
      for (let i = 0; i < 30 / FIXED_DT && sim.state.alive; i++) {
        sim.step(bothAim(sim.state));
        for (const p of sim.state.pipes) {
          const right = p.x + p.width;
          const leaderPast = leader.x > right;
          const trailerPast = trailer.x > right;
          expect(p.passed).toBe(leaderPast && trailerPast);
          if (leaderPast && !trailerPast) sawLeaderAheadUnscored = true;
        }
      }
      expect(sim.state.alive).toBe(true);
      expect(sim.state.score).toBeGreaterThanOrEqual(8);
      expect(sawLeaderAheadUnscored).toBe(true);
    }
  });

  it("lets one flapper rest on the floor while the other flies, as in L1", () => {
    for (const [faller, flier] of [[0, 1], [1, 0]]) {
      const sim = createSimulation(L5, 1);
      const events = run(sim, 3, (s) => {
        const flaps = [false, false];
        flaps[flier] = aim(s, flier);
        return { flaps };
      });
      expect(events.filter((e) => e.type === "crash")).toEqual([]);
      expect(sim.state.alive).toBe(true);
      const f = sim.state.flappers[faller];
      expect(f.y + f.height).toBeCloseTo(WORLD.floorY);
    }
  });

  it("ends the run when only one flapper hits a pipe", () => {
    for (const [crasher, flier] of [[0, 1], [1, 0]]) {
      const sim = createSimulation(L5, 1);
      const events = run(sim, 10, (s) => {
        const flaps = [false, false];
        flaps[flier] = aim(s, flier);
        flaps[crasher] = s.tick % 8 === 0; // flies up into the top pipe
        return { flaps };
      });
      expect(sim.state.alive).toBe(false);
      expect(events.filter((e) => e.type === "crash")).toEqual([
        { type: "crash", flapper: crasher, cause: "pipe" },
      ]);
      expect(sim.state.score).toBe(0);
    }
  });

  it("never lets the flappers collide with each other", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const sim = createSimulation(L5, seed);
      // A lone flapper on the same pipes, given Claude's inputs, for comparison.
      const alone = createSimulation({ ...L5, flapperCount: 1 }, seed);
      let harmlessOverlaps = 0;
      // Claude aims for the gaps and GPT chases Claude's height, so they keep overlapping.
      for (let i = 0; i < 20 / FIXED_DT && sim.state.alive; i++) {
        const s = sim.state;
        const [claude, gpt] = s.flappers;
        const claudeFlaps = aim(s, 0);
        const events = sim.step({ flaps: [claudeFlaps, gpt.y > claude.y && gpt.vy >= 0] });
        alone.step({ flaps: [claudeFlaps] });
        const [a, b] = sim.state.flappers;
        const overlaps =
          a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        if (overlaps && !events.some((e) => e.type === "crash")) harmlessOverlaps++;
        // Claude moves exactly as if GPT weren't there.
        if (sim.state.alive) expect(sim.state.flappers[0]).toEqual(alone.state.flappers[0]);
      }
      expect(harmlessOverlaps).toBeGreaterThan(30);
    }
  });

  it("drops both wrecks to the floor after the run ends", () => {
    const sim = createSimulation(L5, 1);
    // Claude sits on the floor until the first pipe hits it.
    run(sim, 10, (s) => ({ flaps: [false, aim(s, 1)] }));
    expect(sim.state.alive).toBe(false);
    for (let i = 0; i < 300; i++) sim.step({ flaps: [true, true] });
    for (const f of sim.state.flappers) expect(f.y + f.height).toBeCloseTo(WORLD.floorY);
  });
});
