import { useState, useEffect, useCallback, useRef } from 'react';
import { useNetworkFee, formatFee } from '@/lib/networkFee';
import { LINE_TEXTAREA } from '@/components/ui/fieldStyles';
import { PostSkeleton, ProfileSkeleton } from '@/components/ui/skeletons';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { EmptyState } from '@/components/shared/EmptyState';
import { api, useAuth } from '@/contexts/AuthContext';
import { socialService } from '@/lib/api';
import { SocialFeedCard, type FeedPost } from '@/components/social/SocialFeedCard';
import { isSameAccount } from '@/lib/ownership';
import { Archive, ArchiveTick, Camera, Location, Messages2, Share, Star1, Verify } from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/sonner';
import type { Creator } from '@/types';
import { Input } from '@/components/ui/input';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn, getCreatorProfileUrl } from '@/lib/utils';
import { verificationService } from '@/lib/verificationApi';
import { useSEO } from '@/hooks/useSEO';
import { AppSidebar } from '@/components/layout/Rail';
import { ActionScreen, ErrorLine, ResultView } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';
import { CATEGORIES } from '@/components/opportunities/PostOpportunityModal';

interface CreatorProfileProps {
  creatorId?: string;
  isOwnProfile?: boolean;
}

const LABEL = 'block text-[14px] font-medium text-gray-500 dark:text-[#71767b]';
const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES);

const toCategories = (c: unknown): string[] => (Array.isArray(c) ? c : c ? [String(c)] : []).filter(Boolean);
const categoryName = (c: string) => CATEGORY_LABEL[c] || c.replace(/_/g, ' ');
const errorText = (error: any, fallback: string) => error?.response?.data?.error || error?.response?.data?.message || fallback;

/** Round icon + word, the wallet's action style. */
function IconAction({
  icon,
  label,
  onClick,
  href,
  pressed,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  pressed?: boolean;
  testId?: string;
}) {
  const cls =
    'flex flex-col items-center justify-center gap-1.5 min-h-[76px] rounded-[12px] text-[14px] text-[#111827] dark:text-[#e7e9ea] hover:bg-[#9747FF]/[0.06] active:bg-[#9747FF]/10 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';
  const inner = (
    <>
      <span className="w-8 h-8 flex items-center justify-center text-[#9747FF]">{icon}</span>
      <span>{label}</span>
    </>
  );
  return href ? (
    <a href={href} className={cls} data-testid={testId}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls} aria-pressed={pressed} data-testid={testId}>
      {inner}
    </button>
  );
}

export function CreatorProfile({ creatorId, isOwnProfile: propIsOwnProfile }: CreatorProfileProps) {
  const { user: currentUser } = useAuth();
  const [creator, setCreator] = useState<Creator | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isFavorited, setIsFavorited] = useState(false);
  const isOwner = Boolean(propIsOwnProfile || isSameAccount(currentUser, creator));

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  // 1 USDC plus the network fee of sending it, quoted live while the screen is open.
  const verifyFee = useNetworkFee(showVerify ? { for: 'verification' } : null);
  const [isBusy, setIsBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState<{ title: string; line?: string } | null>(null);

  const [profileForm, setProfileForm] = useState({ bio: '', skills: '', categories: [] as string[] });

  const creatorDisplayName =
    creator?.name || `${creator?.firstName || ''} ${creator?.lastName || ''}`.trim() || 'Visual Creator';
  const categories = toCategories(creator?.category);
  const categoryText = categories.map(categoryName).join(', ');
  const locationText = creator?.location
    ? [creator.location.localArea, creator.location.state, creator.location.country].filter(Boolean).join(', ')
    : '';

  useSEO({
    title: creator ? `${creatorDisplayName} — ${categoryText || 'Visual Creative'}` : 'Visual Creator Profile',
    description:
      creator?.bio ||
      `View ${creatorDisplayName}'s visual creative portfolio, services, and client reviews on MyArteLab. Based in ${locationText || 'Africa'}. Built for African creators.`,
    ogType: 'profile',
    ogImage: creator?.avatar ? getAvatarUrl(creator.avatar) : undefined,
    canonical: creatorId ? `/creator/${creatorId}` : undefined,
  });

  // The API computes isVerified with the authoritative rule (founders, active subscriptions, expiry).
  const isVerifiedLive = !!creator && (!!creator.isVerified || !!(creator as any).isFounder);

  // Deep link from Settings ("Get verified"): /creator/:id?verify=1 opens the verify screen for the owner.
  useEffect(() => {
    if (isLoading || !creator || !isOwner || isVerifiedLive) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('verify') !== '1') return;
    setShowVerify(true);
    params.delete('verify');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [isLoading, creator, isOwner, isVerifiedLive]);

  const fetchCreatorPosts = useCallback(async (targetId: string) => {
    try {
      setIsLoadingPosts(true);
      const res = await socialService.getFeed({ creatorId: targetId, limit: 30 });
      setPosts(res.data?.data?.posts || []);
    } catch {
      setPosts([]);
    } finally {
      setIsLoadingPosts(false);
    }
  }, []);

  const fetchCreatorData = useCallback(
    async (id: string) => {
      try {
        setIsLoading(true);
        setLoadError(false);
        let data: Creator;
        if (propIsOwnProfile && currentUser) {
          const response = await api.get('/auth/me');
          data = response.data.data.user;
        } else {
          const isMongoId = /^[0-9a-fA-F]{24}$/.test(id);
          const response = await api.get(isMongoId ? `/creators/${id}` : `/creators/slug/${id}`);
          data = response.data.data.creator;
          if (currentUser) {
            api
              .get(`/favorites/${data.id}/status`)
              .then((r) => setIsFavorited(!!r.data.data.isFavorited))
              .catch(() => {});
          }
        }
        setCreator(data);
        fetchCreatorPosts(data.id);
      } catch (error: any) {
        if (error.response?.status === 404) setNotFound(true);
        else setLoadError(true);
      } finally {
        setIsLoading(false);
      }
    },
    [currentUser, propIsOwnProfile, fetchCreatorPosts]
  );

  const routeId = (() => {
    if (creatorId) return creatorId;
    const match = window.location.pathname.match(/\/creators?\/(.+)/);
    return match ? match[1] : undefined;
  })();

  useEffect(() => {
    if (routeId) fetchCreatorData(routeId);
    else {
      setNotFound(true);
      setIsLoading(false);
    }
  }, [routeId, fetchCreatorData]);

  const handlePostUpdated = (updatedPost: FeedPost) => {
    setPosts((prev) => prev.map((p) => (p._id === updatedPost._id ? updatedPost : p)));
  };

  const removePost = (postId?: string) => {
    if (!postId) return;
    setPosts((prev) => prev.filter((p) => p._id !== postId && (p as any).serviceId !== postId));
    setCreator((prev) =>
      prev ? { ...prev, services: ((prev as any).services || []).filter((s: any) => (s._id || s.id) !== postId) } : prev
    );
  };

  useEffect(() => {
    const onDeleted = (e: any) => removePost(e.detail?.postId);
    window.addEventListener('postDeleted', onDeleted);
    return () => window.removeEventListener('postDeleted', onDeleted);
  }, []);

  const loginFirst = (to: string) => {
    window.location.href = `/login?redirect=${encodeURIComponent(to)}`;
  };

  const handleToggleFavorite = async () => {
    if (!currentUser) return loginFirst(window.location.pathname + window.location.search);
    if (!creator) return;
    const next = !isFavorited;
    setIsFavorited(next);
    try {
      if (next) await api.post(`/favorites/${creator.id}`);
      else await api.delete(`/favorites/${creator.id}`);
    } catch (error: any) {
      setIsFavorited(!next);
      toast.error(errorText(error, "Couldn't update saved."));
    }
  };

  const handleShare = async () => {
    if (!creator) return;
    const shareUrl = `${window.location.origin}${getCreatorProfileUrl(creator)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${creatorDisplayName} on MyArteLab`, url: shareUrl });
      } catch {
        // Cancelled
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Link copied');
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };

  const openEdit = () => {
    if (!creator) return;
    setProfileForm({
      bio: creator.bio || '',
      skills: (creator.skills || []).join(', '),
      categories: toCategories(creator.category),
    });
    setFormError('');
    setIsEditOpen(true);
  };

  const toggleCategory = (value: string) =>
    setProfileForm((prev) => {
      const has = prev.categories.includes(value);
      if (has) return { ...prev, categories: prev.categories.filter((c) => c !== value) };
      if (prev.categories.length >= 3) return prev;
      return { ...prev, categories: [...prev.categories, value] };
    });

  const handleUpdateProfile = async () => {
    if (creator?.role === 'creator' && profileForm.categories.length === 0) {
      setFormError('Pick at least one category.');
      return;
    }
    setIsBusy(true);
    setFormError('');
    try {
      const update = {
        bio: profileForm.bio,
        skills: profileForm.skills.split(',').map((s) => s.trim()).filter(Boolean),
        category: profileForm.categories,
      };
      await api.put('/auth/update-profile', update);
      setCreator((prev) => (prev ? ({ ...prev, ...update } as Creator) : prev));
      setIsEditOpen(false);
      setResult({ title: 'Profile updated' });
    } catch (error: any) {
      setFormError(errorText(error, "We couldn't save your profile. Try again."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleAvatar = async (file: File) => {
    try {
      setIsUploading(true);
      const formData = new FormData();
      formData.append('image', file);
      const response = await api.post('/upload/image', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      const url = response.data.data.url;
      await api.put('/auth/update-profile', { avatar: url });
      setCreator((prev) => (prev ? { ...prev, avatar: url } : prev));
    } catch (error: any) {
      toast.error(errorText(error, "Couldn't upload the photo."));
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVerify = async () => {
    setIsBusy(true);
    setFormError('');
    try {
      const res = await verificationService.subscribe();
      setCreator((prev) =>
        prev
          ? {
              ...prev,
              isVerified: true,
              verificationSubscription: {
                active: true,
                subscribedAt: new Date().toISOString(),
                expiresAt: res.expiresAt,
                lastRenewalAt: new Date().toISOString(),
                autoRenew: true,
              },
            }
          : prev
      );
      setShowVerify(false);
      setResult({ title: "You're verified", line: 'The badge now shows on your profile.' });
    } catch (error: any) {
      setFormError(errorText(error, "We couldn't verify you right now."));
    } finally {
      setIsBusy(false);
    }
  };

  if (notFound) {
    return (
      <EmptyState
        image="/images/error.png"
        title="Creator not found"
        description="We couldn't find this creator."
        actionLabel="Explore creators"
        onAction={() => (window.location.href = '/creators')}
      />
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-[15px] text-gray-500 dark:text-[#71767b]">We couldn't load this profile.</p>
        <button type="button" onClick={() => routeId && fetchCreatorData(routeId)} className={cn(SECONDARY_BUTTON, 'mt-4 w-auto px-6 h-[44px]')}>
          Try again
        </button>
      </div>
    );
  }

  if (isLoading || !creator) {
    return (
      <ProfileSkeleton />
    );
  }

  const ratingAverage: number =
    typeof creator.rating === 'object' && creator.rating !== null
      ? (creator.rating as any).average || 0
      : typeof creator.rating === 'number'
        ? creator.rating
        : 0;
  const ratingCount: number =
    typeof creator.rating === 'object' && creator.rating !== null ? (creator.rating as any).count || 0 : creator.reviewCount || 0;

  const bookHref = `/bookings?creator=${creator.id}`;
  const messageHref = `/messages?user=${creator.id}`;

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <main className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto flex flex-col pb-16 px-1 lg:px-0">
          {/* Who they are */}
          <section className="flex flex-col items-center text-center pt-4" data-testid="profile-header">
            <div className="relative">
              <span className="w-[88px] h-[88px] rounded-full overflow-hidden bg-gray-200/70 dark:bg-[#16181c] flex items-center justify-center">
                {creator.avatar ? (
                  <img src={getAvatarUrl(creator.avatar)} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[30px] font-semibold text-gray-600 dark:text-[#e7e9ea]">{creatorDisplayName[0]?.toUpperCase()}</span>
                )}
              </span>
              {isOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    aria-label="Change photo"
                    className="absolute -bottom-1 -right-1 w-[36px] h-[36px] rounded-full bg-[#9747FF] text-white flex items-center justify-center border-[3px] border-gray-50 dark:border-black hover:bg-[#8534f0] cursor-pointer disabled:opacity-60"
                  >
                    {isUploading ? <Spinner size="xs" variant="white" /> : <Camera size={16} color="currentColor" variant="Linear" />}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleAvatar(file);
                    }}
                  />
                </>
              )}
            </div>

            <h1 className="mt-4 text-[22px] font-semibold text-[#111827] dark:text-[#e7e9ea] flex items-center justify-center gap-1.5 leading-tight">
              <span>{creatorDisplayName}</span>
              {isVerifiedLive && <VerifiedBadge size="lg" expiresAt={creator.verificationSubscription?.expiresAt} showTooltip={false} />}
            </h1>
            {categoryText && <p className="mt-1 text-[15px] text-gray-500 dark:text-[#71767b]">{categoryText}</p>}

            {(ratingCount > 0 || locationText) && (
              <p className="mt-2 flex items-center justify-center flex-wrap gap-x-3 gap-y-1 text-[14px] text-gray-500 dark:text-[#71767b]">
                {ratingCount > 0 && (
                  <span className="inline-flex items-center gap-1" data-testid="profile-rating">
                    <Star1 size={16} color="currentColor" variant="Bold" className="text-amber-400" />
                    <span className="font-medium text-[#111827] dark:text-[#e7e9ea]">{ratingAverage.toFixed(1)}</span>
                    <span>({ratingCount})</span>
                  </span>
                )}
                {locationText && (
                  <span className="inline-flex items-center gap-1 min-w-0">
                    <Location size={16} color="currentColor" variant="Linear" className="shrink-0" />
                    <span className="truncate max-w-[220px]">{locationText}</span>
                  </span>
                )}
              </p>
            )}

            {creator.bio && (
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-gray-600 dark:text-[#e7e9ea] whitespace-pre-line break-words">{creator.bio}</p>
            )}

            {(creator.skills || []).length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {(creator.skills || []).map((skill) => (
                  <span key={skill} className="h-[30px] px-3 inline-flex items-center rounded-full border border-[#d5d8dd] dark:border-[#2f3336] text-[13px] text-[#111827] dark:text-[#e7e9ea]">
                    {skill}
                  </span>
                ))}
              </div>
            )}

            {/* Actions */}
            {isOwner ? (
              <div className="mt-6 w-full flex flex-col gap-2">
                {!isVerifiedLive && creator.role === 'creator' && (
                  <button type="button" onClick={() => setShowVerify(true)} className={PRIMARY_BUTTON} data-testid="get-verified">
                    Get verified
                  </button>
                )}
                <button type="button" onClick={openEdit} className={SECONDARY_BUTTON} data-testid="edit-profile">
                  Edit profile
                </button>
              </div>
            ) : (
              <div className="mt-6 w-full">
                <a
                  href={currentUser ? bookHref : `/login?redirect=${encodeURIComponent(bookHref)}`}
                  className={PRIMARY_BUTTON}
                  data-testid="book-creator"
                >
                  Book {creator.firstName || 'creator'}
                </a>
                <nav aria-label="Profile actions" className="mt-2 grid grid-cols-3 gap-1">
                  <IconAction
                    icon={<Messages2 size={26} color="currentColor" variant="Linear" />}
                    label="Message"
                    href={currentUser ? messageHref : `/login?redirect=${encodeURIComponent(messageHref)}`}
                    testId="message-creator"
                  />
                  <IconAction
                    icon={
                      isFavorited ? <ArchiveTick size={26} color="currentColor" variant="Bold" /> : <Archive size={26} color="currentColor" variant="Linear" />
                    }
                    label={isFavorited ? 'Saved' : 'Save'}
                    onClick={handleToggleFavorite}
                    pressed={isFavorited}
                    testId="save-creator"
                  />
                  <IconAction icon={<Share size={26} color="currentColor" variant="Linear" />} label="Share" onClick={handleShare} testId="share-creator" />
                </nav>
              </div>
            )}
          </section>

          {/* Work */}
          <section className="pt-8">
            <div className="flex items-baseline justify-between pb-2">
              <h2 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] pb-2">Work</h2>
              {posts.length > 0 && <span className="text-[13px] text-gray-500 dark:text-[#71767b]">{posts.length}</span>}
            </div>
            {isLoadingPosts ? (
              <PostSkeleton count={2} className="mt-4" />
            ) : posts.length === 0 ? (
              <div className="py-12 flex flex-col items-center text-center" data-testid="profile-empty">
                <p className="text-[15px] text-gray-500 dark:text-[#71767b]">No posts yet</p>
                {isOwner && (
                  <a href="/home" className={cn(SECONDARY_BUTTON, 'mt-4 w-auto px-6 h-[44px]')}>
                    Create a post
                  </a>
                )}
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-10">
                {posts.map((post) => (
                  <SocialFeedCard key={post._id} post={post} onPostUpdated={handlePostUpdated} onPostDeleted={() => removePost(post._id)} />
                ))}
              </div>
            )}
          </section>
        </main>

        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>

      {/* Edit profile */}
      <ActionScreen
        open={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title="Edit profile"
        busy={isBusy}
        testId="edit-profile-screen"
        footer={
          <button type="button" onClick={handleUpdateProfile} disabled={isBusy} className={PRIMARY_BUTTON} data-testid="save-profile">
            {isBusy ? <Spinner size="sm" variant="white" /> : 'Save'}
          </button>
        }
      >
        <div className="flex flex-col gap-5">
          {creator.role === 'creator' && (
            <div>
              <span className={LABEL}>Categories (up to 3)</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {CATEGORIES.map(([value, label]) => {
                  const on = profileForm.categories.includes(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => toggleCategory(value)}
                      aria-pressed={on}
                      className={cn(
                        'h-[36px] px-3.5 rounded-full border text-[14px] cursor-pointer transition-colors',
                        on
                          ? 'bg-[#9747FF] border-[#9747FF] text-white'
                          : 'border-[#d5d8dd] dark:border-[#2f3336] text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-50 dark:hover:bg-white/[0.04]'
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <label>
            <span className="flex items-baseline justify-between">
              <span className={LABEL}>Bio</span>
              <span className="text-[12px] text-gray-400">{profileForm.bio.length}/500</span>
            </span>
            <textarea
              value={profileForm.bio}
              onChange={(e) => setProfileForm((p) => ({ ...p, bio: e.target.value }))}
              maxLength={500}
              rows={4}
              className={LINE_TEXTAREA}
            />
          </label>
          <label>
            <span className={LABEL}>Skills</span>
            <Input
              variant="line"
              value={profileForm.skills}
              onChange={(e) => setProfileForm((p) => ({ ...p, skills: e.target.value }))}
              placeholder="Photoshop, Blender, Figma"
              className="h-[44px] text-[16px]"
            />
          </label>
        </div>
        {formError && <ErrorLine>{formError}</ErrorLine>}
      </ActionScreen>

      {/* Verification */}
      <ActionScreen
        open={showVerify}
        onClose={() => {
          setShowVerify(false);
          setFormError('');
        }}
        title=""
        center
        busy={isBusy}
        testId="verify-screen"
        footer={
          <button type="button" onClick={handleVerify} disabled={isBusy || !verifyFee.quote} className={PRIMARY_BUTTON} data-testid="confirm-verify">
            {isBusy || (!verifyFee.quote && verifyFee.loading) ? <Spinner size="sm" variant="white" /> : verifyFee.quote ? `Pay ${formatFee(verifyFee.quote.total)}` : 'Pay'}
          </button>
        }
      >
        <div className="flex flex-col items-center text-center">
          <span className="w-[88px] h-[88px] rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
            <Verify size={40} color="currentColor" variant="Bold" />
          </span>
          <p className="mt-6 text-[24px] font-bold text-[#111827] dark:text-[#e7e9ea]">Get verified</p>
          <p className="mt-2 max-w-[300px] text-[15px] leading-relaxed text-gray-500 dark:text-[#71767b]">
            A purple badge on your profile and more visibility. 1 USDC a month from your wallet.
          </p>
          <p className="mt-3 text-[14px] text-gray-500 dark:text-[#71767b] tabular-nums" data-testid="network-fee">
            Network fee {verifyFee.quote ? formatFee(verifyFee.quote.networkFee) : verifyFee.loading ? '…' : '—'}
          </p>
        </div>
        {verifyFee.error && !verifyFee.loading && (
          <ErrorLine>
            {verifyFee.error}{' '}
            <button type="button" onClick={verifyFee.retry} className="underline cursor-pointer">Try again</button>
          </ErrorLine>
        )}
        {formError && <ErrorLine>{formError}</ErrorLine>}
      </ActionScreen>

      {/* Result */}
      <ActionScreen
        open={!!result}
        onClose={() => setResult(null)}
        title=""
        center
        footer={
          <button type="button" onClick={() => setResult(null)} className={PRIMARY_BUTTON}>
            Done
          </button>
        }
      >
        {result && <ResultView tone="success" title={result.title} line={result.line} />}
      </ActionScreen>
    </div>
  );
}

export default CreatorProfile;
