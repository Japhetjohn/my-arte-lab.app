import { getAvatarUrl, getImageUrl } from '@/lib/imageUrl';
import { isVideoUrl, posterOf } from '@/lib/media';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { cn } from '@/lib/utils';

export interface QuotedSummary {
  _id: string;
  serviceId?: string;
  description?: string;
  title?: string;
  images?: string[];
  createdAt?: string | Date;
  creator: { _id: string; name: string; avatar?: string; isVerified?: boolean };
}

function shortTime(d?: string | Date) {
  if (!d) return '';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** The post a quote is about, embedded under the quote's text (X style). Tap opens it. */
export function QuotedPost({ post, interactive = true, className }: { post: QuotedSummary | null; interactive?: boolean; className?: string }) {
  const box = 'mt-3 block w-full text-left rounded-[16px] border border-gray-200 dark:border-[#2f3336] overflow-hidden';
  if (!post) {
    return <div className={cn(box, 'px-4 py-3 text-[15px] text-gray-500 dark:text-[#71767b]', className)}>This post is unavailable.</div>;
  }
  const id = post.serviceId || post._id;
  const text = post.description || post.title || '';
  const media = (post.images || [])[0];
  const open = () => {
    window.dispatchEvent(new Event('feed:open-post'));
    window.history.pushState({}, '', `/post/${id}`);
  };
  const Tag = interactive ? 'button' : 'div';
  return (
    <Tag
      {...(interactive ? { type: 'button' as const, onClick: open } : {})}
      className={cn(box, interactive && 'cursor-pointer hover:bg-gray-50 dark:hover:bg-white/[0.03] transition-colors', className)}
      data-testid="quoted-post"
    >
      <div className="px-3 pt-3">
        <span className="flex items-baseline gap-1 min-w-0 text-[15px] leading-tight">
          <span className="self-center w-5 h-5 shrink-0 rounded-full overflow-hidden bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] inline-flex items-center justify-center text-[11px] font-semibold">
            {post.creator.avatar ? <img src={getAvatarUrl(post.creator.avatar)} alt="" className="w-full h-full object-cover" /> : (post.creator.name || 'C')[0].toUpperCase()}
          </span>
          <span className="font-semibold text-[#111827] dark:text-[#e7e9ea] truncate">{post.creator.name}</span>
          {post.creator.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
          <span className="shrink-0 text-gray-500 dark:text-[#71767b]">· {shortTime(post.createdAt)}</span>
        </span>
        {text && <p className={cn('mt-1 text-[15px] leading-[1.45] text-[#111827] dark:text-[#e7e9ea] whitespace-pre-line break-words line-clamp-3', !media && 'pb-3')}>{text}</p>}
        {!text && !media && <div className="pb-3" />}
      </div>
      {media && (
        <div className="mt-2.5 aspect-[16/10] bg-gray-100 dark:bg-[#16181c]">
          <img src={getImageUrl(isVideoUrl(media) ? posterOf(media) : media)} alt="" loading="lazy" className="w-full h-full object-cover" />
        </div>
      )}
    </Tag>
  );
}
