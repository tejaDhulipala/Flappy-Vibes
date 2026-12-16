/**
 * The renderer: draws a simulation snapshot as factory pixel art on the
 * low-res grid and scales it up with sharp pixels. It reads the simulation
 * and never changes it. Visual-only state (asterisks, scroll for parallax,
 * leg kicks, GPT's light cone) lives here.
 */
import { FIXED_DT, WORLD, type LevelNumber } from "./sim/config";
import type { FlapperState, SimEvent, SimState, WindDirection } from "./sim/simulation";
import {
  ASTERISK_SIZE,
  PALETTE,
  asteriskSprite,
  claudeSprites,
  gptSprite,
  type ClaudePose,
  type Sprite,
} from "./art";
import { createBackground, type Background } from "./background";
import { drawPipe, lightPipeEdges } from "./pipes";
import { drawText } from "./font";
import { createMenus, type LoadingView, type SelectView } from "./menus";
import { LEVEL_INFO, TERMINAL, cursorBlink, plate, terminal } from "./ui";

const COLOURS = {
  cone: "rgba(240, 245, 220, 0.28)",
  coneCore: "rgba(255, 252, 230, 0.5)",
  text: PALETTE.white,
  textOutline: PALETTE.soot,
  headwind: PALETTE.warning,
  headwindDim: PALETTE.warningDim,
  tailwind: PALETTE.tailwind,
  tailwindDim: PALETTE.tailwindDim,
  badge: PALETTE.haze,
  dim: PALETTE.smog4,
};

/** How long GPT's light cone shines after each flap, in steps. */
const CONE_STEPS = 18;
/** How far GPT's light cone reaches down, px. */
const CONE_LENGTH = 50;
const coneHalfWidth = (depth: number) => 3 + Math.floor(depth / 3);

/** How long one half of Claude's leg kick lasts, in steps. */
const KICK_STEPS = 5;

/** Asterisk fall acceleration, px/s², and most kept at once. */
const ASTERISK_GRAVITY = 520;
const MAX_ASTERISKS = 160;

/** Strength at which the windsock is drawn fully out, px/s. */
const FULL_SOCK_STRENGTH = 75;
const SMOG_STREAKS = 14;

/** Crash effects, in steps: screen shake, white flash, and one quarter turn of the tumble. */
const SHAKE_STEPS = 22;
const SHAKE_PX = 4;
const FLASH_STEPS = 14;
const TUMBLE_STEP = 4;
const SPARK_COUNT = 26;
const DEBRIS_COUNT = 12;
const PARTICLE_GRAVITY = 420;

/** The score's pixel-font scale, how long it pops after each point (steps), and how many scales bigger it gets. */
const SCORE_SCALE = 4;
const POP_STEPS = 12;
const POP_GROWTH = 2;

/** How long the unlock siren sweeps, in steps. */
const SIREN_STEPS = 150;

/** What is shown over the game while a level is on screen. */
export type Overlay =
  | { kind: "ready" }
  | { kind: "playing" }
  /** The run just ended: crash effects play out before the game-over panel. */
  | { kind: "crashed" }
  | { kind: "paused" }
  | {
      kind: "over";
      score: number;
      best: number;
      newBest: boolean;
      /** The level newly unlocked during this run, if any. */
      unlocked: LevelNumber | null;
      /** Whether this run newly earned the badge. */
      badge: boolean;
    };

export interface Renderer {
  /**
   * Takes in a step's events and the state after it, for visual effects
   * that outlive the step. Call once per simulation step.
   */
  notice(events: readonly SimEvent[], state: SimState): void;
  /**
   * Draws a level being played. `banner` is a terminal-style message shown
   * across the play area, such as a new unlock, or null for none.
   */
  draw(state: SimState, overlay: Overlay, level: LevelNumber, banner: string | null, muted: boolean): void;
  /** The boot-terminal loading screen. `t` is seconds since boot began. */
  drawLoading(view: LoadingView, t: number): void;
  /** The title slamming in over the finished boot screen, `t` seconds after it started. */
  drawTitle(view: LoadingView, t: number): void;
  drawSelect(view: SelectView, t: number): void;
  /** Builds the sprites and factory backdrop. Call once while loading, before `draw`. */
  loadArt(): void;
  /** Converts a point in the window to low-res world pixels. */
  toWorld(clientX: number, clientY: number): { x: number; y: number };
}

/** An orange asterisk dropped by a flap: falling, or landed on the conveyor. */
interface Asterisk {
  x: number;
  y: number;
  vy: number;
  landed: boolean;
}

/** A spark or a piece of debris thrown out by a crash. */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Steps left to live. */
  life: number;
  size: number;
  colour: string;
  /** Debris bounces on the floor and lingers; sparks burn out. */
  debris: boolean;
}

export function createRenderer(screen: HTMLCanvasElement): Renderer {
  const low = document.createElement("canvas");
  low.width = WORLD.width;
  low.height = WORLD.height;
  const g = low.getContext("2d")!;
  const out = screen.getContext("2d")!;

  // Claude is needed on the loading screen itself; everything else loads behind it.
  const claude = claudeSprites();
  const menus = createMenus(claude);
  let gpt: Sprite;
  let asterisk: Sprite;
  let background: Background;

  function loadArt(): void {
    gpt = gptSprite();
    asterisk = asteriskSprite();
    background = createBackground();
  }

  /** Tick of each flapper's last flap: Claude's for the leg kick, GPT's for its light cone. */
  let claudeFlapTick = -Infinity;
  let gptFlapTick = -Infinity;
  /** How far the world has scrolled this run, px, for the floor and parallax. */
  let scroll = 0;
  let asterisks: Asterisk[] = [];
  /** Tick of the crash, the last point and the unlock, for timed effects. */
  let crashTick = -Infinity;
  let scoreTick = -Infinity;
  let sirenTick = -Infinity;
  /** Last tick a wreck was still falling, so it stops turning once it lands. */
  let tumbleEnd = 0;
  let particles: Particle[] = [];

  function resetRun(): void {
    claudeFlapTick = -Infinity;
    gptFlapTick = -Infinity;
    scroll = 0;
    asterisks = [];
    crashTick = -Infinity;
    scoreTick = -Infinity;
    sirenTick = -Infinity;
    particles = [];
  }

  /** A burst of orange sparks and pixel debris from the wreck. */
  function burst(f: FlapperState, flapper: number): void {
    const cx = f.x + f.width / 2;
    const cy = f.y + f.height / 2;
    const body = flapper === 1 ? [PALETTE.gpt, PALETTE.gptShade] : [PALETTE.claude, PALETTE.claudeShade];
    for (let i = 0; i < SPARK_COUNT + DEBRIS_COUNT; i++) {
      const debris = i >= SPARK_COUNT;
      const angle = Math.random() * Math.PI * 2;
      const speed = debris ? 40 + Math.random() * 70 : 70 + Math.random() * 130;
      const sparkColours = [PALETTE.spark, PALETTE.sparkHot, PALETTE.claude, PALETTE.rust4];
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (debris ? 60 : 30),
        life: debris ? 120 + Math.floor(Math.random() * 60) : 14 + Math.floor(Math.random() * 18),
        size: debris ? 2 + Math.floor(Math.random() * 2) : 1,
        colour: debris
          ? [...body, PALETTE.rust3, PALETTE.smog3][Math.floor(Math.random() * 4)]
          : sparkColours[Math.floor(Math.random() * sparkColours.length)],
        debris,
      });
    }
  }

  function moveParticles(): void {
    for (const p of particles) {
      p.life--;
      p.vy += PARTICLE_GRAVITY * FIXED_DT * (p.debris ? 1 : 0.5);
      p.x += p.vx * FIXED_DT;
      p.y += p.vy * FIXED_DT;
      if (p.debris && p.y + p.size >= WORLD.floorY) {
        p.y = WORLD.floorY - p.size;
        p.vy = Math.abs(p.vy) > 30 ? -p.vy * 0.35 : 0;
        p.vx *= 0.6;
      }
    }
    particles = particles.filter((p) => p.life > 0);
  }

  /** Where a falling asterisk at `x` comes to rest: on the floor or on top of the stack below it. */
  function restingY(a: Asterisk): number {
    let rest = WORLD.floorY - ASTERISK_SIZE;
    for (const b of asterisks) {
      if (b.landed && Math.abs(b.x - a.x) < ASTERISK_SIZE - 1) rest = Math.min(rest, b.y - ASTERISK_SIZE + 1);
    }
    return rest;
  }

  function moveAsterisks(scrollStep: number): void {
    for (const a of asterisks) {
      // Everything rides the conveyor with the world.
      a.x -= scrollStep;
      if (a.landed) continue;
      a.vy += ASTERISK_GRAVITY * FIXED_DT;
      a.y += a.vy * FIXED_DT;
      const rest = restingY(a);
      if (a.y >= rest) {
        a.y = rest;
        a.landed = true;
      }
    }
    asterisks = asterisks.filter((a) => a.x > -ASTERISK_SIZE);
    if (asterisks.length > MAX_ASTERISKS) asterisks.splice(0, asterisks.length - MAX_ASTERISKS);
  }

  function notice(events: readonly SimEvent[], state: SimState): void {
    const scrollStep = state.scrollSpeed * FIXED_DT;
    scroll += scrollStep;
    moveAsterisks(scrollStep);
    moveParticles();
    for (const e of events) {
      if (e.type === "score") scoreTick = state.tick;
      if (e.type === "unlock") sirenTick = state.tick;
      if (e.type === "crash") {
        // In L5 both flappers can crash in the same step; the shake starts once.
        crashTick = state.tick;
        tumbleEnd = state.tick;
        burst(state.flappers[e.flapper], e.flapper);
      }
      if (e.type !== "flap") continue;
      if (e.flapper === 1) gptFlapTick = state.tick;
      if (e.flapper !== 0) continue;
      claudeFlapTick = state.tick;
      const f = state.flappers[0];
      // Nothing may give away where Claude is while it's above the screen.
      if (f.y + f.height <= 0) continue;
      asterisks.push({ x: f.x + f.width / 2 - 2, y: f.y + f.height - 3, vy: 20, landed: false });
    }
  }

  /**
   * Makes the play area as big as fits the window, at any size or zoom. The
   * frame is first scaled up by a whole number that covers the real display
   * pixels, then the browser shrinks it to the exact size. That keeps pixels
   * sharp and all the same size even when the fit isn't a whole number.
   */
  function fitToWindow(): void {
    const fit = Math.min(window.innerWidth / WORLD.width, window.innerHeight / WORLD.height);
    const scale = Math.max(1, Math.ceil(fit * window.devicePixelRatio - 0.01));
    screen.width = WORLD.width * scale;
    screen.height = WORLD.height * scale;
    screen.style.width = `${WORLD.width * fit}px`;
    screen.style.height = `${WORLD.height * fit}px`;
    out.imageSmoothingEnabled = false;
  }
  window.addEventListener("resize", fitToWindow);
  fitToWindow();

  const windColour = (d: WindDirection) => (d === "head" ? COLOURS.headwind : COLOURS.tailwind);
  const windDim = (d: WindDirection) => (d === "head" ? COLOURS.headwindDim : COLOURS.tailwindDim);

  /**
   * The blinking warning plate at the side the gust blows from, with pixel
   * chevrons: a headwind comes from the right and points left, a tailwind
   * from the left and points right.
   */
  function warningArrow(direction: WindDirection, tick: number): void {
    const head = direction === "head";
    const w = 30;
    const h = 20;
    const x = head ? WORLD.width - w - 4 : 4;
    const y = 140;
    g.fillStyle = PALETTE.soot;
    g.fillRect(x, y, w, h);
    g.fillStyle = windDim(direction);
    g.fillRect(x, y, w, 1);
    g.fillRect(x, y + h - 1, w, 1);
    g.fillRect(x, y, 1, h);
    g.fillRect(x + w - 1, y, 1, h);
    if (Math.floor(tick / 8) % 2 === 1) return;
    g.fillStyle = windColour(direction);
    for (let c = 0; c < 3; c++) {
      const cx = x + 6 + c * 8;
      for (let i = 0; i < 6; i++) {
        const dx = head ? i : 5 - i;
        g.fillRect(cx + dx, y + 4 + i, 2, 1);
        g.fillRect(cx + dx, y + 15 - i, 2, 1);
      }
    }
  }

  /** A striped windsock on a riveted pole in the top-right: points where the wind blows, longer when stronger. */
  function windsock(direction: WindDirection, strength: number, tick: number): void {
    const poleX = WORLD.width - 30;
    const topY = 38;
    g.fillStyle = PALETTE.smog3;
    g.fillRect(poleX, topY - 2, 2, 28);
    g.fillStyle = PALETTE.smog4;
    g.fillRect(poleX, topY - 3, 2, 1);
    g.fillStyle = PALETTE.smog2;
    g.fillRect(poleX - 3, topY + 26, 8, 2);
    const length = Math.max(4, Math.round((Math.min(strength, FULL_SOCK_STRENGTH) / FULL_SOCK_STRENGTH) * 22));
    const flutter = Math.floor(tick / 6) % 2;
    const sign = direction === "head" ? -1 : 1;
    for (let i = 0; i < length; i++) {
      const h = 7 - Math.floor((i / length) * 4);
      const x = poleX + (sign > 0 ? 2 + i : -1 - i);
      const droop = (i > length / 2 ? flutter : 0) + Math.floor(i / 8);
      g.fillStyle = Math.floor(i / 4) % 2 === 0 ? windColour(direction) : PALETTE.white;
      g.fillRect(x, topY + droop + Math.floor((7 - h) / 2), 1, h);
    }
  }

  /** Smog wisps blowing across while a gust lasts, each with a brighter leading edge. */
  function smogStreaks(direction: WindDirection, strength: number, tick: number): void {
    const speed = 2 + strength / 15;
    for (let i = 0; i < SMOG_STREAKS; i++) {
      const y = 20 + ((i * 97) % (WORLD.floorY - 30));
      const len = 14 + ((i * 37) % 20);
      const span = WORLD.width + len;
      const travelled = (tick * speed + i * 53) % span;
      const x = Math.round(direction === "head" ? WORLD.width - travelled : travelled - len);
      g.fillStyle = "rgba(120, 140, 115, 0.35)";
      g.fillRect(x, y, len, 2);
      g.fillStyle = "rgba(190, 200, 175, 0.5)";
      g.fillRect(direction === "head" ? x : x + len - 4, y, 4, 1);
      g.fillRect(x + 3, y + 3, Math.floor(len / 2), 1);
    }
  }

  function claudePose(tick: number): ClaudePose {
    const age = tick - claudeFlapTick;
    if (age >= 0 && age < KICK_STEPS) return "kickBack";
    if (age >= KICK_STEPS && age < KICK_STEPS * 2) return "kickForward";
    return "idle";
  }

  /**
   * Draws a flapper's sprite. A wreck tumbles in quarter turns, which keep
   * its pixels sharp, until it lands on the floor.
   */
  function drawFlapper(sprite: Sprite, f: FlapperState, x: number, tick: number): void {
    if (f.alive || crashTick === -Infinity) {
      g.drawImage(sprite, Math.round(x), Math.round(f.y));
      return;
    }
    const landed = f.y + f.height >= WORLD.floorY;
    if (!landed) tumbleEnd = tick;
    const turns = Math.floor((tumbleEnd - crashTick) / TUMBLE_STEP) + 1;
    g.save();
    g.translate(Math.round(x + sprite.width / 2), Math.round(f.y + f.height / 2));
    g.rotate((turns % 4) * (Math.PI / 2));
    g.drawImage(sprite, -Math.floor(sprite.width / 2), -Math.floor(sprite.height / 2));
    g.restore();
  }

  /** Claude never tilts in flight; only its legs kick. */
  function drawClaude(f: FlapperState, tick: number): void {
    drawFlapper(f.alive ? claude[claudePose(tick)] : claude.idle, f, f.x, tick);
  }

  function drawGpt(f: FlapperState, tick: number): void {
    drawFlapper(gpt, f, f.x + (f.width - gpt.width) / 2, tick);
  }

  function drawParticles(): void {
    for (const p of particles) {
      g.fillStyle = p.colour;
      g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
  }

  /** The score at the top, popping bigger for a moment after each point. */
  function drawScore(state: SimState): void {
    const age = state.tick - scoreTick;
    const pop = age >= 0 && age < POP_STEPS ? Math.round(POP_GROWTH * (1 - age / POP_STEPS)) : 0;
    const scale = SCORE_SCALE + pop;
    drawText(g, String(state.score), WORLD.width / 2, 12 - Math.round((pop * 5) / 2), {
      scale,
      colour: COLOURS.text,
      outline: COLOURS.textOutline,
      shadow: 1,
      shadowColour: COLOURS.textOutline,
      align: "center",
    });
  }

  /**
   * The unlock siren: a red beam from a rooftop lamp sweeping back and forth
   * across the screen, with the whole scene pulsing red.
   */
  function drawSiren(tick: number): void {
    const age = tick - sirenTick;
    if (age < 0 || age >= SIREN_STEPS) return;
    const fade = age < SIREN_STEPS - 30 ? 1 : (SIREN_STEPS - age) / 30;
    g.globalAlpha = fade;
    g.fillStyle = `rgba(200, 48, 42, ${0.08 + 0.08 * Math.sin(age * 0.35)})`;
    g.fillRect(0, 0, WORLD.width, WORLD.height);
    const lampX = WORLD.width / 2;
    const lampY = 0;
    const angle = Math.PI / 2 + Math.sin(age * 0.09) * 1.1;
    const spread = 0.22;
    const reach = WORLD.height * 1.4;
    g.fillStyle = "rgba(255, 60, 40, 0.28)";
    g.beginPath();
    g.moveTo(lampX, lampY);
    g.lineTo(lampX + Math.cos(angle - spread) * reach, lampY + Math.sin(angle - spread) * reach);
    g.lineTo(lampX + Math.cos(angle + spread) * reach, lampY + Math.sin(angle + spread) * reach);
    g.closePath();
    g.fill();
    // The lamp itself, blinking.
    g.fillStyle = PALETTE.soot;
    g.fillRect(lampX - 7, 0, 14, 5);
    g.fillStyle = Math.floor(age / 6) % 2 === 0 ? PALETTE.warning : PALETTE.warningDim;
    g.fillRect(lampX - 5, 0, 10, 4);
    g.fillStyle = PALETTE.white;
    g.fillRect(lampX - 2, 1, 2, 1);
    g.globalAlpha = 1;
  }

  /** The white crash flash, fading out. */
  function drawFlash(tick: number): void {
    const age = tick - crashTick;
    if (age < 0 || age >= FLASH_STEPS) return;
    g.fillStyle = `rgba(255, 255, 255, ${0.85 * (1 - age / FLASH_STEPS)})`;
    g.fillRect(0, 0, WORLD.width, WORLD.height);
  }

  /** Whole-pixel screen shake after a crash, dying away. */
  function shakeOffset(tick: number): { x: number; y: number } {
    const age = tick - crashTick;
    if (age < 0 || age >= SHAKE_STEPS) return { x: 0, y: 0 };
    const size = SHAKE_PX * (1 - age / SHAKE_STEPS);
    return {
      x: Math.round((Math.random() * 2 - 1) * size),
      y: Math.round((Math.random() * 2 - 1) * size),
    };
  }

  /**
   * A fading cone of light shining down from GPT's underside after each
   * flap: a dithered pixel bloom around a brighter core, which catches the
   * edges of the pipes below.
   */
  function lightCone(f: FlapperState, state: SimState): void {
    const age = state.tick - gptFlapTick;
    if (age < 0 || age >= CONE_STEPS) return;
    const fade = 1 - age / CONE_STEPS;
    const cx = Math.round(f.x + f.width / 2);
    const top = Math.round(f.y + f.height);
    g.globalAlpha = fade;
    for (let i = 0; i < CONE_LENGTH; i++) {
      const half = coneHalfWidth(i);
      const y = top + i;
      g.fillStyle = COLOURS.cone;
      g.fillRect(cx - half, y, half * 2, 1);
      g.fillStyle = COLOURS.coneCore;
      const core = Math.max(1, Math.floor(half / 2));
      g.fillRect(cx - core, y, core * 2, 1);
      // Bloom: a checkerboard of pixels spilling past the cone's edge.
      g.fillStyle = COLOURS.cone;
      for (let b = 1; b <= 3; b++) {
        if ((i + b) % 2 === 0) {
          g.fillRect(cx - half - b, y, 1, 1);
          g.fillRect(cx + half + b - 1, y, 1, 1);
        }
      }
    }
    g.globalAlpha = 1;
    lightPipeEdges(g, state.pipes, cx, top, CONE_LENGTH, coneHalfWidth, fade);
  }

  function drawAsterisks(): void {
    for (const a of asterisks) g.drawImage(asterisk, Math.round(a.x), Math.round(a.y));
  }

  function draw(state: SimState, overlay: Overlay, level: LevelNumber, banner: string | null, muted: boolean): void {
    if (state.tick === 0) resetRun();
    const t = performance.now() / 1000;

    background.drawBack(g, level, scroll, t);
    for (const p of state.pipes) drawPipe(g, p, t, state.tick);
    background.drawFloor(g, scroll);
    background.drawShade(g, level, t);

    // Claude's orange and GPT's light stay bright above the level's gloom.
    drawAsterisks();
    // GPT first, so Claude is drawn on top where they overlap.
    if (state.flappers[1]) {
      lightCone(state.flappers[1], state);
      drawGpt(state.flappers[1], state.tick);
    }
    drawClaude(state.flappers[0], state.tick);
    drawParticles();

    const { current, upcoming } = state.wind;
    if (current) smogStreaks(current.direction, current.strength, state.tick);
    if (upcoming) warningArrow(upcoming.direction, state.tick);
    const sock = current ?? upcoming;
    if (sock) windsock(sock.direction, sock.strength, state.tick);

    drawSiren(state.tick);
    drawFlash(state.tick);
    drawScore(state);
    if (banner) {
      terminal(g, { x: 16, y: 48, w: 208, h: 21 }, "green", (glass) => {
        drawText(g, `> ${banner}${cursorBlink(t)}`, WORLD.width / 2, glass.y + 4, {
          colour: TERMINAL.green.text,
          align: "center",
        });
      });
    }
    if (muted) drawText(g, "MUTED", 4, 4, { colour: COLOURS.dim, outline: COLOURS.textOutline });

    switch (overlay.kind) {
      case "ready":
        drawReady(level, state.flappers.length > 1);
        break;
      case "paused":
        drawPaused(muted);
        break;
      case "over":
        drawGameOver(overlay, t);
        break;
      case "playing":
      case "crashed":
        break;
    }

    present(shakeOffset(state.tick));
  }

  /** The control-panel plate shown before the first flap. */
  function drawReady(level: LevelNumber, dual: boolean): void {
    // Below where the flappers wait, so it never hides them.
    const r = { x: 28, y: 234, w: 184, h: 52 };
    plate(g, r);
    drawText(g, `LEVEL ${level}: ${LEVEL_INFO[level].name}`, WORLD.width / 2, r.y + 8, {
      scale: dual ? 1 : 2,
      colour: PALETTE.haze,
      shadow: 1,
      shadowColour: PALETTE.soot,
      align: "center",
    });
    drawText(g, dual ? "CLAUDE: SPACE   GPT: ↑" : "FLAP: SPACE / ↑ / CLICK", WORLD.width / 2, r.y + 26, {
      colour: PALETTE.white,
      align: "center",
    });
    drawText(g, "ESC: MENU", WORLD.width / 2, r.y + 38, { colour: PALETTE.smog4, align: "center" });
  }

  function drawPaused(muted: boolean): void {
    const { text: green, dim } = TERMINAL.green;
    const t = performance.now() / 1000;
    terminal(g, { x: 36, y: 122, w: 168, h: 96 }, "green", (glass) => {
      drawText(g, `> PAUSED${cursorBlink(t)}`, glass.x + 8, glass.y + 8, { scale: 2, colour: green });
      drawText(g, "> ESC / P: RESUME", glass.x + 8, glass.y + 34, { colour: green });
      drawText(g, "> Q: QUIT TO MENU", glass.x + 8, glass.y + 46, { colour: green });
      drawText(g, `> M: ${muted ? "UNMUTE" : "MUTE"}`, glass.x + 8, glass.y + 58, { colour: green });
      drawText(g, "RUN HELD IN MEMORY", glass.x + 8, glass.y + 74, { colour: dim });
    });
  }

  /** The game-over panel: a red-alert terminal. */
  function drawGameOver(over: Extract<Overlay, { kind: "over" }>, t: number): void {
    const { text: red, dim, edge } = TERMINAL.red;
    g.fillStyle = "rgba(40, 0, 0, 0.35)";
    g.fillRect(0, 0, WORLD.width, WORLD.height);
    terminal(g, { x: 20, y: 100, w: 200, h: 146 }, "red", (glass) => {
      const left = glass.x + 8;
      const right = glass.x + glass.w - 8;
      const blink = Math.floor(t * 3) % 2 === 0;
      g.fillStyle = blink ? edge : TERMINAL.red.dim;
      g.fillRect(glass.x, glass.y, glass.w, 13);
      drawText(g, "!! RED ALERT !!", glass.x + glass.w / 2, glass.y + 4, { colour: PALETTE.white, align: "center" });
      drawText(g, "> UNIT CRASHED", left, glass.y + 20, { colour: red });
      drawText(g, "> SCORE", left, glass.y + 38, { colour: red });
      drawText(g, String(over.score), right, glass.y + 34, { scale: 2, colour: PALETTE.white, align: "right" });
      drawText(g, "> BEST", left, glass.y + 56, { colour: red });
      drawText(g, String(over.best), right, glass.y + 52, { scale: 2, colour: red, align: "right" });
      if (over.newBest) drawText(g, "NEW!", right - 26, glass.y + 56, { colour: PALETTE.haze, align: "right" });
      if (over.unlocked) {
        drawText(g, `> LEVEL ${over.unlocked} UNLOCKED`, left, glass.y + 76, { colour: TERMINAL.green.text });
      } else if (over.badge) {
        drawText(g, "> BADGE EARNED", left, glass.y + 76, { colour: COLOURS.badge });
      }
      g.fillStyle = dim;
      g.fillRect(left, glass.y + 92, glass.w - 16, 1);
      drawText(g, "> SPACE: RETRY", left, glass.y + 100, { colour: red });
      drawText(g, `> ESC: MENU${cursorBlink(t)}`, left, glass.y + 112, { colour: red });
    });
  }

  function drawLoading(view: LoadingView, t: number): void {
    menus.drawLoading(g, view, t);
    present();
  }

  function drawTitle(view: LoadingView, t: number): void {
    present(menus.drawTitle(g, view, t));
  }

  function drawSelect(view: SelectView, t: number): void {
    menus.drawSelect(g, view, t);
    present();
  }

  /** Scales the low-res frame up to the screen, shifted by `shake` world pixels. */
  function present(shake = { x: 0, y: 0 }): void {
    const scale = screen.width / WORLD.width;
    if (shake.x !== 0 || shake.y !== 0) {
      out.fillStyle = PALETTE.soot;
      out.fillRect(0, 0, screen.width, screen.height);
    }
    out.drawImage(low, shake.x * scale, shake.y * scale, screen.width, screen.height);
  }

  function toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = screen.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / r.width) * WORLD.width,
      y: ((clientY - r.top) / r.height) * WORLD.height,
    };
  }

  return { notice, draw, drawLoading, drawTitle, drawSelect, loadArt, toWorld };
}
