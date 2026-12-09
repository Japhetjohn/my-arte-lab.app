/** "3h ago" / "2d ago" / "Mar 4" — compact enough for a side rail. */
export function timeAgo(date?: string | Date): string {
  if (!date) return '';
  const ms = Date.now() - new Date(date).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Rotate the activity-ranked creator list so the module does not always feature the same accounts:
 * the top `pinned` creators stay (relevance), the remaining slots step through the rest of the
 * ranked pool once per day. Deterministic within a day, so the rail does not reshuffle on every visit.
 */
export function rotateFeatured<T>(ranked: T[], count = 5, pinned = 2): T[] {
  if (ranked.length <= count) return ranked;
  const head = ranked.slice(0, pinned);
  const pool = ranked.slice(pinned);
  const slots = count - pinned;
  const day = Math.floor(Date.now() / 86_400_000);
  const start = (day * slots) % pool.length;
  return [...head, ...Array.from({ length: slots }, (_, i) => pool[(start + i) % pool.length])];
}
