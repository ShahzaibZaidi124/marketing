import { useEffect, useRef } from "react";

const MAX_PARTICLES_PER_BURST = 32;
const MAX_ACTIVE_FIREWORKS = 5;
const TRAIL_LENGTH = 16;
const FRAME_DURATION = 1000 / 60;

export default function Fireworks() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const context = canvas.getContext("2d");
    if (!context) return undefined;

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fireworks = [];
    let width = 0;
    let height = 0;
    let frameId = 0;
    let running = false;
    let previousFrameTime = 0;
    let nextLaunchTime = 0;
    let nextLaunchSide = "left";

    function resizeCanvas() {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    }

    function createFirework(side) {
      const edgeLane = Math.min(width * 0.18, 150);
      const inset = Math.min(18, edgeLane / 3);
      const xOffset = inset + Math.random() * Math.max(0, edgeLane - inset * 2);
      const targetX = side === "left" ? xOffset : width - xOffset;
      const targetY = height * (0.18 + Math.random() * 0.64);
      const inwardDirection = side === "left" ? 1 : -1;
      const launchFrames = 68 + Math.random() * 20;

      fireworks.push({
        side,
        phase: "launch",
        launchAge: 0,
        launchFrames,
        startX: targetX - inwardDirection * (12 + Math.random() * 20),
        startY: Math.min(height - 8, targetY + 110 + Math.random() * 50),
        targetX,
        targetY,
        launchHistory: [],
        particles: [],
      });
    }

    function createBurst(firework) {
      const radius = Math.min(width * 0.14, 120);
      const count = 24 + Math.floor(Math.random() * (MAX_PARTICLES_PER_BURST - 23));

      for (let index = 0; index < count; index += 1) {
        const angle = (Math.PI * 2 * index) / count + (Math.random() - 0.5) * 0.12;
        const life = 100 + Math.random() * 42;
        const speed = radius / (48 + Math.random() * 18);
        const hue = 38 + Math.random() * 11;

        firework.particles.push({
          x: firework.targetX,
          y: firework.targetY,
          velocityX: Math.cos(angle) * speed,
          velocityY: Math.sin(angle) * speed,
          age: 0,
          life,
          hue,
          lightness: 56 + Math.random() * 22,
          lineWidth: 0.7 + Math.random() * 0.65,
          gravity: 0.012 + Math.random() * 0.012,
          history: [],
        });
      }
    }

    function drawLaunch(firework, progress) {
      const easedProgress = 1 - (1 - progress) ** 3;
      const x = firework.startX + (firework.targetX - firework.startX) * easedProgress;
      const y = firework.startY + (firework.targetY - firework.startY) * easedProgress;
      firework.launchHistory.push({ x, y });
      if (firework.launchHistory.length > TRAIL_LENGTH) firework.launchHistory.shift();

      if (firework.launchHistory.length > 1) {
        const tail = firework.launchHistory[0];
        const head = firework.launchHistory[firework.launchHistory.length - 1];
        const trail = context.createLinearGradient(tail.x, tail.y, head.x, head.y);
        trail.addColorStop(0, "rgba(218, 156, 37, 0)");
        trail.addColorStop(1, "rgba(255, 218, 128, 0.9)");
        context.beginPath();
        context.moveTo(tail.x, tail.y);
        for (let index = 1; index < firework.launchHistory.length; index += 1) {
          context.lineTo(firework.launchHistory[index].x, firework.launchHistory[index].y);
        }
        context.strokeStyle = trail;
        context.lineWidth = 1.1;
        context.lineCap = "round";
        context.stroke();
      }

      context.beginPath();
      context.arc(x, y, 1.4, 0, Math.PI * 2);
      context.fillStyle = "rgba(255, 226, 155, 0.95)";
      context.fill();
    }

    function drawParticle(particle, delta) {
      particle.x += particle.velocityX * delta;
      particle.y += particle.velocityY * delta;
      const drag = 0.992 ** delta;
      particle.velocityX *= drag;
      particle.velocityY = particle.velocityY * drag + particle.gravity * delta;
      particle.age += delta;
      particle.history.push({ x: particle.x, y: particle.y });
      if (particle.history.length > TRAIL_LENGTH) particle.history.shift();

      const fadeProgress = Math.max(0, Math.min(1, (particle.life - particle.age) / (particle.life * 0.42)));
      const fade = fadeProgress * fadeProgress * (3 - 2 * fadeProgress);
      if (particle.history.length > 1) {
        const tail = particle.history[0];
        const head = particle.history[particle.history.length - 1];
        const trail = context.createLinearGradient(tail.x, tail.y, head.x, head.y);
        trail.addColorStop(0, `hsla(${particle.hue}, 92%, ${particle.lightness}%, 0)`);
        trail.addColorStop(1, `hsla(${particle.hue}, 100%, 70%, ${fade})`);
        context.beginPath();
        context.moveTo(tail.x, tail.y);
        for (let index = 1; index < particle.history.length; index += 1) {
          context.lineTo(particle.history[index].x, particle.history[index].y);
        }
        context.strokeStyle = trail;
        context.lineWidth = particle.lineWidth;
        context.lineCap = "round";
        context.stroke();
      }

      context.beginPath();
      context.arc(particle.x, particle.y, particle.lineWidth * 0.75, 0, Math.PI * 2);
      context.fillStyle = `hsla(${particle.hue}, 100%, 84%, ${fade})`;
      context.fill();
    }

    function render(time) {
      const delta = previousFrameTime
        ? Math.min((time - previousFrameTime) / FRAME_DURATION, 2)
        : 1;
      previousFrameTime = time;
      context.clearRect(0, 0, width, height);

      if (time >= nextLaunchTime) {
        if (fireworks.length < MAX_ACTIVE_FIREWORKS) createFirework(nextLaunchSide);
        nextLaunchSide = nextLaunchSide === "left" ? "right" : "left";
        nextLaunchTime = time + 560 + Math.random() * 240;
      }

      for (let index = fireworks.length - 1; index >= 0; index -= 1) {
        const firework = fireworks[index];
        if (firework.phase === "launch") {
          firework.launchAge += delta;
          const progress = Math.min(firework.launchAge / firework.launchFrames, 1);
          drawLaunch(firework, progress);
          if (progress === 1) {
            firework.phase = "burst";
            createBurst(firework);
          }
        } else {
          for (let particleIndex = firework.particles.length - 1; particleIndex >= 0; particleIndex -= 1) {
            const particle = firework.particles[particleIndex];
            if (particle.age >= particle.life) {
              firework.particles.splice(particleIndex, 1);
            } else {
              drawParticle(particle, delta);
            }
          }
          if (firework.particles.length === 0) fireworks.splice(index, 1);
        }
      }

      frameId = window.requestAnimationFrame(render);
    }

    function start() {
      if (running || motionPreference.matches || document.hidden) return;
      running = true;
      previousFrameTime = 0;
      nextLaunchTime = performance.now() + 300;
      frameId = window.requestAnimationFrame(render);
    }

    function stop() {
      if (!running) return;
      running = false;
      window.cancelAnimationFrame(frameId);
    }

    function handleMotionChange() {
      if (motionPreference.matches) {
        stop();
        fireworks.length = 0;
        context.clearRect(0, 0, width, height);
      } else {
        start();
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) stop();
      else start();
    }

    resizeCanvas();
    start();
    window.addEventListener("resize", resizeCanvas);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    motionPreference.addEventListener("change", handleMotionChange);

    return () => {
      stop();
      window.removeEventListener("resize", resizeCanvas);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionPreference.removeEventListener("change", handleMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="nextech-fireworks" aria-hidden="true" />;
}
