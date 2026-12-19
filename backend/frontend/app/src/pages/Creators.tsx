import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth, api } from '@/contexts/AuthContext';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { NewBookingModal } from '@/components/booking/NewBookingModal';
import { isSameAccount } from '@/lib/ownership';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn, getCreatorProfileUrl } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import type { StatusTone } from '@/lib/bookingStatus';
import { Fact, StatusPill, Thumb } from '@/components/booking/BookingScreen';
import { CARD_PRIMARY, CARD_SECONDARY, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';
import { Location, SearchNormal1 } from 'iconsax-reactjs';
import { useSEO } from '@/hooks/useSEO';
import { X } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar } from '@/components/layout/Rail';
import {
  SORT_OPTIONS,
  activityLabel,
  creatorSpecialties,
  discoverCreators,
  displayName,
  locationText,
  specialtyCounts,
  specialtyLabel,
  type DiscoverableCreator,
  type SortKey,
} from '@/lib/creatorDiscovery';

type DirectoryCreator = DiscoverableCreator & { avatar?: string };
interface BookingTarget {
  id: string;
  name: string;
  avatar?: string;
  category?: string | string[];
  isVerified?: boolean;
}

const AVAILABILITY: Record<string, [string, StatusTone]> = {
  available: ['Available', 'done'],
  busy: ['Busy', 'waiting'],
  unavailable: ['Away', 'stopped'],
};

const creatorId = (c: DirectoryCreator) => String(c.id || c._id || '');

/** Read ?q=, ?specialty= and ?sort= so a filtered directory can be shared or refreshed. */
function readParams() {
  const p = new URLSearchParams(window.location.search);
  const sort = p.get('sort');
  return {
    query: p.get('q') || '',
    specialty: p.get('specialty') || '',
    sort: (SORT_OPTIONS.some((o) => o.key === sort) ? sort : 'recommended') as SortKey,
  };
}

export function Creators() {
  const { user } = useAuth();

  useSEO({
    title: 'Visual Creators in Africa - Directory & Portfolios',
    description:
      'Explore verified African visual creators: photographers, videographers, graphic designers, UI/UX designers, and animators. Transparent rates and escrow-protected bookings.',
    keywords:
      'African creators directory, hire African photographers, videography Africa, graphic design Africa, UI/UX designers Africa, book visual creators, MyArteLab',
    canonical: '/creators',
  });
  const [creators, setCreators] = useState<DirectoryCreator[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const initial = useMemo(readParams, []);
  const [query, setQuery] = useState(initial.query);
  const [specialty, setSpecialty] = useState(initial.specialty);
  const [sort, setSort] = useState<SortKey>(initial.sort);

  const [bookingTarget, setBookingTarget] = useState<BookingTarget | null>(null);

  // Invariant: current user should never be presented to themselves in the hire-creators directory
  const directory = useMemo(() => creators.filter((c) => !isSameAccount(user, c)), [creators, user]);
  const chips = useMemo(() => specialtyCounts(directory), [directory]);
  const results = useMemo(() => discoverCreators(directory, { query, specialty, sort }), [directory, query, specialty, sort]);
  const hasFilters = !!query.trim() || !!specialty || sort !== 'recommended';

  const clearFilters = () => {
    setQuery('');
    setSpecialty('');
    setSort('recommended');
  };

  // Keep the URL in step with the filters (replaceState: no extra history entries).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set('q', query.trim());
    set('specialty', specialty);
    set('sort', sort === 'recommended' ? '' : sort);
    const qs = p.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [query, specialty, sort]);

  const fetchCreators = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(false);
      const response = await api.get('/creators?limit=1000');
      const d = response.data?.data;
      const list = d?.creators || d?.results || d || [];
      setCreators(Array.isArray(list) ? list : []);
    } catch (error) {
      console.error('Error fetching creators:', error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCreators();
  }, [fetchCreators]);

  const handleBook = useCallback(
    (creator: DirectoryCreator) => {
      if (!user) {
        window.location.href = `/login?redirect=${encodeURIComponent(`/creators?creator=${creatorId(creator)}`)}`;
        return;
      }
      // Invariant: Never allow self-booking
      if (isSameAccount(user, creator)) {
        toast.error('You cannot book your own account for a project.');
        return;
      }
      setBookingTarget({
        id: creatorId(creator),
        name: displayName(creator),
        avatar: creator.avatar,
        category: creator.category,
        isVerified: creator.isVerified,
      });
    },
    [user]
  );

  // Deep-link check for ?creator=id (opens the booking flow)
  useEffect(() => {
    if (creators.length === 0) return;
    const targetId = new URLSearchParams(window.location.search).get('creator');
    if (!targetId) return;
    const match = creators.find((c) => creatorId(c) === targetId);
    if (match && !isSameAccount(user, match)) handleBook(match);
  }, [creators, user, handleBook]);

  const isClientView = !user || user.role !== 'creator';

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: profile summary & primary navigation */}
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        {/* CENTRE: search, filters and the creator list */}
        <main className="col-span-1 lg:col-span-9 xl:col-span-6 w-full max-w-xl mx-auto flex flex-col pb-16 px-1 lg:px-0">
          <h1 className="pt-2 text-[18px] font-semibold text-[#111827] dark:text-gray-50 lg:text-[30px] lg:font-normal">Creators</h1>

          <label className="mt-4 h-[48px] flex items-center gap-3 px-4 rounded-full bg-white dark:bg-[#18191a] cursor-text">
            <SearchNormal1 size={20} color="currentColor" variant="Linear" className="shrink-0 text-gray-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, skill or city"
              aria-label="Search creators"
              className="flex-1 min-w-0 bg-transparent border-0 outline-none focus:outline-none focus-visible:outline-none text-[16px] text-[#111827] dark:text-gray-100 placeholder:text-gray-400 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="text-gray-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            )}
          </label>

          {/* Specialty chips: only specialties that exist in the directory */}
          {chips.length > 0 && (
            <div role="group" aria-label="Filter by specialty" className="mt-4 -mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar" style={{ scrollbarWidth: 'none' }}>
              {[{ slug: '', label: 'All', count: directory.length }, ...chips].map((c) => {
                const active = specialty === c.slug;
                return (
                  <button
                    key={c.slug || 'all'}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSpecialty(active && c.slug ? '' : c.slug)}
                    className={cn(
                      'shrink-0 h-[36px] px-3.5 rounded-full text-[14px] font-medium whitespace-nowrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 transition-colors',
                      active ? 'bg-[#9747FF] text-white' : 'border border-[#d5d8dd] dark:border-[#2f3032] text-gray-700 dark:text-gray-300'
                    )}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          )}

          {!isLoading && !loadError && directory.length > 0 && (
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-[14px] text-gray-500 dark:text-gray-400" aria-live="polite">
                {results.length === directory.length ? `${directory.length} ${directory.length === 1 ? 'creator' : 'creators'}` : `${results.length} of ${directory.length}`}
              </p>
              <label className="flex items-center gap-1 text-[14px] text-gray-500 dark:text-gray-400">
                <span className="sr-only">Sort creators</span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="h-[36px] bg-transparent border-0 outline-none focus:outline-none text-[14px] font-medium text-[#111827] dark:text-gray-100 text-right cursor-pointer"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* List */}
          {isLoading ? (
            <div className="flex items-center justify-center py-24">
              <Spinner size="md" variant="primary" />
            </div>
          ) : loadError ? (
            <div className="py-16 flex flex-col items-center text-center" role="alert">
              <p className="text-[16px] font-semibold text-[#111827] dark:text-gray-100">Couldn't load creators</p>
              <button type="button" onClick={fetchCreators} className={cn(SECONDARY_BUTTON, 'mt-4 w-auto px-6 h-[44px]')}>
                Try again
              </button>
            </div>
          ) : results.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center" data-testid="creators-empty">
              <p className="text-[16px] font-semibold text-[#111827] dark:text-gray-100">
                {directory.length === 0 ? 'No creators yet' : 'No matches'}
              </p>
              {directory.length > 0 && (
                <div className="mt-5 w-full max-w-[320px] flex flex-col gap-2">
                  {hasFilters && (
                    <button type="button" onClick={clearFilters} className={PRIMARY_BUTTON}>
                      Clear filters
                    </button>
                  )}
                  {isClientView && (
                    <a href="/projects" className={SECONDARY_BUTTON}>
                      Post an opportunity
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <ul className="mt-4 flex flex-col gap-10">
              {results.map((creator) => {
                const profileUrl = getCreatorProfileUrl(creator);
                const name = displayName(creator);
                const specialtyText = creatorSpecialties(creator).slice(0, 2).map(specialtyLabel).join(', ') || 'Creator';
                const location = locationText(creator);
                const works = Array.isArray(creator.services) ? creator.services.length : 0;
                const rating = typeof creator.rating === 'object' && creator.rating ? creator.rating : null;
                const activity = activityLabel(creator);
                const [availLabel, availTone] = AVAILABILITY[creator.availability || 'available'] || AVAILABILITY.available;
                const facts: Array<[string, string]> = [
                  ['Works', String(works)],
                  rating?.count ? ['Rating', `${(rating.average || 0).toFixed(1)} (${rating.count})`] : activity ? ['Active', activity.replace(/^Active /, '')] : ['Joined', creator.createdAt ? new Date(creator.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '—'],
                ];

                return (
                  <li key={creatorId(creator)}>
                    <article className="relative" data-testid="creator-row">
                      <div className="flex items-center justify-between gap-3 pb-3">
                        <span className="text-[15px] text-[#111827] dark:text-gray-100 truncate">{specialtyText}</span>
                        <StatusPill tone={availTone} label={availLabel} />
                      </div>
                      <div className="flex items-start gap-4">
                        <span className="relative shrink-0">
                          <Thumb name={name} />
                          {creator.avatar && (
                            <img
                              src={getAvatarUrl(creator.avatar)}
                              alt=""
                              loading="lazy"
                              // A broken image falls back to the initial underneath.
                              onError={(e) => (e.currentTarget.style.display = 'none')}
                              className="absolute inset-0 w-full h-full rounded-[16px] object-cover"
                            />
                          )}
                        </span>
                        <div className="flex-1 min-w-0">
                          <h2 className="text-[18px] leading-snug font-semibold text-[#111827] dark:text-gray-50 flex items-center gap-1.5 min-w-0">
                            <a
                              href={profileUrl}
                              className="truncate outline-none after:absolute after:inset-0 after:content-[''] after:rounded-[12px] focus-visible:after:ring-2 focus-visible:after:ring-[#9747FF]/40"
                            >
                              {name}
                            </a>
                            {creator.isVerified && <VerifiedBadge size="md" showTooltip={false} />}
                          </h2>
                          {location && (
                            <p className="mt-1 flex items-center gap-1.5 text-[14px] text-gray-500 dark:text-gray-400 min-w-0">
                              <Location size={16} color="currentColor" variant="Linear" className="shrink-0" />
                              <span className="truncate">{location}</span>
                            </p>
                          )}
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                            {facts.map(([k, v]) => (
                              <Fact key={k} label={k} value={v} />
                            ))}
                          </dl>
                        </div>
                      </div>
                      {creator.bio && <p className="mt-3 text-[15px] leading-relaxed text-gray-500 dark:text-gray-400 line-clamp-2">{creator.bio}</p>}
                      <div className="relative z-10 pt-4 grid grid-cols-2 gap-3">
                        <a href={profileUrl} className={CARD_SECONDARY} aria-label={`View ${name}'s profile`}>
                          Profile
                        </a>
                        <button type="button" onClick={() => handleBook(creator)} className={CARD_PRIMARY} aria-label={`Book ${name}`}>
                          Book
                        </button>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </main>

        {/* RIGHT: supports discovery (xl and up) */}
        <div className="hidden xl:block xl:col-span-3" aria-hidden="true" />
      </div>

      {/* Reusable New Booking Modal (Responsive: Dialog on desktop, Drawer on mobile) */}
      {bookingTarget && (
        <NewBookingModal
          isOpen
          onClose={() => setBookingTarget(null)}
          creator={bookingTarget}
          onSuccess={() => {
            setBookingTarget(null);
            toast.success('Booking request sent.');
          }}
        />
      )}
    </div>
  );
}
