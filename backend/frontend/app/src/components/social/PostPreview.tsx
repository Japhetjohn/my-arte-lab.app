import { getAvatarUrl } from '@/lib/imageUrl';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { PostGallery } from './PostGallery';

/**
 * How the post will look in the feed before it is shared: the same layout as a feed post, using the
 * photos and videos still on the device. Nothing here is sent anywhere.
 */
export function PostPreview({
  name,
  avatar,
  isVerified,
  text,
  link,
  media,
}: {
  name: string;
  avatar?: string;
  isVerified?: boolean;
  text: string;
  link?: string;
  media: { url: string; isVideo?: boolean }[];
}) {
  const shownLink = link?.trim().replace(/^https?:\/\//i, '');
  return (
    <article className="w-full flex items-start gap-3" data-testid="post-preview">
      <span className="w-11 h-11 shrink-0 rounded-full overflow-hidden bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] flex items-center justify-center font-semibold text-[16px]">
        {avatar ? <img src={getAvatarUrl(avatar)} alt="" className="w-full h-full object-cover" /> : name.charAt(0).toUpperCase()}
      </span>
      <div className="flex-1 min-w-0">
        <span className="flex items-baseline gap-1 min-w-0 text-[16px] leading-tight">
          <span className="font-semibold text-[#111827] dark:text-[#e7e9ea] truncate">{name}</span>
          {isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
          <span className="shrink-0 text-gray-500 dark:text-[#71767b]">
            <span aria-hidden="true">· </span>now
          </span>
        </span>
        {text.trim() && (
          <p className="mt-2 text-[16px] text-[#111827] dark:text-[#e7e9ea] leading-[1.5] whitespace-pre-line break-words">{text.trim()}</p>
        )}
        {shownLink && <span className="mt-1.5 inline-block max-w-full truncate text-[15px] text-[#9747FF]">{shownLink}</span>}
        {media.length > 0 && (
          <PostGallery images={media.map((m) => m.url)} videoAt={media.map((m) => !!m.isVideo)} alt="Preview" />
        )}
      </div>
    </article>
  );
}
