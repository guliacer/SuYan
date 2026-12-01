export type CanvasStar = {
  x: number;
  y: number;
  size: number;
  phase: number;
  interval: number;
  duration: number;
  offset: number;
  featured: boolean;
  warm: boolean;
};

function seededUnit(seed: number): number {
  const raw = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

/** Stable star placement keeps the gallery atmosphere calm across rerenders. */
export function createCanvasStarField(count = 132): CanvasStar[] {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const columns = 14;
  const rows = Math.ceil(safeCount / columns);

  return Array.from({ length: safeCount }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      x: clamp((column + 0.12 + seededUnit(index + 1) * 0.76) / columns, 0.01, 0.99),
      y: clamp((row + 0.08 + seededUnit(index + 101) * 0.84) / rows, 0.02, 0.98),
      size: 0.55 + seededUnit(index + 201) * 1.05,
      phase: seededUnit(index + 301) * Math.PI * 2,
      interval: 5.8 + seededUnit(index + 401) * 7.5,
      duration: 0.48 + seededUnit(index + 501) * 0.8,
      offset: seededUnit(index + 601) * 13,
      featured: index % 11 === 0,
      warm: index % 17 === 0,
    };
  });
}

/** Returns a restrained breathe-and-twinkle envelope for one star at a time. */
export function getCanvasStarOpacity(star: CanvasStar, timeSeconds: number): number {
  const time = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  const elapsed = ((time + star.offset) % star.interval + star.interval) % star.interval;
  const flash = elapsed < star.duration
    ? Math.sin((elapsed / star.duration) * Math.PI)
    : 0;
  const breathing = 0.5 + Math.sin(time * 0.14 + star.phase) * 0.5;
  const flashStrength = star.featured ? 0.42 : 0.28;

  return Math.min(0.76, 0.1 + breathing * 0.12 + flash * flashStrength);
}