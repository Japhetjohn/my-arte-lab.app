import { useRef, useState } from 'react';
import { ArrowLeft2, ArrowRight2 } from 'iconsax-reactjs';
import { getImageUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import { ImageViewer } from './ImageViewer';

/**
 * A post's photos. One photo: shown whole, rounded. Several: one photo at a time, swiped with the
 * browser's own snap scrolling (no custom touch code fighting it), all the same shape, a small
 * "2/5" in the corner and dots underneath; arrows on hover on desktop.
 */
export function PostGallery({ images, alt }: { images: string[]; alt: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const count = images.length;

  if (count === 0) return null;

  const viewer = viewing !== null && (
    <ImageViewer key={viewing} images={images} index={viewing} open onClose={() => setViewing(null)} alt={alt} />
  );

  if (count === 1) {
    return (
      <div className="mt-3 rounded-[18px] overflow-hidden bg-gray-100 dark:bg-white/[0.04]">
        <button type="button" onClick={() => setViewing(0)} className="block w-full cursor-zoom-in" aria-label="Open photo">
          <img src={getImageUrl(images[0])} alt={alt} className="w-full h-auto max-h-[560px] object-cover" loading="lazy" />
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
      <div className="group relative rounded-[18px] overflow-hidden bg-gray-100 dark:bg-white/[0.04]">
        <div
          ref={trackRef}
          onScroll={onScroll}
          className="no-scrollbar flex overflow-x-auto snap-x snap-mandatory overscroll-x-contain"
          style={{ scrollbarWidth: 'none' }}
          aria-roledescription="carousel"
          aria-label={`${count} photos`}
        >
          {images.map((src, i) => (
            <button
              type="button"
              key={i}
              onClick={() => setViewing(i)}
              className="block w-full shrink-0 snap-center snap-always cursor-zoom-in"
              aria-roledescription="slide"
              aria-label={`Open photo ${i + 1} of ${count}`}
            >
              <img
                src={getImageUrl(src)}
                alt={`${alt} ${i + 1}`}
                className="block w-full aspect-[4/5] max-h-[560px] object-cover select-none"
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
            className={cn('h-1.5 rounded-full transition-all duration-200', i === index ? 'w-4 bg-[#9747FF]' : 'w-1.5 bg-gray-300 dark:bg-gray-600')}
          />
        ))}
      </div>
      {viewer}
    </div>
  );
}
