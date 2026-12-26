// ============================================================
// Renderizador Canvas 2D del Gran Archipiélago "Isla de Aventura"
// Mundo 2200×1480 con 5 islas temáticas dibujadas a mano,
// puentes colgantes, ruinas, volcán, galeón, portales y cámara.
// ============================================================

import {
  SKETCH_PALETTE,
  drawBadge,
  drawSketchCircle,
  drawSketchRect,
  drawTextCentered,
  sketchFont,
} from '../core/canvasUtils';
import type { BoardPlayerState, BoardState } from './boardEngine';
import {
  BOARD_TILE_META,
  BOARD_WORLD_HEIGHT,
  BOARD_WORLD_WIDTH,
  BOARD_ZONES,
  ISLA_AVENTURA_NODES,
  getBoardNode,
} from './islaAventuraMap';

export interface BoardCamera {
  /** Centro normalizado [0..1] respecto al mundo. */
  cx: number;
  cy: number;
  /** 1.0 = vista panorámica completa; >1 = zoom cercano. */
  zoom: number;
}

export interface BoardRenderOpts {
  state: BoardState;
  time: number;
  camera: BoardCamera;
  visualPos: Map<string, { x: number; y: number }>;
  forkHighlights: number[];
}

interface IslandBlob {
  id: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
  sand: string;
  inner: string;
  seed: number;
}

const ISLAND_BLOBS: IslandBlob[] = [
  {
    id: 'bahia',
    cx: 0.16,
    cy: 0.68,
    rx: 0.155,
    ry: 0.27,
    rot: -0.18,
    sand: '#fde68a',
    inner: '#bbf7d0',
    seed: 1,
  },
  {
    id: 'jungla',
    cx: 0.25,
    cy: 0.22,
    rx: 0.205,
    ry: 0.17,
    rot: 0.12,
    sand: '#fcd34d',
    inner: '#86efac',
    seed: 2,
  },
  {
    id: 'cumbre',
    cx: 0.59,
    cy: 0.31,
    rx: 0.155,
    ry: 0.22,
    rot: -0.08,
    sand: '#fef08a',
    inner: '#bae6fd',
    seed: 3,
  },
  {
    id: 'volcan',
    cx: 0.84,
    cy: 0.43,
    rx: 0.135,
    ry: 0.30,
    rot: 0.1,
    sand: '#d6d3d1',
    inner: '#fecaca',
    seed: 4,
  },
  {
    id: 'galeon',
    cx: 0.58,
    cy: 0.81,
    rx: 0.23,
    ry: 0.145,
    rot: -0.06,
    sand: '#fed7aa',
    inner: '#fef08a',
    seed: 5,
  },
];

/** Tramos que cruzan mar abierto entre islas → se dibujan como puentes colgantes. */
const BRIDGE_EDGES = new Set<string>(['13->14', '27->28', '38->39', '50->51', '63->0']);

function drawOrganicIsland(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  blob: IslandBlob,
  time: number
): void {
  const cx = blob.cx * W;
  const cy = blob.cy * H;
  const rx = blob.rx * W;
  const ry = blob.ry * H;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(blob.rot);

  // 1) Espuma marina animada
  const foamPulse = 1.08 + Math.sin(time * 2 + blob.seed) * 0.015;
  ctx.fillStyle = 'rgba(255, 253, 247, 0.62)';
  ctx.beginPath();
  for (let i = 0; i <= 36; i++) {
    const a = (Math.PI * 2 * i) / 36;
    const wob =
      1 +
      Math.sin(a * 4 + blob.seed * 1.7) * 0.065 +
      Math.cos(a * 3 - blob.seed) * 0.045;
    const px = Math.cos(a) * rx * foamPulse * wob;
    const py = Math.sin(a) * ry * foamPulse * wob;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // 2) Sombra de costa
  ctx.fillStyle = 'rgba(30, 41, 59, 0.18)';
  ctx.beginPath();
  for (let i = 0; i <= 36; i++) {
    const a = (Math.PI * 2 * i) / 36;
    const wob =
      1 +
      Math.sin(a * 4 + blob.seed * 1.7) * 0.06 +
      Math.cos(a * 3 - blob.seed) * 0.04;
    const px = Math.cos(a) * rx * wob + 8;
    const py = Math.sin(a) * ry * wob + 10;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // 3) Costa de arena / roca
  ctx.fillStyle = blob.sand;
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  for (let i = 0; i <= 36; i++) {
    const a = (Math.PI * 2 * i) / 36;
    const wob =
      1 +
      Math.sin(a * 4 + blob.seed * 1.7) * 0.06 +
      Math.cos(a * 3 - blob.seed) * 0.04;
    const px = Math.cos(a) * rx * wob;
    const py = Math.sin(a) * ry * wob;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 4) Bioma interior
  ctx.fillStyle = blob.inner;
  ctx.globalAlpha = 0.78;
  ctx.beginPath();
  for (let i = 0; i <= 30; i++) {
    const a = (Math.PI * 2 * i) / 30;
    const wob = 1 + Math.sin(a * 5 + blob.seed * 2.1) * 0.08;
    const px = Math.cos(a) * rx * 0.74 * wob;
    const py = Math.sin(a) * ry * 0.72 * wob;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function drawLandmarks(ctx: CanvasRenderingContext2D, W: number, H: number, time: number): void {
  // 1) Bahía Coral: Muelle de madera + Faro a rayas + cabañas
  ctx.save();
  // Muelle Tiki en (0.23, 0.92)
  const mx = 0.23 * W;
  const my = 0.915 * H;
  drawSketchRect(ctx, mx - 34, my - 12, 68, 52, 6, {
    fill: '#b45309',
    stroke: SKETCH_PALETTE.ink,
    lineWidth: 3,
    shadowOffset: 3,
  });
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 2.5;
  for (let r = 0; r < 4; r++) {
    ctx.beginPath();
    ctx.moveTo(mx - 30, my - 4 + r * 11);
    ctx.lineTo(mx + 30, my - 4 + r * 11);
    ctx.stroke();
  }
  // Faro en (0.045, 0.48)
  const fx = 0.042 * W;
  const fy = 0.48 * H;
  ctx.fillStyle = '#fffdf7';
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(fx - 16, fy + 28);
  ctx.lineTo(fx - 10, fy - 28);
  ctx.lineTo(fx + 10, fy - 28);
  ctx.lineTo(fx + 16, fy + 28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(fx - 12, fy - 12, 24, 12);
  ctx.fillRect(fx - 14, fy + 8, 28, 12);
  drawSketchCircle(ctx, fx, fy - 34, 11, { fill: '#fde047', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5 });

  drawTextCentered(ctx, '🌴', 0.14 * W, 0.75 * H, '46px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, '🛖', 0.17 * W, 0.56 * H, '42px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, '🦀', 0.13 * W, 0.90 * H, '30px system-ui, sans-serif', '#000');

  // 2) Jungla de las Ruinas: Pirámide escalonada Maya/Tiki + cascada
  const px = 0.28 * W;
  const py = 0.17 * H;
  drawSketchRect(ctx, px - 44, py + 8, 88, 20, 4, { fill: '#d6d3d1', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
  drawSketchRect(ctx, px - 32, py - 10, 64, 20, 4, { fill: '#e7e5e4', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 0 });
  drawSketchRect(ctx, px - 18, py - 28, 36, 20, 4, { fill: '#f5f5f4', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 0 });
  drawTextCentered(ctx, '🗿', 0.16 * W, 0.25 * H, '42px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, '🌴', 0.36 * W, 0.17 * H, '44px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, '🦜', 0.21 * W, 0.31 * H, '32px system-ui, sans-serif', '#000');

  // 3) Cumbre Celeste: Templo de columnas + nubes flotantes
  const sx = 0.59 * W;
  const sy = 0.24 * H;
  drawSketchRect(ctx, sx - 42, sy + 14, 84, 12, 4, { fill: '#f8fafc', stroke: SKETCH_PALETTE.ink, lineWidth: 2.8, shadowOffset: 3 });
  for (const off of [-28, -9, 9, 28]) {
    drawSketchRect(ctx, sx + off - 5, sy - 18, 10, 32, 3, { fill: '#e2e8f0', stroke: SKETCH_PALETTE.ink, lineWidth: 2.4, shadowOffset: 0 });
  }
  ctx.fillStyle = '#fef08a';
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(sx - 46, sy - 18);
  ctx.lineTo(sx, sy - 40);
  ctx.lineTo(sx + 46, sy - 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawTextCentered(ctx, '☁️', (0.51 + Math.sin(time * 0.4) * 0.01) * W, 0.30 * H, '42px system-ui, sans-serif', '#fff');
  drawTextCentered(ctx, '☁️', (0.65 - Math.sin(time * 0.35) * 0.01) * W, 0.39 * H, '38px system-ui, sans-serif', '#fff');

  // 4) Caldera del Volcán: Gran cono volcánico con ríos de lava
  const vx = 0.855 * W;
  const vy = 0.36 * H;
  ctx.fillStyle = '#57534e';
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(vx - 72, vy + 58);
  ctx.lineTo(vx - 24, vy - 44);
  ctx.lineTo(vx + 24, vy - 44);
  ctx.lineTo(vx + 72, vy + 58);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Lava incandescente en el cráter
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.ellipse(vx, vy - 44, 24, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(vx - 6, vy - 36);
  ctx.quadraticCurveTo(vx - 18, vy + 6, vx - 28, vy + 48);
  ctx.moveTo(vx + 8, vy - 36);
  ctx.quadraticCurveTo(vx + 22, vy + 10, vx + 16, vy + 52);
  ctx.stroke();

  // Humo animado del volcán
  for (let s = 0; s < 3; s++) {
    const puff = ((time * 0.55 + s * 0.33) % 1);
    ctx.globalAlpha = (1 - puff) * 0.55;
    drawSketchCircle(ctx, vx + Math.sin(time * 1.5 + s) * 14, vy - 58 - puff * 55, 12 + puff * 18, {
      fill: '#cbd5e1',
      stroke: SKETCH_PALETTE.ink,
      lineWidth: 2,
      shadowOffset: 0,
    });
  }
  ctx.globalAlpha = 1;

  // 5) Cala de los Galeones: Barco pirata encallado + Kraken en el mar
  const gx = 0.61 * W;
  const gy = 0.80 * H;
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(-0.14);
  // Casco del galeón
  ctx.fillStyle = '#78350f';
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-52, -6);
  ctx.lineTo(52, -6);
  ctx.lineTo(36, 22);
  ctx.lineTo(-38, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Mástil y vela pirata
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(0, -62);
  ctx.stroke();
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.moveTo(2, -58);
  ctx.quadraticCurveTo(36, -38, 2, -16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawTextCentered(ctx, '☠️', 14, -37, '18px system-ui, sans-serif', '#000');
  ctx.restore();

  // Doodles marinos en aguas abiertas
  drawTextCentered(ctx, '🐙', 0.43 * W, 0.62 * H + Math.sin(time * 2) * 4, '44px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, '🐋', 0.46 * W, 0.07 * H, '38px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, '⛵', (0.88 + Math.sin(time * 0.3) * 0.015) * W, 0.86 * H, '42px system-ui, sans-serif', '#000');
  ctx.restore();
}

function drawRopeBridge(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  const halfW = 11;

  ctx.save();
  // Cuerdas laterales
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(x1 + nx * halfW, y1 + ny * halfW);
  ctx.lineTo(x2 + nx * halfW, y2 + ny * halfW);
  ctx.moveTo(x1 - nx * halfW, y1 - ny * halfW);
  ctx.lineTo(x2 - nx * halfW, y2 - ny * halfW);
  ctx.stroke();

  // Tablones de madera
  const planks = Math.max(5, Math.floor(dist / 14));
  for (let i = 1; i < planks; i++) {
    const t = i / planks;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(px + nx * (halfW - 1), py + ny * (halfW - 1));
    ctx.lineTo(px - nx * (halfW - 1), py - ny * (halfW - 1));
    ctx.stroke();
    ctx.strokeStyle = SKETCH_PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();
}

/** Calcula la matriz mundo → pantalla para reutilizar en hit-testing o centrado. */
export function computeBoardTransform(
  viewW: number,
  viewH: number,
  camera: BoardCamera
): { scale: number; offsetX: number; offsetY: number } {
  const baseScale = Math.min(viewW / BOARD_WORLD_WIDTH, viewH / BOARD_WORLD_HEIGHT);
  const scale = baseScale * Math.max(1, Math.min(2.8, camera.zoom));

  const worldScreenW = BOARD_WORLD_WIDTH * scale;
  const worldScreenH = BOARD_WORLD_HEIGHT * scale;

  let offsetX = viewW / 2 - camera.cx * BOARD_WORLD_WIDTH * scale;
  let offsetY = viewH / 2 - camera.cy * BOARD_WORLD_HEIGHT * scale;

  // Limitar paneo para no perder el mapa fuera de pantalla
  if (worldScreenW <= viewW) {
    offsetX = (viewW - worldScreenW) / 2;
  } else {
    const minX = viewW - worldScreenW - 30;
    const maxX = 30;
    offsetX = Math.max(minX, Math.min(maxX, offsetX));
  }

  if (worldScreenH <= viewH) {
    offsetY = (viewH - worldScreenH) / 2;
  } else {
    const minY = viewH - worldScreenH - 30;
    const maxY = 30;
    offsetY = Math.max(minY, Math.min(maxY, offsetY));
  }

  return { scale, offsetX, offsetY };
}

export function drawBoardMap(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  opts: BoardRenderOpts
): void {
  const { state, time, camera, visualPos, forkHighlights } = opts;
  const W = BOARD_WORLD_WIDTH;
  const H = BOARD_WORLD_HEIGHT;

  // 1) Mar de fondo en espacio de pantalla
  const seaGrad = ctx.createRadialGradient(
    viewW * 0.5,
    viewH * 0.5,
    viewW * 0.08,
    viewW * 0.5,
    viewH * 0.5,
    Math.max(viewW, viewH) * 0.78
  );
  seaGrad.addColorStop(0, '#bae6fd');
  seaGrad.addColorStop(0.58, '#7dd3fc');
  seaGrad.addColorStop(1, '#0284c7');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Transformación de cámara hacia el mundo 2200×1480
  const { scale, offsetX, offsetY } = computeBoardTransform(viewW, viewH, camera);
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  // 2) Cuadrícula náutica de carta marina + olas garabateadas en el mundo
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 12]);
  for (let gx = 220; gx < W; gx += 275) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 185; gy < H; gy += 245) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let row = 0; row < 12; row++) {
    const wy = ((row + 0.5) / 12) * H;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 44) {
      const y = wy + Math.sin(x * 0.012 + time * 1.1 + row * 1.5) * 8;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // 3) Dibujar las 5 islas temáticas del archipiélago
  for (const blob of ISLAND_BLOBS) {
    drawOrganicIsland(ctx, W, H, blob, time);
  }

  // 4) Arco místico conectando los dos Portales Tiki (16 ↔ 47)
  const pA = getBoardNode(16);
  const pB = getBoardNode(47);
  ctx.save();
  ctx.strokeStyle = 'rgba(6, 182, 212, 0.42)';
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(pA.x * W, pA.y * H);
  ctx.quadraticCurveTo(W * 0.5, H * 0.02, pB.x * W, pB.y * H);
  ctx.stroke();
  ctx.restore();

  // 5) Decoraciones e hitos dibujados a mano en cada bioma
  drawLandmarks(ctx, W, H, time);

  // Cartelas de pergamino con el nombre de cada isla
  for (const z of BOARD_ZONES) {
    const zx = z.x * W;
    const zy = z.y * H;
    drawBadge(
      ctx,
      `${z.icon} ${z.name}`,
      zx,
      zy,
      'rgba(255, 253, 247, 0.92)',
      z.accentColor,
      sketchFont(17, 700),
      14,
      5
    );
  }

  // Rosa de los vientos ilustrada en esquina superior izquierda del mapa
  ctx.save();
  const compassX = 95;
  const compassY = 95;
  drawSketchCircle(ctx, compassX, compassY, 44, {
    fill: 'rgba(255, 253, 247, 0.92)',
    stroke: SKETCH_PALETTE.ink,
    lineWidth: 3.5,
    shadowOffset: 4,
  });
  drawTextCentered(ctx, '🧭', compassX, compassY + 1, '42px system-ui, sans-serif', '#000');
  drawTextCentered(ctx, 'N', compassX, compassY - 54, sketchFont(16, 700), '#fffdf7', SKETCH_PALETTE.ink);
  ctx.restore();

  // 6) Caminos dirigidos y puentes colgantes entre las 64 casillas
  ctx.save();
  for (const node of ISLA_AVENTURA_NODES) {
    const x1 = node.x * W;
    const y1 = node.y * H;
    for (const targetId of node.next) {
      const target = getBoardNode(targetId);
      const x2 = target.x * W;
      const y2 = target.y * H;
      const edgeKey = `${node.id}->${targetId}`;
      const isForkPath = forkHighlights.includes(targetId);

      if (BRIDGE_EDGES.has(edgeKey)) {
        drawRopeBridge(ctx, x1, y1, x2, y2);
      } else {
        ctx.save();
        // Sendero empedrado doble trazo
        ctx.strokeStyle = isForkPath ? '#f59e0b' : 'rgba(30, 41, 59, 0.65)';
        ctx.lineWidth = isForkPath ? 9 : 5.5;
        ctx.setLineDash(isForkPath ? [14, 8] : [9, 9]);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
      }

      // Flecha direccional a mitad de tramo
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      ctx.save();
      ctx.fillStyle = isForkPath ? '#d97706' : SKETCH_PALETTE.ink;
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();

  // 7) Dibujar los 64 nodos con estilos diferenciados por tipo
  const baseR = 25;
  const currentActor = state.players[state.turnIndex];

  for (const node of ISLA_AVENTURA_NODES) {
    const nx = node.x * W;
    const ny = node.y * H;
    const meta = BOARD_TILE_META[node.type];
    const isForkChoice = forkHighlights.includes(node.id);
    const isForkHub = node.next.length > 1;
    const isStart = node.id === 0;
    const isCurrentNode = currentActor?.nodeId === node.id;
    const hasWanderingCrown = state.wanderingCrownNodeId === node.id;

    // Halo pulsante para opciones de bifurcación
    if (isForkChoice) {
      const pulse = 1 + Math.sin(time * 7) * 0.15;
      ctx.save();
      ctx.beginPath();
      ctx.arc(nx, ny, baseR * 1.65 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.48)';
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }

    // Halo radiante dorado si aquí está el Cofre de la Corona Errante
    if (hasWanderingCrown) {
      const pulse = 1 + Math.sin(time * 5) * 0.12;
      ctx.save();
      ctx.beginPath();
      ctx.arc(nx, ny, baseR * 1.85 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.fill();
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.restore();
    }

    // Forma especial para Tiendas, Portales y Altares
    const r = baseR * (isStart || node.type === 'shop' ? 1.22 : node.type === 'shrine' || node.type === 'cannon' ? 1.12 : 1);

    if (node.type === 'shop') {
      drawSketchRect(ctx, nx - r, ny - r * 0.9, r * 2, r * 1.8, 12, {
        fill: meta.color,
        stroke: isCurrentNode ? '#fef08a' : SKETCH_PALETTE.ink,
        lineWidth: 4,
        shadowOffset: 4,
      });
    } else {
      drawSketchCircle(ctx, nx, ny, r, {
        fill: meta.color,
        stroke: isCurrentNode ? '#fef08a' : SKETCH_PALETTE.ink,
        lineWidth: isCurrentNode || isForkHub ? 4.5 : 3.2,
        shadowOffset: 3.5,
      });
    }

    // Anillo rúnico giratorio en Portales Tiki
    if (node.type === 'portal') {
      ctx.save();
      ctx.translate(nx, ny);
      ctx.rotate(time * 2.2);
      ctx.strokeStyle = '#cffafe';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.76, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    drawTextCentered(
      ctx,
      isStart ? '🏁' : meta.icon,
      nx,
      ny + 1,
      `${Math.round(r * 0.92)}px system-ui, sans-serif`,
      '#fff'
    );

    // Número de casilla discreto en el borde inferior
    drawTextCentered(
      ctx,
      `${node.id + 1}`,
      nx,
      ny + r + 10,
      sketchFont(11, 700),
      SKETCH_PALETTE.ink,
      'rgba(255,253,247,0.85)'
    );

    if (isForkHub) {
      drawBadge(
        ctx,
        '⇄ Cruce',
        nx,
        ny - r - 18,
        SKETCH_PALETTE.paperCard,
        SKETCH_PALETTE.ink,
        sketchFont(11, 700),
        7,
        2
      );
    } else if (node.label && (node.type === 'shop' || node.type === 'cannon' || node.type === 'portal')) {
      drawBadge(
        ctx,
        node.label,
        nx,
        ny - r - 18,
        'rgba(255,253,247,0.92)',
        SKETCH_PALETTE.ink,
        sketchFont(11, 700),
        7,
        2
      );
    }

    if (hasWanderingCrown) {
      const floatY = Math.sin(time * 4.5) * 5;
      drawBadge(
        ctx,
        `👑 Cofre (${state.wanderingCrownCost}🪙)`,
        nx,
        ny - r - 36 + floatY,
        '#fde047',
        '#78350f',
        sketchFont(13, 700),
        10,
        4
      );
    }
  }

  // 8) Fichas animadas de los jugadores
  const standings = [...state.players].sort((a, b) => {
    if (b.crowns !== a.crowns) return b.crowns - a.crowns;
    return b.coins - a.coins;
  });
  const leaderId =
    standings[0] && (standings[0].crowns > 0 || standings[0].coins > 12)
      ? standings[0].player.id
      : null;

  const grouped = new Map<number, BoardPlayerState[]>();
  for (const bp of state.players) {
    const arr = grouped.get(bp.nodeId) ?? [];
    arr.push(bp);
    grouped.set(bp.nodeId, arr);
  }

  for (const bp of state.players) {
    const targetNode = getBoardNode(bp.nodeId);
    let pos = visualPos.get(bp.player.id);
    if (!pos) {
      pos = { x: targetNode.x, y: targetNode.y };
      visualPos.set(bp.player.id, pos);
    } else {
      pos.x += (targetNode.x - pos.x) * 0.22;
      pos.y += (targetNode.y - pos.y) * 0.22;
    }

    const occupants = grouped.get(bp.nodeId) ?? [bp];
    const slotIdx = occupants.indexOf(bp);
    const spreadAngle = (Math.PI * 2 * slotIdx) / Math.max(1, occupants.length);
    const spreadDist = occupants.length > 1 ? 18 : 0;

    const px = pos.x * W + Math.cos(spreadAngle) * spreadDist;
    const py = pos.y * H + Math.sin(spreadAngle) * spreadDist - (occupants.length > 1 ? 12 : 20);
    const isTurn = bp.player.id === currentActor?.player.id;
    const bob = isTurn ? Math.sin(time * 6) * 6 : 0;
    const tokenR = isTurn ? 23 : 19;

    drawSketchCircle(ctx, px, py + bob, tokenR, {
      fill: bp.player.color,
      stroke: isTurn ? '#fde047' : SKETCH_PALETTE.ink,
      lineWidth: isTurn ? 4.5 : 3,
      shadowOffset: 4,
    });
    drawTextCentered(
      ctx,
      bp.player.avatar,
      px,
      py + bob + 1,
      `${Math.round(tokenR * 1.05)}px system-ui, sans-serif`,
      '#fff'
    );

    if (bp.player.id === leaderId) {
      drawTextCentered(ctx, '👑', px, py + bob - tokenR - 9, '18px system-ui, sans-serif', '#000');
    }
  }

  ctx.restore();
}
