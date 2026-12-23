import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft2, ArrowRight2 } from 'iconsax-reactjs';
import { X } from 'lucide-react';
import { getImageUrl } from '@/lib/imageUrl';
import { isVideoUrl, posterOf } from '@/lib/media';
import { cn } from '@/lib/utils';

/*
 * Full-screen photo viewer.
 * Phones: swipe between photos, pinch to zoom, double-tap to zoom in or out, drag to move a zoomed photo.
 * Desktop: arrows and arrow keys, double-click or the wheel to zoom, Esc closes.
 */

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;

type View = { s: number; x: number; y: number };
const FIT: View = { s: 1, x: 0, y: 0 };

export function ImageViewer({
  images,
  index: startIndex,
  open,
  onClose,
  alt,
  videoAt,
}: {
  images: string[];
  videoAt?: boolean[];
  index: number;
  open: boolean;
  onClose: () => void;
  alt: string;
}) {
  const [index, setIndex] = useState(startIndex);
  const [view, setView] = useState<View>(FIT);
  // A finger or the mouse is moving the photo: follow it with no easing.
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const count = images.length;
  const zoomed = view.s > 1.01;

  // Open at the photo that was tapped (the viewer is mounted fresh each time it opens).
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const el = trackRef.current;
      if (el) el.scrollLeft = startIndex * el.clientWidth;
    });
    return () => cancelAnimationFrame(frame);
  }, [open, startIndex]);

  // Keep the page behind still.
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prev;
    };
  }, [open]);

  const go = useCallback(
    (to: number) => {
      const el = trackRef.current;
      const target = Math.max(0, Math.min(count - 1, to));
      setView(FIT);
      if (el) el.scrollTo({ left: target * el.clientWidth, behavior: 'smooth' });
    },
    [count],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, index, go, onClose]);

  const onTrackScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== index && next >= 0 && next < count) {
      setIndex(next);
      setView(FIT);
    }
  };

  // ---- Zoom and pan -------------------------------------------------------------------------------

  // Keep a zoomed photo from being dragged off the screen.
  const clamp = useCallback((v: View): View => {
    const stage = stageRef.current;
    if (!stage || v.s <= 1) return FIT;
    const s = Math.min(MAX_SCALE, v.s);
    const maxX = ((s - 1) * stage.clientWidth) / 2;
    const maxY = ((s - 1) * stage.clientHeight) / 2;
    return { s, x: Math.max(-maxX, Math.min(maxX, v.x)), y: Math.max(-maxY, Math.min(maxY, v.y)) };
  }, []);

  // A point on screen, measured from the centre of the photo area.
  const fromCentre = (clientX: number, clientY: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: clientX - (r.left + r.width / 2), y: clientY - (r.top + r.height / 2) };
  };

  // Zoom to `s` keeping the point under the finger (or cursor) where it is.
  const zoomAt = useCallback(
    (from: View, s: number, fx: number, fy: number, panX = 0, panY = 0): View => {
      const px = (fx - from.x) / from.s;
      const py = (fy - from.y) / from.s;
      return clamp({ s, x: fx + panX - s * px, y: fy + panY - s * py });
    },
    [clamp],
  );

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; dist: number; mid: { x: number; y: number } } | null>(null);
  const pan = useRef<{ view: View; x: number; y: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  const lastPointerType = useRef('mouse');

  const onPointerDown = (e: React.PointerEvent) => {
    lastPointerType.current = e.pointerType;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
      gesture.current = { view, dist: Math.hypot(a.x - b.x, a.y - b.y), mid };
      pan.current = null;
      setDragging(true);
    } else if (pointers.current.size === 1 && zoomed) {
      pan.current = { view, x: e.clientX, y: e.clientY };
      setDragging(true);
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      const g = gesture.current;
      const s = Math.max(1, Math.min(MAX_SCALE, (g.view.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.dist));
      const mid = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
      setView(zoomAt(g.view, s, g.mid.x, g.mid.y, mid.x - g.mid.x, mid.y - g.mid.y));
      moved.current = true;
    } else if (pan.current) {
      const p = pan.current;
      if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 4) moved.current = true;
      setView(clamp({ s: p.view.s, x: p.view.x + (e.clientX - p.x), y: p.view.y + (e.clientY - p.y) }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const wasPinch = pointers.current.size === 2;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    if (pointers.current.size === 0) {
      pan.current = null;
      setDragging(false);
    }
    if (wasPinch || moved.current || e.pointerType === 'mouse') return;
    // Double-tap: zoom in where tapped, or back out.
    const now = Date.now();
    const t = lastTap.current;
    if (t && now - t.t < 300 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) {
      lastTap.current = null;
      const f = fromCentre(e.clientX, e.clientY);
      setView(zoomed ? FIT : zoomAt(view, DOUBLE_TAP_SCALE, f.x, f.y));
    } else {
      lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
  };

  // Mouse double-click (a finger's double-tap is handled above; the browser also sends dblclick for it).
  const onDoubleClick = (e: React.MouseEvent) => {
    if (lastPointerType.current !== 'mouse') return;
    const f = fromCentre(e.clientX, e.clientY);
    setView((v) => (v.s > 1.01 ? FIT : zoomAt(v, DOUBLE_TAP_SCALE, f.x, f.y)));
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !zoomed && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // sideways: let it scroll photos
    const f = fromCentre(e.clientX, e.clientY);
    const k = Math.exp(-e.deltaY * 0.0025);
    setView((v) => zoomAt(v, Math.max(1, Math.min(MAX_SCALE, v.s * k)), f.x, f.y));
  };

  if (!open) return null;

  const navBtn =
    'hidden sm:flex absolute top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center cursor-pointer transition-colors';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${alt}, photo ${index + 1} of ${count}`}
      className="fixed inset-0 z-[300] bg-black text-white flex flex-col animate-in fade-in duration-150"
      data-testid="image-viewer"
    >
      <div className="relative z-10 flex items-center justify-between px-2 pt-[max(8px,env(safe-area-inset-top))] h-[56px] shrink-0">
        <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full inline-flex items-center justify-center hover:bg-white/10 cursor-pointer">
          <X className="w-6 h-6" />
        </button>
        {count > 1 && (
          <span className="flex items-center gap-1.5" aria-hidden="true" data-testid="viewer-dots">
            {Array.from({ length: count }, (_, i) => (
              <span key={i} className={cn('h-1.5 rounded-full transition-all duration-200', i === index ? 'w-4 bg-white' : 'w-1.5 bg-white/40')} />
            ))}
          </span>
        )}
        <span className="w-11" />
      </div>

      <div className="relative flex-1 min-h-0">
        <div
          ref={trackRef}
          onScroll={onTrackScroll}
          className={cn('no-scrollbar absolute inset-0 flex snap-x snap-mandatory', zoomed ? 'overflow-hidden' : 'overflow-x-auto')}
          style={{ scrollbarWidth: 'none' }}
        >
          {images.map((src, i) => (
            <div key={i} className="w-full h-full shrink-0 snap-center snap-always flex items-center justify-center overflow-hidden">
              {(videoAt ? videoAt[i] : isVideoUrl(src)) ? (
                i === index ? (
                  <video
                    src={getImageUrl(src)}
                    poster={isVideoUrl(src) ? getImageUrl(posterOf(src)) : undefined}
                    controls
                    autoPlay
                    playsInline
                    className="max-w-full max-h-full"
                    data-testid="viewer-video"
                  />
                ) : (
                  isVideoUrl(src) ? <img src={getImageUrl(posterOf(src))} alt="" draggable={false} className="max-w-full max-h-full object-contain select-none" loading="lazy" /> : <div className="w-full h-full bg-black" />
                )
              ) : i === index ? (
                <div
                  ref={stageRef}
                  className="w-full h-full flex items-center justify-center"
                  style={{ touchAction: zoomed ? 'none' : 'pan-x' }}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  onDoubleClick={onDoubleClick}
                  onWheel={onWheel}
                  data-testid="viewer-stage"
                >
                  <img
                    src={getImageUrl(src)}
                    alt={`${alt} ${i + 1}`}
                    draggable={false}
                    className={cn('max-w-full max-h-full object-contain select-none will-change-transform', zoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in')}
                    style={{
                      transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})`,
                      transition: dragging ? 'none' : 'transform 180ms ease-out',
                    }}
                    data-testid="viewer-image"
                  />
                </div>
              ) : (
                <img src={getImageUrl(src)} alt={`${alt} ${i + 1}`} draggable={false} className="max-w-full max-h-full object-contain select-none" loading="lazy" />
              )}
            </div>
          ))}
        </div>

        {count > 1 && index > 0 && (
          <button type="button" onClick={() => go(index - 1)} className={cn(navBtn, 'left-4')} aria-label="Previous photo">
            <ArrowLeft2 size={22} color="currentColor" variant="Linear" />
          </button>
        )}
        {count > 1 && index < count - 1 && (
          <button type="button" onClick={() => go(index + 1)} className={cn(navBtn, 'right-4')} aria-label="Next photo">
            <ArrowRight2 size={22} color="currentColor" variant="Linear" />
          </button>
        )}
      </div>
      <div className="h-[max(16px,env(safe-area-inset-bottom))] shrink-0" />
    </div>,
    document.body,
  );
}
