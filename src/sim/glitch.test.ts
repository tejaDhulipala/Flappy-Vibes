import { describe, expect, it } from "vitest";
import { FIXED_DT, WORLD, levelAt, levelConfig, type GlitchTwist } from "./config";
import { createSimulation, type PipeState, type SimEvent, type SimState, type Simulation } from "./simulation";

// Without its difficulty ramp; ramp.test.ts covers that.
const L4 = { ...levelConfig(4), ramp: undefined };
/** L4 as hard as it ever gets. */
const HARDEST = { ...levelAt(levelConfig(4), 1e6), ramp: undefined };
/** L4 with the glitching switched off. */
const PLAIN = { ...L4, twist: { kind: "none" } } as const;

/** A simple bot that aims for the centre of the next gap it hasn't cleared. */
function autopilotInput(state: SimState) {
  const f = state.flappers[0];
  const next = state.pipes.find((p) => p.x + p.width >= f.x);
  const target = next ? (next.gapTop + next.gapBottom) / 2 : WORLD.height / 2;
  const centre = f.y + f.height / 2;
  return { flaps: [centre > target + 4 && f.vy >= 0] };
}

interface Sample {
  state: SimState;
  events: SimEvent[];
}

function record(sim: Simulation, seconds: number, input = autopilotInput): Sample[] {
  const samples: Sample[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps && sim.state.alive; i++) {
    const events = sim.step(input(sim.state));
    samples.push({ state: sim.state, events });
  }
  return samples;
}

/** Horizontal distance between a pipe and the flapper; 0 once they overlap. */
function distance(state: SimState, p: PipeState): number {
  const f = state.flappers[0];
  return Math.max(0, p.x - (f.x + f.width), f.x - (p.x + p.width));
}

const SEEDS = [1, 2, 3, 4, 5, 6];

const gapSize = (p: PipeState) => p.gapBottom - p.gapTop;

/** Every jump of a gap between one step and the next, and how far its pipe was at the time. */
function jumps(samples: Sample[]) {
  const found: { id: number; size: number; distance: number }[] = [];
  for (let i = 1; i < samples.length; i++) {
    for (const p of samples[i].state.pipes) {
      const before = samples[i - 1].state.pipes.find((q) => q.id === p.id);
      if (!before || before.gapTop === p.gapTop) continue;
      expect(gapSize(p)).toBeCloseTo(gapSize(before));
      found.push({ id: p.id, size: Math.abs(p.gapTop - before.gapTop) / gapSize(p), distance: distance(samples[i].state, p) });
    }
  }
  return found;
}

describe("L4 glitch: gaps really jump", () => {
  // At the start of the level and at its very hardest.
  for (const [name, config] of [["at the start", L4], ["at its limit", HARDEST]] as const) {
    const twist = config.twist as GlitchTwist;
    const perSeed = Array.from({ length: 30 }, (_, i) => jumps(record(createSimulation(config, i + 1), 30)));
    const all = perSeed.flat();

    it(`moves gaps by up to the configured jump size, in view, ${name}`, () => {
      expect(all.length).toBeGreaterThan(40);
      for (const j of all) {
        expect(j.size).toBeLessThanOrEqual(twist.jumpSize[1] + 0.0001);
        // Never so small it isn't a surprise, even when two jumps come in a row.
        expect(j.size).toBeGreaterThan(0.9);
        expect(j.distance).toBeLessThan(WORLD.width - 76);
      }
      expect(Math.max(...all.map((j) => j.size))).toBeGreaterThan(1.2);
    });

    it(`never moves a gap once its pipe is close, ${name}`, () => {
      // A step's worth of scrolling can pass between the threshold and the jump.
      for (const j of all) expect(j.distance).toBeGreaterThan(twist.settleDistance - config.scrollSpeed * FIXED_DT);
      // Settled before the flapper has even cleared the pipe in front.
      expect(twist.settleDistance).toBeGreaterThan(config.pipeSpacing - config.pipeWidth - 16);
    });
  }

  it("always settles where the same level without glitching puts the gap", () => {
    for (const seed of SEEDS) {
      const settled = new Map<number, number>();
      for (const { state } of record(createSimulation(L4, seed), 30)) {
        for (const p of state.pipes) if (distance(state, p) === 0) settled.set(p.id, p.gapTop);
      }
      const plain = new Map<number, number>();
      for (const { state } of record(createSimulation(PLAIN, seed), 30)) for (const p of state.pipes) plain.set(p.id, p.gapTop);
      expect(settled.size).toBeGreaterThan(0);
      for (const [id, gapTop] of settled) if (plain.has(id)) expect(gapTop).toBeCloseTo(plain.get(id)!);
    }
  });

  it("keeps every gap on screen wherever it jumps", () => {
    for (const seed of SEEDS) {
      for (const { state } of record(createSimulation(L4, seed), 30)) {
        for (const p of state.pipes) {
          expect(p.gapTop).toBeGreaterThanOrEqual(L4.gapMargin - 0.001);
          expect(p.gapBottom).toBeLessThanOrEqual(WORLD.floorY - L4.gapMargin + 0.001);
        }
      }
    }
  });
});

describe("L4 glitch: display offsets and intensity", () => {
  const runs = SEEDS.map((seed) => record(createSimulation(L4, seed), 30));
  const all = runs.flat();

  it("exposes intensity between 0 and 1 and visibly jitters and flickers pipes", () => {
    let jittered = 0;
    let hidden = 0;
    for (const { state } of all) {
      for (const p of state.pipes) {
        expect(p.glitch.intensity).toBeGreaterThanOrEqual(0);
        expect(p.glitch.intensity).toBeLessThanOrEqual(1);
        if (p.glitch.offsetX !== 0 || p.glitch.offsetY !== 0) jittered++;
        if (!p.glitch.visible) hidden++;
      }
    }
    expect(jittered).toBeGreaterThan(100);
    expect(hidden).toBeGreaterThan(10);
  });

  it("gets weaker as a pipe gets closer to the flapper", () => {
    for (const { state } of all) {
      const byDistance = [...state.pipes].sort((a, b) => distance(state, a) - distance(state, b));
      for (let i = 1; i < byDistance.length; i++) {
        expect(byDistance[i].glitch.intensity).toBeGreaterThanOrEqual(byDistance[i - 1].glitch.intensity);
      }
    }
  });

  it("calms right down for the pipe about to be flown through", () => {
    let closeSeen = 0;
    for (const { state } of all) {
      for (const p of state.pipes) {
        const d = distance(state, p);
        if (d === 0) {
          closeSeen++;
          expect(p.glitch.intensity).toBe(0);
          expect(p.glitch.offsetX).toBe(0);
          expect(p.glitch.offsetY).toBe(0);
          expect(p.glitch.visible).toBe(true);
        }
        if (d > WORLD.width / 2) expect(p.glitch.intensity).toBeGreaterThan(0.5);
      }
    }
    expect(closeSeen).toBeGreaterThan(0);
  });

  it("is deterministic for the same seed and differs between seeds", () => {
    const glitches = (seed: number) =>
      record(createSimulation(L4, seed), 10).map((s) => s.state.pipes.map((p) => p.glitch));
    expect(glitches(9)).toEqual(glitches(9));
    expect(glitches(9)).not.toEqual(glitches(10));
  });
});

describe("levels without glitch", () => {
  it("never glitches pipes in a level without the twist", () => {
    for (const { state } of record(createSimulation(PLAIN, 1), 20)) {
      for (const p of state.pipes) {
        expect(p.glitch).toEqual({ intensity: 0, offsetX: 0, offsetY: 0, visible: true });
      }
    }
  });
});
