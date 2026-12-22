/** Reshare mark: two arrows chasing each other, drawn a little heavier than the line icons so it matches their weight. */
export function RepostIcon({ size = 20, strokeWidth = 2, className }: { size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M4.5 11V8.5a2.5 2.5 0 0 1 2.5-2.5h12" />
      <path d="M16 3l3 3-3 3" />
      <path d="M19.5 13v2.5a2.5 2.5 0 0 1-2.5 2.5H5" />
      <path d="M8 21l-3-3 3-3" />
    </svg>
  );
}
