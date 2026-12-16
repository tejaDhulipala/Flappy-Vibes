import { describe, expect, it } from "vitest";
import { FIXED_DT, WORLD, levelConfig } from "./config";
import { createSimulation, type PipeState, type SimEvent, type SimState, type Simulation } from "./simulation";

// Without its difficulty ramp; ramp.test.ts covers that.
const L4 = { ...levelConfig(4), ramp: undefined };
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

const hitbox = ({ id, x, width, gapTop, gapBottom, passed }: PipeState) => ({ id, x, width, gapTop, gapBottom, passed });

/** Horizontal distance between a pipe and the flapper; 0 once they overlap. */
function distance(state: SimState, p: PipeState): number {
  const f = state.flappers[0];
  return Math.max(0, p.x - (f.x + f.width), f.x - (p.x + p.width));
}

const SEEDS = [1, 2, 3, 4, 5, 6];

describe("L4 glitch: hitboxes never move", () => {
  it("plays out exactly like the same level without glitching, for the same seed and inputs", () => {
    for (const seed of SEEDS) {
      const glitchy = record(createSimulation(L4, seed), 30);
      const plain = record(createSimulation(PLAIN, seed), 30);
      expect(glitchy.length).toBe(plain.length);
      for (let i = 0; i < plain.length; i++) {
        expect(glitchy[i].events).toEqual(plain[i].events);
        expect(glitchy[i].state.flappers).toEqual(plain[i].state.flappers);
        expect(glitchy[i].state.pipes.map(hitbox)).toEqual(plain[i].state.pipes.map(hitbox));
      }
    }
  });

  it("crashes on the true hitbox, not the glitched display position", () => {
    for (const seed of SEEDS) {
      const glitchy = record(createSimulation(L4, seed), 10, (s) => ({ flaps: [s.tick % 8 === 0] }));
      const plain = record(createSimulation(PLAIN, seed), 10, (s) => ({ flaps: [s.tick % 8 === 0] }));
      expect(glitchy.length).toBe(plain.length);
      expect(glitchy.at(-1)!.events).toEqual(plain.at(-1)!.events);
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
