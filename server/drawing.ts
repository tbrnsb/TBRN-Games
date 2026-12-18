/** Normalized points and brush size on the phone's 600-unit drawing surface. */
export interface Stroke {
  points: Array<[number, number]>;
  color: string;
  width?: number;
}

const MAX_POINTS = 300;
const MAX_STROKES = 200;

/**
 * Both drawing games authorize the artist and phase before calling this.
 * A new array identifies an edit for the private canvas sync on each socket.
 */
export function editDrawing(strokes: Stroke[], input: unknown): Stroke[] {
  const raw = input as { action?: unknown; stroke?: { points?: unknown; color?: unknown; width?: unknown } } | null;
  if (raw?.action === "undo") return strokes.slice(0, -1);
  if (raw?.action === "clear") return [];
  const stroke = raw?.stroke;
  if (!Array.isArray(stroke?.points)) return strokes;
  // Older controllers emitted an empty stroke for Clear.
  if (!stroke.points.length) return [];
  const valid = (stroke.points as unknown[]).filter((point): point is [number, number] =>
    Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]));
  if (valid.length < 2) return strokes;
  // Keep both endpoints, even for a long uninterrupted line.
  const count = Math.min(valid.length, MAX_POINTS);
  const clamp = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;
  const points = Array.from({ length: count }, (_, i): [number, number] => {
    const [x, y] = valid[Math.round(i * (valid.length - 1) / (count - 1))];
    return [clamp(x), clamp(y)];
  });
  const color = typeof stroke.color === "string" && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(stroke.color)
    ? stroke.color : "#111111";
  const width = stroke.width === 3 || stroke.width === 12 ? stroke.width : 6;
  return [...strokes.slice(1 - MAX_STROKES), { points, color, width }];
}
