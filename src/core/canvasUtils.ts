// ============================================================
// Utilidades de renderizado Canvas 2D — Estilo Dibujo a Mano
// ============================================================

export const SKETCH_PALETTE = {
  paper: '#fdf6e3',
  paperWarm: '#f6ebd1',
  paperCard: '#fffdf7',
  ink: '#1e293b',
  inkSoft: '#475569',
  inkMuted: '#64748b',
  aqua: '#0ea5e9',
  aquaWash: '#bae6fd',
  coral: '#ff6b4a',
  coralWash: '#fecaca',
  gold: '#fbbf24',
  goldWash: '#fef3c7',
  palm: '#22c55e',
  palmWash: '#dcfce7',
  lilac: '#a78bfa',
  lilacWash: '#ede9fe',
  sand: '#f3dfb6',
  shadow: 'rgba(30, 41, 59, 0.22)',
} as const;

export function sketchFont(size: number, weight: number | string = 700): string {
  return `${weight} ${Math.round(size)}px "Fredoka", "Patrick Hand", "Comic Sans MS", cursive, sans-serif`;
}

export interface CanvasMetrics {
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
  isPortrait: boolean;
  dpr: number;
}

export function ensureCanvas(container: HTMLElement | HTMLCanvasElement): HTMLCanvasElement {
  if (container instanceof HTMLCanvasElement) {
    return container;
  }
  const existing = container.querySelector('canvas[data-fiesta-canvas="1"]');
  if (existing instanceof HTMLCanvasElement) {
    return existing;
  }
  const canvas = document.createElement('canvas');
  canvas.dataset.fiestaCanvas = '1';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);
  return canvas;
}

export function syncCanvasSize(canvas: HTMLCanvasElement): CanvasMetrics {
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(1, rect.width || canvas.clientWidth || 800);
  const cssH = Math.max(1, rect.height || canvas.clientHeight || 500);
  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);

  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }

  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  return {
    ctx,
    width: cssW,
    height: cssH,
    isPortrait: cssH > cssW,
    dpr,
  };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function getSplitRects(width: number, height: number, gap = 0): [Rect, Rect] {
  const isPortrait = height > width;
  if (isPortrait) {
    const h = (height - gap) / 2;
    return [
      { x: 0, y: 0, w: width, h },
      { x: 0, y: h + gap, w: width, h },
    ];
  }
  const w = (width - gap) / 2;
  return [
    { x: 0, y: 0, w, h: height },
    { x: w + gap, y: 0, w, h: height },
  ];
}

export function hitSplitZone(x: number, y: number, isPortrait: boolean): 0 | 1 {
  return isPortrait ? (y < 0.5 ? 0 : 1) : x < 0.5 ? 0 : 1;
}

/** En pantalla dividida vertical (cara a cara), la mitad superior (jugador 0) se gira 180°. */
export function isSplitZoneRotated(side: 0 | 1, isPortrait: boolean): boolean {
  return isPortrait && side === 0;
}

/** Ejecuta el dibujo de un panel girado 180° alrededor de su centro cuando corresponde. */
export function withSplitZoneTransform(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  rotated180: boolean,
  draw: () => void
): void {
  if (!rotated180) {
    draw();
    return;
  }
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}

/**
 * Transforma un punto 180° alrededor del centro del panel (involución exacta:
 * sirve tanto para pantalla→panel en hit-testing como panel→pantalla en partículas).
 */
export function mapPointForSplitZone(
  px: number,
  py: number,
  rect: Rect,
  rotated180: boolean
): { x: number; y: number } {
  if (!rotated180) return { x: px, y: py };
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  return { x: 2 * cx - px, y: 2 * cy - py };
}

function pseudo(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface SketchRectOpts {
  fill?: string;
  stroke?: string;
  lineWidth?: number;
  shadowOffset?: number;
  shadowColor?: string;
  dashed?: boolean;
  seed?: number;
}

/** Rectángulo estilo dibujo a mano: sombra sólida en tinta + doble trazo orgánico. */
export function drawSketchRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r = 18,
  opts: SketchRectOpts = {}
): void {
  const {
    fill = SKETCH_PALETTE.paperCard,
    stroke = SKETCH_PALETTE.ink,
    lineWidth = 3,
    shadowOffset = 4,
    shadowColor = SKETCH_PALETTE.ink,
    dashed = false,
    seed = Math.round(x + y * 3),
  } = opts;

  ctx.save();
  if (shadowOffset > 0) {
    drawRoundedRect(ctx, x + shadowOffset, y + shadowOffset, w, h, r);
    ctx.fillStyle = shadowColor;
    ctx.fill();
  }

  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dashed) {
    ctx.setLineDash([8, 6]);
  }
  ctx.stroke();

  if (!dashed && lineWidth >= 2) {
    const jx = (pseudo(seed) - 0.5) * 2.2;
    const jy = (pseudo(seed + 7) - 0.5) * 2.2;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = Math.max(1, lineWidth - 1.5);
    drawRoundedRect(ctx, x + jx, y + jy, w, h, Math.max(2, r + 1));
    ctx.stroke();
  }
  ctx.restore();
}

export function drawSketchCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  opts: SketchRectOpts = {}
): void {
  const {
    fill = SKETCH_PALETTE.paperCard,
    stroke = SKETCH_PALETTE.ink,
    lineWidth = 3,
    shadowOffset = 3,
    shadowColor = SKETCH_PALETTE.ink,
  } = opts;

  ctx.save();
  if (shadowOffset > 0) {
    ctx.beginPath();
    ctx.arc(cx + shadowOffset, cy + shadowOffset, r, 0, Math.PI * 2);
    ctx.fillStyle = shadowColor;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.stroke();

  ctx.globalAlpha = 0.28;
  ctx.lineWidth = Math.max(1, lineWidth - 1.4);
  ctx.beginPath();
  ctx.ellipse(cx + 0.8, cy - 0.8, r + 1.2, r - 0.8, 0.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawSketchLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string = SKETCH_PALETTE.ink,
  width = 3,
  seed = 1
): void {
  const mx = (x1 + x2) / 2 + (pseudo(seed) - 0.5) * 6;
  const my = (y1 + y2) / 2 + (pseudo(seed + 5) - 0.5) * 6;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(mx, my, x2, y2);
  ctx.stroke();
  ctx.restore();
}

export function drawTextCentered(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  color: string,
  shadow?: string
): void {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (shadow) {
    ctx.fillStyle = shadow;
    ctx.fillText(text, x + 2, y + 2);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bg: string,
  fg: string,
  font = sketchFont(14, 700),
  padX = 14,
  padY = 6
): void {
  ctx.save();
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const w = metrics.width + padX * 2;
  const h = 18 + padY * 1.4;
  drawRoundedRect(ctx, cx - w / 2 + 2.5, cy - h / 2 + 2.5, w, h, h / 2);
  ctx.fillStyle = SKETCH_PALETTE.ink;
  ctx.fill();

  drawRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = SKETCH_PALETTE.ink;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

export function drawHandOffOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  playerName: string,
  avatar: string,
  color: string,
  subtitle: string
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(253, 246, 227, 0.94)';
  ctx.fillRect(0, 0, width, height);

  const cardW = Math.min(width - 40, 440);
  const cardH = Math.min(height - 40, 280);
  const cx = width / 2;
  const cy = height / 2;

  drawSketchRect(ctx, cx - cardW / 2, cy - cardH / 2, cardW, cardH, 24, {
    fill: SKETCH_PALETTE.paperCard,
    stroke: SKETCH_PALETTE.ink,
    lineWidth: 3.5,
    shadowOffset: 6,
  });

  // Cinta adhesiva superior
  ctx.save();
  ctx.translate(cx, cy - cardH / 2);
  ctx.rotate(-0.04);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.62)';
  ctx.fillRect(-38, -10, 76, 20);
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-38, -10, 76, 20);
  ctx.restore();

  drawTextCentered(ctx, avatar, cx, cy - 62, '52px system-ui, sans-serif', SKETCH_PALETTE.ink);
  drawTextCentered(
    ctx,
    `Turno de ${playerName}`,
    cx,
    cy - 4,
    sketchFont(28, 700),
    SKETCH_PALETTE.ink
  );
  drawTextCentered(
    ctx,
    subtitle,
    cx,
    cy + 36,
    sketchFont(17, 600),
    SKETCH_PALETTE.inkSoft
  );
  drawBadge(
    ctx,
    'Toca o pulsa ESPACIO para empezar',
    cx,
    cy + 88,
    color,
    '#fffdf7',
    sketchFont(15, 700),
    18,
    8
  );
  ctx.restore();
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  shape: 'circle' | 'square' | 'ring';
}

export class ParticleSystem {
  private particles: Particle[] = [];

  burst(
    x: number,
    y: number,
    color: string,
    count = 12,
    speed = 180,
    shape: Particle['shape'] = 'circle',
    gravity = 260
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        size: 4 + Math.random() * 5,
        color,
        gravity,
        shape,
      });
    }
  }

  ring(x: number, y: number, color: string, size = 18): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.38,
      maxLife: 0.38,
      size,
      color,
      gravity: 0,
      shape: 'ring',
    });
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.shape === 'ring') {
        p.size += dt * 190;
      } else {
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      if (p.shape === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3.5 * alpha + 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'square') {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = SKETCH_PALETTE.ink;
        ctx.lineWidth = 1.5;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        ctx.strokeRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      } else {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = SKETCH_PALETTE.ink;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  clear(): void {
    this.particles = [];
  }
}

/**
 * Fondo de cuaderno dibujado a mano con aguadas de acuarela, textura de puntos
 * y olas suaves a tinta según la temática.
 */
export function drawIslandBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time = 0,
  theme: 'ocean' | 'sunset' | 'volcano' | 'sand' = 'ocean'
): void {
  let base = '#fdf6e3';
  let washA = 'rgba(125, 211, 252, 0.34)';
  let washB = 'rgba(14, 165, 233, 0.18)';
  let waveColor = 'rgba(30, 41, 59, 0.14)';

  if (theme === 'sunset') {
    base = '#fef5e7';
    washA = 'rgba(253, 186, 116, 0.38)';
    washB = 'rgba(244, 114, 182, 0.2)';
    waveColor = 'rgba(124, 45, 18, 0.14)';
  } else if (theme === 'volcano') {
    base = '#f3ece4';
    washA = 'rgba(252, 165, 165, 0.34)';
    washB = 'rgba(100, 116, 139, 0.2)';
    waveColor = 'rgba(127, 29, 29, 0.16)';
  } else if (theme === 'sand') {
    base = '#fdf4d7';
    washA = 'rgba(251, 191, 36, 0.26)';
    washB = 'rgba(45, 212, 191, 0.22)';
    waveColor = 'rgba(120, 53, 15, 0.15)';
  }

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Manchas de acuarela en esquinas
  ctx.save();
  const g1 = ctx.createRadialGradient(width * 0.12, height * 0.18, 20, width * 0.12, height * 0.18, width * 0.45);
  g1.addColorStop(0, washA);
  g1.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, width, height);

  const g2 = ctx.createRadialGradient(width * 0.88, height * 0.82, 20, width * 0.88, height * 0.82, width * 0.48);
  g2.addColorStop(0, washB);
  g2.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, width, height);

  // Puntos de cuaderno sutiles
  ctx.fillStyle = 'rgba(30, 41, 59, 0.08)';
  const step = 30;
  for (let x = 15; x < width; x += step) {
    for (let y = 15; y < height; y += step) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Olas garabateadas a tinta
  ctx.strokeStyle = waveColor;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const waveCount = 4;
  for (let w = 0; w < waveCount; w++) {
    const baseY = ((w + 0.6) / (waveCount + 0.2)) * height;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 28) {
      const y = baseY + Math.sin(x * 0.016 + time * 1.1 + w * 1.7) * 8;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}
