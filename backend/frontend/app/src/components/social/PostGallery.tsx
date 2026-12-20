import { useRef, useState, type CSSProperties, type SyntheticEvent } from 'react';
import { ArrowLeft2, ArrowRight2 } from 'iconsax-reactjs';
import { getImageUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import { ImageViewer } from './ImageViewer';

/**
 * Creatives' work is shown at its own shape, never cropped. The frame takes the photo's real
 * proportions once it loads (tall stays tall, wide stays wide), capped in height so a tall poster
 * fits the screen. Several photos: one at a time with snap scrolling; the frame follows the first
 * photo and any photo of another shape sits whole inside it.
 */
const MAX_HEIGHT = 'min(680px, 75vh)';
const frameStyle = (ratio: number | null): CSSProperties | undefined =>
  ratio ? { aspectRatio: String(ratio), width: `min(100%, calc(${MAX_HEIGHT} * ${ratio}))` } : undefined;
// Shapes already seen, so a post shown again (e.g. Back to the feed) opens at its size at once.
const knownRatios = new Map<string, number>();
const ratioOf = (e: SyntheticEvent<HTMLImageElement>, src: string) => {
  const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
  if (!(w > 0 && h > 0)) return null;
  knownRatios.set(src, w / h);
  return w / h;
};
export function PostGallery({ images, alt }: { images: string[]; alt: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const [ratio, setRatio] = useState<number | null>(() => knownRatios.get(images[0]) ?? null);
  const count = images.length;

  if (count === 0) return null;

  const viewer = viewing !== null && (
    <ImageViewer key={viewing} images={images} index={viewing} open onClose={() => setViewing(null)} alt={alt} />
  );

  if (count === 1) {
    return (
      <div className="mt-3">
        <button
          type="button"
          onClick={() => setViewing(0)}
          style={frameStyle(ratio)}
          className={cn(
            'relative block max-w-full rounded-[18px] overflow-hidden bg-gray-100 dark:bg-[#16181c] cursor-zoom-in',
            !ratio && 'w-full aspect-[4/3]'
          )}
          aria-label="Open photo"
        >
          <img
            src={getImageUrl(images[0])}
            alt={alt}
            onLoad={(e) => setRatio(ratioOf(e, images[0]))}
            className="absolute inset-0 w-full h-full object-cover"
            loading="lazy"
          />
        </button>
        {viewer}
      </div>
    );
  }

  const onScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const next = Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / el.clientWidth)));
    if (next !== index) setIndex(next);
  };

  const go = (to: number) => {
    const el = trackRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(count - 1, to));
    el.scrollTo({ left: target * el.clientWidth, behavior: 'smooth' });
  };

  const arrow =
    'hidden sm:flex absolute top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 dark:bg-black/60 text-[#111827] dark:text-white items-center justify-center shadow-sm cursor-pointer opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity';

  return (
    <div className="mt-3" data-testid="post-gallery">
      <div
        style={frameStyle(ratio)}
        className={cn('group relative max-w-full rounded-[18px] overflow-hidden bg-gray-100 dark:bg-[#16181c]', !ratio && 'w-full aspect-[4/5]')}
      >
        <div
          ref={trackRef}
          onScroll={onScroll}
          className="no-scrollbar flex h-full overflow-x-auto snap-x snap-mandatory overscroll-x-contain"
          style={{ scrollbarWidth: 'none' }}
          aria-roledescription="carousel"
          aria-label={`${count} photos`}
        >
          {images.map((src, i) => (
            <button
              type="button"
              key={i}
              onClick={() => setViewing(i)}
              className="block w-full h-full shrink-0 snap-center snap-always cursor-zoom-in"
              aria-roledescription="slide"
              aria-label={`Open photo ${i + 1} of ${count}`}
            >
              <img
                src={getImageUrl(src)}
                alt={`${alt} ${i + 1}`}
                onLoad={i === 0 ? (e) => setRatio(ratioOf(e, images[0])) : undefined}
                className="block w-full h-full object-contain select-none"
                draggable={false}
                loading={i === 0 ? 'eager' : 'lazy'}
              />
            </button>
          ))}
        </div>

        <span className="pointer-events-none absolute top-3 right-3 h-6 px-2 rounded-full bg-black/50 text-white text-[12px] font-medium inline-flex items-center tabular-nums">
          {index + 1}/{count}
        </span>

        {index > 0 && (
          <button type="button" onClick={() => go(index - 1)} className={cn(arrow, 'left-3')} aria-label="Previous photo">
            <ArrowLeft2 size={18} color="currentColor" variant="Linear" />
          </button>
        )}
        {index < count - 1 && (
          <button type="button" onClick={() => go(index + 1)} className={cn(arrow, 'right-3')} aria-label="Next photo">
            <ArrowRight2 size={18} color="currentColor" variant="Linear" />
          </button>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-center gap-1.5" aria-hidden="true">
        {images.map((_, i) => (
          <span
            key={i}
            className={cn('h-1.5 rounded-full transition-all duration-200', i === index ? 'w-4 bg-[#9747FF]' : 'w-1.5 bg-gray-300 dark:bg-[#333639]')}
          />
        ))}
      </div>
      {viewer}
    </div>
  );
}
