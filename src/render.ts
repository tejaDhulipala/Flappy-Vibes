/**
 * Placeholder renderer: flat coloured blocks only. It reads a simulation
 * snapshot and never changes it. Real art lands in the factory art pass.
 */
import { WORLD } from "./sim/config";
import type { SimState, WindDirection } from "./sim/simulation";

const COLOURS = {
  sky: "#3a4440",
  pipe: "#7a4a2a",
  pipeEdge: "#5a3420",
  floor: "#1e1f1d",
  claude: "#d97757",
  eye: "#000000",
  text: "#ffffff",
  textOutline: "#000000",
  headwind: "#c8302a",
  tailwind: "#4caf50",
  windPole: "#8a8f8c",
  smog: "rgba(150, 160, 150, 0.45)",
};

/** Strength at which the windsock is drawn fully out, px/s. */
const FULL_SOCK_STRENGTH = 75;
const SMOG_STREAKS = 14;

export type Overlay = "ready" | "playing" | "over";

export interface Renderer {
  draw(state: SimState, overlay: Overlay, level: number): void;
}

export function createRenderer(screen: HTMLCanvasElement): Renderer {
  const low = document.createElement("canvas");
  low.width = WORLD.width;
  low.height = WORLD.height;
  const g = low.getContext("2d")!;
  const out = screen.getContext("2d")!;

  /** Scales the low-res canvas up by the largest whole number that fits the window. */
  function fitToWindow(): void {
    const scale = Math.max(
      1,
      Math.floor(Math.min(window.innerWidth / WORLD.width, window.innerHeight / WORLD.height)),
    );
    screen.width = WORLD.width * scale;
    screen.height = WORLD.height * scale;
    out.imageSmoothingEnabled = false;
  }
  window.addEventListener("resize", fitToWindow);
  fitToWindow();

  function text(s: string, y: number, size: number): void {
    g.font = `bold ${size}px monospace`;
    g.textAlign = "center";
    g.textBaseline = "top";
    g.lineWidth = 3;
    g.strokeStyle = COLOURS.textOutline;
    g.strokeText(s, WORLD.width / 2, y);
    g.fillStyle = COLOURS.text;
    g.fillText(s, WORLD.width / 2, y);
  }

  const windColour = (d: WindDirection) => (d === "head" ? COLOURS.headwind : COLOURS.tailwind);

  /**
   * The blinking warning arrow at the side the gust blows from: a headwind
   * comes from the right and points left, a tailwind from the left and points right.
   */
  function warningArrow(direction: WindDirection, tick: number): void {
    if (Math.floor(tick / 8) % 2 === 1) return;
    g.fillStyle = windColour(direction);
    const y = 150;
    const head = direction === "head";
    const tip = head ? WORLD.width - 30 : 30;
    const tail = head ? WORLD.width - 6 : 6;
    g.fillRect(Math.min(tip, tail), y - 3, Math.abs(tail - tip), 6);
    for (let i = 0; i < 10; i++) {
      const x = head ? tip + i : tip - i - 1;
      g.fillRect(x, y - i, 1, i * 2 + 1);
    }
  }

  /** A windsock in the top-right corner: points where the wind blows, longer for stronger wind. */
  function windsock(direction: WindDirection, strength: number, tick: number): void {
    const poleX = WORLD.width - 30;
    const topY = 40;
    g.fillStyle = COLOURS.windPole;
    g.fillRect(poleX, topY, 2, 24);
    const length = Math.max(4, Math.round((Math.min(strength, FULL_SOCK_STRENGTH) / FULL_SOCK_STRENGTH) * 22));
    const flutter = Math.floor(tick / 6) % 2;
    const sign = direction === "head" ? -1 : 1;
    g.fillStyle = windColour(direction);
    for (let i = 0; i < length; i++) {
      const h = 6 - Math.floor((i / length) * 3);
      const x = poleX + (sign > 0 ? 2 + i : -1 - i);
      g.fillRect(x, topY + 1 + (i > length / 2 ? flutter : 0), 1, h);
    }
  }

  /** Horizontal smog streaks blowing across while a gust lasts. */
  function smogStreaks(direction: WindDirection, strength: number, tick: number): void {
    g.fillStyle = COLOURS.smog;
    const speed = 2 + strength / 15;
    for (let i = 0; i < SMOG_STREAKS; i++) {
      const y = 20 + ((i * 97) % (WORLD.floorY - 30));
      const len = 14 + ((i * 37) % 20);
      const span = WORLD.width + len;
      const travelled = (tick * speed + i * 53) % span;
      const x = direction === "head" ? WORLD.width - travelled : travelled - len;
      g.fillRect(Math.round(x), y, len, 1);
    }
  }

  function draw(state: SimState, overlay: Overlay, level: number): void {
    g.fillStyle = COLOURS.sky;
    g.fillRect(0, 0, WORLD.width, WORLD.height);

    for (const p of state.pipes) {
      const x = Math.round(p.x);
      const top = Math.round(p.gapTop);
      const bottom = Math.round(p.gapBottom);
      g.fillStyle = COLOURS.pipe;
      g.fillRect(x, 0, p.width, top);
      g.fillRect(x, bottom, p.width, WORLD.floorY - bottom);
      g.fillStyle = COLOURS.pipeEdge;
      g.fillRect(x - 2, top - 6, p.width + 4, 6);
      g.fillRect(x - 2, bottom, p.width + 4, 6);
    }

    g.fillStyle = COLOURS.floor;
    g.fillRect(0, WORLD.floorY, WORLD.width, WORLD.height - WORLD.floorY);

    for (const f of state.flappers) {
      const x = Math.round(f.x);
      const y = Math.round(f.y);
      g.fillStyle = COLOURS.claude;
      g.fillRect(x, y, f.width, f.height);
      g.fillStyle = COLOURS.eye;
      g.fillRect(x + 4, y + 3, 2, 3);
      g.fillRect(x + f.width - 6, y + 3, 2, 3);
    }

    const { current, upcoming } = state.wind;
    if (current) smogStreaks(current.direction, current.strength, state.tick);
    if (upcoming) warningArrow(upcoming.direction, state.tick);
    const sock = current ?? upcoming;
    if (sock) windsock(sock.direction, sock.strength, state.tick);

    text(String(state.score), 12, 24);
    if (overlay === "ready") {
      text(`LEVEL ${level}`, 190, 12);
      text("SPACE / UP / CLICK", 210, 10);
      text("KEYS 1-5: SWITCH LEVEL", 226, 8);
    }
    if (overlay === "over") {
      text("CRASHED", 140, 16);
      text("SPACE TO RETRY", 162, 10);
    }

    out.drawImage(low, 0, 0, screen.width, screen.height);
  }

  return { draw };
}
