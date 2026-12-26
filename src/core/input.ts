import type { InputEventContext, InputSource, UnifiedInputType } from './types';

export type InputListener = (event: InputEventContext) => void;

const MOUSE_SUPPRESS_AFTER_TOUCH_MS = 500;
const PREVENT_SCROLL_KEYS = new Set([
  ' ',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Capa de entrada abstracta (GDD §6.3).
 * Unifica multitoque móvil (iOS/Android), ratón y teclado de escritorio en un
 * bus de eventos normalizados con coordenadas [0..1] y prevención de duplicados.
 */
export class InputManager {
  private element: HTMLElement | null = null;
  private listener: InputListener | null = null;
  private lastTouchTimestamp = -Infinity;
  private isMouseDown = false;
  private attached = false;

  attach(element: HTMLElement, listener: InputListener): void {
    this.detach();
    this.element = element;
    this.listener = listener;
    this.attached = true;

    element.addEventListener('touchstart', this.onTouchStart, { passive: false });
    element.addEventListener('touchmove', this.onTouchMove, { passive: false });
    element.addEventListener('touchend', this.onTouchEnd, { passive: false });
    element.addEventListener('touchcancel', this.onTouchEnd, { passive: false });

    element.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  detach(): void {
    if (!this.attached) return;
    if (this.element) {
      this.element.removeEventListener('touchstart', this.onTouchStart);
      this.element.removeEventListener('touchmove', this.onTouchMove);
      this.element.removeEventListener('touchend', this.onTouchEnd);
      this.element.removeEventListener('touchcancel', this.onTouchEnd);
      this.element.removeEventListener('mousedown', this.onMouseDown);
    }
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);

    this.element = null;
    this.listener = null;
    this.isMouseDown = false;
    this.attached = false;
  }

  private normalizeCoords(clientX: number, clientY: number): {
    x: number;
    y: number;
    halfX: 0 | 1;
    halfY: 0 | 1;
  } {
    const rect = this.element?.getBoundingClientRect();
    const width = rect && rect.width > 0 ? rect.width : window.innerWidth || 1;
    const height = rect && rect.height > 0 ? rect.height : window.innerHeight || 1;
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;

    const x = clamp01((clientX - left) / width);
    const y = clamp01((clientY - top) / height);
    const halfX: 0 | 1 = x < 0.5 ? 0 : 1;
    const halfY: 0 | 1 = y < 0.5 ? 0 : 1;
    return { x, y, halfX, halfY };
  }

  private emit(
    type: UnifiedInputType,
    pointerId: number,
    clientX: number,
    clientY: number,
    source: InputSource,
    timestamp: number,
    key?: string
  ): void {
    if (!this.listener) return;
    const { x, y, halfX, halfY } = this.normalizeCoords(clientX, clientY);
    this.listener({
      type,
      pointerId,
      x,
      y,
      halfX,
      halfY,
      key,
      timestamp,
      source,
    });
  }

  private emitTouchEvent(e: TouchEvent, type: UnifiedInputType): void {
    if (e.cancelable) {
      e.preventDefault();
    }
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now();
    this.lastTouchTimestamp = now;

    const touches = e.changedTouches;
    for (let i = 0; i < touches.length; i++) {
      const touch = touches[i];
      this.emit(type, touch.identifier, touch.clientX, touch.clientY, 'touch', now);
    }
  }

  private readonly onTouchStart = (e: TouchEvent): void => {
    this.emitTouchEvent(e, 'pointer_down');
  };

  private readonly onTouchMove = (e: TouchEvent): void => {
    this.emitTouchEvent(e, 'pointer_move');
  };

  private readonly onTouchEnd = (e: TouchEvent): void => {
    this.emitTouchEvent(e, 'pointer_up');
  };

  private shouldSuppressMouse(now: number): boolean {
    return now - this.lastTouchTimestamp < MOUSE_SUPPRESS_AFTER_TOUCH_MS;
  }

  private readonly onMouseDown = (e: MouseEvent): void => {
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now();
    if (this.shouldSuppressMouse(now)) return;
    if (e.button !== 0) return;
    this.isMouseDown = true;
    this.emit('pointer_down', -1, e.clientX, e.clientY, 'mouse', now);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.isMouseDown) return;
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now();
    if (this.shouldSuppressMouse(now)) return;
    this.emit('pointer_move', -1, e.clientX, e.clientY, 'mouse', now);
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (!this.isMouseDown) return;
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now();
    this.isMouseDown = false;
    if (this.shouldSuppressMouse(now)) return;
    this.emit('pointer_up', -1, e.clientX, e.clientY, 'mouse', now);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    if (PREVENT_SCROLL_KEYS.has(e.key) && e.cancelable) {
      e.preventDefault();
    }
    if (e.repeat) return;
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now();
    this.listener?.({
      type: 'key_down',
      pointerId: -2,
      x: 0.5,
      y: 0.5,
      halfX: 0,
      halfY: 0,
      key: e.key,
      timestamp: now,
      source: 'keyboard',
    });
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now();
    this.listener?.({
      type: 'key_up',
      pointerId: -2,
      x: 0.5,
      y: 0.5,
      halfX: 0,
      halfY: 0,
      key: e.key,
      timestamp: now,
      source: 'keyboard',
    });
  };
}
