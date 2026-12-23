/**
 * Likes, comments, reshares and views in short form: 999, 1k, 1.5k, 15k, 152k, 1m, 1.2m.
 * Rounds down (1,999 is 1.9k, never 2k) so a count never looks bigger than it is.
 */
export function formatCount(count: number): string {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n < 1000) return String(n);
  const short = (value: number, unit: string) => {
    const digits = value < 10 ? 1 : 0;
    const f = 10 ** digits;
    return `${(Math.floor(value * f) / f).toString()}${unit}`;
  };
  if (n < 1_000_000) return short(n / 1000, 'k');
  if (n < 1_000_000_000) return short(n / 1_000_000, 'm');
  return short(n / 1_000_000_000, 'b');
}
