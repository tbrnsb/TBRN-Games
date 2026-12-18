import { colors } from "./theme.ts";

interface BackgroundConfig {
  width: number;
  height: number;
  time: number;
}

/** A quiet stage keeps the moving playfield readable at TV distance. */
export function drawStageBackground(ctx: CanvasRenderingContext2D, { width, height }: BackgroundConfig): void {
  drawMinimalBackground(ctx, width, height);
}

// Retired games can still load through the original renderer interface.
export const drawSynthwaveBackground = drawStageBackground;

export function drawMinimalBackground(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.save();
  ctx.fillStyle = colors.bg0;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
