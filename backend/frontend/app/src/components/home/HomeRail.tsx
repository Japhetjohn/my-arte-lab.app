import { useEffect, useState } from 'react';
import { projectService } from '@/lib/api';
import { getImageUrl } from '@/lib/imageUrl';
import { RailSection, RailText, RailAvatar, RailLink } from '@/components/layout/Rail';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import type { FeedPost } from '@/components/social/SocialFeedCard';
import type { Creator } from '@/types';
import { formatCategory } from '@/lib/formatCategory';
import { timeAgo } from '@/lib/homeFeed';

const humanize = formatCategory;

interface OpenProject {
  _id: string;
  title: string;
  category?: string;
  status?: string;
  createdAt?: string;
  deadline?: string;
  applicationsCount?: number;
  budget?: { min?: number; max?: number; currency?: string };
}

/** Live client opportunities, shown to creator accounts in place of "Featured creators / Book". */
export function OpenOpportunities() {
  const [projects, setProjects] = useState<OpenProject[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    projectService
      .getProjects()
      .then((res) => {
        const list: OpenProject[] = res.data?.data?.projects || [];
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const live = list
          .filter((p) => (p.status ?? 'open') === 'open')
          .filter((p) => !p.deadline || new Date(p.deadline) >= startOfToday)
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
          .slice(0, 4);
        if (!cancelled) setProjects(live);
      })
      .catch(() => !cancelled && setProjects([]));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <RailSection title="Open opportunities" action={{ label: 'View all', href: '/projects' }}>
      {projects === null ? (
        <ul className="space-y-3" aria-busy="true" aria-label="Loading opportunities">
          {[0, 1, 2].map((i) => (
            <li key={i} className="space-y-1.5">
              <div className="h-4 w-4/5 rounded bg-gray-100 dark:bg-white/10" />
              <div className="h-3 w-1/2 rounded bg-gray-100 dark:bg-white/10" />
            </li>
          ))}
        </ul>
      ) : projects.length === 0 ? (
        <>
          <RailText>No open client projects right now. New ones appear here as soon as they are posted.</RailText>
          <RailLink href="/projects">
            Browse opportunities
          </RailLink>
        </>
      ) : (
        <ul className="-mx-2">
          {projects.map((p) => {
            const b = p.budget;
            const budget =
              b?.min != null
                ? `${b.min}${b.max && b.max !== b.min ? `–${b.max}` : ''} ${b.currency || 'USDC'}`
                : '';
            const proposals = p.applicationsCount ?? 0;
            return (
              <li key={p._id}>
                <a
                  href="/projects"
                  className="block px-2 py-2.5 rounded-[10px] hover:bg-gray-100 dark:hover:bg-white/[0.05] transition-colors"
                >
                  <span className="block text-[15px] font-medium text-gray-900 dark:text-gray-100 leading-snug line-clamp-2">
                    {p.title}
                  </span>
                  <span className="block mt-0.5 text-[13px] text-gray-500 dark:text-gray-400 truncate">
                    {[humanize(p.category), budget].filter(Boolean).join(' · ')}
                  </span>
                  <span className="block text-[13px] text-gray-500 dark:text-gray-400 truncate">
                    {proposals} {proposals === 1 ? 'proposal' : 'proposals'}
                    {p.createdAt && ` · ${timeAgo(p.createdAt)}`}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </RailSection>
  );
}

/** Compact creator rows. Clients get "Book"; creators get "View" (creators don't book each other). */
export function FeaturedCreators({ creators, actionLabel }: { creators: Creator[]; actionLabel: 'Book' | 'View' }) {
  if (creators.length === 0) return null;
  return (
    <RailSection title="Featured creators" action={{ label: 'View all', href: '/creators' }}>
      <ul className="space-y-1">
        {creators.map((creator) => (
          <li key={creator.id} className="flex items-center justify-between gap-3">
            <a href={`/creators/${creator.id}`} className="flex items-center gap-3 min-w-0 py-1.5 group">
              <RailAvatar src={creator.avatar} name={creator.name} size={40} />
              <span className="min-w-0">
                <span className="flex items-center gap-1 min-w-0">
                  <span className="text-[15px] font-medium text-gray-900 dark:text-gray-100 group-hover:underline truncate">
                    {creator.name || 'Creator'}
                  </span>
                  {creator.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
                </span>
                <span className="block text-[13px] text-gray-500 dark:text-gray-400 truncate">
                  {humanize(creator.category) || 'Creator'}
                </span>
              </span>
            </a>
            <a
              href={`/creators/${creator.id}`}
              className="shrink-0 inline-flex items-center min-h-[44px] px-1 text-[15px] font-medium text-[#9747FF] hover:underline"
              aria-label={`${actionLabel} ${creator.name || 'creator'}`}
            >
              {actionLabel}
            </a>
          </li>
        ))}
      </ul>
    </RailSection>
  );
}

/** Newest portfolio posts already loaded in the feed (no extra request), so fresh work is visible at a glance. */
export function RecentWork({ posts }: { posts: FeedPost[] }) {
  const recent = [...posts]
    .filter((p) => Array.isArray(p.images) && p.images.length > 0)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    // one item per creator so a single prolific account can't fill the module
    .filter((p, i, arr) => arr.findIndex((q) => q.creator?._id === p.creator?._id) === i)
    .slice(0, 3);
  if (recent.length === 0) return null;
  return (
    <RailSection title="Recent work">
      <ul className="-mx-2">
        {recent.map((p) => (
          <li key={p._id}>
            <a
              href={`/home?post=${p._id}`}
              onClick={(e) => {
                const el = document.getElementById(`post-${p._id}`);
                if (el) {
                  e.preventDefault();
                  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }}
              className="flex items-center gap-3 px-2 py-2 rounded-[10px] hover:bg-gray-100 dark:hover:bg-white/[0.05] transition-colors"
            >
              <img
                src={getImageUrl(p.images[0])}
                alt=""
                loading="lazy"
                className="w-12 h-12 rounded-lg object-cover bg-gray-100 dark:bg-white/10 shrink-0"
              />
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-gray-900 dark:text-gray-100 truncate">
                  {p.title || p.description?.split('\n')[0] || 'Untitled work'}
                </span>
                <span className="block text-[13px] text-gray-500 dark:text-gray-400 truncate">
                  {p.creator?.name || 'Creator'} · {timeAgo(p.createdAt)}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </RailSection>
  );
}
