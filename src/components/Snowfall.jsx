import { useEffect, useRef } from "react";

// Gentle, lightweight snowfall drawn on a single fixed canvas that sits behind
// all page content (see `.snowfall` in index.css). Flakes are small, low
// contrast and never intercept pointer events, so text, buttons and forms stay
// fully readable. When the visitor prefers reduced motion the layer renders
// nothing at all.
const FLAKE_DENSITY = 26000; // one flake per ~26000px² of viewport
const MIN_FLAKES = 28;
const MAX_FLAKES = 110;
const FLAKE_COLOR = "159, 183, 222"; // cool snow tone, visible on the ice background

export default function Snowfall() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (reduceMotion?.matches) return undefined;

    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    let flakes = [];

    function createFlake(seeded) {
      const depth = Math.random(); // 0 = near/larger, 1 = far/smaller
      return {
        x: Math.random() * width,
        y: seeded ? Math.random() * height : -6,
        radius: 0.6 + (1 - depth) * 1.6,
        speed: 0.28 + (1 - depth) * 0.85,
        drift: (Math.random() - 0.5) * 0.3,
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 0.005 + Math.random() * 0.012,
        alpha: 0.16 + (1 - depth) * 0.34,
      };
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * ratio));
      canvas.height = Math.max(1, Math.floor(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

      const target = Math.round((width * height) / FLAKE_DENSITY);
      const count = Math.max(MIN_FLAKES, Math.min(MAX_FLAKES, target));
      flakes = Array.from({ length: count }, () => createFlake(true));
    }

    function render() {
      ctx.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        ctx.globalAlpha = flake.alpha;
        ctx.fillStyle = `rgb(${FLAKE_COLOR})`;
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    let frameId = 0;
    function step() {
      for (let index = 0; index < flakes.length; index += 1) {
        const flake = flakes[index];
        flake.swayPhase += flake.swaySpeed;
        flake.y += flake.speed;
        flake.x += flake.drift + Math.sin(flake.swayPhase) * 0.3;
        if (flake.y - flake.radius > height) {
          flakes[index] = createFlake(false);
        } else if (flake.x < -12) {
          flake.x = width + 12;
        } else if (flake.x > width + 12) {
          flake.x = -12;
        }
      }
      render();
      frameId = window.requestAnimationFrame(step);
    }

    resize();
    render();
    frameId = window.requestAnimationFrame(step);

    let resizeTimer = 0;
    function handleResize() {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 180);
    }
    window.addEventListener("resize", handleResize);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="snowfall" aria-hidden="true" />;
}
