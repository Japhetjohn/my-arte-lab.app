import { useState, useEffect, useRef, useCallback, type FormEvent } from 'react';
import { formatCount } from '@/lib/formatCount';
import { Heart, Send2 } from 'iconsax-reactjs';
import { X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Spinner } from '@/components/ui/spinner';
import { socialService } from '@/lib/api';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';

export interface CommentItem {
  _id?: string;
  user?: string;
  userName?: string;
  /** The author's public profile, when they are a creator. */
  userProfile?: string | null;
  userAvatar?: string;
  isVerified?: boolean;
  text: string;
  parentId?: string | null;
  createdAt?: string | Date;
  likesCount?: number;
  isLiked?: boolean;
  replies?: CommentItem[];
}

interface CommentsSectionProps {
  serviceId: string;
  initialCommentsCount?: number;
  onCommentsCountChange?: (count: number) => void;
  className?: string;
}

function goToLogin() {
  const targetUrl = window.location.pathname + window.location.search;
  window.location.href = `/login?redirect=${encodeURIComponent(targetUrl)}`;
}

/** 5m, 2h, 3d, then a date. */
function shortTime(dateInput?: string | Date) {
  if (!dateInput) return 'now';
  const date = new Date(dateInput);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** @mentions in purple. */
function withMentions(text: string) {
  return text.split(/(@\w+)/g).map((part, i) =>
    part.startsWith('@') ? (
      <span key={i} className="text-[#9747FF]">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** Apply a change to one comment, wherever it sits (a comment or a reply). */
function updateIn(list: CommentItem[], id: string, change: (c: CommentItem) => CommentItem): CommentItem[] {
  return list.map((c) => {
    if (c._id === id) return change(c);
    if (c.replies?.length) return { ...c, replies: updateIn(c.replies, id, change) };
    return c;
  });
}

function Initial({ src, name, size }: { src?: string; name?: string; size: number }) {
  return (
    <span
      className="rounded-full overflow-hidden bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] flex items-center justify-center shrink-0 font-semibold"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {src ? <img src={getAvatarUrl(src)} alt="" className="w-full h-full object-cover" /> : (name || 'U')[0].toUpperCase()}
    </span>
  );
}

/** The heart the post and its comments share: grey outline, purple when liked. */
export function LikeButton({
  liked,
  count,
  onClick,
  disabled,
  size = 18,
  label,
  className,
}: {
  liked: boolean;
  count: number;
  onClick: () => void;
  disabled?: boolean;
  size?: number;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={liked}
      className={cn(
        'inline-flex items-center gap-1.5 min-h-[36px] cursor-pointer select-none transition-colors',
        liked ? 'text-[#9747FF]' : 'text-gray-500 dark:text-[#71767b] hover:text-[#9747FF]',
        className,
      )}
    >
      <Heart size={size} color="currentColor" variant={liked ? 'Bold' : 'Linear'} className="transition-transform active:scale-125" />
      {count > 0 && <span className="text-[14px] tabular-nums">{formatCount(count)}</span>}
    </button>
  );
}

export function CommentsSection({ serviceId, onCommentsCountChange, className }: CommentsSectionProps) {
  const { user } = useAuth();
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  // Replying: the comment the reply goes under, and the name shown above the box.
  const [replyTo, setReplyTo] = useState<{ id: string; name: string } | null>(null);
  const liking = useRef(new Set<string>());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const countChange = useRef(onCommentsCountChange);
  countChange.current = onCommentsCountChange;

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const res = await socialService.getComments(serviceId, 'latest');
      const fetched: CommentItem[] = res.data?.data?.comments || [];
      setComments(fetched);
      countChange.current?.(res.data?.data?.commentsCount ?? fetched.length);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [serviceId]);

  useEffect(() => {
    load();
  }, [load]);

  // Grow the box with the text, up to about five lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  const toggleLike = async (comment: CommentItem) => {
    if (!comment._id) return;
    if (!user) return goToLogin();
    const id = comment._id;
    if (liking.current.has(id)) return;
    liking.current.add(id);
    const was = { isLiked: !!comment.isLiked, likesCount: comment.likesCount || 0 };
    setComments((prev) =>
      updateIn(prev, id, (c) => ({
        ...c,
        isLiked: !was.isLiked,
        likesCount: was.isLiked ? Math.max(0, was.likesCount - 1) : was.likesCount + 1,
      })),
    );
    try {
      const res = await socialService.toggleCommentLike(serviceId, id);
      const data = res.data?.data;
      if (data) setComments((prev) => updateIn(prev, id, (c) => ({ ...c, isLiked: data.isLiked, likesCount: data.likesCount })));
    } catch {
      setComments((prev) => updateIn(prev, id, (c) => ({ ...c, ...was })));
    } finally {
      liking.current.delete(id);
    }
  };

  const startReply = (target: CommentItem, topId: string) => {
    if (!user) return goToLogin();
    // Replying to a reply still sits under the same comment.
    setReplyTo({ id: target._id || topId, name: target.userName || 'this comment' });
    setSendError('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return goToLogin();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError('');
    try {
      const res = await socialService.addComment(serviceId, body, replyTo?.id);
      const created: CommentItem | undefined = res.data?.data?.comment;
      if (created) {
        const parentId = created.parentId ? String(created.parentId) : null;
        setComments((prev) =>
          parentId && prev.some((c) => c._id === parentId)
            ? updateIn(prev, parentId, (c) => ({ ...c, replies: [...(c.replies || []), created] }))
            : [{ ...created, replies: [] }, ...prev],
        );
      }
      if (res.data?.data?.commentsCount != null) countChange.current?.(res.data.data.commentsCount);
      setText('');
      setReplyTo(null);
    } catch (err) {
      setSendError((err as { response?: { data?: { message?: string } } }).response?.data?.message || "Couldn't post. Try again.");
    } finally {
      setSending(false);
    }
  };

  const renderComment = (c: CommentItem, topId: string, isReply: boolean) => (
    <li key={c._id} data-testid={isReply ? 'comment-reply' : 'comment'} className="flex items-start gap-3">
      {c.userProfile ? (
        <a href={c.userProfile} aria-label={`${c.userName || 'Member'}'s profile`} className="shrink-0">
          <Initial src={c.userAvatar} name={c.userName} size={isReply ? 28 : 36} />
        </a>
      ) : (
        <Initial src={c.userAvatar} name={c.userName} size={isReply ? 28 : 36} />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="flex items-baseline gap-1 min-w-0 text-[15px] leading-tight">
              {c.userProfile ? (
                <a href={c.userProfile} className="font-semibold text-[#111827] dark:text-[#e7e9ea] truncate hover:underline">{c.userName || 'Member'}</a>
              ) : (
                <span className="font-semibold text-[#111827] dark:text-[#e7e9ea] truncate">{c.userName || 'Member'}</span>
              )}
              {c.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
              <span className="shrink-0 text-gray-500 dark:text-[#71767b] font-normal">· {shortTime(c.createdAt)}</span>
            </p>
            <p className="mt-1 text-[15px] leading-[1.5] text-[#111827] dark:text-[#e7e9ea] whitespace-pre-line break-words">
              {withMentions(c.text)}
            </p>
            <button
              type="button"
              onClick={() => startReply(c, topId)}
              className="mt-1 min-h-[32px] text-[14px] font-medium text-gray-500 dark:text-[#71767b] hover:text-[#9747FF] cursor-pointer"
            >
              Reply
            </button>
          </div>
          <LikeButton
            liked={!!c.isLiked}
            count={c.likesCount || 0}
            onClick={() => toggleLike(c)}
            size={16}
            label={c.isLiked ? 'Unlike comment' : 'Like comment'}
            className="-mt-1.5 shrink-0"
          />
        </div>
        {!isReply && !!c.replies?.length && (
          <ul className="mt-3 flex flex-col gap-4">{c.replies.map((r) => renderComment(r, topId, true))}</ul>
        )}
      </div>
    </li>
  );

  return (
    <div className={cn('w-full', className)} data-testid="comments">
      <form onSubmit={submit}>
        {replyTo && (
          <p className="mb-2 flex items-center gap-2 text-[14px] text-gray-500 dark:text-[#71767b]" data-testid="replying-to">
            <span className="truncate">
              Replying to <span className="font-medium text-[#111827] dark:text-[#e7e9ea]">{replyTo.name}</span>
            </span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="w-7 h-7 -my-1 rounded-full inline-flex items-center justify-center hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </p>
        )}
        <div className="flex items-end gap-2.5">
          <Initial src={user?.avatar} name={user?.firstName || user?.name} size={36} />
          <div className="flex-1 min-w-0 flex items-end gap-1 rounded-[22px] bg-gray-100 dark:bg-[#202327] pl-4 pr-1 py-1">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => !user && goToLogin()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={replyTo ? 'Write a reply' : 'Add a comment'}
              aria-label={replyTo ? 'Write a reply' : 'Add a comment'}
              rows={1}
              maxLength={1000}
              className="flex-1 min-w-0 resize-none bg-transparent border-0 py-[7px] text-[16px] leading-[22px] text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-500 outline-none focus:outline-none focus-visible:outline-none dark:placeholder:text-[#71767b]"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label={replyTo ? 'Send reply' : 'Send comment'}
              className="w-9 h-9 shrink-0 rounded-full bg-[#9747FF] text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default transition-opacity"
            >
              {sending ? <Spinner size="xs" variant="white" /> : <Send2 size={18} color="currentColor" variant="Bold" />}
            </button>
          </div>
        </div>
        {sendError && (
          <p role="alert" className="mt-2 text-[14px] text-red-600" data-testid="comment-error">
            {sendError}
          </p>
        )}
      </form>

      {isLoading ? (
        <div className="py-6 flex justify-center">
          <Spinner size="sm" variant="primary" />
        </div>
      ) : loadError ? (
        <p className="py-5 text-[15px] text-gray-500 dark:text-[#71767b]">
          Couldn't load comments.{' '}
          <button type="button" onClick={load} className="text-[#9747FF] font-medium cursor-pointer">
            Try again
          </button>
        </p>
      ) : comments.length === 0 ? (
        <p className="py-5 text-[15px] text-gray-500 dark:text-[#71767b]">No comments yet</p>
      ) : (
        <ul className="mt-5 flex flex-col gap-5">{comments.map((c) => renderComment(c, c._id || '', false))}</ul>
      )}
    </div>
  );
}
