/**
 * App shell: owns the fixed-timestep loop and wires input to the simulation.
 * Physics always advances in FIXED_DT steps, whatever the frame rate.
 */
import { FIXED_DT, NORMAL_LEVEL } from "./sim/config";
import { createSimulation, type Simulation } from "./sim/simulation";
import { createRenderer, type Overlay } from "./render";

/** Longest frame gap the loop will catch up on (e.g. after a tab switch). */
const MAX_FRAME_TIME = 0.25;
/** Delay after a crash before Space can restart, so a panicked flap doesn't. */
const RETRY_DELAY = 0.4;

const screen = document.getElementById("screen") as HTMLCanvasElement;
const renderer = createRenderer(screen);

let sim: Simulation;
let phase: Overlay;
let overFor = 0;
let flapQueued = false;

function newRun(): void {
  sim = createSimulation(NORMAL_LEVEL, (Math.random() * 2 ** 32) >>> 0);
  phase = "ready";
  flapQueued = false;
}

function flap(): void {
  if (phase === "over") return;
  phase = "playing";
  flapQueued = true;
}

window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" && e.code !== "ArrowUp") return;
  e.preventDefault();
  if (e.repeat) return;
  if (phase === "over") {
    if (e.code === "Space" && overFor >= RETRY_DELAY) newRun();
    return;
  }
  flap();
});

window.addEventListener("mousedown", (e) => {
  if (e.button === 0) flap();
});

let last = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += Math.min((now - last) / 1000, MAX_FRAME_TIME);
  last = now;

  while (accumulator >= FIXED_DT) {
    accumulator -= FIXED_DT;
    if (phase === "ready") continue;
    const events = sim.step({ flaps: [flapQueued] });
    flapQueued = false;
    if (phase === "playing" && events.some((e) => e.type === "crash")) {
      phase = "over";
      overFor = 0;
    }
    if (phase === "over") overFor += FIXED_DT;
  }

  renderer.draw(sim.state, phase);
  requestAnimationFrame(frame);
}

newRun();
requestAnimationFrame(frame);
