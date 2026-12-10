import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { projectService } from '@/lib/api';
import { PostOpportunityModal } from '@/components/opportunities/PostOpportunityModal';
import { ApplyOpportunityModal } from '@/components/opportunities/ApplyOpportunityModal';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { getAvatarUrl } from '@/lib/imageUrl';
import { useSEO } from '@/hooks/useSEO';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { formatCategory } from '@/lib/formatCategory';
import { timeAgo } from '@/lib/homeFeed';
import {
  APPLICATION_STATE_LABEL,
  applicationNextStep,
  applicationState,
  availableSorts,
  budgetLabel,
  categoryCounts,
  clientIdOf,
  clientName,
  deadlineInfo,
  filterOpportunities,
  projectStatusLabel,
  proposalCount,
  timelineLabel,
  apiErrorMessage,
  type ApplicationState,
  type OpportunitySort,
} from '@/lib/opportunities';
import type { Project, ProjectApplication } from '@/types';
import { Plus, Search, X, Users, MessageSquare, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar, RailSection, EscrowNote } from '@/components/layout/Rail';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-1.5 h-[44px] px-4 rounded-[10px] text-[15px] font-semibold whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 disabled:opacity-60 disabled:cursor-not-allowed';
const PRIMARY_BUTTON = `${BUTTON_BASE} bg-[#9747FF] hover:bg-[#8534f0] text-white`;
const SECONDARY_BUTTON = `${BUTTON_BASE} border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.05]`;
const FIELD_CLASS =
  'w-full h-[48px] rounded-[10px] border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#121212] text-[16px] text-gray-900 dark:text-gray-100 outline-none focus:border-[#9747FF] focus:ring-[3px] focus:ring-[#9747FF]/20';
const STATUS_PILL =
  'inline-flex items-center h-6 px-2 rounded-md text-[12px] font-semibold border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300';

const projectIdOf = (app: ProjectApplication) =>
  typeof app.projectId === 'object' && app.projectId ? String(app.projectId._id) : String(app.projectId || '');

/** Read ?q=, ?category= and ?sort= so a filtered list can be shared or refreshed. */
function readParams() {
  const p = new URLSearchParams(window.location.search);
  const sort = p.get('sort');
  return {
    query: p.get('q') || '',
    category: p.get('category') || '',
    sort: (sort === 'deadline' || sort === 'budget' ? sort : 'newest') as OpportunitySort,
  };
}

function ClientAvatar({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className="w-8 h-8 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-[13px] font-semibold flex items-center justify-center shrink-0"
      >
        {name.charAt(0).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={getAvatarUrl(src)}
      alt=""
      onError={() => setFailed(true)}
      className="w-8 h-8 rounded-full object-cover border border-[#DADDE1] dark:border-[#2f3032] shrink-0"
    />
  );
}

function StatePill({ state }: { state: ApplicationState }) {
  return (
    <span
      className={cn(
        STATUS_PILL,
        state === 'accepted' && 'border-[#9747FF]/40 text-[#9747FF] dark:text-[#b98aff]'
      )}
    >
      {APPLICATION_STATE_LABEL[state]}
    </span>
  );
}

export function Projects() {
  const { user } = useAuth();
  const isClient = user?.role === 'client';
  const isCreator = user?.role === 'creator';
  const userId = String(user?.id || (user as { _id?: string } | null)?._id || '');

  useSEO({
    title: 'Creative Opportunities & Projects - MyArteLab',
    description: 'Post creative opportunities and hire African visual creators, or browse open projects and submit proposals.',
    canonical: '/projects',
  });

  // State
  const [activeTab, setActiveTab] = useState<'my' | 'explore'>(isClient ? 'my' : 'explore');
  const [exploreProjects, setExploreProjects] = useState<Project[]>([]);
  const [exploreError, setExploreError] = useState(false);
  const [myProjects, setMyProjects] = useState<Project[]>([]);
  const [myApplications, setMyApplications] = useState<ProjectApplication[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters (client-side over the open opportunities, kept in the URL)
  const initial = useMemo(readParams, []);
  const [searchQuery, setSearchQuery] = useState(initial.query);
  const [selectedCategory, setSelectedCategory] = useState(initial.category);
  const [sort, setSort] = useState<OpportunitySort>(initial.sort);

  // Explore: which opportunity has its details open
  const [detailsOpenId, setDetailsOpenId] = useState<string | null>(null);

  // Modals
  const [isPostModalOpen, setIsPostModalOpen] = useState(false);
  const [selectedProjectForApply, setSelectedProjectForApply] = useState<Project | null>(null);

  // Expanded project applications review state (for clients)
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);
  const [projectApplications, setProjectApplications] = useState<Record<string, ProjectApplication[]>>({});
  const [loadingApplicationsFor, setLoadingApplicationsFor] = useState<string | null>(null);

  // Action states
  const [acceptingApplicationId, setAcceptingApplicationId] = useState<string | null>(null);
  const [payingProjectId, setPayingProjectId] = useState<string | null>(null);
  const [releasingProjectId, setReleasingProjectId] = useState<string | null>(null);

  // Load all open opportunities once; search, category and sort run on this list.
  const fetchExploreProjects = useCallback(async () => {
    try {
      const res = await projectService.getProjects();
      setExploreProjects(res.data?.data?.projects || []);
      setExploreError(false);
    } catch (err) {
      console.error('Failed to load projects:', err);
      setExploreError(true);
    }
  }, []);

  // Load user's posted projects or applications
  const fetchUserData = useCallback(async () => {
    if (!user) return;
    try {
      if (isClient) {
        const res = await projectService.getMyPostedProjects();
        setMyProjects(res.data?.data?.projects || []);
      } else if (isCreator) {
        const [postedRes, appsRes] = await Promise.all([
          projectService.getMyPostedProjects().catch(() => ({ data: { data: { projects: [] } } })),
          projectService.getMyApplications().catch(() => ({ data: { data: { applications: [] } } })),
        ]);
        setMyProjects(postedRes.data?.data?.projects || []);
        setMyApplications(appsRes.data?.data?.applications || []);
      }
    } catch (err) {
      console.error('Failed to load user projects/applications:', err);
    }
  }, [user, isClient, isCreator]);

  useEffect(() => {
    setIsLoading(true);
    Promise.all([fetchExploreProjects(), fetchUserData()]).finally(() => {
      setIsLoading(false);
    });
  }, [fetchExploreProjects, fetchUserData]);

  const retryExplore = () => {
    setIsLoading(true);
    fetchExploreProjects().finally(() => setIsLoading(false));
  };

  // Derived explore data
  const categoryChips = useMemo(() => categoryCounts(exploreProjects), [exploreProjects]);
  const sortOptions = useMemo(() => availableSorts(exploreProjects), [exploreProjects]);
  const effectiveSort: OpportunitySort = sortOptions.some((o) => o.key === sort) ? sort : 'newest';
  const results = useMemo(
    () => filterOpportunities(exploreProjects, { query: searchQuery, category: selectedCategory, sort: effectiveSort }),
    [exploreProjects, searchQuery, selectedCategory, effectiveSort]
  );
  const hasFilters = !!searchQuery.trim() || !!selectedCategory;

  /** The signed-in creator's application for each project, so cards show its state instead of Apply. */
  const applicationByProject = useMemo(() => {
    const map = new Map<string, ProjectApplication>();
    myApplications.forEach((a) => map.set(projectIdOf(a), a));
    return map;
  }, [myApplications]);

  // Keep the URL in step with the filters (replaceState: no extra history entries).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set('q', searchQuery.trim());
    set('category', selectedCategory);
    set('sort', effectiveSort === 'newest' ? '' : effectiveSort);
    const qs = p.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [searchQuery, selectedCategory, effectiveSort]);

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('');
  };

  const goToLogin = () => {
    window.location.href = `/login?redirect=${encodeURIComponent('/projects')}`;
  };

  const showMyTab = () => {
    setActiveTab('my');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Expand / collapse applications for an opportunity
  const toggleViewApplications = async (projectId: string) => {
    if (expandedProjectId === projectId) {
      setExpandedProjectId(null);
      return;
    }

    setExpandedProjectId(projectId);
    if (!projectApplications[projectId]) {
      try {
        setLoadingApplicationsFor(projectId);
        const res = await projectService.getProjectApplications(projectId);
        const apps = res.data?.data?.applications || [];
        setProjectApplications((prev) => ({ ...prev, [projectId]: apps }));
      } catch {
        toast.error("Couldn't load proposals for this project.");
      } finally {
        setLoadingApplicationsFor(null);
      }
    }
  };

  // Accept a creator's proposal
  const handleAcceptProposal = async (applicationId: string, projectId: string) => {
    try {
      setAcceptingApplicationId(applicationId);
      const res = await projectService.updateApplicationStatus(applicationId, {
        status: 'accepted',
        reviewNotes: 'Accepted by client',
      });
      toast.success(res.data?.message || 'Proposal accepted! Next step: fund escrow to begin work.');
      // Refresh applications and projects
      const updatedApps = await projectService.getProjectApplications(projectId);
      setProjectApplications((prev) => ({ ...prev, [projectId]: updatedApps.data?.data?.applications || [] }));
      fetchUserData();
    } catch (error) {
      console.error('Error accepting proposal:', error);
      toast.error(apiErrorMessage(error).message || 'Failed to accept proposal.');
    } finally {
      setAcceptingApplicationId(null);
    }
  };

  // Fund escrow for accepted project
  const handlePayEscrow = async (projectId: string) => {
    try {
      setPayingProjectId(projectId);
      const res = await projectService.payProject(projectId);
      toast.success(res.data?.message || 'Payment funded into escrow! Creator can now begin work.');
      fetchUserData();
    } catch (error) {
      console.error('Error paying for project:', error);
      toast.error(apiErrorMessage(error).message || 'Failed to fund escrow. Check your wallet balance.');
    } finally {
      setPayingProjectId(null);
    }
  };

  // Release escrow funds to creator upon satisfactory delivery
  const handleReleaseFunds = async (projectId: string) => {
    try {
      setReleasingProjectId(projectId);
      const res = await projectService.releaseProjectFunds(projectId);
      toast.success(res.data?.message || 'Escrow funds successfully released to creator!');
      fetchUserData();
    } catch (error) {
      console.error('Error releasing funds:', error);
      toast.error(apiErrorMessage(error).message || 'Failed to release funds.');
    } finally {
      setReleasingProjectId(null);
    }
  };

  const tabClass = (active: boolean) =>
    cn(
      'flex-1 sm:flex-none min-h-[44px] px-4 rounded-[10px] text-[15px] font-semibold whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
      active
        ? 'bg-[#9747FF] text-white'
        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800'
    );

  /** The one next action for an opportunity card, depending on who is looking. */
  const renderCardAction = (project: Project) => {
    const application = applicationByProject.get(String(project._id));
    if (application) {
      const state = applicationState(application.status, project.status);
      return (
        <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end">
          <span className="sr-only">Your proposal:</span>
          <StatePill state={state} />
          <button type="button" onClick={showMyTab} className={cn(SECONDARY_BUTTON, 'flex-1 sm:flex-none')}>
            View proposal
          </button>
        </div>
      );
    }
    if (user && clientIdOf(project) === userId) {
      return (
        <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end">
          <span className="text-[14px] text-gray-500 dark:text-gray-400">You posted this</span>
          <button type="button" onClick={showMyTab} className={cn(SECONDARY_BUTTON, 'flex-1 sm:flex-none')}>
            Manage
          </button>
        </div>
      );
    }
    if (!user) {
      return (
        <button type="button" onClick={goToLogin} className={cn(PRIMARY_BUTTON, 'flex-1 sm:flex-none')}>
          Log in to apply
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setSelectedProjectForApply(project)}
        className={cn(PRIMARY_BUTTON, 'flex-1 sm:flex-none')}
      >
        Submit proposal
      </button>
    );
  };

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: profile summary & primary navigation */}
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        {/* CENTRE: tabs, filters, opportunity list and proposal reviews */}
        <section aria-label="Opportunities" className="col-span-1 lg:col-span-9 xl:col-span-6 w-full max-w-[680px] mx-auto flex flex-col pb-16">
          {/* Header */}
          <div className="-mx-3 sm:mx-0 bg-white dark:bg-[#18191a] border-y sm:border border-[#DADDE1] dark:border-[#2f3032] sm:rounded-t-xl px-4 pt-4 pb-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-[22px] sm:text-[24px] font-bold text-gray-900 dark:text-gray-100">Opportunities</h1>
                <p className="text-[15px] text-gray-500 dark:text-gray-400 mt-0.5">
                  {isClient
                    ? 'Post a project, compare proposals and hire with escrow.'
                    : 'Paid projects from clients. Send a proposal to the ones that fit your work.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => (user ? setIsPostModalOpen(true) : goToLogin())}
                className={cn(isClient ? PRIMARY_BUTTON : SECONDARY_BUTTON, 'shrink-0')}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Post opportunity
              </button>
            </div>

            {/* Tabs */}
            <div role="group" aria-label="Opportunities view" className="flex items-center gap-2 mt-4 pt-3 border-t border-[#DADDE1] dark:border-[#2f3032]">
              <button
                type="button"
                aria-pressed={activeTab === 'explore'}
                onClick={() => setActiveTab('explore')}
                className={tabClass(activeTab === 'explore')}
              >
                Open opportunities
              </button>
              {user && (
                <button type="button" aria-pressed={activeTab === 'my'} onClick={() => setActiveTab('my')} className={tabClass(activeTab === 'my')}>
                  {isClient ? `My posts (${myProjects.length})` : `My proposals (${myApplications.length})`}
                </button>
              )}
            </div>

            {/* Search, sort and category filters: only offered when there are opportunities to filter */}
            {activeTab === 'explore' && !isLoading && !exploreError && exploreProjects.length > 0 && (
              <div className="mt-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <label className="relative flex-1 min-w-0">
                    <span className="sr-only">Search opportunities</span>
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400 pointer-events-none" aria-hidden="true" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by title, skill or client"
                      className={cn(FIELD_CLASS, 'pl-11 pr-11 placeholder:text-gray-400 [&::-webkit-search-cancel-button]:hidden')}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </label>
                  {sortOptions.length > 1 && (
                    <label className="sm:w-[190px] shrink-0">
                      <span className="sr-only">Sort opportunities</span>
                      <select
                        value={effectiveSort}
                        onChange={(e) => setSort(e.target.value as OpportunitySort)}
                        className={cn(FIELD_CLASS, 'px-4 cursor-pointer')}
                      >
                        {sortOptions.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {categoryChips.length > 1 && (
                  <div
                    role="group"
                    aria-label="Filter by category"
                    className="mt-3 -mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar"
                    style={{ scrollbarWidth: 'none' }}
                  >
                    {[{ slug: '', label: 'All', count: exploreProjects.length }, ...categoryChips].map((c) => {
                      const active = selectedCategory === c.slug;
                      return (
                        <button
                          key={c.slug || 'all'}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedCategory(active && c.slug ? '' : c.slug)}
                          className={cn(
                            'shrink-0 min-h-[40px] px-3.5 rounded-[10px] text-[14px] font-medium whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40',
                            active
                              ? 'bg-[#9747FF] text-white'
                              : 'bg-gray-100 dark:bg-white/[0.06] text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10'
                          )}
                        >
                          {c.label}{' '}
                          <span className={cn('ml-0.5 tabular-nums', active ? 'text-white/80' : 'text-gray-500 dark:text-gray-400')}>{c.count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-2 flex items-center justify-between gap-3 min-h-[36px]">
                  <p className="text-[14px] text-gray-500 dark:text-gray-400" aria-live="polite">
                    {results.length === exploreProjects.length
                      ? `${exploreProjects.length} open ${exploreProjects.length === 1 ? 'opportunity' : 'opportunities'}`
                      : `${results.length} of ${exploreProjects.length}`}
                  </p>
                  {hasFilters && (
                    <button type="button" onClick={clearFilters} className="min-h-[36px] text-[14px] font-medium text-[#9747FF] hover:underline cursor-pointer">
                      Clear filters
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* List container */}
          <div className="-mx-3 sm:mx-0 bg-white dark:bg-[#18191a] border-b sm:border-x border-[#DADDE1] dark:border-[#2f3032] sm:rounded-b-xl">
            {isLoading ? (
              <div className="flex items-center justify-center py-24">
                <Spinner size="md" variant="primary" />
              </div>
            ) : activeTab === 'my' ? (
              /* TAB: My posts (client) or My proposals (creator) */
              isClient ? (
                myProjects.length === 0 ? (
                  <div className="py-16 px-6 text-center">
                    <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">You haven't posted an opportunity yet</p>
                    <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                      Describe the work, your budget and timing. Creators send proposals and you choose who to hire.
                    </p>
                    <button type="button" onClick={() => setIsPostModalOpen(true)} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                      Post your first opportunity
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">
                    {myProjects.map((project) => {
                      const isExpanded = expandedProjectId === project._id;
                      const apps = projectApplications[project._id] || [];
                      const isLoadingApps = loadingApplicationsFor === project._id;
                      const deadline = deadlineInfo(project.deadline);

                      return (
                        <article key={project._id} className="p-4 sm:p-5">
                          <div className="flex items-center gap-2 flex-wrap text-[14px] text-gray-500 dark:text-gray-400">
                            <span className={STATUS_PILL}>{projectStatusLabel(project.status)}</span>
                            <span>{formatCategory(project.category)}</span>
                          </div>
                          <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-[17px] mt-2 line-clamp-2">{project.title}</h3>
                          <p className="text-[15px] text-gray-600 dark:text-gray-300 mt-1 line-clamp-2 leading-relaxed">{project.description}</p>

                          <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-gray-600 dark:text-gray-400">
                            <div>
                              <dt className="sr-only">Budget</dt>
                              <dd className="font-semibold text-gray-900 dark:text-gray-100">{budgetLabel(project.budget)}</dd>
                            </div>
                            <div>
                              <dt className="sr-only">Timing</dt>
                              <dd>{timelineLabel(project.timeline)}</dd>
                            </div>
                            {deadline && (
                              <div>
                                <dt className="sr-only">Deadline</dt>
                                <dd>{deadline.text}</dd>
                              </div>
                            )}
                          </dl>

                          {/* Lifecycle actions (unchanged workflow) */}
                          <div className="mt-3 pt-3 border-t border-[#DADDE1] dark:border-[#2f3032] flex items-center justify-end flex-wrap gap-2">
                            {project.status === 'awaiting_payment' && (
                              <button
                                type="button"
                                disabled={payingProjectId === project._id}
                                onClick={() => handlePayEscrow(project._id)}
                                className={PRIMARY_BUTTON}
                              >
                                {payingProjectId === project._id ? (
                                  <Spinner size="xs" variant="white" />
                                ) : (
                                  <span>Deposit Escrow ({project.acceptedAmount || project.budget?.min} USDC)</span>
                                )}
                              </button>
                            )}

                            {project.status === 'delivered' && (
                              <button
                                type="button"
                                disabled={releasingProjectId === project._id}
                                onClick={() => handleReleaseFunds(project._id)}
                                className={PRIMARY_BUTTON}
                              >
                                {releasingProjectId === project._id ? <Spinner size="xs" variant="white" /> : <span>Approve &amp; Release Funds</span>}
                              </button>
                            )}

                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-controls={`proposals-${project._id}`}
                              onClick={() => toggleViewApplications(project._id)}
                              className={SECONDARY_BUTTON}
                            >
                              <Users className="w-4 h-4" aria-hidden="true" />
                              <span>Proposals ({proposalCount(project)})</span>
                              {isExpanded ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
                            </button>
                          </div>

                          {/* Collapsible proposals */}
                          {isExpanded && (
                            <div id={`proposals-${project._id}`} className="mt-3 pt-3 border-t border-[#DADDE1] dark:border-[#2f3032]">
                              <h4 className="text-[14px] font-semibold text-gray-700 dark:text-gray-300 mb-1">Proposals</h4>

                              {isLoadingApps ? (
                                <div className="py-6 flex justify-center">
                                  <Spinner size="sm" variant="primary" />
                                </div>
                              ) : apps.length === 0 ? (
                                <p className="text-[14px] text-gray-500 py-3">
                                  No proposals yet. Creators can see this opportunity while it is open.
                                </p>
                              ) : (
                                <div className="divide-y divide-[#DADDE1]/60 dark:divide-[#2f3032]">
                                  {apps.map((app) => {
                                    const name =
                                      app.creatorId?.name || `${app.creatorId?.firstName || ''} ${app.creatorId?.lastName || ''}`.trim() || 'Creator';
                                    return (
                                      <div key={app._id} className="py-3.5 space-y-2">
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <ClientAvatar src={app.creatorId?.avatar} name={name} />
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1 text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                                                <span className="truncate">{name}</span>
                                                {app.creatorId?.isVerified && <VerifiedBadge size="sm" />}
                                              </div>
                                              <span className="text-[14px] text-gray-500 dark:text-gray-400">
                                                Quote{' '}
                                                <strong className="text-gray-900 dark:text-gray-100 font-semibold">
                                                  {app.proposedBudget?.amount} {app.proposedBudget?.currency}
                                                </strong>{' '}
                                                · {app.proposedTimeline}
                                              </span>
                                            </div>
                                          </div>
                                          <StatePill state={applicationState(app.status, project.status)} />
                                        </div>

                                        <p className="text-[15px] text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-line">{app.coverLetter}</p>

                                        {app.portfolioLinks && app.portfolioLinks.length > 0 && (
                                          <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[14px]">
                                            <span className="text-gray-500">Portfolio:</span>
                                            {app.portfolioLinks.map((link, lIdx) => (
                                              <a
                                                key={lIdx}
                                                href={link.url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-[#9747FF] hover:underline font-medium inline-flex items-center gap-1 min-h-[32px]"
                                              >
                                                <span>Sample {lIdx + 1}</span>
                                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                              </a>
                                            ))}
                                          </div>
                                        )}

                                        <div className="flex items-center justify-end gap-2 pt-1">
                                          <button
                                            type="button"
                                            onClick={() => (window.location.href = `/messages?user=${app.creatorId?._id || app.creatorId?.id}`)}
                                            className={SECONDARY_BUTTON}
                                          >
                                            <MessageSquare className="w-4 h-4" aria-hidden="true" />
                                            Message
                                          </button>

                                          {app.status === 'pending' && project.status === 'open' && (
                                            <button
                                              type="button"
                                              disabled={acceptingApplicationId === app._id}
                                              onClick={() => handleAcceptProposal(app._id, project._id)}
                                              className={PRIMARY_BUTTON}
                                            >
                                              {acceptingApplicationId === app._id ? <Spinner size="xs" variant="white" /> : <span>Accept proposal</span>}
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )
              ) : /* Creator proposals list */
              myApplications.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">You haven't sent any proposals yet</p>
                  <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                    When you apply to an opportunity, it appears here with its status and what happens next.
                  </p>
                  <button type="button" onClick={() => setActiveTab('explore')} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                    Browse open opportunities
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">
                  {myApplications.map((app) => {
                    const proj = typeof app.projectId === 'object' ? app.projectId : null;
                    const state = applicationState(app.status, proj?.status);
                    return (
                      <article key={app._id} className="p-4 sm:p-5" data-testid="my-proposal">
                        <div className="flex items-center gap-2 flex-wrap text-[14px] text-gray-500 dark:text-gray-400">
                          <StatePill state={state} />
                          {app.createdAt && <span>Sent {timeAgo(app.createdAt)}</span>}
                        </div>
                        <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-[17px] mt-2">
                          {proj?.title || 'Opportunity no longer available'}
                        </h3>
                        <p className="text-[14px] text-gray-500 dark:text-gray-400 mt-0.5">
                          Your quote: <strong className="font-semibold text-gray-900 dark:text-gray-100">{app.proposedBudget?.amount} {app.proposedBudget?.currency}</strong> · {app.proposedTimeline}
                        </p>
                        <p className="mt-2 text-[15px] text-gray-800 dark:text-gray-200">{applicationNextStep(state, proj?.status)}</p>
                        <p className="mt-2 text-[14px] text-gray-500 dark:text-gray-400 leading-relaxed line-clamp-3 whitespace-pre-line">{app.coverLetter}</p>
                      </article>
                    );
                  })}
                </div>
              )
            ) : /* TAB: Open opportunities */
            exploreError ? (
              <div className="py-16 px-6 text-center" role="alert">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">Opportunities could not be loaded</p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400">Check your connection and try again.</p>
                <button type="button" onClick={retryExplore} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                  Try again
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="py-16 px-6 text-center">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">
                  {exploreProjects.length === 0 ? 'No open opportunities right now' : 'No opportunities match your search'}
                </p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                  {exploreProjects.length > 0
                    ? `Try fewer or different words${selectedCategory ? `, or look beyond ${formatCategory(selectedCategory)}` : ''}.`
                    : isCreator
                      ? 'New projects from clients appear here. A complete profile with recent work helps your proposals stand out when they do.'
                      : 'Have a project in mind? Post it and creators will send you proposals.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {exploreProjects.length > 0 ? (
                    <button type="button" onClick={clearFilters} className={PRIMARY_BUTTON}>
                      Clear filters
                    </button>
                  ) : isCreator ? (
                    <a href="/settings" className={PRIMARY_BUTTON}>
                      Update your profile
                    </a>
                  ) : (
                    <button type="button" onClick={() => (user ? setIsPostModalOpen(true) : goToLogin())} className={PRIMARY_BUTTON}>
                      Post an opportunity
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">
                {results.map((project) => {
                  const id = String(project._id);
                  const open = detailsOpenId === id;
                  const deadline = deadlineInfo(project.deadline);
                  const name = clientName(project);
                  const count = proposalCount(project);
                  const location = project.clientId?.formattedLocation;
                  return (
                    <li key={id}>
                      <article aria-labelledby={`opp-title-${id}`} className="p-4 sm:p-5" data-testid="opportunity-card">
                        {/* Category + posted */}
                        <p className="text-[14px] text-gray-500 dark:text-gray-400">
                          <span className="font-medium text-gray-700 dark:text-gray-300">{formatCategory(project.category)}</span>
                          {project.createdAt && <> · Posted {timeAgo(project.createdAt)}</>}
                        </p>

                        <h3 id={`opp-title-${id}`} className="mt-1 font-semibold text-gray-900 dark:text-gray-100 text-[17px] sm:text-[18px] leading-snug">
                          {project.title}
                        </h3>

                        {/* Client */}
                        <div className="mt-2 flex items-center gap-2.5 min-w-0">
                          <ClientAvatar src={project.clientId?.avatar} name={name} />
                          <p className="text-[15px] text-gray-700 dark:text-gray-300 truncate">
                            <span className="sr-only">Client: </span>
                            {name}
                            {location && <span className="text-gray-500 dark:text-gray-400"> · {location}</span>}
                          </p>
                        </div>

                        <p className={cn('mt-2 text-[15px] text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-line', !open && 'line-clamp-2')}>
                          {project.description}
                        </p>

                        {/* Key facts */}
                        <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-gray-600 dark:text-gray-400">
                          <div>
                            <dt className="sr-only">Budget</dt>
                            <dd className="font-semibold text-gray-900 dark:text-gray-100">
                              {budgetLabel(project.budget)}
                              {project.budget?.negotiable && <span className="font-normal text-gray-500 dark:text-gray-400"> · negotiable</span>}
                            </dd>
                          </div>
                          {project.timeline && (
                            <div>
                              <dt className="sr-only">Timing</dt>
                              <dd>{timelineLabel(project.timeline)}</dd>
                            </div>
                          )}
                          {deadline && (
                            <div>
                              <dt className="sr-only">Deadline</dt>
                              <dd className={cn(deadline.passed && 'text-gray-500 dark:text-gray-500')}>{deadline.text}</dd>
                            </div>
                          )}
                          <div>
                            <dt className="sr-only">Proposals</dt>
                            <dd>
                              {count} {count === 1 ? 'proposal' : 'proposals'}
                            </dd>
                          </div>
                        </dl>

                        {/* Details (only fields the client filled in) */}
                        {open && (
                          <div id={`opp-details-${id}`} className="mt-3 space-y-2 text-[15px] text-gray-700 dark:text-gray-300">
                            {project.deliverables && project.deliverables.length > 0 && (
                              <div>
                                <p className="text-[14px] font-semibold text-gray-900 dark:text-gray-100">Deliverables</p>
                                <ul className="mt-1 list-disc pl-5 space-y-0.5">
                                  {project.deliverables.map((d, i) => (
                                    <li key={i}>{d}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {project.skillsRequired && project.skillsRequired.length > 0 && (
                              <p>
                                <span className="font-semibold text-gray-900 dark:text-gray-100">Skills: </span>
                                {project.skillsRequired.join(', ')}
                              </p>
                            )}
                            {project.projectType && (
                              <p>
                                <span className="font-semibold text-gray-900 dark:text-gray-100">Type: </span>
                                {formatCategory(project.projectType)}
                              </p>
                            )}
                            <p className="text-[14px] text-gray-500 dark:text-gray-400">Payment is held in escrow and released when the client approves the work.</p>
                          </div>
                        )}

                        {/* Actions: details (secondary) vs. the one next step (primary) */}
                        <div className="mt-3 pt-3 border-t border-[#DADDE1] dark:border-[#2f3032] flex items-center justify-between gap-2 flex-wrap">
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={`opp-details-${id}`}
                            onClick={() => setDetailsOpenId(open ? null : id)}
                            className={cn(
                              BUTTON_BASE,
                              'px-2 -ml-2 text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/[0.06]'
                            )}
                          >
                            {open ? 'Hide details' : 'View details'}
                            {open ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
                          </button>
                          {renderCardAction(project)}
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* RIGHT: how it works, for the viewer's role */}
        <aside className="hidden xl:flex flex-col gap-6 xl:col-span-3 sticky top-20">
          <RailSection title="How opportunities work">
            <ol className="space-y-2 text-sm leading-snug text-gray-600 dark:text-gray-400 list-decimal pl-4 marker:text-gray-400">
              {isCreator ? (
                <>
                  <li>Send a proposal with your quote and timing</li>
                  <li>If the client accepts, they fund escrow</li>
                  <li>Deliver the work and get paid when it is approved</li>
                </>
              ) : (
                <>
                  <li>Post a project and receive proposals from creators</li>
                  <li>Pick a proposal and fund it into escrow</li>
                  <li>Review the work, request revisions or approve</li>
                </>
              )}
            </ol>
          </RailSection>

          <EscrowNote />
        </aside>
      </div>

      {/* Post Opportunity Modal */}
      <PostOpportunityModal
        isOpen={isPostModalOpen}
        onClose={() => setIsPostModalOpen(false)}
        onSuccess={() => {
          fetchUserData();
          fetchExploreProjects();
          setActiveTab('my');
        }}
      />

      {/* Apply to Opportunity Modal */}
      {selectedProjectForApply && (
        <ApplyOpportunityModal
          isOpen={!!selectedProjectForApply}
          onClose={() => setSelectedProjectForApply(null)}
          project={selectedProjectForApply}
          onSuccess={() => {
            fetchExploreProjects();
            fetchUserData();
          }}
        />
      )}
    </div>
  );
}
