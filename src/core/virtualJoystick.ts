// ============================================================
// Mandos Virtuales Duales (Joystick + Botón de Acción)
// Estilo dibujo a mano con multitoque real por pointerId
// ============================================================

import {
  SKETCH_PALETTE,
  drawSketchCircle,
  drawSketchRect,
  sketchFont,
  type Rect,
} from './canvasUtils';
import type { InputEventContext, PlayerContext } from './types';

export interface VirtualJoystickOptions {
  /** Muestra un botón de acción junto a cada joystick (Dash, Bomba, Disparo, etc.). */
  hasAction?: boolean;
  /** Icono emoji del botón de acción (ej. '⚡', '💣', '💥', '⚽', '🏐'). */
  actionIcon?: string;
  /** Etiqueta breve opcional bajo el botón (ej. 'DASH'). */
  actionLabel?: string;
  /** Factor de suavizado o zona muerta (0..0.3). */
  deadzone?: number;
}

interface CircleControl {
  cx: number;
  cy: number;
  r: number;
}

interface SideLayout {
  stick: CircleControl;
  action: CircleControl | null;
  band: Rect | null;
}

interface SideState {
  stickPointerId: number | null;
  actionPointerId: number | null;
  vx: number;
  vy: number;
  actionHeld: boolean;
  actionQueued: boolean;
  active: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Altura reservada en cada borde (arriba / abajo) en modo vertical. */
export function getPortraitBandHeight(height: number): number {
  return clamp(Math.round(height * 0.14), 84, 108);
}

/**
 * Devuelve el rectángulo seguro de juego donde dibujar arenas compartidas
 * sin que los joysticks virtuales tapen a los personajes ni los bordes.
 */
export function getSafeArenaRect(width: number, height: number, isPortrait: boolean): Rect {
  if (isPortrait) {
    const band = getPortraitBandHeight(height);
    const padX = 8;
    const padY = 6;
    return {
      x: padX,
      y: band + padY,
      w: Math.max(80, width - padX * 2),
      h: Math.max(120, height - (band + padY) * 2),
    };
  }
  const padX = 12;
  const padY = 12;
  return {
    x: padX,
    y: padY,
    w: Math.max(120, width - padX * 2),
    h: Math.max(100, height - padY * 2),
  };
}

/**
 * Controlador de 2 joysticks virtuales independientes (+ botón de acción opcional).
 * - Vertical (cara a cara): banda superior para J1 (stick der. / acción izq. ergonómico
 *   al estar frente a frente) y banda inferior para J2 (stick izq. / acción der.).
 * - Horizontal: J1 abajo-izquierda, J2 abajo-derecha.
 * - Multitoque real: rastrea `pointerId` independiente por control.
 * - Teclado: `getVector()` combina el joystick con WASD (J1) y Flechas (J2).
 */
export class DualJoystickController {
  private hasAction: boolean;
  private actionIcon: string;
  private actionLabel: string;
  private deadzone: number;

  private lastWidth = 800;
  private lastHeight = 500;
  private lastIsPortrait = false;

  private sides: [SideState, SideState] = [
    {
      stickPointerId: null,
      actionPointerId: null,
      vx: 0,
      vy: 0,
      actionHeld: false,
      actionQueued: false,
      active: true,
    },
    {
      stickPointerId: null,
      actionPointerId: null,
      vx: 0,
      vy: 0,
      actionHeld: false,
      actionQueued: false,
      active: true,
    },
  ];

  constructor(opts: VirtualJoystickOptions = {}) {
    this.hasAction = opts.hasAction ?? false;
    this.actionIcon = opts.actionIcon ?? '⚡';
    this.actionLabel = opts.actionLabel ?? '';
    this.deadzone = opts.deadzone ?? 0.08;
  }

  /** Configura qué lados tienen jugador humano activo (oculta y desactiva bots si se desea). */
  setActiveSides(j1Active: boolean, j2Active: boolean): void {
    this.sides[0].active = j1Active;
    this.sides[1].active = j2Active;
    if (!j1Active) this.clearSide(0);
    if (!j2Active) this.clearSide(1);
  }

  /** Reinicia todos los punteros y vectores (útil al iniciar o reiniciar partida). */
  reset(): void {
    this.clearSide(0);
    this.clearSide(1);
  }

  private clearSide(side: 0 | 1): void {
    const s = this.sides[side];
    s.stickPointerId = null;
    s.actionPointerId = null;
    s.vx = 0;
    s.vy = 0;
    s.actionHeld = false;
    s.actionQueued = false;
  }

  /** Actualiza dimensiones del canvas (también se llama automáticamente en `draw`). */
  setViewport(width: number, height: number, isPortrait = height > width): void {
    this.lastWidth = Math.max(1, width);
    this.lastHeight = Math.max(1, height);
    this.lastIsPortrait = isPortrait;
  }

  private getLayout(
    width: number,
    height: number,
    isPortrait: boolean
  ): [SideLayout, SideLayout] {
    if (isPortrait) {
      const bandH = getPortraitBandHeight(height);
      const stickR = clamp(Math.round(bandH * 0.37), 30, 39);
      const actionR = clamp(Math.round(bandH * 0.31), 24, 33);
      const marginX = clamp(Math.round(width * 0.14), stickR + 16, 72);
      const topCy = Math.round(bandH / 2);
      const botCy = Math.round(height - bandH / 2);

      // J1 (arriba, mirando hacia abajo): su derecha física es izquierda de pantalla → acción izq, stick der.
      const j1: SideLayout = {
        band: { x: 0, y: 0, w: width, h: bandH },
        stick: { cx: width - marginX, cy: topCy, r: stickR },
        action: this.hasAction ? { cx: marginX, cy: topCy, r: actionR } : null,
      };
      // J2 (abajo, mirando hacia arriba): stick izq, acción der.
      const j2: SideLayout = {
        band: { x: 0, y: height - bandH, w: width, h: bandH },
        stick: { cx: marginX, cy: botCy, r: stickR },
        action: this.hasAction ? { cx: width - marginX, cy: botCy, r: actionR } : null,
      };
      return [j1, j2];
    }

    // Modo horizontal: J1 abajo-izquierda, J2 abajo-derecha
    const stickR = clamp(Math.round(Math.min(width, height) * 0.088), 34, 48);
    const actionR = clamp(Math.round(stickR * 0.72), 25, 35);
    const padX = stickR + 22;
    const padY = stickR + 20;

    const j1: SideLayout = {
      band: null,
      stick: { cx: padX, cy: height - padY, r: stickR },
      action: this.hasAction
        ? { cx: padX + stickR + actionR + 14, cy: height - padY + 6, r: actionR }
        : null,
    };
    const j2: SideLayout = {
      band: null,
      stick: { cx: width - padX, cy: height - padY, r: stickR },
      action: this.hasAction
        ? { cx: width - padX - stickR - actionR - 14, cy: height - padY + 6, r: actionR }
        : null,
    };
    return [j1, j2];
  }

  /**
   * Procesa eventos unificados de puntero (`pointer_down`, `pointer_move`, `pointer_up`).
   * Devuelve `true` si el evento fue capturado por un joystick o botón de acción.
   */
  handleInput(
    event: InputEventContext,
    width = this.lastWidth,
    height = this.lastHeight,
    isPortrait = height > width
  ): boolean {
    if (event.source === 'keyboard') return false;
    this.setViewport(width, height, isPortrait);

    const px = event.x * this.lastWidth;
    const py = event.y * this.lastHeight;
    const layouts = this.getLayout(this.lastWidth, this.lastHeight, this.lastIsPortrait);

    if (event.type === 'pointer_down') {
      // 1) Comprobar botones de acción primero (más pequeños)
      for (const side of [0, 1] as const) {
        const s = this.sides[side];
        if (!s.active) continue;
        const btn = layouts[side].action;
        if (!btn) continue;
        const dist = Math.hypot(px - btn.cx, py - btn.cy);
        if (dist <= btn.r + 18 && s.actionPointerId === null) {
          s.actionPointerId = event.pointerId;
          s.actionHeld = true;
          s.actionQueued = true;
          return true;
        }
      }

      // 2) Comprobar joysticks (radio generoso + banda en vertical)
      for (const side of [0, 1] as const) {
        const s = this.sides[side];
        if (!s.active || s.stickPointerId !== null) continue;
        const lay = layouts[side];
        const dist = Math.hypot(px - lay.stick.cx, py - lay.stick.cy);
        const inDirectRadius = dist <= lay.stick.r * 2.0;

        let inPortraitBand = false;
        if (this.lastIsPortrait && lay.band) {
          const margin = 20;
          if (side === 0) {
            inPortraitBand = py <= lay.band.h + margin;
          } else {
            inPortraitBand = py >= lay.band.y - margin;
          }
        }

        if (inDirectRadius || inPortraitBand) {
          s.stickPointerId = event.pointerId;
          this.updateStickVector(side, px, py, lay.stick);
          return true;
        }
      }
      return false;
    }

    if (event.type === 'pointer_move') {
      for (const side of [0, 1] as const) {
        const s = this.sides[side];
        if (s.stickPointerId === event.pointerId) {
          this.updateStickVector(side, px, py, layouts[side].stick);
          return true;
        }
        if (s.actionPointerId === event.pointerId) {
          return true;
        }
      }
      return false;
    }

    if (event.type === 'pointer_up') {
      for (const side of [0, 1] as const) {
        const s = this.sides[side];
        if (s.stickPointerId === event.pointerId) {
          s.stickPointerId = null;
          s.vx = 0;
          s.vy = 0;
          return true;
        }
        if (s.actionPointerId === event.pointerId) {
          s.actionPointerId = null;
          s.actionHeld = false;
          return true;
        }
      }
      return false;
    }

    return false;
  }

  private updateStickVector(
    side: 0 | 1,
    px: number,
    py: number,
    stick: CircleControl
  ): void {
    const dx = px - stick.cx;
    const dy = py - stick.cy;
    const maxR = Math.max(12, stick.r);
    const dist = Math.hypot(dx, dy);
    if (dist <= 0.001) {
      this.sides[side].vx = 0;
      this.sides[side].vy = 0;
      return;
    }
    const norm = Math.min(1, dist / maxR);
    if (norm < this.deadzone) {
      this.sides[side].vx = 0;
      this.sides[side].vy = 0;
      return;
    }
    this.sides[side].vx = (dx / dist) * norm;
    this.sides[side].vy = (dy / dist) * norm;
  }

  /** Vector directo del joystick virtual ([-1..1], [-1..1]). */
  getStickVector(side: 0 | 1): { vx: number; vy: number } {
    return { vx: this.sides[side].vx, vy: this.sides[side].vy };
  }

  /** Devuelve si el joystick de ese lado está siendo arrastrado ahora mismo. */
  isStickActive(side: 0 | 1): boolean {
    return this.sides[side].stickPointerId !== null;
  }

  /**
   * Combina el joystick virtual con teclado:
   * - Lado 0 (J1): WASD
   * - Lado 1 (J2): Flechas
   */
  getVector(side: 0 | 1, heldKeys?: Set<string>): { vx: number; vy: number } {
    let vx = this.sides[side].vx;
    let vy = this.sides[side].vy;

    if (heldKeys) {
      let kx = 0;
      let ky = 0;
      if (side === 0) {
        if (heldKeys.has('a') || heldKeys.has('A')) kx -= 1;
        if (heldKeys.has('d') || heldKeys.has('D')) kx += 1;
        if (heldKeys.has('w') || heldKeys.has('W')) ky -= 1;
        if (heldKeys.has('s') || heldKeys.has('S')) ky += 1;
      } else {
        if (heldKeys.has('ArrowLeft')) kx -= 1;
        if (heldKeys.has('ArrowRight')) kx += 1;
        if (heldKeys.has('ArrowUp')) ky -= 1;
        if (heldKeys.has('ArrowDown')) ky += 1;
      }
      if (kx !== 0 || ky !== 0) {
        const km = Math.hypot(kx, ky);
        vx += kx / km;
        vy += ky / km;
      }
    }

    const mag = Math.hypot(vx, vy);
    if (mag > 1) {
      vx /= mag;
      vy /= mag;
    }
    return { vx, vy };
  }

  /** Consume un disparo único del botón de acción (true solo una vez por pulsación). */
  consumeAction(side: 0 | 1): boolean {
    if (!this.sides[side].actionQueued) return false;
    this.sides[side].actionQueued = false;
    return true;
  }

  /** Indica si el botón de acción está mantenido. */
  isActionHeld(side: 0 | 1): boolean {
    return this.sides[side].actionHeld;
  }

  /** Dibuja ambos controles (y bandas de jugador en vertical) al estilo dibujo a mano. */
  draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    isPortrait: boolean,
    players: PlayerContext[]
  ): void {
    this.setViewport(width, height, isPortrait);
    const layouts = this.getLayout(width, height, isPortrait);

    ctx.save();
    for (const side of [0, 1] as const) {
      const p = players[side];
      const s = this.sides[side];
      if (!s.active || !p || p.isBot) continue;

      const lay = layouts[side];

      // En vertical: dibujar banda de papel suave para delimitar la zona de cada jugador
      if (isPortrait && lay.band) {
        const isTop = side === 0;
        ctx.save();
        ctx.fillStyle = isTop ? 'rgba(255, 245, 238, 0.88)' : 'rgba(236, 250, 255, 0.88)';
        ctx.fillRect(lay.band.x, lay.band.y, lay.band.w, lay.band.h);

        // Línea divisoria con tinta
        ctx.strokeStyle = SKETCH_PALETTE.ink;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        const lineY = isTop ? lay.band.h : lay.band.y;
        ctx.moveTo(0, lineY);
        ctx.lineTo(width, lineY);
        ctx.stroke();
        ctx.restore();

        // Etiqueta del jugador girada 180° arriba para quien mira frente a frente
        ctx.save();
        const labelX = width / 2;
        const labelY = isTop ? lay.band.h / 2 : lay.band.y + lay.band.h / 2;
        ctx.translate(labelX, labelY);
        if (isTop) ctx.rotate(Math.PI);

        drawSketchRect(ctx, -56, -18, 112, 36, 18, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: p.color,
          lineWidth: 2.5,
          shadowOffset: 2,
          seed: side + 3,
        });
        ctx.font = sketchFont(14, 700);
        ctx.fillStyle = SKETCH_PALETTE.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${p.avatar} ${p.name.slice(0, 7)}`, 0, 1);
        ctx.restore();
      }

      // Base del joystick
      const { cx, cy, r } = lay.stick;
      ctx.save();
      ctx.globalAlpha = isPortrait ? 0.96 : 0.78;
      drawSketchCircle(ctx, cx, cy, r, {
        fill: 'rgba(255, 253, 247, 0.92)',
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 2.8,
        shadowOffset: 3,
      });

      // Guías en cruz sutiles
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.56, cy);
      ctx.lineTo(cx + r * 0.56, cy);
      ctx.moveTo(cx, cy - r * 0.56);
      ctx.lineTo(cx, cy + r * 0.56);
      ctx.stroke();

      // Triángulos direccionales discretos
      ctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
      const dOff = r * 0.72;
      const dSz = 4;
      const dirs: Array<[number, number]> = [
        [0, -1],
        [0, 1],
        [-1, 0],
        [1, 0],
      ];
      for (const [dx, dy] of dirs) {
        ctx.beginPath();
        ctx.arc(cx + dx * dOff, cy + dy * dOff, dSz * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }

      // Palanca (knob)
      const knobX = cx + s.vx * r * 0.62;
      const knobY = cy + s.vy * r * 0.62;
      const knobR = Math.round(r * 0.44);
      drawSketchCircle(ctx, knobX, knobY, knobR, {
        fill: p.color,
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 2.8,
        shadowOffset: s.stickPointerId !== null ? 1 : 2.5,
      });
      // Brillo de dibujo
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(knobX - knobR * 0.28, knobY - knobR * 0.28, knobR * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Etiqueta compacta en modo horizontal
      if (!isPortrait) {
        ctx.save();
        ctx.font = sketchFont(11, 700);
        ctx.textAlign = 'center';
        ctx.fillStyle = SKETCH_PALETTE.ink;
        ctx.fillText(
          `${p.avatar} ${side === 0 ? 'WASD' : '▲◄▼►'}`,
          cx,
          cy - r - 10
        );
        ctx.restore();
      }

      // Botón de acción opcional
      if (lay.action) {
        const ab = lay.action;
        const pressed = s.actionHeld;
        ctx.save();
        ctx.globalAlpha = isPortrait ? 0.96 : 0.84;
        drawSketchCircle(
          ctx,
          ab.cx + (pressed ? 1.5 : 0),
          ab.cy + (pressed ? 1.5 : 0),
          ab.r,
          {
            fill: pressed ? SKETCH_PALETTE.gold : SKETCH_PALETTE.paperCard,
            stroke: p.color,
            lineWidth: 3.2,
            shadowOffset: pressed ? 1 : 3,
          }
        );

        ctx.save();
        ctx.translate(ab.cx + (pressed ? 1.5 : 0), ab.cy + (pressed ? 1.5 : 0));
        if (isPortrait && side === 0) ctx.rotate(Math.PI);
        ctx.font = `${Math.round(ab.r * 0.86)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.actionIcon, 0, this.actionLabel ? -4 : 1);
        if (this.actionLabel) {
          ctx.font = sketchFont(Math.max(9, ab.r * 0.3), 700);
          ctx.fillStyle = SKETCH_PALETTE.ink;
          ctx.fillText(this.actionLabel, 0, ab.r * 0.56);
        }
        ctx.restore();
        ctx.restore();
      }
    }
    ctx.restore();
  }
}
