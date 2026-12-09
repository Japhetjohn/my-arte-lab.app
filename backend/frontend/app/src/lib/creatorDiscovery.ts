/**
 * Creator directory search / filter / sort, run client-side over the creator list the page already
 * loads. Only uses fields the live data fills in reliably (see Section 6.2 notes in the report).
 */

export interface DiscoverableCreator {
  id?: string;
  _id?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  seoSlug?: string;
  bio?: string;
  category?: string | string[];
  skills?: string[];
  location?: { localArea?: string; city?: string; state?: string; country?: string };
  rating?: { average?: number; count?: number } | number;
  reviewCount?: number;
  startingPrice?: number;
  isVerified?: boolean;
  lastActive?: string;
  createdAt?: string;
  services?: unknown[];
  availability?: string;
}

/** The specialties MyArteLab offers, in display order. */
export const SPECIALTIES: { slug: string; label: string }[] = [
  { slug: 'photography', label: 'Photography' },
  { slug: 'videography', label: 'Videography' },
  { slug: 'graphic_design', label: 'Graphic Design' },
  { slug: 'ui_ux_design', label: 'UI/UX Design' },
  { slug: 'motion_graphics', label: 'Motion & Animation' },
  { slug: 'content_creation', label: 'Content Creation' },
  { slug: 'ugc_creators', label: 'UGC' },
  { slug: 'creative_direction', label: 'Creative Direction' },
  { slug: 'crafts_handmade', label: 'Crafts & Handmade' },
  { slug: 'other', label: 'Other' },
];
const LABEL = Object.fromEntries(SPECIALTIES.map((s) => [s.slug, s.label]));

/** Map one free-text or slug category to a known specialty (profiles contain values like "Film Industry."). */
function toSpecialty(raw: string): string {
  const v = raw.toLowerCase().trim();
  if (!v) return '';
  if (LABEL[v.replace(/[\s-]+/g, '_')]) return v.replace(/[\s-]+/g, '_');
  if (/ugc/.test(v)) return 'ugc_creators';
  if (/\bui\b|\bux\b|ui\/ux|ui_ux|product design/.test(v)) return 'ui_ux_design';
  if (/motion|anim/.test(v)) return 'motion_graphics';
  if (/photo/.test(v)) return 'photography';
  if (/video|film|cinemat|livestream/.test(v)) return 'videography';
  if (/graphic|brand|logo|illustrat/.test(v)) return 'graphic_design';
  if (/content/.test(v)) return 'content_creation';
  if (/creative.?direct|art.?direct/.test(v)) return 'creative_direction';
  if (/craft|handmade/.test(v)) return 'crafts_handmade';
  return 'other';
}

/** All specialties of a creator, de-duplicated, known ones first. */
export function creatorSpecialties(c: DiscoverableCreator): string[] {
  const raw = Array.isArray(c.category) ? c.category : c.category ? [c.category] : [];
  const parts = raw.flatMap((x) => String(x).split(/[,;/|]+/)).map(toSpecialty).filter(Boolean);
  const unique = [...new Set(parts)];
  const known = unique.filter((s) => s !== 'other');
  return known.length ? known : unique;
}

export const specialtyLabel = (slug: string) => LABEL[slug] || slug;

export function displayName(c: DiscoverableCreator): string {
  if (c.name && c.name !== 'Creator') return c.name;
  return `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.username || 'Creator';
}

export function locationText(c: DiscoverableCreator): string {
  const l = c.location;
  if (!l) return '';
  return [l.localArea || l.city, l.state, l.country].filter(Boolean).slice(-2).join(', ');
}

/** "Active today" / "Active 3d ago" for the last 30 days; empty when older or unknown. */
export function activityLabel(c: DiscoverableCreator, now = Date.now()): string {
  if (!c.lastActive) return '';
  const t = new Date(c.lastActive).getTime();
  if (Number.isNaN(t)) return '';
  const days = Math.floor((now - t) / 86_400_000);
  if (days < 0 || days > 30) return '';
  if (days === 0) return 'Active today';
  if (days === 1) return 'Active yesterday';
  return `Active ${days}d ago`;
}

// No "Top rated" or price sort: no creator has real reviews or a starting price yet (Dec 2026 data).
export type SortKey = 'recommended' | 'active' | 'newest';
export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'recommended', label: 'Recommended' },
  { key: 'active', label: 'Recently active' },
  { key: 'newest', label: 'Newest' },
];

export interface DiscoveryFilters {
  query: string;
  specialty: string; // '' = all
  sort: SortKey;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function discoverCreators<T extends DiscoverableCreator>(list: T[], f: DiscoveryFilters): T[] {
  const terms = norm(f.query).split(/\s+/).filter(Boolean);
  const result = list.filter((c) => {
    const specs = creatorSpecialties(c);
    if (f.specialty && !specs.includes(f.specialty)) return false;
    if (!terms.length) return true;
    const haystack = norm(
      [displayName(c), c.username, ...specs.map(specialtyLabel), ...(Array.isArray(c.category) ? c.category : [c.category]), c.bio, ...(c.skills || []), locationText(c)]
        .filter(Boolean)
        .join(' ')
    );
    return terms.every((t) => haystack.includes(t));
  });

  const time = (s?: string) => (s ? new Date(s).getTime() || 0 : 0);
  if (f.sort === 'active') return [...result].sort((a, b) => time(b.lastActive) - time(a.lastActive));
  if (f.sort === 'newest') return [...result].sort((a, b) => time(b.createdAt) - time(a.createdAt));
  return result; // 'recommended' keeps the API's activity-based order
}

/** Specialty chips: only specialties that at least one creator has, most common first, "Other" last. */
export function specialtyCounts(list: DiscoverableCreator[]): { slug: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  list.forEach((c) => creatorSpecialties(c).forEach((s) => counts.set(s, (counts.get(s) || 0) + 1)));
  return SPECIALTIES.filter((s) => counts.has(s.slug))
    .map((s) => ({ ...s, count: counts.get(s.slug)! }))
    .sort((a, b) => (a.slug === 'other' ? 1 : b.slug === 'other' ? -1 : b.count - a.count));
}
