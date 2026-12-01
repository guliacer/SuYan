import { useEffect, useRef } from "react";
import { createCanvasStarField, getCanvasStarOpacity } from "../utils/canvasStarfield";
import { createCanvasPainterSparks, getCanvasPainterSparkPoint, getCanvasPainterSparkProgress } from "../utils/canvasPainterSparks";

const stars = createCanvasStarField();
const painterSparks = createCanvasPainterSparks();
const frameIntervalMs = 1000 / 30;

/** Gallery-style star shimmer; intentionally independent from the pointer particle layer. */
export function CanvasStarField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !host || !context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let clock = 0;
    let previousFrame = 0;
    let lastDraw = 0;
    let frame = 0;
    let inView = true;
    let coolColor = "";
    let warmColor = "";
    let coreColor = "";
    let sourceX = 0;
    let sourceY = 0;

    const drawMeteor = (timeSeconds: number) => {
      const phase = ((timeSeconds + 10) % 32 + 32) % 32;
      if (phase > 0.95 || width < 1 || height < 1) return;

      const progress = phase / 0.95;
      const x = width * (0.9 - progress * 0.66);
      const y = height * (0.08 + progress * 0.38);
      const tailX = x - 44;
      const tailY = y - 24;
      const trail = context.createLinearGradient(tailX, tailY, x, y);
      trail.addColorStop(0, "transparent");
      trail.addColorStop(1, coolColor);
      context.strokeStyle = trail;
      context.lineWidth = 1.1;
      context.globalAlpha = Math.sin(Math.PI * progress) * 0.5;
      context.beginPath();
      context.moveTo(tailX, tailY);
      context.lineTo(x, y);
      context.stroke();
    };

    const drawPainterSparks = (timeSeconds: number) => {
      context.globalCompositeOperation = "lighter";
      for (const spark of painterSparks) {
        const progress = getCanvasPainterSparkProgress(spark, timeSeconds);
        const point = getCanvasPainterSparkPoint(spark, progress, sourceX, sourceY, width, height, timeSeconds);
        const trailLength = 0.028 + spark.size * 0.008;
        const previousProgress = Math.max(0, progress - trailLength);
        const previousPoint = getCanvasPainterSparkPoint(spark, previousProgress, sourceX, sourceY, width, height, timeSeconds);
        const longPreviousProgress = Math.max(0, progress - trailLength * 1.8);
        const longPreviousPoint = getCanvasPainterSparkPoint(spark, longPreviousProgress, sourceX, sourceY, width, height, timeSeconds);
        const alpha = Math.pow(Math.sin(Math.PI * progress), 0.56) * (0.58 + (1 - progress) * 0.16);
        const color = spark.warm ? warmColor : coolColor;
        const radius = spark.size * (0.62 + progress * 0.48);

        // A faint, short haze keeps the motion legible without reading as a beam.
        const wideTrail = context.createLinearGradient(longPreviousPoint.x, longPreviousPoint.y, point.x, point.y);
        wideTrail.addColorStop(0, "transparent");
        wideTrail.addColorStop(0.7, color);
        wideTrail.addColorStop(1, color);
        context.strokeStyle = wideTrail;
        context.globalAlpha = alpha * 0.075;
        context.lineWidth = 1.2 + spark.size * 0.65;
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(longPreviousPoint.x, longPreviousPoint.y);
        context.lineTo(point.x, point.y);
        context.stroke();

        const trail = context.createLinearGradient(previousPoint.x, previousPoint.y, point.x, point.y);
        trail.addColorStop(0, "transparent");
        trail.addColorStop(0.42, color);
        trail.addColorStop(1, color);
        context.strokeStyle = trail;
        context.globalAlpha = Math.min(0.48, alpha * 0.5);
        context.lineWidth = 0.55 + spark.size * 0.22;
        context.beginPath();
        context.moveTo(previousPoint.x, previousPoint.y);
        context.lineTo(point.x, point.y);
        context.stroke();

        const glow = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius * 3.6);
        glow.addColorStop(0, color);
        glow.addColorStop(0.2, color);
        glow.addColorStop(1, "transparent");
        context.fillStyle = glow;
        context.globalAlpha = Math.min(0.5, alpha * 0.46);
        context.beginPath();
        context.arc(point.x, point.y, radius * 3.6, 0, Math.PI * 2);
        context.fill();

        context.fillStyle = color;
        context.globalAlpha = Math.min(0.72, alpha * 0.68);
        context.beginPath();
        context.arc(point.x, point.y, Math.max(radius * 0.4, 0.45), 0, Math.PI * 2);
        context.fill();
      }
    };

    const draw = (timeSeconds: number) => {
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = "lighter";

      for (const star of stars) {
        const x = star.x * width;
        const y = star.y * height;
        const radius = star.size * (star.featured ? 1.08 : 0.82);
        const opacity = getCanvasStarOpacity(star, timeSeconds);
        const color = star.warm ? warmColor : coolColor;
        const glow = context.createRadialGradient(x, y, 0, x, y, radius * 4.2);
        glow.addColorStop(0, color);
        glow.addColorStop(1, "transparent");
        context.fillStyle = glow;
        context.globalAlpha = opacity * (star.featured ? 0.36 : 0.24);
        context.beginPath();
        context.arc(x, y, radius * 4.2, 0, Math.PI * 2);
        context.fill();

        context.fillStyle = color;
        context.globalAlpha = opacity * (star.featured ? 0.88 : 0.66);
        context.beginPath();
        context.arc(x, y, Math.max(radius * 0.56, 0.45), 0, Math.PI * 2);
        context.fill();

        if (star.featured && opacity > 0.42) {
          context.strokeStyle = color;
          context.lineWidth = 0.45;
          context.globalAlpha = (opacity - 0.32) * 0.46;
          context.beginPath();
          context.moveTo(x, y - radius * 2.7);
          context.lineTo(x, y + radius * 2.7);
          context.moveTo(x - radius * 2.7, y);
          context.lineTo(x + radius * 2.7, y);
          context.stroke();
        }
      }

      if (!reducedMotion.matches) drawPainterSparks(timeSeconds);
      drawMeteor(timeSeconds);
      context.globalAlpha = 1;
      context.globalCompositeOperation = "source-over";
    };

    const readPalette = () => {
      const style = getComputedStyle(host);
      coolColor = style.getPropertyValue("--canvas-star-cool").trim() || coolColor;
      warmColor = style.getPropertyValue("--canvas-star-warm").trim() || warmColor;
      coreColor = style.getPropertyValue("--canvas-star-core").trim() || coolColor;
    };

    const resize = () => {
      const bounds = host.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      // Measure the painter on resize, keeping layout reads out of the animation loop.
      const figureBounds = host.querySelector<HTMLElement>(".canvas-painter__figure")?.getBoundingClientRect();
      sourceX = figureBounds ? figureBounds.left - bounds.left + figureBounds.width * 0.65 : width * 0.11;
      sourceY = figureBounds ? figureBounds.top - bounds.top + figureBounds.height * 0.37 : height * 0.84;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.setTransform(scale, 0, 0, scale, 0, 0);
      readPalette();
      draw(clock);
    };

    const stop = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    };

    const shouldAnimate = () => !document.hidden && !reducedMotion.matches && inView;
    const tick = (now: number) => {
      frame = 0;
      clock += Math.min(Math.max(now - previousFrame, 0), 80) / 1000;
      if (now - lastDraw >= frameIntervalMs) {
        lastDraw = now - (now - lastDraw) % frameIntervalMs;
        draw(clock);
      }
      previousFrame = now;
      frame = window.requestAnimationFrame(tick);
    };

    const reconcileMotion = () => {
      stop();
      if (shouldAnimate()) {
        previousFrame = performance.now();
        lastDraw = previousFrame;
        frame = window.requestAnimationFrame(tick);
      } else {
        draw(clock);
      }
    };

    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    resizeObserver?.observe(host);
    const intersectionObserver = typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          reconcileMotion();
        });
    intersectionObserver?.observe(host);
    const syncVisibility = () => reconcileMotion();

    resize();
    reconcileMotion();
    reducedMotion.addEventListener("change", syncVisibility);
    document.addEventListener("visibilitychange", syncVisibility);
    window.addEventListener("resize", resize);

    return () => {
      stop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      reducedMotion.removeEventListener("change", syncVisibility);
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="canvas-galaxy-stars" />;
}