import { describe, expect, it } from "vitest";
import { FIXED_DT, WORLD, levelConfig } from "./config";
import { createSimulation, type SimEvent, type SimState, type Simulation } from "./simulation";

/** L3 without its difficulty ramp, so the calm speed stays put; ramp.test.ts covers the ramp. */
const L3 = { ...levelConfig(3), ramp: undefined };
const BASE_SPEED = L3.scrollSpeed;

/** A simple bot that aims for the centre of the next gap it hasn't cleared. */
function autopilotInput(state: SimState) {
  const f = state.flappers[0];
  const next = state.pipes.find((p) => p.x + p.width >= f.x);
  const target = next ? (next.gapTop + next.gapBottom) / 2 : WORLD.height / 2;
  const centre = f.y + f.height / 2;
  return { flaps: [centre > target + 4 && f.vy >= 0] };
}

interface Sample {
  tick: number;
  state: SimState;
  events: SimEvent[];
}

/** Plays L3 on autopilot, recording every step's snapshot and events. */
function record(seed: number, seconds: number, sim: Simulation = createSimulation(L3, seed)): Sample[] {
  const samples: Sample[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps && sim.state.alive; i++) {
    const events = sim.step(autopilotInput(sim.state));
    const state = sim.state;
    samples.push({ tick: state.tick, state, events });
  }
  return samples;
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const runs = SEEDS.map((seed) => record(seed, 40));
const all = runs.flat();
const eventsOf = (type: SimEvent["type"]) =>
  all.flatMap((s) => s.events.filter((e) => e.type === type).map((e) => ({ tick: s.tick, e })));

describe("L3 wind: gusts and warnings", () => {
  it("emits warning, start and end events for gusts of both directions", () => {
    const starts = eventsOf("gustStart");
    expect(starts.length).toBeGreaterThanOrEqual(20);
    expect(eventsOf("gustWarning").length).toBeGreaterThanOrEqual(starts.length);
    expect(eventsOf("gustEnd").length).toBeGreaterThanOrEqual(starts.length - SEEDS.length);
    const dirs = new Set(starts.map(({ e }) => e.type === "gustStart" && e.direction));
    expect(dirs).toEqual(new Set(["head", "tail"]));
  });

  it("warns about every gust at least about 1 s before it starts", () => {
    for (const run of runs) {
      let lastWarning: { tick: number; direction: string; strength: number } | undefined;
      for (const s of run) {
        for (const e of s.events) {
          if (e.type === "gustWarning") lastWarning = { tick: s.tick, ...e };
          if (e.type === "gustStart") {
            expect(lastWarning).toBeDefined();
            expect((s.tick - lastWarning!.tick) * FIXED_DT).toBeGreaterThanOrEqual(0.95);
            expect(e.direction).toBe(lastWarning!.direction);
            expect(e.strength).toBe(lastWarning!.strength);
            lastWarning = undefined;
          }
        }
      }
    }
  });

  it("exposes the upcoming gust once warned, and the current gust while it blows", () => {
    for (const run of runs) {
      let warned = false;
      for (const s of run) {
        for (const e of s.events) {
          if (e.type === "gustWarning") warned = true;
          if (e.type === "gustStart") warned = false;
        }
        const { wind } = s.state;
        if (warned) {
          expect(wind.upcoming).not.toBeNull();
          expect(wind.upcoming!.startsIn).toBeGreaterThan(0);
          expect(wind.upcoming!.startsIn).toBeLessThanOrEqual(L3.twist.kind === "wind" ? L3.twist.warningTime : 0);
        } else {
          expect(wind.upcoming).toBeNull();
        }
        if (s.events.some((e) => e.type === "gustStart")) {
          expect(wind.current).not.toBeNull();
          expect(wind.current!.timeLeft).toBeGreaterThan(0);
        }
        if (s.events.some((e) => e.type === "gustEnd")) expect(wind.current).toBeNull();
      }
    }
  });

  it("slows the scrolling partway in headwinds, never close to a standstill", () => {
    let slowest = Infinity;
    for (const s of all) {
      if (!s.state.alive) continue;
      if (s.state.wind.current?.direction === "head") {
        expect(s.state.scrollSpeed).toBeLessThan(BASE_SPEED);
        slowest = Math.min(slowest, s.state.scrollSpeed);
      }
    }
    expect(slowest).toBeGreaterThan(BASE_SPEED * 0.5);
    expect(slowest).toBeLessThan(BASE_SPEED * 0.7);
  });

  it("blows headwinds long enough to fly at least one pipe at the slower pace", () => {
    const cleared: number[] = [];
    for (const run of runs) {
      let count: number | undefined;
      for (const { events } of run) {
        for (const e of events) {
          if (e.type === "gustStart" && e.direction === "head") count = 0;
          if (e.type === "score" && count !== undefined) count++;
          if (e.type === "gustEnd" && count !== undefined) {
            cleared.push(count);
            count = undefined;
          }
        }
      }
    }
    expect(cleared.length).toBeGreaterThan(5);
    expect(cleared.filter((n) => n >= 1).length / cleared.length).toBeGreaterThan(0.7);
    expect(Math.max(...cleared)).toBeLessThanOrEqual(3);
  });

  it("speeds the scrolling up during tailwinds and is back to normal when calm", () => {
    let sawTail = false;
    for (const s of all) {
      if (!s.state.alive) continue;
      const current = s.state.wind.current;
      if (current?.direction === "tail") {
        sawTail = true;
        expect(s.state.scrollSpeed).toBeGreaterThan(BASE_SPEED);
        expect(s.state.scrollSpeed).toBeCloseTo(BASE_SPEED + current.strength);
      }
      if (!current) expect(s.state.scrollSpeed).toBe(BASE_SPEED);
    }
    expect(sawTail).toBe(true);
  });

  it("moves the pipes at the current scroll speed", () => {
    for (const run of runs) {
      for (let i = 1; i < run.length; i++) {
        const before = run[i - 1].state;
        const after = run[i].state;
        if (!after.alive) continue;
        const pipe = after.pipes.find((p) => p.id === before.pipes[0].id);
        if (!pipe) continue;
        expect(before.pipes[0].x - pipe.x).toBeCloseTo(after.scrollSpeed * FIXED_DT);
      }
    }
  });

  it("is deterministic for the same seed and inputs", () => {
    expect(record(11, 30)).toEqual(record(11, 30));
  });

  it("schedules different gusts for different seeds", () => {
    const firstGust = (seed: number) =>
      record(seed, 15)
        .flatMap((s) => s.events)
        .find((e) => e.type === "gustWarning");
    expect(firstGust(1)).not.toEqual(firstGust(2));
  });
});

describe("levels without wind", () => {
  it("never gusts in L2", () => {
    const sim = createSimulation(levelConfig(2), 1);
    const samples = record(1, 20, sim);
    expect(samples.flatMap((s) => s.events).filter((e) => e.type.startsWith("gust"))).toEqual([]);
    for (const s of samples) {
      expect(s.state.wind).toEqual({ current: null, upcoming: null });
    }
  });
});
