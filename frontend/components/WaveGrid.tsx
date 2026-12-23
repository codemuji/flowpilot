"use client";

import { useEffect, useRef } from "react";

/*
 * Minimal "water ripple" grid for the hero — a field of small rounded
 * blocks whose size/opacity interfere like waves on water. Pure canvas,
 * ~800 rects/frame, DPR-capped, pauses offscreen, static under
 * prefers-reduced-motion.
 */
export default function WaveGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    let running = true;

    const CELL = 36;
    let cols = 0;
    let rows = 0;

    const resize = () => {
      const { width, height } = parent.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / CELL);
      rows = Math.ceil(height / CELL);
    };

    const draw = (t: number) => {
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.clearRect(0, 0, w, h);

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          // Three interfering waves → ripple-like moiré across the grid.
          const v =
            Math.sin(x * 0.32 + t * 0.5) +
            Math.sin(y * 0.27 - t * 0.38) +
            Math.sin((x * 0.5 + y * 0.5) * 0.22 + t * 0.22);
          const k = v / 3 + 0.5; // 0..1
          const size = 5 + 9 * k;
          const alpha = 0.03 + 0.09 * k;
          const cx = x * CELL + CELL / 2;
          const cy = y * CELL + CELL / 2 + (k - 0.5) * 5; // gentle bob

          ctx.fillStyle = `rgba(140,179,29,${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.roundRect(cx - size / 2, cy - size / 2, size, size, 2.5);
          ctx.fill();
        }
      }
    };

    const loop = (now: number) => {
      if (!running) return;
      draw(now / 1000);
      raf = requestAnimationFrame(loop);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(parent);

    const io = new IntersectionObserver(([entry]) => {
      running = entry.isIntersecting;
      if (running && !reduced) raf = requestAnimationFrame(loop);
    });
    io.observe(canvas);

    if (reduced) {
      draw(4); // one calm static frame
    } else {
      raf = requestAnimationFrame(loop);
    }

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
    />
  );
}
