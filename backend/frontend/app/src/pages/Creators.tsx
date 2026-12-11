import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth, api } from '@/contexts/AuthContext';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { NewBookingModal } from '@/components/booking/NewBookingModal';
import { isSameAccount } from '@/lib/ownership';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn, getCreatorProfileUrl } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import { Search, X } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar, RailSection, RailText, RailLink } from '@/components/layout/Rail';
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

const BUTTON_BASE =
  'inline-flex items-center justify-center h-[44px] px-4 rounded-[10px] text-[15px] font-semibold transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';
const PRIMARY_BUTTON = `${BUTTON_BASE} bg-[#9747FF] hover:bg-[#8534f0] text-white`;
const SECONDARY_BUTTON = `${BUTTON_BASE} border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.05]`;
const FIELD_CLASS =
  'w-full h-[48px] rounded-[10px] border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#121212] text-[16px] text-gray-900 dark:text-gray-100 outline-none focus:border-[#9747FF] focus:ring-[3px] focus:ring-[#9747FF]/20';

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
      toast.error("We couldn't load creators right now.");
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

  // Profile checklist for creator accounts: only fields creators can edit today, plus a first post.
  const profileChecklist = useMemo(() => {
    if (!user || user.role !== 'creator') return null;
    const u = user as typeof user & { services?: unknown[] };
    const items = [
      { label: 'Profile photo', done: !!u.avatar },
      { label: 'Short bio', done: !!(u.bio || '').trim() },
      { label: 'Skills', done: Array.isArray(u.skills) && u.skills.length > 0 },
      { label: 'Location', done: !!(u.location?.country || u.location?.state) },
      { label: 'First portfolio post', done: Array.isArray(u.services) && u.services.length > 0 },
    ];
    return items.every((i) => i.done) ? null : items;
  }, [user]);

  const isClientView = !user || user.role !== 'creator';

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: profile summary & primary navigation */}
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        {/* CENTRE: search, filters and the creator list */}
        <main className="col-span-1 lg:col-span-9 xl:col-span-6 w-full max-w-[680px] mx-auto flex flex-col pb-16">
          <div className="-mx-3 sm:mx-0 bg-white dark:bg-[#18191a] border-y sm:border border-[#DADDE1] dark:border-[#2f3032] sm:rounded-t-xl px-4 pt-4 pb-3">
            <div className="flex items-baseline justify-between gap-3">
              <h1 className="text-[22px] sm:text-[24px] font-bold text-gray-900 dark:text-gray-100">Creators</h1>
              {!isLoading && !loadError && (
                <p className="text-[14px] text-gray-500 dark:text-gray-400" aria-live="polite">
                  {results.length === directory.length ? `${directory.length} creators` : `${results.length} of ${directory.length}`}
                </p>
              )}
            </div>

            {/* Search + sort */}
            <div className="mt-3 flex flex-col sm:flex-row gap-2">
              <label className="relative flex-1 min-w-0">
                <span className="sr-only">Search creators</span>
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, skill or location"
                  className={cn(FIELD_CLASS, 'pl-11 pr-11 placeholder:text-gray-400 [&::-webkit-search-cancel-button]:hidden')}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </label>
              <label className="sm:w-[190px] shrink-0">
                <span className="sr-only">Sort creators</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={cn(FIELD_CLASS, 'px-4 cursor-pointer')}>
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Specialty chips: only specialties that exist in the directory */}
            {chips.length > 0 && (
              <div
                role="group"
                aria-label="Filter by specialty"
                className="mt-3 -mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar"
                style={{ scrollbarWidth: 'none' }}
              >
                {[{ slug: '', label: 'All', count: directory.length }, ...chips].map((c) => {
                  const active = specialty === c.slug;
                  return (
                    <button
                      key={c.slug || 'all'}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSpecialty(active && c.slug ? '' : c.slug)}
                      className={cn(
                        'shrink-0 min-h-[40px] px-3.5 rounded-[10px] text-[14px] font-medium whitespace-nowrap transition-colors cursor-pointer',
                        active
                          ? 'bg-[#9747FF] text-white'
                          : 'bg-gray-100 dark:bg-white/[0.06] text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10'
                      )}
                    >
                      {c.label}{' '}
                      <span className={cn('ml-0.5 tabular-nums', active ? 'text-white/80' : 'text-gray-500 dark:text-gray-400')}>{c.count}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {hasFilters && (
              <button type="button" onClick={clearFilters} className="mt-2 min-h-[36px] text-[14px] font-medium text-[#9747FF] hover:underline cursor-pointer">
                Clear filters
              </button>
            )}
          </div>

          {/* List */}
          <div className="-mx-3 sm:mx-0 bg-white dark:bg-[#18191a] border-b sm:border-x border-[#DADDE1] dark:border-[#2f3032] sm:rounded-b-xl">
            {isLoading ? (
              <div className="flex items-center justify-center py-24">
                <Spinner size="md" variant="primary" />
              </div>
            ) : loadError ? (
              <div className="py-16 px-6 text-center">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">Creators could not be loaded</p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400">Check your connection and try again.</p>
                <button type="button" onClick={fetchCreators} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                  Try again
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="py-16 px-6 text-center">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">
                  {directory.length === 0 ? 'No creators yet' : 'No creators match your search'}
                </p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                  {directory.length === 0
                    ? 'Check back soon as new creators join MyArteLab.'
                    : `Try fewer or different words${specialty ? `, or look beyond ${specialtyLabel(specialty)}` : ''}.${isClientView ? ' You can also post an opportunity and let creators come to you.' : ''}`}
                </p>
                {directory.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button type="button" onClick={clearFilters} className={PRIMARY_BUTTON}>
                      Clear filters
                    </button>
                    {isClientView && (
                      <a href="/projects" className={SECONDARY_BUTTON}>
                        Post an opportunity
                      </a>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">
                {results.map((creator) => {
                  const profileUrl = getCreatorProfileUrl(creator);
                  const name = displayName(creator);
                  const specialtyText = creatorSpecialties(creator).slice(0, 2).map(specialtyLabel).join(', ');
                  const location = locationText(creator);
                  const works = Array.isArray(creator.services) ? creator.services.length : 0;
                  const meta = [
                    works > 0 ? `${works} ${works === 1 ? 'work' : 'works'}` : '',
                    creator.availability === 'busy' ? 'Currently busy' : activityLabel(creator),
                  ].filter(Boolean);

                  return (
                    <li key={creatorId(creator)} className="px-4 py-4 flex gap-3.5 sm:gap-4" data-testid="creator-row">
                      <a href={profileUrl} className="shrink-0 rounded-full" tabIndex={-1} aria-hidden="true">
                        <span className="relative w-14 h-14 rounded-full overflow-hidden bg-gray-100 dark:bg-white/10 flex items-center justify-center">
                          <span className="text-[18px] font-semibold text-gray-600 dark:text-gray-300">{(name[0] || 'C').toUpperCase()}</span>
                          {creator.avatar && (
                            <img
                              src={getAvatarUrl(creator.avatar)}
                              alt=""
                              loading="lazy"
                              // A broken image falls back to the initial underneath instead of a broken-image icon.
                              onError={(e) => (e.currentTarget.style.display = 'none')}
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          )}
                        </span>
                      </a>

                      <div className="flex-1 min-w-0 sm:flex sm:items-start sm:gap-4">
                        <div className="flex-1 min-w-0">
                          <a href={profileUrl} className="inline-flex items-center gap-1.5 max-w-full min-h-[32px] -my-1 group">
                            <span className="text-[16px] font-semibold text-gray-900 dark:text-gray-100 truncate group-hover:underline">{name}</span>
                            {creator.isVerified && <VerifiedBadge size="md" showTooltip={false} />}
                          </a>
                          <p className="text-[14px] text-gray-600 dark:text-gray-300 truncate">
                            {[specialtyText, location].filter(Boolean).join(' · ') || 'Creator'}
                          </p>
                          {creator.bio && (
                            <p className="mt-1 text-[14px] leading-[1.5] text-gray-600 dark:text-gray-400 line-clamp-2">{creator.bio}</p>
                          )}
                          {meta.length > 0 && <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">{meta.join(' · ')}</p>}
                        </div>

                        <div className="mt-3 sm:mt-0 flex gap-2 sm:shrink-0">
                          <a href={profileUrl} className={cn(SECONDARY_BUTTON, 'flex-1 sm:flex-none')} aria-label={`View ${name}'s profile`}>
                            Profile
                          </a>
                          <button
                            type="button"
                            onClick={() => handleBook(creator)}
                            className={cn(PRIMARY_BUTTON, 'flex-1 sm:flex-none')}
                            aria-label={`Book ${name}`}
                          >
                            Book
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </main>

        {/* RIGHT: supports discovery (xl and up) */}
        <aside className="hidden xl:flex flex-col gap-6 xl:col-span-3 sticky top-20">
          {profileChecklist && (
            <RailSection title="Complete your profile">
              <RailText className="mb-3">Clients choose creators whose profiles show what they offer.</RailText>
              <ul className="space-y-2 mb-1">
                {profileChecklist.map((item) => (
                  <li key={item.label} className="flex items-center justify-between gap-3 text-[15px]">
                    <span className={item.done ? 'text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}>{item.label}</span>
                    <span className={cn('text-[13px]', item.done ? 'text-gray-500 dark:text-gray-400' : 'font-medium text-[#9747FF]')}>
                      {item.done ? 'Done' : 'To do'}
                    </span>
                  </li>
                ))}
              </ul>
              <RailLink href="/settings">Edit profile</RailLink>
            </RailSection>
          )}

          <RailSection title="How booking works">
            <ol className="space-y-2 text-[15px] leading-snug text-gray-600 dark:text-gray-400 list-decimal pl-4 marker:text-gray-400">
              <li>Review a creator's profile and work</li>
              <li>Send a booking with your brief and budget</li>
              <li>Payment is held in escrow until you approve the delivery</li>
            </ol>
          </RailSection>

          {isClientView && (
            <RailSection title="Not sure who to pick?">
              <RailText>Describe the project and let interested creators send you proposals.</RailText>
              <RailLink href="/projects">Post an opportunity</RailLink>
            </RailSection>
          )}
        </aside>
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
