/**
 * Placeholder renderer: flat coloured blocks only. It reads a simulation
 * snapshot and never changes it. Real art lands in the factory art pass.
 */
import { WORLD } from "./sim/config";
import type { SimState } from "./sim/simulation";

const COLOURS = {
  sky: "#3a4440",
  pipe: "#7a4a2a",
  pipeEdge: "#5a3420",
  floor: "#1e1f1d",
  claude: "#d97757",
  eye: "#000000",
  text: "#ffffff",
  textOutline: "#000000",
};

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
