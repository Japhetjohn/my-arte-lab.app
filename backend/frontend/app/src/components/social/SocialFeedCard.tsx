import { useState, useRef, useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import { Calendar, Copy, Edit2, Global, Message, More, Profile, Trash } from 'iconsax-reactjs';
import { RepostIcon } from './RepostIcon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/components/ui/sonner';
import { socialService } from '@/lib/api';
import { getAvatarUrl } from '@/lib/imageUrl';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { ActionScreen, ErrorLine } from '@/components/booking/BookingScreen';
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';
import { LINE_TEXTAREA } from '@/components/ui/fieldStyles';
import { QuotedPost, type QuotedSummary } from './QuotedPost';
import { isPostAuthor } from '@/lib/ownership';
import { CommentsSection, LikeButton } from './CommentsSection';
import { cn } from '@/lib/utils';
import { formatCategory } from '@/lib/formatCategory';
import { PostGallery } from './PostGallery';

/** Views: three rounded bars rising (the familiar post-analytics mark), same weight as the other icons. */
function ViewsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4.5 20.5v-8M9.5 20.5v-16M14.5 20.5v-6M19.5 20.5v-11" />
    </svg>
  );
}

const MENU_ITEM =
  'h-[46px] px-3 gap-3 rounded-[10px] text-[15px] text-[#111827] dark:text-[#e7e9ea] cursor-pointer outline-none focus:bg-gray-100 dark:focus:bg-[#26292d] focus:text-[#111827] dark:focus:text-[#e7e9ea] [&_svg]:shrink-0 [&_svg]:!size-5 [&_svg]:!text-current';

export interface FeedPost {
  _id: string;
  serviceId?: string;
  title?: string;
  description: string;
  images: string[];
  directLink?: string;
  packages?: unknown[];
  createdAt: string | Date;
  likesCount: number;
  isLiked: boolean;
  commentsCount: number;
  impressionsCount?: number;
  /** Reposts + quotes of this post. */
  repostsCount?: number;
  isReposted?: boolean;
  /** Set on a feed item that is someone's repost of this post. */
  repostedBy?: { _id: string; name: string };
  /** A quote's embedded post (null: the quoted post was deleted). */
  quoteOf?: string;
  quoted?: QuotedSummary | null;
  creator: {
    _id: string;
    name: string;
    firstName?: string;
    lastName?: string;
    username?: string;
    avatar?: string;
    bio?: string;
    categories?: string[];
    category?: string | string[];
    seoSlug?: string;
    isVerified?: boolean;
    rating?: { average: number; count: number };
    priceRange?: { min: number; max: number; currency: string };
    startingPrice?: number;
    location?: { localArea?: string; state?: string; country?: string };
  };
}

interface SocialFeedCardProps {
  post: FeedPost;
  onPostUpdated?: (updated: FeedPost) => void;
  onPostDeleted?: () => void;
  defaultExpandedComments?: boolean;
  className?: string;
}

/**
 * Format numeric counts into human-readable shorthand (e.g. 152K, 4.6K, 438)
 */
function formatCount(count: number): string {
  if (!count || count <= 0) return '0';
  if (count < 1000) return count.toString();
  if (count < 1000000) {
    const k = count / 1000;
    return k >= 10 ? `${Math.round(k)}K` : `${k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  const m = count / 1000000;
  return m >= 10 ? `${Math.round(m)}M` : `${m.toFixed(1).replace(/\.0$/, '')}M`;
}

/**
 * Concise human-readable relative timestamp matching Facebook mobile reference (e.g. 5m, 2h, 5d)
 */
function formatTimestamp(dateInput?: string | Date): string {
  if (!dateInput) return 'Recently';
  const date = new Date(dateInput);
  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  if (diffSec < 31536000) return `${Math.floor(diffSec / 604800)}w`;
  return `${Math.floor(diffSec / 31536000)}y`;
}

/**
 * Clean caption linkifier: converts URLs into clickable brand-purple links without ugly boxes or icons
 */
function renderCaptionWithLinks(text: string) {
  const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/g;
  const parts = text.split(urlRegex);

  return parts.map((part, i) => {
    if (part.match(urlRegex)) {
      const href = part.startsWith('www.') ? `https://${part}` : part;
      const trailingPunctuation = part.match(/[.,!?;:]+$/);
      const cleanHref = trailingPunctuation ? href.slice(0, -trailingPunctuation[0].length) : href;
      const cleanText = trailingPunctuation ? part.slice(0, -trailingPunctuation[0].length) : part;
      const punctuation = trailingPunctuation ? trailingPunctuation[0] : '';

      return (
        <span key={i}>
          <a
            href={cleanHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-[#9747FF] hover:underline break-all"
          >
            {cleanText}
          </a>
          {punctuation}
        </span>
      );
    }
    return part;
  });
}

export function SocialFeedCard({
  post,
  className,
  defaultExpandedComments,
  onPostDeleted,
}: SocialFeedCardProps) {
  const { user } = useAuth();
  const serviceId = post.serviceId || post._id;

  const [isLiked, setIsLiked] = useState(post.isLiked);
  const [likesCount, setLikesCount] = useState(post.likesCount || 0);
  const [isLiking, setIsLiking] = useState(false);
  const [showComments, setShowComments] = useState(defaultExpandedComments || false);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount || 0);
  const [viewsCount, setViewsCount] = useState(post.impressionsCount || 0);

  // Reshare: repost (or undo) and quote
  const [isReposted, setIsReposted] = useState(!!post.isReposted);
  const [repostsCount, setRepostsCount] = useState(post.repostsCount || 0);
  const [isReposting, setIsReposting] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteText, setQuoteText] = useState('');
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  // Post deletion states
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [isDeleted, setIsDeleted] = useState(false);

  // Check if current user is the owner/author of the post using centralized ownership rule
  const isOwner = isPostAuthor(user, post);

  const handleDeletePost = async () => {
    setIsDeleting(true);
    setDeleteError('');
    try {
      await socialService.deletePost(serviceId);
      setShowDeleteDialog(false);
      setIsDeleted(true);
      if (onPostDeleted) {
        onPostDeleted();
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('postDeleted', { detail: { postId: serviceId } })
        );
      }
    } catch (error) {
      setDeleteError((error as { response?: { data?: { message?: string } } }).response?.data?.message || "Couldn't delete the post. Try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  // Deep link targeted post highlight state
  const [isHighlighted, setIsHighlighted] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetPostId = params.get('post');
    const targetCommentId = params.get('comment');
    if (targetPostId && (targetPostId === serviceId || targetPostId === post._id)) {
      setIsHighlighted(true);
      if (targetCommentId) {
        if (!defaultExpandedComments) {
          // A comment lives on the post's own page.
          window.history.replaceState({}, '', `/post/${serviceId}?comment=${encodeURIComponent(targetCommentId)}`);
          return;
        }
        setShowComments(true);
      }
      const timer = setTimeout(() => {
        setIsHighlighted(false);
      }, 3500);
      return () => clearTimeout(timer);
    }
  }, [serviceId, post._id, defaultExpandedComments]);

  // Caption expansion state
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(Boolean(defaultExpandedComments));
  // Whether the clamped caption actually hides text (measured, so short captions never show "Read more").
  const [isCaptionClamped, setIsCaptionClamped] = useState(false);
  const captionRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = captionRef.current;
    if (!el || isCaptionExpanded) return;
    const measure = () => setIsCaptionClamped(el.scrollHeight - el.clientHeight > 2);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [isCaptionExpanded]);

  // Authoritative Viewport Impression Tracking (1 second dwell time)
  const cardRef = useRef<HTMLElement>(null);
  const impressionRecorded = useRef(false);

  useEffect(() => {
    if (!cardRef.current || impressionRecorded.current) return;

    let timer: NodeJS.Timeout;
    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting && !impressionRecorded.current) {
          timer = setTimeout(() => {
            impressionRecorded.current = true;
            socialService
              .recordImpression(serviceId)
              .then((res) => {
                const n = res.data?.data?.impressionsCount;
                if (typeof n === 'number') setViewsCount(n);
              })
              .catch(() => {});
          }, 1000);
        } else {
          clearTimeout(timer);
        }
      },
      { threshold: 0.5 }
    );

    observer.observe(cardRef.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [serviceId]);

  const handleToggleLike = async () => {
    if (!user) {
      const targetUrl = window.location.pathname + window.location.search;
      window.location.href = `/login?redirect=${encodeURIComponent(targetUrl)}`;
      return;
    }

    if (isLiking) return;

    // Optimistic toggle
    const newIsLiked = !isLiked;
    const newCount = newIsLiked ? likesCount + 1 : Math.max(0, likesCount - 1);
    setIsLiked(newIsLiked);
    setLikesCount(newCount);

    try {
      setIsLiking(true);
      const res = await socialService.toggleLike(serviceId);
      const data = res.data?.data;
      if (data) {
        setIsLiked(data.isLiked);
        setLikesCount(data.likesCount);
      }
    } catch (err) {
      console.error('Error toggling like:', err);
      // Revert optimistic update
      setIsLiked(isLiked);
      setLikesCount(likesCount);
    } finally {
      setIsLiking(false);
    }
  };

  const goToLogin = () => {
    window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  };

  const handleRepost = async () => {
    if (!user) return goToLogin();
    if (isReposting) return;
    const was = isReposted;
    setIsReposted(!was);
    setRepostsCount((n) => Math.max(0, n + (was ? -1 : 1)));
    setIsReposting(true);
    try {
      const res = await socialService.toggleRepost(serviceId);
      const data = res.data?.data;
      if (data) {
        setIsReposted(data.isReposted);
        setRepostsCount(data.repostsCount);
      }
      if (!was) toast.success('Reposted');
    } catch {
      setIsReposted(was);
      setRepostsCount(post.repostsCount || 0);
      toast.error("Couldn't repost. Try again.");
    } finally {
      setIsReposting(false);
    }
  };

  const openQuote = () => {
    if (!user) return goToLogin();
    setQuoteError('');
    setQuoteOpen(true);
  };

  const handleQuote = async () => {
    const text = quoteText.trim();
    if (!text || quoteBusy || !user) return;
    setQuoteBusy(true);
    setQuoteError('');
    try {
      const res = await socialService.createPost({ description: text, title: text.slice(0, 60), images: [], quoteOf: serviceId });
      const created = res.data?.data?.service;
      setQuoteOpen(false);
      setQuoteText('');
      setRepostsCount((n) => n + 1);
      toast.success('Posted');
      if (created) {
        const u = user as typeof user & { _id?: string; id?: string; isVerified?: boolean };
        const quote: FeedPost = {
          _id: created._id,
          serviceId: created._id,
          title: created.title,
          description: created.description,
          images: [],
          createdAt: created.createdAt || new Date().toISOString(),
          likesCount: 0,
          isLiked: false,
          commentsCount: 0,
          repostsCount: 0,
          isReposted: false,
          quoteOf: serviceId,
          quoted: quotedSummary,
          creator: {
            _id: String(u._id || u.id || ''),
            name: user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'You',
            avatar: user.avatar,
            isVerified: !!u.isVerified,
          },
        };
        window.dispatchEvent(new CustomEvent('feed:post-created', { detail: quote }));
      }
    } catch (err) {
      const data = (err as { response?: { data?: { message?: string; error?: string } } }).response?.data;
      setQuoteError(data?.error || data?.message || "Couldn't post. Try again.");
    } finally {
      setQuoteBusy(false);
    }
  };

  const handleShare = async () => {
    const postUrl = `${window.location.origin}/post/${serviceId}`;

    let copied = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(postUrl);
        copied = true;
      } catch {
        // fall back below
      }
    }

    if (!copied) {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = postUrl;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textArea);
      } catch {
        // shown in a prompt below
      }
    }

    if (copied) {
      toast.success('Link copied');
    } else {
      window.prompt('Copy post link:', postUrl);
    }
  };

  const images = post.images || [];
  const hasImages = images.length > 0;
  const descriptionText = post.description || post.title || '';

  // Extract author display name reliably
  const creatorDisplayName =
    post.creator?.name && post.creator.name !== 'Creator'
      ? post.creator.name
      : `${post.creator?.firstName || ''} ${post.creator?.lastName || ''}`.trim() ||
        post.creator?.username ||
        post.creator?.name ||
        'Creator';
  const creatorInitial = (creatorDisplayName || 'C')[0].toUpperCase();
  const quotedSummary: QuotedSummary = {
    _id: serviceId,
    serviceId,
    description: post.description,
    title: post.title,
    images: post.images,
    createdAt: post.createdAt,
    creator: { _id: post.creator._id, name: creatorDisplayName, avatar: post.creator.avatar, isVerified: post.creator.isVerified },
  };
  const repostedByMe = !!post.repostedBy && !!user && String(post.repostedBy._id) === String((user as { _id?: string; id?: string })._id || (user as { id?: string }).id);

  const creatorUsername =
    post.creator?.username || post.creator?.seoSlug || '';

  const creatorSpecialty = (() => {
    const raw = post.creator?.category ?? post.creator?.categories?.[0];
    return formatCategory(raw);
  })();

  // Captions clamp to 3 lines with media, 5 without; Read more appears only when text is actually hidden.
  if (isDeleted) {
    return null;
  }

  const profileHref = `/creators/${post.creator._id}`;
  // In a list, the post opens its own page (like a tweet). On that page it is already open.
  const isListItem = !defaultExpandedComments;
  const postHref = `/post/${serviceId}`;
  const openPost = () => {
    window.dispatchEvent(new Event('feed:open-post'));
    window.history.pushState({}, '', postHref);
  };
  const handleCardClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (!isListItem) return;
    const target = e.target as HTMLElement;
    // Clicks inside pop-ups (portals) bubble through React too: only the card's own area counts.
    if (!e.currentTarget.contains(target)) return;
    if (target.closest('a, button, input, textarea, select, label, [role="menuitem"], [role="dialog"]')) return;
    if (window.getSelection()?.toString()) return;
    if (e.metaKey || e.ctrlKey) {
      window.open(postHref, '_blank', 'noopener');
      return;
    }
    openPost();
  };
  const firstName = creatorDisplayName.split(' ')[0];
  const subline = creatorSpecialty || (creatorUsername ? `@${creatorUsername}` : '');
  const linkHref = post.directLink ? (post.directLink.startsWith('http') ? post.directLink : `https://${post.directLink}`) : '';


  return (
    <article
      id={`post-${serviceId}`}
      ref={cardRef}
      data-testid="feed-post"
      onClick={handleCardClick}
      className={cn(
        'w-full rounded-[20px] transition-shadow',
        isListItem && 'cursor-pointer',
        isHighlighted && 'ring-2 ring-[#9747FF]/60 ring-offset-8 ring-offset-transparent',
        className
      )}
    >
      {post.repostedBy && (
        <div className="mb-1 flex items-baseline gap-3 text-[13px] font-semibold text-gray-500 dark:text-[#71767b]" data-testid="reposted-by">
          {/* The icon sits in a cap-height box on the text baseline, centred on the letters (like the badge). */}
          <span className="w-11 shrink-0 text-right">
            <span className="vbadge relative inline-block align-baseline w-4">
              <RepostIcon size={16} strokeWidth={2.5} className="absolute left-0 top-1/2 -translate-y-1/2" />
            </span>
          </span>
          <a href={`/creators/${post.repostedBy._id}`} className="min-w-0 truncate hover:underline">
            {repostedByMe ? 'You reposted' : `${post.repostedBy.name} reposted`}
          </a>
        </div>
      )}
      <div className="flex items-start gap-3">
      {/* Avatar column */}
      <a href={profileHref} className="shrink-0" aria-label={creatorDisplayName}>
        <span className="w-11 h-11 rounded-full overflow-hidden bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] flex items-center justify-center font-semibold text-[16px]">
          {post.creator.avatar ? (
            <img src={getAvatarUrl(post.creator.avatar)} alt="" className="w-full h-full object-cover" />
          ) : (
            creatorInitial
          )}
        </span>
      </a>

      <div className="flex-1 min-w-0">
        {/* Name, badge, time, options */}
        <div className="flex items-start gap-2">
          <a href={profileHref} className="flex-1 min-w-0 group">
            <span className="flex items-baseline gap-1 min-w-0 text-[16px] leading-tight">
              <span className="font-semibold text-[#111827] dark:text-[#e7e9ea] truncate group-hover:underline">{creatorDisplayName}</span>
              {post.creator.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
              <span className="shrink-0 text-gray-500 dark:text-[#71767b] font-normal">
                <span aria-hidden="true">· </span>
                <time dateTime={String(post.createdAt)}>{formatTimestamp(post.createdAt)}</time>
              </span>
            </span>
            {subline && <span className="block mt-0.5 text-[14px] text-gray-500 dark:text-[#71767b] truncate">{subline}</span>}
          </a>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="w-9 h-9 -mt-1.5 -mr-2 shrink-0 rounded-full inline-flex items-center justify-center text-gray-500 dark:text-[#71767b] hover:bg-gray-100 dark:hover:bg-white/10 data-[state=open]:bg-gray-100 dark:data-[state=open]:bg-[#26292d] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
                aria-label="Post options"
              >
                <More size={20} color="currentColor" variant="Linear" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              sideOffset={6}
              data-testid="post-options"
              className="w-60 p-1.5 rounded-[16px] border-0 bg-white dark:bg-black shadow-[0_10px_38px_rgba(17,24,39,0.16)] dark:shadow-[0_0_15px_rgba(255,255,255,0.2),0_0_3px_1px_rgba(255,255,255,0.15)]"
            >
              <DropdownMenuItem onSelect={handleShare} className={MENU_ITEM}>
                <Copy size={20} color="currentColor" variant="Linear" />
                Copy link
              </DropdownMenuItem>
              <DropdownMenuItem asChild className={MENU_ITEM}>
                <a href={profileHref}>
                  <Profile size={20} color="currentColor" variant="Linear" />
                  {isOwner ? 'Your profile' : 'View profile'}
                </a>
              </DropdownMenuItem>
              {!isOwner && (
                <DropdownMenuItem asChild className={MENU_ITEM}>
                  <a href={profileHref}>
                    <Calendar size={20} color="currentColor" variant="Linear" />
                    Book {firstName}
                  </a>
                </DropdownMenuItem>
              )}
              {post.directLink && (
                <DropdownMenuItem asChild className={MENU_ITEM}>
                  <a href={linkHref} target="_blank" rel="noopener noreferrer">
                    <Global size={20} color="currentColor" variant="Linear" />
                    Open link
                  </a>
                </DropdownMenuItem>
              )}
              {isOwner && (
                <DropdownMenuItem
                  onSelect={() => {
                    setDeleteError('');
                    setShowDeleteDialog(true);
                  }}
                  className={cn(MENU_ITEM, 'text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400 focus:bg-red-50 dark:focus:bg-red-950/30')}
                >
                  <Trash size={20} color="currentColor" variant="Linear" />
                  Delete post
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Text */}
        {descriptionText && (
          <div className="mt-2">
            <p
              ref={captionRef}
              className={cn(
                'text-[16px] text-[#111827] dark:text-[#e7e9ea] leading-[1.5] whitespace-pre-line break-words',
                !isCaptionExpanded && (hasImages ? 'line-clamp-3' : 'line-clamp-6')
              )}
            >
              {renderCaptionWithLinks(descriptionText)}
            </p>
            {isCaptionClamped && (
              <button
                type="button"
                onClick={() => setIsCaptionExpanded((v) => !v)}
                aria-expanded={isCaptionExpanded}
                className="mt-0.5 text-[15px] font-medium text-[#9747FF] cursor-pointer"
              >
                {isCaptionExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        )}
        {post.directLink && (
          <a
            href={linkHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-block max-w-full truncate text-[15px] text-[#9747FF] hover:underline"
          >
            {post.directLink.replace(/^https?:\/\//, '')}
          </a>
        )}

        {hasImages && <PostGallery images={images} alt={post.title || 'Artwork'} />}

        {post.quoted !== undefined && <QuotedPost post={post.quoted} />}

        {/* Like, comment, share */}
        <div className="mt-2 -ml-1 flex items-center gap-6 sm:gap-8">
          <LikeButton
            liked={isLiked}
            count={likesCount}
            onClick={handleToggleLike}
            disabled={isLiking}
            size={20}
            label={isLiked ? 'Unlike post' : 'Like post'}
            className="px-1"
          />
          <button
            type="button"
            onClick={isListItem ? openPost : () => setShowComments((prev) => !prev)}
            aria-expanded={isListItem ? undefined : showComments}
            aria-label="Comments"
            className={cn(
              'inline-flex items-center gap-1.5 min-h-[36px] px-1 cursor-pointer transition-colors',
              showComments ? 'text-[#9747FF]' : 'text-gray-500 dark:text-[#71767b] hover:text-[#9747FF]'
            )}
          >
            <Message size={20} color="currentColor" variant="Linear" />
            {commentsCount > 0 && <span className="text-[14px] tabular-nums">{formatCount(commentsCount)}</span>}
          </button>
          {user ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={isReposted ? 'Reshare (reposted)' : 'Reshare'}
                  data-testid="reshare"
                  className={cn(
                    'inline-flex items-center gap-1.5 min-h-[36px] px-1 cursor-pointer transition-colors outline-none',
                    isReposted ? 'text-[#9747FF]' : 'text-gray-500 dark:text-[#71767b] hover:text-[#9747FF]'
                  )}
                >
                  <RepostIcon size={20} />
                  {repostsCount > 0 && <span className="text-[14px] tabular-nums">{formatCount(repostsCount)}</span>}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                sideOffset={6}
                data-testid="reshare-menu"
                className="w-48 p-1.5 rounded-[16px] border-0 bg-white dark:bg-black shadow-[0_10px_38px_rgba(17,24,39,0.16)] dark:shadow-[0_0_15px_rgba(255,255,255,0.2),0_0_3px_1px_rgba(255,255,255,0.15)]"
              >
                <DropdownMenuItem onSelect={handleRepost} className={MENU_ITEM}>
                  <RepostIcon size={20} />
                  {isReposted ? 'Undo repost' : 'Repost'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={openQuote} className={MENU_ITEM}>
                  <Edit2 size={20} color="currentColor" variant="Linear" />
                  Quote
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <button
              type="button"
              onClick={goToLogin}
              aria-label="Reshare"
              data-testid="reshare"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-1 text-gray-500 dark:text-[#71767b] hover:text-[#9747FF] cursor-pointer transition-colors"
            >
              <RepostIcon size={20} />
              {repostsCount > 0 && <span className="text-[14px] tabular-nums">{formatCount(repostsCount)}</span>}
            </button>
          )}
          {viewsCount > 0 && (
            <span
              className="ml-auto inline-flex items-center gap-1.5 min-h-[36px] px-1 text-gray-500 dark:text-[#71767b]"
              aria-label={`${viewsCount} ${viewsCount === 1 ? 'view' : 'views'}`}
              title={`${viewsCount.toLocaleString()} ${viewsCount === 1 ? 'view' : 'views'}`}
              data-testid="post-views"
            >
              <ViewsIcon />
              <span className="text-[14px] tabular-nums" aria-hidden="true">{formatCount(viewsCount)}</span>
            </span>
          )}
        </div>

        {!isListItem && showComments && (
          <div className="mt-3 animate-in fade-in duration-200">
            <CommentsSection serviceId={serviceId} initialCommentsCount={commentsCount} onCommentsCountChange={setCommentsCount} />
          </div>
        )}
      </div>

      </div>

      <ActionScreen
        open={quoteOpen}
        onClose={() => setQuoteOpen(false)}
        title="Quote"
        busy={quoteBusy}
        testId="quote-screen"
        footer={
          <button type="button" onClick={handleQuote} disabled={quoteBusy || !quoteText.trim()} className={PRIMARY_BUTTON} data-testid="quote-post">
            {quoteBusy ? 'Posting…' : 'Post'}
          </button>
        }
      >
        <textarea
          value={quoteText}
          onChange={(e) => setQuoteText(e.target.value.slice(0, 1000))}
          placeholder="Add a comment"
          rows={3}
          autoFocus
          aria-label="Your comment"
          className={cn(LINE_TEXTAREA, 'resize-none')}
        />
        <QuotedPost post={quotedSummary} interactive={false} />
        {quoteError && <ErrorLine>{quoteError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        title="Delete post"
        busy={isDeleting}
        testId="delete-post"
        footer={
          <div className="flex flex-col gap-3">
            <button type="button" onClick={handleDeletePost} disabled={isDeleting} className={DANGER_BUTTON}>
              {isDeleting ? 'Deleting…' : 'Delete'}
            </button>
            <button type="button" onClick={() => setShowDeleteDialog(false)} disabled={isDeleting} className={SECONDARY_BUTTON}>
              Cancel
            </button>
          </div>
        }
      >
        <p className="text-[16px] text-gray-600 dark:text-[#e7e9ea]">It goes from your profile and the feed for good.</p>
        {deleteError && <ErrorLine>{deleteError}</ErrorLine>}
      </ActionScreen>
    </article>
  );
}
