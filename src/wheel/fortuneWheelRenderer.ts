// ============================================================
// Renderizador Canvas 2D — Rueda de la Fortuna (Dibujo a Mano)
// Ruleta ilustrada de 12 gajos, clavijas metálicas, lengüeta
// con rebote físico y medallón central del Bote de la Isla.
// ============================================================

import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawIslandBackdrop,
  drawSketchCircle,
  drawTextCentered,
  sketchFont,
} from '../core/canvasUtils';
import { FORTUNE_WEDGES, type FortuneWheelState } from './fortuneWheelEngine';

export interface WheelRenderOpts {
  state: FortuneWheelState;
  /** Ángulo actual de la rueda en radianes. */
  wheelAngle: number;
  /** Deflexión de la lengüeta superior en radianes (rebote con clavijas). */
  clapperKick: number;
  /** Tiempo acumulado de animación. */
  time: number;
  particles: ParticleSystem;
}

/**
 * Devuelve qué índice de gajo (0..11) cae exactamente bajo la aguja superior (-PI/2)
 * para un `wheelAngle` dado.
 */
export function getWedgeAtPointer(wheelAngle: number): number {
  const count = FORTUNE_WEDGES.length;
  const slice = (Math.PI * 2) / count;
  const pointerAngle = -Math.PI / 2;
  let rel = (pointerAngle - wheelAngle) % (Math.PI * 2);
  if (rel < 0) rel += Math.PI * 2;
  return Math.floor(rel / slice) % count;
}

/**
 * Calcula un ángulo destino que gire `extraSpins` vueltas completas hacia delante
 * desde `currentAngle` y deje el gajo `targetWedgeIndex` centrado bajo la aguja (-PI/2).
 */
export function computeTargetAngleForWedge(
  currentAngle: number,
  targetWedgeIndex: number,
  extraSpins = 5,
  jitterFactor = 0
): number {
  const count = FORTUNE_WEDGES.length;
  const slice = (Math.PI * 2) / count;
  const pointerAngle = -Math.PI / 2;
  // Centro del gajo i en coords locales de la rueda = (i + 0.5) * slice
  const jitter = Math.max(-0.32, Math.min(0.32, jitterFactor)) * slice;
  const desiredMod = pointerAngle - (targetWedgeIndex + 0.5) * slice + jitter;

  const twoPi = Math.PI * 2;
  const curMod = ((currentAngle % twoPi) + twoPi) % twoPi;
  const desMod = ((desiredMod % twoPi) + twoPi) % twoPi;
  let delta = desMod - curMod;
  if (delta <= 0) delta += twoPi;

  return currentAngle + extraSpins * twoPi + delta;
}

export function drawFortuneWheel(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: WheelRenderOpts
): void {
  const { state, wheelAngle, clapperKick, time, particles } = opts;

  drawIslandBackdrop(ctx, width, height, time, state.feverActive ? 'volcano' : 'sunset');

  const cx = width * 0.5;
  const cy = height * 0.54;
  const radius = Math.max(90, Math.min(width * 0.42, height * 0.385, 250));
  const count = FORTUNE_WEDGES.length;
  const slice = (Math.PI * 2) / count;
  const activeWedgeIdx = getWedgeAtPointer(wheelAngle);

  // 1) Caballete de madera dibujado a mano detrás de la rueda
  ctx.save();
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.fillStyle = '#92400e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.55, cy + radius * 1.08);
  ctx.lineTo(cx - 18, cy);
  ctx.lineTo(cx + 18, cy);
  ctx.lineTo(cx + radius * 0.55, cy + radius * 1.08);
  ctx.lineTo(cx + radius * 0.38, cy + radius * 1.08);
  ctx.lineTo(cx, cy + radius * 0.32);
  ctx.lineTo(cx - radius * 0.38, cy + radius * 1.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 2) Sombra exterior y aro de madera de la ruleta
  drawSketchCircle(ctx, cx, cy, radius + 14, {
    fill: '#b45309',
    stroke: SKETCH_PALETTE.ink,
    lineWidth: 4.5,
    shadowOffset: 8,
  });

  // Bombillas de feria alrededor del aro
  for (let i = 0; i < count * 2; i++) {
    const a = (Math.PI * 2 * i) / (count * 2) + wheelAngle * 0.15;
    const bx = cx + Math.cos(a) * (radius + 7);
    const by = cy + Math.sin(a) * (radius + 7);
    const lit = (Math.floor(time * 5) + i) % 2 === 0;
    ctx.beginPath();
    ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = lit ? '#fef08a' : '#fed7aa';
    ctx.fill();
    ctx.strokeStyle = SKETCH_PALETTE.ink;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // 3) Gajos rotatorios
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(wheelAngle);

  for (let i = 0; i < count; i++) {
    const w = FORTUNE_WEDGES[i];
    const a0 = i * slice;
    const a1 = a0 + slice;
    const isUnderPointer = i === activeWedgeIdx;
    const isWinner =
      state.turnState !== 'spinning' &&
      state.turnState !== 'ready_to_spin' &&
      state.lastWedgeIndex === i;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, a0, a1);
    ctx.closePath();
    ctx.fillStyle = w.color;
    ctx.fill();

    if (isWinner || (state.turnState === 'spinning' && isUnderPointer)) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fill();
    }

    ctx.lineWidth = 3.2;
    ctx.strokeStyle = SKETCH_PALETTE.ink;
    ctx.stroke();

    // Texto e icono radial del gajo
    const mid = a0 + slice / 2;
    ctx.rotate(mid);

    const iconFontSize = Math.max(16, Math.round(radius * 0.14));
    drawTextCentered(
      ctx,
      w.icon,
      radius * 0.81,
      0,
      `${iconFontSize}px system-ui, sans-serif`,
      '#fff'
    );

    const labelSize = Math.max(9, Math.round(radius * 0.061));
    ctx.save();
    ctx.font = sketchFont(labelSize, 700);
    ctx.fillStyle = SKETCH_PALETTE.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(w.shortLabel, radius * 0.67, 1);
    ctx.restore();

    ctx.restore();
  }

  // Clavijas metálicas entre gajos
  for (let i = 0; i < count; i++) {
    const a = i * slice;
    const px = Math.cos(a) * (radius - 4);
    const py = Math.sin(a) * (radius - 4);
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = SKETCH_PALETTE.ink;
    ctx.stroke();
  }

  ctx.restore();

  // 4) Medallón central fijo del Bote de la Isla
  const hubR = Math.max(34, radius * 0.235);
  drawSketchCircle(ctx, cx, cy, hubR, {
    fill: '#fffdf7',
    stroke: SKETCH_PALETTE.ink,
    lineWidth: 4,
    shadowOffset: 4,
  });
  drawSketchCircle(ctx, cx, cy, hubR * 0.84, {
    fill: '#fef3c7',
    stroke: '#d97706',
    lineWidth: 2.2,
    shadowOffset: 0,
  });
  drawTextCentered(
    ctx,
    '🏦 BOTE',
    cx,
    cy - hubR * 0.26,
    sketchFont(Math.max(11, hubR * 0.25), 700),
    '#92400e'
  );
  drawTextCentered(
    ctx,
    `${state.jackpotCoins} 🪙`,
    cx,
    cy + hubR * 0.2,
    sketchFont(Math.max(14, hubR * 0.36), 700),
    SKETCH_PALETTE.ink
  );

  // 5) Lengüeta superior (puntero con rebote físico)
  ctx.save();
  ctx.translate(cx, cy - radius - 14);
  ctx.rotate(clapperKick);

  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-16, -12);
  ctx.lineTo(16, -12);
  ctx.lineTo(0, 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -6, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#fde047';
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 6) Etiqueta flotante con el gajo bajo la aguja
  const currentWedge = FORTUNE_WEDGES[activeWedgeIdx];
  if (currentWedge && height > 340) {
    drawBadge(
      ctx,
      `${currentWedge.icon} ${currentWedge.title}`,
      cx,
      Math.max(18, cy - radius - 44),
      SKETCH_PALETTE.paperCard,
      SKETCH_PALETTE.ink,
      sketchFont(14, 700),
      14,
      5
    );
  }

  particles.draw(ctx);
}
