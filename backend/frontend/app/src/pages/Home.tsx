import { useState, useEffect, useCallback, useRef } from 'react';
import { PostSkeleton } from '@/components/ui/skeletons';
import { useAuth } from '@/contexts/AuthContext';
import { RefreshCw, Plus, ArrowUp } from 'lucide-react';
import { Gallery } from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { ActionScreen } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';
import { useSEO } from '@/hooks/useSEO';
import { PostComposer } from '@/components/social/PostComposer';
import { PostOpportunityModal } from '@/components/opportunities/PostOpportunityModal';
import { SocialFeedCard, type FeedPost } from '@/components/social/SocialFeedCard';
import { socialService } from '@/lib/api';
import { cn } from '@/lib/utils';
import { getAvatarUrl } from '@/lib/imageUrl';
import { AppSidebar } from '@/components/layout/Rail';

// Kept while a post is open, so Back lands on the same place in the feed (like X).
type FeedSnapshot = { posts: FeedPost[]; page: number; hasMore: boolean; scrollY: number; at: number };
let feedSnapshot: FeedSnapshot | null = null;
const SNAPSHOT_TTL = 10 * 60 * 1000;

export function Home() {
  const { user } = useAuth();
  const isClient = user?.role === 'client';
  const [isClientPostModalOpen, setIsClientPostModalOpen] = useState(false);

  useSEO({
    title: 'African Visual Creatives Marketplace',
    description:
      'Discover and book top African visual creatives: photographers, videographers, graphic designers, UI/UX designers, and animators. Built for African creators, trusted by clients globally.',
    keywords:
      'African visual creatives, hire African photographers, videography Africa, graphic design Africa, UI/UX designers Africa, motion graphics Africa, book visual creators, MyArteLab',
    canonical: '/home',
  });
  const activeTab = 'for-you';
  const [restored] = useState(() => (feedSnapshot && Date.now() - feedSnapshot.at < SNAPSHOT_TTL ? feedSnapshot : null));
  const [posts, setPosts] = useState<FeedPost[]>(restored?.posts ?? []);
  const [isLoading, setIsLoading] = useState(!restored);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [page, setPage] = useState(restored?.page ?? 1);
  const [hasMore, setHasMore] = useState(restored?.hasMore ?? true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  
  // Mobile Floating Post Creation Drawer State
  const [isMobileComposerOpen, setIsMobileComposerOpen] = useState(false);
  const [composerAutoOpenImage, setComposerAutoOpenImage] = useState(false);

  const handleOpenMobileComposer = (openImagePicker = false) => {
    if (!user) {
      window.location.href = `/login?redirect=${encodeURIComponent('/home')}`;
      return;
    }
    setComposerAutoOpenImage(openImagePicker);
    setIsMobileComposerOpen(true);
  };

  // New Posts Detection (Part 6)
  const [newPostsCount, setNewPostsCount] = useState(0);
  const [pendingNewPosts, setPendingNewPosts] = useState<FeedPost[]>([]);
  const latestPostDateRef = useRef<string | null>(null);
  // The feed is ranked, so the newest post is not always first: track the newest time across what is shown.
  const markNewest = (list: FeedPost[]) => {
    const times = list.map((p) => new Date(p.createdAt).getTime()).filter((t) => !isNaN(t));
    const newest = Math.max(times.length ? Math.max(...times) : 0, latestPostDateRef.current ? new Date(latestPostDateRef.current).getTime() : 0);
    latestPostDateRef.current = new Date(newest || Date.now()).toISOString();
  };
  const postsRef = useRef<FeedPost[]>([]);
  postsRef.current = posts;

  // Fetch feed posts with deduplication
  const loadFeed = useCallback(
    async (resetPage = false) => {
      try {
        // First load shows placeholders; a refresh keeps the posts on screen.
        if (resetPage && posts.length === 0) {
          setIsLoading(true);
        }

        const currentPage = resetPage ? 1 : page;
        const res = await socialService.getFeed({
          tab: activeTab,
          page: currentPage,
          limit: 15,
        });

        let fetchedPosts: FeedPost[] = res.data?.data?.posts || [];
        const pagination = res.data?.data?.pagination;

        // If landing on a specific post from notification/deep-link, ensure it's loaded
        if (resetPage && typeof window !== 'undefined') {
          const urlParams = new URLSearchParams(window.location.search);
          const targetPostId = urlParams.get('post');
          if (targetPostId && !fetchedPosts.some((p) => p._id === targetPostId || p.serviceId === targetPostId)) {
            try {
              const singleRes = await socialService.getFeed({ serviceId: targetPostId });
              const singlePosts = singleRes.data?.data?.posts || [];
              if (singlePosts.length > 0) {
                fetchedPosts = [singlePosts[0], ...fetchedPosts];
              }
            } catch {
              // fallback gracefully
            }
          }
        }

        if (resetPage) {
          setPosts(fetchedPosts);
          setPage(2);
          setNewPostsCount(0);
          setPendingNewPosts([]);
          latestPostDateRef.current = null;
          markNewest(fetchedPosts);
        } else {
          // Deduplicate by stable ID
          setPosts((prev) => {
            const existingIds = new Set(prev.map((p) => p._id));
            const freshAdditions = fetchedPosts.filter((p) => !existingIds.has(p._id));
            return [...prev, ...freshAdditions];
          });
          setPage((prev) => prev + 1);
        }

        if (pagination) {
          setHasMore(currentPage < pagination.pages);
        } else {
          setHasMore(fetchedPosts.length === 15);
        }
      } catch (err) {
        console.error('Error fetching social feed:', err);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
      }
    },
    [activeTab, page, posts.length]
  );

  // New posts, the way X does it: check quietly in the background (and when the app comes back to the
  // front), then show a pill with who posted. Tapping it puts the posts at the top; nothing reloads.
  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy || !latestPostDateRef.current || document.hidden) return;
      busy = true;
      try {
        const res = await socialService.checkNewPosts(latestPostDateRef.current);
        const incoming: FeedPost[] = res.data?.data?.newPosts || [];
        const shown = new Set(postsRef.current.map((p) => p._id));
        const fresh = incoming.filter((p) => !shown.has(p._id));
        if (fresh.length > 0) {
          setPendingNewPosts(fresh);
          setNewPostsCount(Math.max(fresh.length, (res.data?.data?.newPostsCount || 0) - (incoming.length - fresh.length)));
        }
      } catch {
        // Quiet background check; the next one will try again.
      } finally {
        busy = false;
      }
    };
    const interval = setInterval(check, 30000);
    const onVisible = () => !document.hidden && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Tapping the pill: new posts go on top at once and the feed scrolls up to them.
  const handleLoadNewPosts = () => {
    if (pendingNewPosts.length > 0) {
      setPosts((prev) => {
        const existingIds = new Set(prev.map((p) => p._id));
        const additions = pendingNewPosts.filter((p) => !existingIds.has(p._id));
        return [...additions, ...prev];
      });
      markNewest(pendingNewPosts);
      if (newPostsCount > pendingNewPosts.length) loadFeed(true);
    } else {
      loadFeed(true);
    }
    setNewPostsCount(0);
    setPendingNewPosts([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Scroll to targeted post if arriving from notification or direct link
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetPostId = params.get('post');
    if (!targetPostId || isLoading) return;

    const timer = setTimeout(() => {
      const el = document.getElementById(`post-${targetPostId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [posts, isLoading]);

  // Initial load, or back from a post: the same posts at the same scroll position.
  useEffect(() => {
    feedSnapshot = null;
    if (restored) {
      markNewest(restored.posts);
      requestAnimationFrame(() => window.scrollTo(0, restored.scrollY));
      return;
    }
    loadFeed(true);
  }, []);

  const snapshotRef = useRef({ posts, page, hasMore });
  snapshotRef.current = { posts, page, hasMore };
  useEffect(() => {
    const remember = () => {
      feedSnapshot = { ...snapshotRef.current, scrollY: window.scrollY, at: Date.now() };
    };
    window.addEventListener('feed:open-post', remember);
    return () => window.removeEventListener('feed:open-post', remember);
  }, []);

  // Instant post deletion sync across Home feed
  useEffect(() => {
    const handleGlobalPostDeleted = (e: Event) => {
      const deletedId = (e as CustomEvent<{ postId?: string }>).detail?.postId;
      if (deletedId) {
        setPosts((prev) =>
          prev.filter((p) => p._id !== deletedId && p.serviceId !== deletedId)
        );
      }
    };
    window.addEventListener('postDeleted', handleGlobalPostDeleted);
    return () => window.removeEventListener('postDeleted', handleGlobalPostDeleted);
  }, []);

  // A quote made from any card shows at the top of the feed right away.
  useEffect(() => {
    const onCreated = (e: Event) => {
      const p = (e as CustomEvent<FeedPost>).detail;
      if (p?._id) setPosts((prev) => [p, ...prev.filter((x) => x._id !== p._id)]);
    };
    window.addEventListener('feed:post-created', onCreated);
    return () => window.removeEventListener('feed:post-created', onCreated);
  }, []);

  const handleRefresh = useCallback(() => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    loadFeed(true);
  }, [isRefreshing, loadFeed]);

  // Pull-to-refresh & Natural Overscroll Refresh Logic
  const [pullDistance, setPullDistance] = useState(0);
  const touchStartYRef = useRef(0);
  const isPullingRef = useRef(false);
  const wheelDeltaAccumulatorRef = useRef(0);
  const wheelResetTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Mobile Touch Pull-to-Refresh
    // Gestures inside a popup or the photo viewer are not pull-to-refresh.
    const inOverlay = (t: EventTarget | null) => t instanceof Element && !!t.closest('[role="dialog"], [data-testid="image-viewer"]');

    const handleTouchStart = (e: TouchEvent) => {
      if (window.scrollY <= 2 && e.touches.length === 1 && !inOverlay(e.target)) {
        touchStartYRef.current = e.touches[0].clientY;
        isPullingRef.current = true;
      } else {
        isPullingRef.current = false;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isPullingRef.current || isRefreshing || e.touches.length !== 1) return;

      const currentY = e.touches[0].clientY;
      const diffY = currentY - touchStartYRef.current;

      if (diffY > 0 && window.scrollY <= 2) {
        const distance = Math.min(80, diffY * 0.45);
        setPullDistance(distance);
      } else {
        setPullDistance(0);
      }
    };

    const handleTouchEnd = () => {
      if (!isPullingRef.current) return;
      isPullingRef.current = false;

      setPullDistance((prev) => {
        if (prev >= 50 && !isRefreshing) {
          handleRefresh();
        }
        return 0;
      });
    };

    // Desktop Natural Overscroll Refresh on upward wheel at top of page
    const handleWheel = (e: WheelEvent) => {
      if (window.scrollY > 2 || isRefreshing || inOverlay(e.target) || document.documentElement.style.overflow === 'hidden') {
        wheelDeltaAccumulatorRef.current = 0;
        return;
      }

      if (e.deltaY < -15) {
        wheelDeltaAccumulatorRef.current += Math.abs(e.deltaY);

        if (wheelResetTimeoutRef.current) {
          clearTimeout(wheelResetTimeoutRef.current);
        }

        wheelResetTimeoutRef.current = setTimeout(() => {
          wheelDeltaAccumulatorRef.current = 0;
        }, 400);

        if (wheelDeltaAccumulatorRef.current > 75) {
          wheelDeltaAccumulatorRef.current = 0;
          handleRefresh();
        }
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('wheel', handleWheel);
      if (wheelResetTimeoutRef.current) {
        clearTimeout(wheelResetTimeoutRef.current);
      }
    };
  }, [handleRefresh, isRefreshing]);

  const handleLoadMore = () => {
    if (!isLoadingMore && hasMore) {
      setIsLoadingMore(true);
      loadFeed(false);
    }
  };

  const handlePostCreated = (newPost: FeedPost) => {
    // Your own post shows at the top right away, like on X.
    setPosts((prev) => [newPost, ...prev.filter((p) => p._id !== newPost._id)]);
    setIsMobileComposerOpen(false);
    // (the "seen up to" time is left alone: posts others made while this one uploaded must still show up)
    setPendingNewPosts((prev) => prev.filter((p) => p._id !== newPost._id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Load the next page on its own when the end of the feed comes into view.
  const endRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(handleLoadMore);
  loadMoreRef.current = handleLoadMore;
  useEffect(() => {
    const el = endRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && loadMoreRef.current(), { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [isLoading, hasMore]);

  const openCreate = () => (isClient ? setIsClientPostModalOpen(true) : handleOpenMobileComposer(false));

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <section className="col-span-1 lg:col-span-9 xl:col-span-6 w-full max-w-xl mx-auto px-1 lg:px-0 flex flex-col">
          {/* Pull to refresh: a spinner, nothing else */}
          {(pullDistance > 0 || isRefreshing) && (
            <div
              className="flex items-center justify-center overflow-hidden"
              style={{ height: isRefreshing ? 48 : pullDistance, opacity: isRefreshing ? 1 : Math.min(1, pullDistance / 40) }}
              data-testid="refreshing"
            >
              {isRefreshing ? (
                <Spinner size="sm" variant="primary" />
              ) : (
                <RefreshCw className="w-5 h-5 text-[#9747FF]" style={{ transform: `rotate(${pullDistance * 3.6}deg)` }} />
              )}
            </div>
          )}

          {newPostsCount > 0 && (
            <div className="flex justify-center sticky top-20 lg:top-4 z-20 py-2 animate-in fade-in slide-in-from-top-2">
              <button
                type="button"
                onClick={handleLoadNewPosts}
                data-testid="new-posts-pill"
                className="h-[40px] pl-3 pr-4 rounded-full bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold shadow-lg shadow-purple-500/25 inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowUp className="w-4 h-4" />
                <span className="flex -space-x-2" aria-hidden="true">
                  {[...new Map(pendingNewPosts.map((p) => [p.creator._id, p.creator])).values()].slice(0, 3).map((c) => (
                    <span key={c._id} className="w-6 h-6 rounded-full ring-2 ring-[#9747FF] overflow-hidden bg-purple-200 text-[#9747FF] text-[11px] font-bold flex items-center justify-center">
                      {c.avatar ? <img src={getAvatarUrl(c.avatar)} alt="" className="w-full h-full object-cover" /> : (c.name || '?').charAt(0).toUpperCase()}
                    </span>
                  ))}
                </span>
                posted
                <span className="sr-only">{newPostsCount} new {newPostsCount === 1 ? 'post' : 'posts'}</span>
              </button>
            </div>
          )}

          {/* Start a post: avatar and a prompt */}
          <div className="flex items-center gap-3 pt-1 lg:pt-0">
            <button
              type="button"
              onClick={openCreate}
              data-testid="start-post"
              className="flex-1 min-w-0 h-[48px] px-5 rounded-full bg-white dark:bg-[#202327] text-left text-[16px] text-gray-500 dark:text-[#71767b] truncate cursor-pointer hover:bg-gray-50 dark:hover:bg-white/[0.06] transition-colors"
            >
              {isClient ? 'Post a project' : 'What are you working on?'}
            </button>
            {!isClient && (
              <button
                type="button"
                onClick={() => handleOpenMobileComposer(true)}
                aria-label="Add photos"
                className="w-11 h-11 shrink-0 rounded-full inline-flex items-center justify-center text-[#111827] dark:text-[#e7e9ea] hover:bg-white dark:hover:bg-white/10 cursor-pointer"
              >
                <Gallery size={22} color="currentColor" variant="Linear" />
              </button>
            )}
          </div>

          {isLoading ? (
            <PostSkeleton className="mt-8" />
          ) : posts.length === 0 ? (
            <div className="py-16 text-center flex flex-col items-center gap-2">
              <h3 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea]">Nothing here yet</h3>
              <p className="text-[15px] text-gray-500 dark:text-[#71767b]">Posts from creators show up here.</p>
              <a href="/creators" className={cn(PRIMARY_BUTTON, 'mt-4 max-w-[240px]')}>
                Explore creators
              </a>
            </div>
          ) : (
            <div className="mt-8 flex flex-col gap-10" data-testid="feed">
              {posts.map((post) => (
                <SocialFeedCard
                  key={post._id}
                  post={post}
                  onPostDeleted={() => {
                    setPosts((prev) => prev.filter((p) => p._id !== post._id && p.serviceId !== post._id));
                  }}
                />
              ))}
              {hasMore && (
                <div ref={endRef} className="py-6 flex justify-center">
                  {isLoadingMore ? (
                    <Spinner size="sm" variant="primary" />
                  ) : (
                    <button type="button" onClick={handleLoadMore} className="h-[40px] px-4 rounded-full text-[15px] font-medium text-[#9747FF] cursor-pointer">
                      Show more
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <div className="hidden xl:block xl:col-span-3" aria-hidden="true" />
      </div>

      {/* Create button on phones, for when the prompt has scrolled away */}
      <button
        type="button"
        onClick={openCreate}
        className="sm:hidden fixed bottom-[calc(24px+env(safe-area-inset-bottom))] right-5 z-40 w-14 h-14 rounded-full bg-[#9747FF] hover:bg-[#8534f0] text-white flex items-center justify-center shadow-lg shadow-purple-600/30 active:scale-95 transition-transform cursor-pointer"
        aria-label={isClient ? 'Post a project' : 'New post'}
      >
        <Plus className="w-6 h-6 stroke-[2.5]" />
      </button>

      <PostOpportunityModal
        isOpen={isClientPostModalOpen}
        onClose={() => setIsClientPostModalOpen(false)}
        onSuccess={() => {
          window.location.href = '/projects';
        }}
      />

      {/* New post: a full page on phones, a popup on desktop */}
      <ActionScreen
        open={isMobileComposerOpen}
        onClose={() => {
          setIsMobileComposerOpen(false);
          setComposerAutoOpenImage(false);
        }}
        title="New post"
        testId="new-post"
      >
        <PostComposer onPostCreated={handlePostCreated} autoOpenImageUploader={composerAutoOpenImage} />
      </ActionScreen>
    </div>
  );
}
