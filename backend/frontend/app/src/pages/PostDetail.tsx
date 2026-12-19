import { useState, useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { SocialFeedCard, type FeedPost } from '@/components/social/SocialFeedCard';
import { EmptyState } from '@/components/shared/EmptyState';
import { socialService } from '@/lib/api';
import { useSEO } from '@/hooks/useSEO';
import { AppSidebar } from '@/components/layout/Rail';

interface PostDetailProps {
  postId?: string;
}

export function PostDetail({ postId: propPostId }: PostDetailProps) {
  const urlMatch = typeof window !== 'undefined' ? window.location.pathname.match(/\/posts?\/(.+)/) : null;
  const postId = propPostId || urlMatch?.[1];

  const [post, setPost] = useState<FeedPost | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const authorName = post?.creator?.name || 'Visual Creator';
  const postSnippet = post?.description ? (post.description.length > 150 ? `${post.description.slice(0, 147)}...` : post.description) : 'Showcase work on MyArteLab';

  useSEO({
    title: post ? `${authorName} Showcase` : 'Visual Creative Showcase',
    description: postSnippet,
    ogType: 'article',
    ogImage: post?.images?.[0] || undefined,
    canonical: postId ? `/post/${postId}` : undefined,
  });

  useEffect(() => {
    if (!postId) return;
    const loadPost = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const res = await socialService.getPost(postId);
        const fetchedPost = res.data?.data?.post;
        if (fetchedPost) {
          setPost(fetchedPost);
        } else {
          setError('Post not found');
        }
      } catch (err: any) {
        console.error('Error loading post:', err);
        setError(err.response?.data?.message || err.message || 'Post could not be loaded');
      } finally {
        setIsLoading(false);
      }
    };

    loadPost();
  }, [postId]);

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = '/home';
    }
  };

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* =========================================================================
            LEFT COLUMN (lg:col-span-3, hidden on mobile/tablet)
            Platform Navigation and User Context
           ========================================================================= */}
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        {/* =========================================================================
            CENTER COLUMN (lg:col-span-6, full width on mobile)
            Dedicated Post Card & Engagement
           ========================================================================= */}
        <main className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto flex flex-col gap-4 pb-16">
          {/* Top Bar with Back Button */}
          <div className="flex items-center justify-between pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400 hover:text-[#9747FF] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Feed</span>
            </button>
            <span className="text-xs text-gray-400">Artwork Details</span>
          </div>

          {isLoading ? (
            <div className="py-24 flex items-center justify-center">
              <Spinner size="lg" variant="primary" />
            </div>
          ) : error || !post ? (
            <div className="py-12">
              <EmptyState
                image="/images/empty-bookings.png"
                title="Post Unavailable"
                description={error || 'This post may have been removed or is no longer accessible.'}
                actionLabel="Explore Creative Feed"
                onAction={() => (window.location.href = '/home')}
              />
            </div>
          ) : (
            <div className="w-full">
              <SocialFeedCard
                post={post}
                defaultExpandedComments={true}
                onPostDeleted={() => (window.location.href = '/home')}
              />
            </div>
          )}
        </main>

        {/* =========================================================================
            RIGHT COLUMN (lg:col-span-3, hidden on mobile/tablet)
            Creator Profile Summary & Commission Actions
           ========================================================================= */}
        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>
    </div>
  );
}
