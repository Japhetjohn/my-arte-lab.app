import { useState, useRef, useEffect } from 'react';
import { Calendar, Copy, Global, Message, More, Profile, Share, Trash } from 'iconsax-reactjs';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/components/ui/sonner';
import { socialService } from '@/lib/api';
import { getAvatarUrl, getImageUrl } from '@/lib/imageUrl';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { ActionScreen, ErrorLine, MenuRow } from '@/components/booking/BookingScreen';
import { DANGER_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';
import { isPostAuthor } from '@/lib/ownership';
import { CommentsSection, LikeButton } from './CommentsSection';
import { cn } from '@/lib/utils';
import { formatCategory } from '@/lib/formatCategory';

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

  // Post deletion states
  const [showOptions, setShowOptions] = useState(false);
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
        setShowComments(true);
      }
      const timer = setTimeout(() => {
        setIsHighlighted(false);
      }, 3500);
      return () => clearTimeout(timer);
    }
  }, [serviceId, post._id]);

  // Caption expansion state
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(false);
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

  // Horizontal Swipeable Gallery Index (no arrows)
  const [activeGalleryIndex, setActiveGalleryIndex] = useState(0);
  const galleryScrollRef = useRef<HTMLDivElement>(null);

  // Touch gesture tracking for reliable mobile swiping
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const isSwipingHorizontalRef = useRef(false);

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
            socialService.recordImpression(serviceId).catch(() => {});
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

  // Mouse drag state for desktop gallery navigation
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startScrollLeftRef = useRef(0);

  // Gallery scroll listener to update active pagination dot
  const handleGalleryScroll = () => {
    const container = galleryScrollRef.current;
    if (!container) return;
    const scrollLeft = container.scrollLeft;
    const width = container.clientWidth;
    if (width > 0) {
      const imagesCount = (post.images || []).length;
      const nextIndex = Math.min(
        imagesCount - 1,
        Math.max(0, Math.round(scrollLeft / width))
      );
      if (nextIndex !== activeGalleryIndex) {
        setActiveGalleryIndex(nextIndex);
      }
    }
  };

  // Direct dot navigation for multi-image gallery
  const scrollToIndex = (index: number) => {
    const container = galleryScrollRef.current;
    if (!container) return;
    const imagesCount = (post.images || []).length;
    const clamped = Math.max(0, Math.min(imagesCount - 1, index));
    const width = container.clientWidth;
    container.scrollTo({
      left: width * clamped,
      behavior: 'smooth',
    });
    setActiveGalleryIndex(clamped);
  };

  // Mouse drag handlers for desktop trackpad/drag
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const container = galleryScrollRef.current;
    if (!container) return;
    isDraggingRef.current = true;
    startXRef.current = e.pageX - container.offsetLeft;
    startScrollLeftRef.current = container.scrollLeft;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingRef.current) return;
    const container = galleryScrollRef.current;
    if (!container) return;
    e.preventDefault();
    const x = e.pageX - container.offsetLeft;
    const walk = (x - startXRef.current) * 1.2;
    container.scrollLeft = startScrollLeftRef.current - walk;
  };

  const handleMouseUpOrLeave = () => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    const container = galleryScrollRef.current;
    if (!container) return;
    const width = container.clientWidth;
    if (width > 0) {
      const targetIndex = Math.round(container.scrollLeft / width);
      scrollToIndex(targetIndex);
    }
  };

  // Touch handlers for mobile swipe gesture detection
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      touchStartXRef.current = e.touches[0].clientX;
      touchStartYRef.current = e.touches[0].clientY;
      isSwipingHorizontalRef.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const deltaX = e.touches[0].clientX - touchStartXRef.current;
    const deltaY = e.touches[0].clientY - touchStartYRef.current;

    if (!isSwipingHorizontalRef.current && Math.abs(deltaX) > 8 && Math.abs(deltaX) > Math.abs(deltaY)) {
      isSwipingHorizontalRef.current = true;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || !isSwipingHorizontalRef.current) {
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      isSwipingHorizontalRef.current = false;
      return;
    }

    const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
    const swipeThreshold = 35;
    const imagesCount = (post.images || []).length;

    if (deltaX < -swipeThreshold && activeGalleryIndex < imagesCount - 1) {
      scrollToIndex(activeGalleryIndex + 1);
    } else if (deltaX > swipeThreshold && activeGalleryIndex > 0) {
      scrollToIndex(activeGalleryIndex - 1);
    } else {
      scrollToIndex(activeGalleryIndex);
    }

    touchStartXRef.current = null;
    touchStartYRef.current = null;
    isSwipingHorizontalRef.current = false;
  };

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
  const firstName = creatorDisplayName.split(' ')[0];
  const subline = creatorSpecialty || (creatorUsername ? `@${creatorUsername}` : '');
  const linkHref = post.directLink ? (post.directLink.startsWith('http') ? post.directLink : `https://${post.directLink}`) : '';
  const option = (fn: () => void) => () => {
    setShowOptions(false);
    fn();
  };

  return (
    <article
      id={`post-${serviceId}`}
      ref={cardRef}
      data-testid="feed-post"
      className={cn(
        'w-full flex items-start gap-3 rounded-[20px] transition-shadow',
        isHighlighted && 'ring-2 ring-[#9747FF]/60 ring-offset-8 ring-offset-transparent',
        className
      )}
    >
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
            <span className="flex items-center gap-1 min-w-0 text-[16px] leading-tight">
              <span className="font-semibold text-[#111827] dark:text-gray-50 truncate group-hover:underline">{creatorDisplayName}</span>
              {post.creator.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
              <span className="shrink-0 text-gray-500 dark:text-gray-400 font-normal">
                <span aria-hidden="true">· </span>
                <time dateTime={String(post.createdAt)}>{formatTimestamp(post.createdAt)}</time>
              </span>
            </span>
            {subline && <span className="block mt-0.5 text-[14px] text-gray-500 dark:text-gray-400 truncate">{subline}</span>}
          </a>
          <button
            type="button"
            onClick={() => setShowOptions(true)}
            className="w-9 h-9 -mt-1.5 -mr-2 shrink-0 rounded-full inline-flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Post options"
          >
            <More size={20} color="currentColor" variant="Linear" />
          </button>
        </div>

        {/* Text */}
        {descriptionText && (
          <div className="mt-2">
            <p
              ref={captionRef}
              className={cn(
                'text-[16px] text-[#111827] dark:text-gray-100 leading-[1.5] whitespace-pre-line break-words',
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

        {/* Images: rounded, swipe between several */}
        {hasImages && (
          <div className="mt-3 relative rounded-[18px] overflow-hidden bg-gray-100 dark:bg-white/[0.04]">
            {images.length === 1 ? (
              <img
                src={getImageUrl(images[0])}
                alt={post.title || 'Artwork'}
                className="w-full h-auto max-h-[560px] object-cover"
                loading="lazy"
              />
            ) : (
              <>
                <div
                  ref={galleryScrollRef}
                  onScroll={handleGalleryScroll}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUpOrLeave}
                  onMouseLeave={handleMouseUpOrLeave}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  className="w-full flex overflow-x-auto snap-x snap-mandatory no-scrollbar cursor-grab active:cursor-grabbing select-none"
                  style={{
                    scrollbarWidth: 'none',
                    msOverflowStyle: 'none',
                    WebkitOverflowScrolling: 'touch',
                    overscrollBehaviorX: 'contain',
                    touchAction: 'manipulation',
                  }}
                >
                  {images.map((imgUrl, idx) => (
                    <div key={idx} className="min-w-full w-full shrink-0 snap-center snap-always flex items-center justify-center">
                      <img
                        src={getImageUrl(imgUrl)}
                        alt={post.title || `Artwork ${idx + 1}`}
                        className="w-full aspect-[4/5] max-h-[560px] object-cover pointer-events-none select-none"
                        draggable={false}
                        loading={idx === 0 ? 'eager' : 'lazy'}
                      />
                    </div>
                  ))}
                </div>
                <span className="absolute top-3 right-3 px-2 h-6 rounded-full bg-black/55 text-white text-[12px] font-medium inline-flex items-center tabular-nums">
                  {activeGalleryIndex + 1}/{images.length}
                </span>
                <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-1.5">
                  {images.map((_, dotIdx) => (
                    <button
                      key={dotIdx}
                      type="button"
                      onClick={() => scrollToIndex(dotIdx)}
                      className={cn(
                        'w-1.5 h-1.5 rounded-full p-0 cursor-pointer transition-colors',
                        activeGalleryIndex === dotIdx ? 'bg-white' : 'bg-white/50'
                      )}
                      aria-label={`Image ${dotIdx + 1} of ${images.length}`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Like, comment, share */}
        <div className="mt-2 -ml-1 flex items-center gap-7">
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
            onClick={() => setShowComments((prev) => !prev)}
            aria-expanded={showComments}
            aria-label="Comments"
            className={cn(
              'inline-flex items-center gap-1.5 min-h-[36px] px-1 cursor-pointer transition-colors',
              showComments ? 'text-[#9747FF]' : 'text-gray-500 dark:text-gray-400 hover:text-[#9747FF]'
            )}
          >
            <Message size={20} color="currentColor" variant="Linear" />
            {commentsCount > 0 && <span className="text-[14px] tabular-nums">{formatCount(commentsCount)}</span>}
          </button>
          <button
            type="button"
            onClick={handleShare}
            aria-label="Share post"
            className="inline-flex items-center min-h-[36px] px-1 text-gray-500 dark:text-gray-400 hover:text-[#9747FF] cursor-pointer transition-colors"
          >
            <Share size={20} color="currentColor" variant="Linear" />
          </button>
        </div>

        {showComments && (
          <div className="mt-3 animate-in fade-in duration-200">
            <CommentsSection serviceId={serviceId} initialCommentsCount={commentsCount} onCommentsCountChange={setCommentsCount} />
          </div>
        )}
      </div>

      {/* Options: a full page on phones, a popup on desktop */}
      <ActionScreen open={showOptions} onClose={() => setShowOptions(false)} title="Post" testId="post-options">
        <div className="flex flex-col gap-1">
          <MenuRow icon={Copy} label="Copy link" chevron={false} onClick={option(handleShare)} />
          <MenuRow icon={Profile} label={isOwner ? 'Your profile' : 'View profile'} href={profileHref} />
          {!isOwner && <MenuRow icon={Calendar} label={`Book ${firstName}`} href={profileHref} />}
          {post.directLink && <MenuRow icon={Global} label="Open link" href={linkHref} />}
          {isOwner && (
            <MenuRow
              icon={Trash}
              label="Delete post"
              danger
              onClick={option(() => {
                setDeleteError('');
                setShowDeleteDialog(true);
              })}
            />
          )}
        </div>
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
        <p className="text-[16px] text-gray-600 dark:text-gray-300">It goes from your profile and the feed for good.</p>
        {deleteError && <ErrorLine>{deleteError}</ErrorLine>}
      </ActionScreen>
    </article>
  );
}
