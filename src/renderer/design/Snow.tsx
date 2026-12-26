import { useEffect, useRef } from "react";
import { useAppState } from "../bridge.ts";
import { isCalm } from "../look.ts";
import "./christmas.css";

const FRAME_MS = 33;
/** One flake for each area of this many pixels. */
const AREA = 11_000;

interface Flake {
  x: number;
  y: number;
  /** 0 is far and 1 is near: a near one is larger, faster and brighter. */
  near: number;
  phase: number;
}

/** A soft flake: a hard dot beside a number would read as a decimal point. */
function softFlake(): HTMLCanvasElement {
  const flake = document.createElement("canvas");
  flake.width = flake.height = 32;
  const pen = flake.getContext("2d");
  if (!pen) return flake;
  const light = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
  light.addColorStop(0, "#fff");
  light.addColorStop(0.25, "#ffffffb0");
  light.addColorStop(1, "#fff0");
  pen.fillStyle = light;
  pen.fillRect(0, 0, 32, 32);
  return flake;
}

/** Snow over the window. It only moves while the player looks at the app, so it costs nothing during a match. */
export function Snow() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { settings, needsRestart } = useAppState();
  const calm = isCalm(settings, needsRestart);
  useEffect(() => {
    const sheet = canvas.current;
    const pen = sheet?.getContext("2d");
    if (!sheet || !pen) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const soft = softFlake();
    let flakes: Flake[] = [];
    let frame = 0;
    let last = 0;

    const draw = (): void => {
      pen.clearRect(0, 0, sheet.width, sheet.height);
      for (const { x, y, near, phase } of flakes) {
        pen.globalAlpha = 0.35 + near * 0.45;
        const size = 7 + near * 15;
        pen.drawImage(soft, x + Math.sin(phase) * (6 + near * 10) - size / 2, y - size / 2, size, size);
      }
    };
    const step = (at: number): void => {
      frame = requestAnimationFrame(step);
      if (at - last < FRAME_MS) return;
      const seconds = Math.min(0.1, (at - last) / 1000);
      last = at;
      for (const flake of flakes) {
        flake.y += (16 + flake.near * 46) * seconds;
        flake.phase += (0.4 + flake.near * 0.5) * seconds;
        if (flake.y > sheet.height + 12) {
          flake.y = -12;
          flake.x = Math.random() * sheet.width;
        }
      }
      draw();
    };
    const play = (): void => {
      cancelAnimationFrame(frame);
      if (document.hasFocus() && !document.hidden && !calm && !still.matches) frame = requestAnimationFrame(step);
    };
    const fit = (): void => {
      sheet.width = innerWidth;
      sheet.height = innerHeight;
      flakes = Array.from(
        { length: Math.round((innerWidth * innerHeight) / AREA) },
        (_, index) =>
          flakes[index] ?? {
            x: Math.random() * innerWidth,
            y: Math.random() * innerHeight,
            near: Math.random() ** 2,
            phase: Math.random() * Math.PI * 2,
          },
      );
      draw();
    };
    fit();
    play();
    const stop = new AbortController();
    const { signal } = stop;
    addEventListener("resize", fit, { signal });
    addEventListener("focus", play, { signal });
    addEventListener("blur", play, { signal });
    document.addEventListener("visibilitychange", play, { signal });
    still.addEventListener("change", play, { signal });
    return () => {
      stop.abort();
      cancelAnimationFrame(frame);
    };
  }, [calm]);
  return <canvas className="snow" ref={canvas} aria-hidden />;
}
