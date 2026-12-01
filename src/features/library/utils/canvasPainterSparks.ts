export type CanvasPainterSpark = {
  phase: number;
  targetX: number;
  targetY: number;
  controlX: number;
  controlY: number;
  control2X: number;
  control2Y: number;
  size: number;
  speed: number;
  warm: boolean;
  drift: number;
};

function seededUnit(seed: number): number {
  const raw = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

/** Deterministic Gallery-style sparks stream from the lower-left painter toward the upper-right sky. */
export function createCanvasPainterSparks(count = 84): CanvasPainterSpark[] {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const columns = 12;
  const rows = Math.ceil(safeCount / columns);

  return Array.from({ length: safeCount }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const targetX = 0.18 + ((column + 0.18 + seededUnit(index + 701) * 0.64) / columns) * 0.82;
    const targetY = 0.035 + ((row + 0.1 + seededUnit(index + 801) * 0.78) / Math.max(rows, 1)) * 0.74;

    return {
      phase: seededUnit(index + 901),
      targetX: clamp(targetX, 0.2, 0.99),
      targetY: clamp(targetY, 0.035, 0.79),
      controlX: 0.14 + seededUnit(index + 1001) * 0.34,
      controlY: 0.18 + seededUnit(index + 1101) * 0.38,
      control2X: clamp(targetX - 0.06 - seededUnit(index + 1201) * 0.2, 0.12, 0.88),
      control2Y: clamp(targetY - 0.04 - seededUnit(index + 1301) * 0.18, 0.08, 0.9),
      size: 0.45 + seededUnit(index + 1401) * 0.9,
      speed: 0.038 + seededUnit(index + 1501) * 0.03,
      warm: index % 4 === 0,
      drift: seededUnit(index + 1601) * 2 - 1,
    };
  });
}

export function getCanvasPainterSparkProgress(spark: CanvasPainterSpark, timeSeconds: number): number {
  const time = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  return ((spark.phase + time * spark.speed) % 1 + 1) % 1;
}

function cubicPoint(t: number, start: number, control: number, control2: number, end: number): number {
  const inverse = 1 - t;
  return inverse * inverse * inverse * start
    + 3 * inverse * inverse * t * control
    + 3 * inverse * t * t * control2
    + t * t * t * end;
}

export function getCanvasPainterSparkPoint(
  spark: CanvasPainterSpark,
  progress: number,
  sourceX: number,
  sourceY: number,
  width: number,
  height: number,
  timeSeconds: number,
): { x: number; y: number } {
  const t = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const endX = width * spark.targetX;
  const endY = height * spark.targetY;
  const deltaX = endX - sourceX;
  const deltaY = endY - sourceY;
  const controlX = sourceX + deltaX * (0.2 + spark.controlX * 0.4);
  const controlY = sourceY + deltaY * 0.36 - height * (0.03 + spark.controlY * 0.15);
  const control2X = sourceX + deltaX * 0.76 + (spark.control2X - 0.5) * width * 0.06;
  const control2Y = sourceY + deltaY * 0.76 - height * (0.02 + spark.control2Y * 0.06);
  const drift = Math.sin((Number.isFinite(timeSeconds) ? timeSeconds : 0) * 1.4 + spark.phase * 17)
    * height * 0.006 * spark.drift * t * (1 - t);

  return {
    x: cubicPoint(t, sourceX, controlX, control2X, endX),
    y: cubicPoint(t, sourceY, controlY, control2Y, endY) + drift,
  };
}
