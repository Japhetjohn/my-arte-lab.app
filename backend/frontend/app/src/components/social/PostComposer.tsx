import { useState, useRef, useEffect, type FormEvent } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Edit2, Eye, Gallery, Link21 } from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { ImageUploader, type ImageUploadItem } from './ImageUploader';
import { ImageUploadDrawer } from './ImageUploadDrawer';
import { PostPreview } from './PostPreview';
import { uploadService, socialService } from '@/lib/api';
import { MAX_POST_MEDIA, MAX_PHOTO_MB, isVideoFile, shrinkPhoto, inBatches } from '@/lib/media';
import { useIsMobile } from '@/hooks/use-mobile';
import { getAvatarUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/utils';
import type { FeedPost } from './SocialFeedCard';

interface PostComposerProps {
  onPostCreated?: (post: FeedPost) => void;
  className?: string;
  autoOpenImageUploader?: boolean;
}

export function PostComposer({ onPostCreated, className, autoOpenImageUploader }: PostComposerProps) {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [description, setDescription] = useState('');
  const [directLink, setDirectLink] = useState('');
  const [showDirectLink, setShowDirectLink] = useState(false);
  const [images, setImages] = useState<ImageUploadItem[]>([]);
  const [stage, setStage] = useState<'upload' | 'video' | null>(null);
  const [progress, setProgress] = useState(0);
  const [showInlineUploader, setShowInlineUploader] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [previewing, setPreviewing] = useState(false);

  // If requested to auto-open image uploader (e.g. from Artwork shortcut button)
  useEffect(() => {
    if (autoOpenImageUploader) {
      if (isMobile) {
        setShowMobileDrawer(true);
      } else {
        setShowInlineUploader(true);
      }
    }
  }, [autoOpenImageUploader, isMobile]);

  // Auto-focus textarea when opening without image shortcut
  useEffect(() => {
    if (!autoOpenImageUploader && textareaRef.current) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [autoOpenImageUploader]);

  // Character limit settings inspired by Twitter / X
  const MAX_CHARS = 280;
  const charsCount = description.length;
  const charsRemaining = MAX_CHARS - charsCount;
  const isOverLimit = charsRemaining < 0;
  const isNearLimit = charsRemaining <= 20;

  // SVG Radial Circle calculations (radius = 9, circumference = 2 * PI * 9 ≈ 56.548)
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = Math.min(1, Math.max(0, charsCount / MAX_CHARS));
  const strokeDashoffset = circumference - progressRatio * circumference;

  // Auto-resize textarea to fit content seamlessly
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(240, Math.max(72, textareaRef.current.scrollHeight))}px`;
    }
  }, [description]);

  // Open appropriate image upload UI (drawer on mobile, inline on desktop)
  const handleOpenImageUploader = () => {
    if (isMobile) {
      setShowMobileDrawer(true);
    } else {
      setShowInlineUploader((prev) => !prev);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!user) {
      window.location.href = `/login?redirect=${encodeURIComponent('/home')}`;
      return;
    }

    if (!description.trim()) {
      setError('Add a few words to your post.');
      return;
    }

    if (isOverLimit) {
      setError(`${Math.abs(charsRemaining)} characters over the limit.`);
      return;
    }

    try {
      setError('');
      setIsSubmitting(true);

      // Upload what's new: photos are shrunk on the phone first, three go up at a time; videos go one by one
      // (the server converts each to a small MP4). Progress shows on the Post button.
      const totalBytes = images.reduce((sum, item) => sum + (item.file?.size || 0), 0) || 1;
      const sent = new Map<string, number>();
      const report = () => setProgress(Math.min(99, Math.round(([...sent.values()].reduce((a, b) => a + b, 0) * 100) / totalBytes)));
      const uploadOne = async (item: ImageUploadItem): Promise<string | null> => {
        if (!item.file) return item.url || null;
        const isVideo = item.isVideo || isVideoFile(item.file);
        if (isVideo) setStage('video');
        const file = isVideo ? item.file : await shrinkPhoto(item.file);
        const onProgress = (pct: number) => {
          sent.set(item.id, (item.file!.size * pct) / 100);
          report();
        };
        const res = isVideo ? await uploadService.uploadVideo(file, onProgress) : await uploadService.uploadImage(file, onProgress);
        return res.data?.data?.url || null;
      };
      const photos = images.filter((item) => !(item.isVideo || (item.file && isVideoFile(item.file))));
      const videos = images.filter((item) => !photos.includes(item));
      const urls = new Map<string, string | null>();
      setStage('upload');
      await inBatches(photos, 3, async (item) => urls.set(item.id, await uploadOne(item)));
      for (const item of videos) urls.set(item.id, await uploadOne(item));
      const uploadedImageUrls = images.map((item) => urls.get(item.id)).filter((u): u is string => !!u);

      // Normalize direct link on frontend as well
      let cleanLink = directLink.trim();
      if (cleanLink && !/^https?:\/\//i.test(cleanLink)) {
        cleanLink = `https://${cleanLink}`;
      }

      // Submit new post / service
      const payload = {
        description: description.trim(),
        title: description.trim().slice(0, 60),
        images: uploadedImageUrls,
        directLink: cleanLink || undefined,
      };

      const res = await socialService.createPost(payload);
      const createdService = res.data?.data?.service;

      setDescription('');
      setDirectLink('');
      setShowDirectLink(false);
      setImages([]);
      setShowInlineUploader(false);
      setPreviewing(false);

      if (onPostCreated && createdService) {
        // Shape into feed post object
        const newFeedPost = {
          _id: createdService._id,
          serviceId: createdService._id,
          title: createdService.title,
          description: createdService.description,
          images: createdService.images || uploadedImageUrls,
          directLink: createdService.directLink,
          createdAt: createdService.createdAt || new Date().toISOString(),
          likesCount: 0,
          isLiked: false,
          commentsCount: 0,
          recentComments: [],
          creator: {
            _id: user.id,
            name: user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'You',
            avatar: user.avatar,
            bio: '',
            categories: user.category ? (Array.isArray(user.category) ? user.category : [user.category]) : [],
            isVerified: !!user.isVerified,
            rating: { average: 5.0, count: 0 },
          },
        };
        onPostCreated(newFeedPost);
      }
    } catch (err) {
      const data = (err as { response?: { data?: { message?: string; error?: string } } }).response?.data;
      setError(data?.error || data?.message || "Couldn't post. Try again.");
    } finally {
      setIsSubmitting(false);
      setStage(null);
      setProgress(0);
    }
  };

  const userInitial = user?.firstName?.[0] || user?.name?.[0] || 'C';

  return (
    <div
      className={cn(
        'transition-colors',
        className
      )}
    >
      <form onSubmit={handleSubmit}>
        {previewing && (
          <div className="animate-in fade-in duration-150">
            <p className="mb-3 text-[13px] font-medium text-gray-500 dark:text-[#71767b]">Preview</p>
            <PostPreview
              name={user?.name || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'You'}
              avatar={user?.avatar}
              isVerified={!!user?.isVerified}
              text={description}
              link={directLink}
              media={images.map((item) => ({ url: item.url, isVideo: item.isVideo || (item.file ? isVideoFile(item.file) : false) }))}
            />
          </div>
        )}
        <div className={cn('flex gap-3 sm:gap-4 items-start', previewing && 'hidden')}>
          {/* User Avatar */}
          <div className="w-11 h-11 rounded-full overflow-hidden bg-purple-50 dark:bg-purple-950/40 flex items-center justify-center shrink-0">
            {user?.avatar ? (
              <img
                src={getAvatarUrl(user.avatar)}
                alt={user.name || 'User'}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-[#9747FF] font-bold text-sm sm:text-base">
                {userInitial}
              </span>
            )}
          </div>

          {/* Text Area Content */}
          <div className="flex-1 min-w-0">
            <textarea
              ref={textareaRef}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onFocus={() => {
                if (!user) {
                  window.location.href = `/login?redirect=${encodeURIComponent('/home')}`;
                }
              }}
              placeholder="What are you working on?"
              rows={2}
              aria-label="Post text"
              className="w-full resize-none border-none bg-transparent pt-2.5 text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-500 text-[17px] leading-relaxed outline-none focus:outline-none focus-visible:outline-none focus:ring-0 p-0 dark:placeholder:text-[#71767b]"
            />

            {/* Optional booking or portfolio direct link field */}
            {showDirectLink && (
              <div className="mt-3 flex items-center gap-2 h-[48px] px-4 rounded-full bg-gray-100 dark:bg-[#202327] animate-in fade-in">
                <Link21 size={18} color="currentColor" variant="Linear" className="text-gray-500 shrink-0 dark:text-[#71767b]" />
                <input
                  type="url"
                  value={directLink}
                  onChange={(e) => setDirectLink(e.target.value)}
                  placeholder="Link (optional)"
                  aria-label="Link"
                  className="flex-1 min-w-0 bg-transparent border-none text-[16px] text-[#111827] dark:text-[#e7e9ea] outline-none focus:outline-none focus-visible:outline-none placeholder:text-gray-500 dark:placeholder:text-[#71767b]"
                />
              </div>
            )}
          </div>
        </div>

        {/* Desktop Inline Image Uploader - Matches Reference Image 1 */}
        {!previewing && !isMobile && showInlineUploader && (
          <div className="mt-4 animate-in fade-in duration-200">
            <ImageUploader
              images={images}
              onImagesChange={setImages}
              maxImages={MAX_POST_MEDIA}
              maxSizeMB={MAX_PHOTO_MB}
            />
          </div>
        )}

        {/* Attached thumbnail preview chips if inline uploader is collapsed on desktop */}
        {!previewing && !isMobile && !showInlineUploader && images.length > 0 && (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
            {images.map((item) => (
              <div
                key={item.id}
                className="relative w-14 h-14 rounded-[12px] overflow-hidden shrink-0 group"
              >
                {item.isVideo ? (
                  <video src={item.url} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                ) : (
                  <img src={item.url} alt="Thumbnail" className="w-full h-full object-cover" />
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setShowInlineUploader(true)}
              className="text-xs text-[#9747FF] hover:underline font-medium px-2 py-1"
            >
              Edit ({images.length})
            </button>
          </div>
        )}

        {/* Toolbar & Action Bar */}
        {error && (
          <p role="alert" className="mt-3 text-[14px] text-red-600" data-testid="post-error">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between mt-4">
          {/* Left Media Actions */}
          <div className="flex items-center gap-1 sm:gap-2">
            {previewing ? (
              <button
                type="button"
                onClick={() => setPreviewing(false)}
                className="h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
              >
                <Edit2 size={20} color="currentColor" variant="Linear" />
                Edit
              </button>
            ) : (<>
            <button
              type="button"
              onClick={handleOpenImageUploader}
              className={cn(
                'h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full text-[15px] font-medium transition-colors cursor-pointer',
                images.length > 0 ? 'bg-purple-50 dark:bg-purple-950/50 text-[#9747FF]' : 'text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/10'
              )}
              aria-label="Add photos or videos"
            >
              <Gallery size={22} color="currentColor" variant="Linear" />
              {images.length > 0 && <span>{images.length}/{MAX_POST_MEDIA}</span>}
            </button>

            <button
              type="button"
              onClick={() => setShowDirectLink((prev) => !prev)}
              className={cn(
                'w-[44px] h-[44px] inline-flex items-center justify-center rounded-full transition-colors cursor-pointer',
                showDirectLink || directLink ? 'bg-purple-50 dark:bg-purple-950/50 text-[#9747FF]' : 'text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/10'
              )}
              aria-label="Add link"
            >
              <Link21 size={22} color="currentColor" variant="Linear" />
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setShowInlineUploader(false);
                setPreviewing(true);
              }}
              disabled={!description.trim() && images.length === 0}
              className="w-[44px] h-[44px] inline-flex items-center justify-center rounded-full text-[#111827] dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Preview post"
              data-testid="preview-post"
            >
              <Eye size={22} color="currentColor" variant="Linear" />
            </button>
            </>)}
          </div>

          {/* Right: Character Limit Progress Ring & Publish Button */}
          <div className="flex items-center gap-3">
            {/* Live SVG Progress Ring Inspired by Twitter / X */}
            {charsCount > 0 && (
              <div className="flex items-center gap-1.5 animate-in fade-in">
                <div className="relative w-6 h-6 flex items-center justify-center">
                  <svg className="w-6 h-6 -rotate-90 transform" viewBox="0 0 24 24">
                    {/* Background Ring Track */}
                    <circle
                      cx="12"
                      cy="12"
                      r={radius}
                      className="stroke-gray-200"
                      strokeWidth="2.5"
                      fill="none"
                    />
                    {/* Dynamic Progress Fill */}
                    <circle
                      cx="12"
                      cy="12"
                      r={radius}
                      className={cn(
                        'transition-all duration-150',
                        isOverLimit
                          ? 'stroke-red-500'
                          : isNearLimit
                          ? 'stroke-amber-500'
                          : 'stroke-[#9747FF]'
                      )}
                      strokeWidth="2.5"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      strokeLinecap="round"
                      fill="none"
                    />
                  </svg>
                </div>

                {/* Character warning text when close to or beyond limit */}
                {(isNearLimit || isOverLimit) && (
                  <span
                    className={cn(
                      'text-xs font-semibold tabular-nums',
                      isOverLimit ? 'text-red-600' : 'text-amber-600'
                    )}
                  >
                    {charsRemaining}
                  </span>
                )}
              </div>
            )}

            {/* Publish / Post Button */}
            <button
              type="submit"
              disabled={isSubmitting || isOverLimit || !description.trim()}
              className="h-[44px] px-6 rounded-full bg-[#9747FF] hover:bg-[#8534f0] text-white text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                stage && progress > 0 && progress < 99 ? (
                  <span className="tabular-nums">{progress}%</span>
                ) : stage === 'video' ? (
                  <span className="inline-flex items-center gap-2"><Spinner size="sm" variant="white" />Processing</span>
                ) : (
                  <Spinner size="sm" variant="white" />
                )
              ) : 'Post'}
            </button>
          </div>
        </div>
      </form>

      {/* Mobile Drawer (Wallet bottom sheet presentation pattern) */}
      {isMobile && (
        <ImageUploadDrawer
          isOpen={showMobileDrawer}
          onClose={() => setShowMobileDrawer(false)}
          images={images}
          onImagesChange={setImages}
          maxImages={MAX_POST_MEDIA}
          maxSizeMB={MAX_PHOTO_MB}
        />
      )}
    </div>
  );
}
