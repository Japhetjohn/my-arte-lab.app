import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNetworkFee, formatFee } from '@/lib/networkFee';
import { CardListSkeleton } from '@/components/ui/skeletons';
import { useAuth, api } from '@/contexts/AuthContext';
import { projectService } from '@/lib/api';
import { PostOpportunityModal } from '@/components/opportunities/PostOpportunityModal';
import { ApplyOpportunityModal } from '@/components/opportunities/ApplyOpportunityModal';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { getAvatarUrl } from '@/lib/imageUrl';
import { useSEO } from '@/hooks/useSEO';
import { cn } from '@/lib/utils';
import { formatCategory } from '@/lib/formatCategory';
import { timeAgo } from '@/lib/homeFeed';
import { formatMoney, type StatusTone } from '@/lib/bookingStatus';
import {
  applicationState,
  availableSorts,
  budgetLabel,
  categoryCounts,
  clientIdOf,
  clientName,
  clientTrackRecord,
  clientVerified,
  deadlineInfo,
  filterOpportunities,
  proposalCount,
  timelineLabel,
  apiErrorMessage,
  type OpportunitySort,
} from '@/lib/opportunities';
import type { Project, ProjectApplication } from '@/types';
import { Search, X } from 'lucide-react';
import { Link21, Messages2 } from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AppSidebar } from '@/components/layout/Rail';
import { ActionScreen, Avatar, BookingCard, ErrorLine, MenuRow, ResultView, type ResultTone } from '@/components/booking/BookingScreen';
import { CARD_OUTLINE, CARD_PRIMARY, CARD_SECONDARY, PRIMARY_BUTTON } from '@/components/booking/bookingStyles';

const projectIdOf = (app: ProjectApplication) =>
  typeof app.projectId === 'object' && app.projectId ? String(app.projectId._id) : String(app.projectId || '');

const personName = (p?: { name?: string; firstName?: string; lastName?: string } | null) =>
  p?.name || `${p?.firstName || ''} ${p?.lastName || ''}`.trim();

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

/** A client's own post, in a word and a colour. */
const POST_STATUS: Record<string, [string, StatusTone]> = {
  open: ['Open', 'action'],
  in_review: ['In review', 'waiting'],
  awaiting_payment: ['Payment needed', 'action'],
  in_progress: ['In progress', 'waiting'],
  delivered: ['Ready for review', 'action'],
  completed: ['Completed', 'done'],
  cancelled: ['Cancelled', 'stopped'],
  booked: ['In Bookings', 'done'],
};

/** Accepted opportunities continue as a booking: its page. */
const bookingHref = (p?: { booking?: Project['booking'] } | null) => {
  const b = p?.booking;
  const id = b && typeof b === 'object' ? b._id : b;
  return id ? `/bookings/${id}` : '';
};

/** A creator's proposal, following the project once it is accepted. */
function proposalStatus(app: ProjectApplication, projectStatus?: string): [string, StatusTone] {
  const state = applicationState(app.status, projectStatus);
  if (state === 'submitted') return ['Sent', 'waiting'];
  if (state === 'declined') return ['Not selected', 'stopped'];
  if (state === 'withdrawn') return ['Withdrawn', 'stopped'];
  if (projectStatus === 'booked') return app.status === 'accepted' ? ['In Bookings', 'done'] : ['Not selected', 'stopped'];
  if (state === 'closed') return ['Closed', 'stopped'];
  if (projectStatus === 'awaiting_payment') return ['Awaiting payment', 'waiting'];
  if (projectStatus === 'in_progress') return ['In progress', 'action'];
  if (projectStatus === 'delivered') return ['Delivered', 'waiting'];
  if (projectStatus === 'completed') return ['Completed', 'done'];
  if (projectStatus === 'cancelled') return ['Cancelled', 'stopped'];
  return ['Accepted', 'done'];
}

/** Deadline as a short date ("23 Dec"), or "Passed". */
function shortDeadline(deadline?: string): string | null {
  const info = deadlineInfo(deadline);
  if (!info || !deadline) return null;
  if (info.passed) return 'Passed';
  return new Date(deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3 min-h-[48px] text-[15px]">
    <span className="text-gray-500 dark:text-[#71767b] shrink-0">{label}</span>
    <span className="min-w-0 text-right font-medium text-[#111827] dark:text-[#e7e9ea]">{children}</span>
  </div>
);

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

  // Screens
  const [isPostModalOpen, setIsPostModalOpen] = useState(false);
  const [applyProject, setApplyProject] = useState<Project | null>(null);
  const [detailsProject, setDetailsProject] = useState<Project | null>(null);
  const [proposalsProject, setProposalsProject] = useState<Project | null>(null);
  const [fundProject, setFundProject] = useState<Project | null>(null);
  const [approveProject, setApproveProject] = useState<Project | null>(null);
  const [submitProject, setSubmitProject] = useState<Project | null>(null);
  const [result, setResult] = useState<{ tone: ResultTone; title: string; line?: string; href?: string; action?: string } | null>(null);
  // Network fee for paying the project, quoted live by the server while the pay screen is open.
  const fundingFee = useNetworkFee(fundProject ? { for: 'project', id: fundProject._id } : null);

  // Proposals for the client's posts
  const [projectApplications, setProjectApplications] = useState<Record<string, ProjectApplication[]>>({});
  const [loadingApplicationsFor, setLoadingApplicationsFor] = useState<string | null>(null);

  // Action states
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [acceptingApplicationId, setAcceptingApplicationId] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [isLoadingWallet, setIsLoadingWallet] = useState(false);
  const [workLink, setWorkLink] = useState('');
  const [workNote, setWorkNote] = useState('');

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

  // The client's posts; for creators, the projects they were hired for (my/posted returns both) and their proposals.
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
    Promise.all([fetchExploreProjects(), fetchUserData()]).finally(() => setIsLoading(false));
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

  /** The signed-in creator's proposal for each project, so cards show its state instead of Submit proposal. */
  const applicationByProject = useMemo(() => {
    const map = new Map<string, ProjectApplication>();
    myApplications.forEach((a) => map.set(projectIdOf(a), a));
    return map;
  }, [myApplications]);
  /** Full project records (client populated) for projects this creator was hired for. */
  const hiredById = useMemo(() => {
    const map = new Map<string, Project>();
    myProjects.forEach((p) => map.set(String(p._id), p));
    return map;
  }, [myProjects]);
  const clientPosts = useMemo(() => myProjects.filter((p) => clientIdOf(p) === userId), [myProjects, userId]);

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

  // /projects/:id (e.g. from a client's profile) opens that opportunity once the list has it.
  const linkedId = useMemo(() => window.location.pathname.match(/^\/(?:projects|opportunities)\/([a-f0-9]{24})/i)?.[1] || '', []);
  const openedLinkRef = useRef(false);
  useEffect(() => {
    if (!linkedId || openedLinkRef.current) return;
    const hit = exploreProjects.find((p) => p._id === linkedId) || myProjects.find((p) => p._id === linkedId);
    if (!hit) return;
    openedLinkRef.current = true;
    setDetailsProject(hit);
    window.history.replaceState(window.history.state, '', `/projects${window.location.search}`);
  }, [linkedId, exploreProjects, myProjects]);

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('');
  };

  const goToLogin = () => {
    window.location.href = `/login?redirect=${encodeURIComponent('/projects')}`;
  };

  const showMyTab = () => {
    setDetailsProject(null);
    setActiveTab('my');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const done = (r: { tone: ResultTone; title: string; line?: string; href?: string; action?: string }) => {
    setResult(r);
    fetchUserData();
    fetchExploreProjects();
  };

  const serverError = (err: unknown, fallback: string, offline: string) => {
    const { message, reachedServer } = apiErrorMessage(err);
    return reachedServer ? message || fallback : offline;
  };

  // ----- Client: proposals -----
  const openProposals = async (project: Project) => {
    setActionError('');
    setProposalsProject(project);
    try {
      setLoadingApplicationsFor(project._id);
      const res = await projectService.getProjectApplications(project._id);
      setProjectApplications((prev) => ({ ...prev, [project._id]: res.data?.data?.applications || [] }));
    } catch {
      setActionError("Couldn't load proposals.");
    } finally {
      setLoadingApplicationsFor(null);
    }
  };

  const handleAcceptProposal = async (app: ProjectApplication) => {
    try {
      setAcceptingApplicationId(app._id);
      setActionError('');
      const res = await projectService.updateApplicationStatus(app._id, { status: 'accepted', reviewNotes: 'Accepted by client' });
      const booking = res.data?.data?.booking;
      setProposalsProject(null);
      done({
        tone: 'success',
        title: 'Moved to Bookings',
        line: `Fund escrow there so ${personName(app.creatorId).split(' ')[0] || 'the creator'} can start.`,
        href: booking?._id ? `/bookings/${booking._id}` : '/bookings',
        action: 'Open booking',
      });
    } catch (err) {
      setActionError(serverError(err, 'The proposal was not accepted.', 'No connection. Try again.'));
    } finally {
      setAcceptingApplicationId(null);
    }
  };

  // ----- Client: fund escrow -----
  // GET /wallet returns { data: { wallet: { availableBalance } } }. An unknown balance stays null (never shown as 0).
  const openFunding = async (project: Project) => {
    setActionError('');
    setFundProject(project);
    setIsLoadingWallet(true);
    try {
      const res = await api.get('/wallet');
      const avail = Number(res.data?.data?.wallet?.availableBalance);
      setWalletBalance(Number.isFinite(avail) ? Math.floor(avail * 100) / 100 : null);
    } catch {
      setWalletBalance(null);
    } finally {
      setIsLoadingWallet(false);
    }
  };

  const handlePayEscrow = async () => {
    if (!fundProject) return;
    const amount = fundProject.acceptedAmount ?? fundProject.budget?.min;
    try {
      setBusy(true);
      setActionError('');
      await projectService.payProject(fundProject._id);
      setFundProject(null);
      done({ tone: 'escrow', title: 'Payment held in escrow', line: `${formatMoney(amount, 'USDC')} is released when you approve the work.` });
    } catch (err) {
      setActionError(serverError(err, 'The payment was not made.', 'No connection. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  // ----- Client: approve and release -----
  const handleRelease = async () => {
    if (!approveProject) return;
    try {
      setBusy(true);
      setActionError('');
      await projectService.releaseProjectFunds(approveProject._id);
      setApproveProject(null);
      done({ tone: 'success', title: 'Payment released' });
    } catch (err) {
      setActionError(serverError(err, 'The payment was not released.', 'No connection. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  // ----- Creator: send the work as a share link -----
  const handleSubmitWork = async () => {
    if (!submitProject) return;
    const link = workLink.trim();
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(link)) {
      setActionError('Paste a link that starts with https://');
      return;
    }
    try {
      setBusy(true);
      setActionError('');
      await projectService.submitDeliverable(submitProject._id, { url: link, message: workNote.trim() || undefined });
      const client = clientName(submitProject).split(' ')[0] || 'The client';
      setSubmitProject(null);
      setWorkLink('');
      setWorkNote('');
      done({ tone: 'success', title: 'Work sent', line: `${client} reviews it next.` });
    } catch (err) {
      setActionError(serverError(err, 'Your work was not sent.', 'No connection. Your work was not sent.'));
    } finally {
      setBusy(false);
    }
  };

  // ----- Cards -----

  /** The next step for an open opportunity, depending on who is looking. */
  const exploreAction = (project: Project, full = false) => {
    const btn = full ? PRIMARY_BUTTON : CARD_PRIMARY;
    const sec = full ? PRIMARY_BUTTON : CARD_SECONDARY;
    if (applicationByProject.get(String(project._id))) {
      return (
        <button type="button" onClick={showMyTab} className={sec}>
          View proposal
        </button>
      );
    }
    if (user && clientIdOf(project) === userId) {
      return (
        <button type="button" onClick={showMyTab} className={sec}>
          Manage
        </button>
      );
    }
    if (!user) {
      return (
        <button type="button" onClick={goToLogin} className={btn}>
          Log in to apply
        </button>
      );
    }
    if (isClient) return null;
    return (
      <button
        type="button"
        onClick={() => {
          setDetailsProject(null);
          setApplyProject(project);
        }}
        className={btn}
      >
        Submit proposal
      </button>
    );
  };

  const factsFor = (project: Project, priceLabel = 'Budget', price?: string): Array<[string, React.ReactNode]> => {
    const deadline = shortDeadline(project.deadline);
    return [
      [priceLabel, price ?? budgetLabel(project.budget)],
      deadline ? ['Deadline', deadline] : ['Timing', timelineLabel(project.timeline) || 'Flexible'],
    ];
  };

  const renderExplore = (project: Project) => {
    const id = String(project._id);
    const app = applicationByProject.get(id);
    const mine = user && clientIdOf(project) === userId;
    const [label, tone]: [string, StatusTone] = app ? proposalStatus(app, project.status) : mine ? ['Your post', 'waiting'] : ['Open', 'action'];
    const action = exploreAction(project);
    return (
      <li key={id} className={CARD_OUTLINE}>
        <BookingCard
          testId="opportunity-card"
          label={formatCategory(project.category)}
          tone={tone}
          statusLabel={label}
          title={project.title}
          person={
            <span className="inline-flex items-baseline gap-1 min-w-0">
              <span className="truncate">{clientName(project)}</span>
              {clientVerified(project) && <VerifiedBadge size="sm" showTooltip={false} />}
            </span>
          }
          photo={project.clientId?.avatar ? getAvatarUrl(project.clientId.avatar) : undefined}
          photoName={clientName(project)}
          facts={factsFor(project)}
          onOpen={() => setDetailsProject(project)}
          footer={
            <div className={cn('grid gap-3', action ? 'grid-cols-2' : 'grid-cols-1')}>
              <button type="button" onClick={() => setDetailsProject(project)} className={CARD_SECONDARY}>
                Details
              </button>
              {action}
            </div>
          }
        />
      </li>
    );
  };

  const renderPost = (project: Project) => {
    const [label, tone] = POST_STATUS[project.status] || [formatCategory(project.status), 'stopped' as StatusTone];
    const creator = personName(project.selectedCreatorId);
    const count = proposalCount(project);
    const hired = !!project.acceptedAmount;
    const proposalsBtn = (cls: string) => (
      <button type="button" onClick={() => openProposals(project)} className={cls}>
        Proposals ({count})
      </button>
    );
    let footer: React.ReactNode;
    if (bookingHref(project)) {
      footer = (
        <div className="grid grid-cols-1">
          <a href={bookingHref(project)} className={CARD_PRIMARY} data-testid="open-booking">
            Open booking
          </a>
        </div>
      );
    } else if (project.status === 'awaiting_payment') {
      footer = (
        <div className="grid grid-cols-2 gap-3">
          {proposalsBtn(CARD_SECONDARY)}
          <button type="button" onClick={() => openFunding(project)} className={CARD_PRIMARY} data-testid="fund-escrow">
            Fund escrow
          </button>
        </div>
      );
    } else if (project.status === 'delivered') {
      footer = (
        <div className="grid grid-cols-2 gap-3">
          <a href={`/messages?user=${project.selectedCreatorId?._id || ''}`} className={CARD_SECONDARY}>
            Message
          </a>
          <button
            type="button"
            onClick={() => {
              setActionError('');
              setApproveProject(project);
            }}
            className={CARD_PRIMARY}
          >
            Review work
          </button>
        </div>
      );
    } else if (project.status === 'open') {
      footer = <div className="grid grid-cols-1">{proposalsBtn(CARD_PRIMARY)}</div>;
    } else if (project.selectedCreatorId?._id) {
      footer = (
        <div className="grid">
          <a href={`/messages?user=${project.selectedCreatorId._id}`} className={CARD_PRIMARY}>
            Message {creator.split(' ')[0] || 'creator'}
          </a>
        </div>
      );
    }
    return (
      <li key={project._id} className={CARD_OUTLINE}>
        <BookingCard
          testId="my-post"
          label={formatCategory(project.category)}
          tone={tone}
          statusLabel={label}
          title={project.title}
          person={creator || `${count} ${count === 1 ? 'proposal' : 'proposals'}`}
          photo={project.selectedCreatorId?.avatar ? getAvatarUrl(project.selectedCreatorId.avatar) : undefined}
          photoName={creator || project.title}
          facts={factsFor(project, hired ? 'You pay' : 'Budget', hired ? formatMoney(project.acceptedAmount, 'USDC') : undefined)}
          onOpen={() => setDetailsProject(project)}
          footer={footer}
        />
      </li>
    );
  };

  const renderProposal = (app: ProjectApplication) => {
    const ref = typeof app.projectId === 'object' ? app.projectId : null;
    const proj = (ref && hiredById.get(String(ref._id))) || ref;
    const [label, tone] = proposalStatus(app, proj?.status);
    const clientId = proj ? clientIdOf(proj) : '';
    const client = proj ? clientName(proj) : '';
    const canSubmit = app.status === 'accepted' && proj?.status === 'in_progress';
    const booked = app.status === 'accepted' ? bookingHref(proj) : '';
    const message = clientId ? (
      <a href={`/messages?user=${clientId}`} className={canSubmit ? CARD_SECONDARY : CARD_PRIMARY}>
        {canSubmit ? 'Message' : `Message ${client.split(' ')[0] || 'client'}`}
      </a>
    ) : null;
    return (
      <li key={app._id} className={CARD_OUTLINE}>
        <BookingCard
          testId="my-proposal"
          label={proj ? formatCategory(proj.category) : 'Proposal'}
          tone={tone}
          statusLabel={label}
          title={proj?.title || 'Opportunity no longer available'}
          person={client || (app.createdAt ? `Sent ${timeAgo(app.createdAt)}` : 'Client')}
          photo={proj && typeof proj.clientId === 'object' && proj.clientId?.avatar ? getAvatarUrl(proj.clientId.avatar) : undefined}
          photoName={client || proj?.title}
          facts={[
            ['Your quote', formatMoney(app.proposedBudget?.amount, app.proposedBudget?.currency || 'USDC')],
            ['Turnaround', app.proposedTimeline],
          ]}
          onOpen={proj ? () => setDetailsProject(proj as Project) : undefined}
          footer={
            booked ? (
              <div className="grid grid-cols-1">
                <a href={booked} className={CARD_PRIMARY} data-testid="open-booking">
                  Open booking
                </a>
              </div>
            ) : canSubmit ? (
              <div className="grid grid-cols-2 gap-3">
                {message}
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setSubmitProject(proj as Project);
                  }}
                  className={CARD_PRIMARY}
                >
                  Submit work
                </button>
              </div>
            ) : message ? (
              <div className="grid">{message}</div>
            ) : undefined
          }
        />
      </li>
    );
  };

  const empty = (title: string, action?: React.ReactNode) => (
    <div className="py-20 text-center">
      <p className="text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{title}</p>
      {action && <div className="mt-5 max-w-[260px] mx-auto">{action}</div>}
    </div>
  );

  const LIST = 'flex flex-col gap-3 pt-2';
  const tabBtn = (active: boolean) =>
    cn(
      'h-[40px] px-4 rounded-full text-[15px] font-medium whitespace-nowrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 transition-colors',
      active ? 'bg-[#9747FF] text-white' : 'text-gray-600 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06]'
    );

  const d = detailsProject;
  const dApp = d ? applicationByProject.get(String(d._id)) : undefined;
  const doneButton = (close: () => void) => (
    <button type="button" onClick={close} className={PRIMARY_BUTTON}>
      Done
    </button>
  );
  // Only offer an action that still applies (send a proposal / log in); otherwise just Done.
  const canAct = !!d && d.status === 'open' && !dApp && !(user && clientIdOf(d) === userId);
  const dBooking = d && (!dApp || dApp.status === 'accepted') && (clientIdOf(d) === userId || dApp) ? bookingHref(d) : '';
  const detailsFooter = d
    ? dBooking
      ? (
          <a href={dBooking} className={PRIMARY_BUTTON}>
            Open booking
          </a>
        )
      : (canAct && exploreAction(d, true)) || doneButton(() => setDetailsProject(null))
    : undefined;
  const fundAmount = fundProject ? fundProject.acceptedAmount ?? fundProject.budget?.min : 0;
  const fundTotal = fundingFee.quote ? fundingFee.quote.total : null;
  const short = walletBalance !== null && fundTotal !== null && walletBalance < fundTotal;
  const deliveredLink = approveProject?.attachments?.length ? approveProject.attachments[approveProject.attachments.length - 1].url : '';
  const proposals = proposalsProject ? projectApplications[proposalsProject._id] || [] : [];

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <section aria-label="Opportunities" className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto px-1 lg:px-0 pb-16 flex flex-col">
          {/* Title + post */}
          <div className="flex items-center justify-between gap-3 pt-2">
            <h1 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] lg:text-[30px] lg:font-normal">Opportunities</h1>
            {!isCreator && (
              <button
                type="button"
                onClick={() => (user ? setIsPostModalOpen(true) : goToLogin())}
                className="h-[40px] px-4 rounded-full bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
              >
                Post
              </button>
            )}
          </div>

          {/* Tabs */}
          {user && (
            <div role="group" aria-label="Opportunities view" className="mt-4 flex items-center gap-2">
              <button type="button" aria-pressed={activeTab === 'explore'} onClick={() => setActiveTab('explore')} className={tabBtn(activeTab === 'explore')}>
                Open
              </button>
              <button type="button" aria-pressed={activeTab === 'my'} onClick={() => setActiveTab('my')} className={tabBtn(activeTab === 'my')}>
                {isClient ? 'My posts' : 'My proposals'}
              </button>
            </div>
          )}

          {/* Search and category: only when there are opportunities to filter */}
          {activeTab === 'explore' && !isLoading && !exploreError && exploreProjects.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center gap-3">
                <label className="relative flex-1 min-w-0">
                  <span className="sr-only">Search opportunities</span>
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400 pointer-events-none" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search"
                    className="w-full h-[48px] pl-11 pr-10 rounded-full bg-white dark:bg-[#202327] border-0 text-[16px] text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-500 outline-none focus:outline-none focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden dark:placeholder:text-[#71767b]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 cursor-pointer dark:hover:text-[#e7e9ea]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </label>
                {sortOptions.length > 1 && (
                  <label className="shrink-0">
                    <span className="sr-only">Sort opportunities</span>
                    <select
                      value={effectiveSort}
                      onChange={(e) => setSort(e.target.value as OpportunitySort)}
                      className="h-[48px] bg-transparent border-0 text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea] outline-none focus:outline-none cursor-pointer"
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
                <div role="group" aria-label="Filter by category" className="mt-3 -mx-1 px-1 flex gap-2 overflow-x-auto no-scrollbar" style={{ scrollbarWidth: 'none' }}>
                  {[{ slug: '', label: 'All' }, ...categoryChips].map((c) => {
                    const active = selectedCategory === c.slug;
                    return (
                      <button
                        key={c.slug || 'all'}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedCategory(active && c.slug ? '' : c.slug)}
                        className={cn(
                          'shrink-0 h-[36px] px-3.5 rounded-full text-[14px] font-medium whitespace-nowrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 transition-colors',
                          active ? 'bg-[#9747FF] text-white' : 'border border-[#d5d8dd] dark:border-[#2f3336] text-gray-700 dark:text-[#e7e9ea]'
                        )}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {hasFilters && (
                <div className="mt-2 flex items-center justify-between min-h-[36px] text-[14px]">
                  <span className="text-gray-500 dark:text-[#71767b]" aria-live="polite">
                    {results.length} of {exploreProjects.length}
                  </span>
                  <button type="button" onClick={clearFilters} className="font-medium text-[#9747FF] cursor-pointer">
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}

          {/* List */}
          <div className="mt-2">
            {isLoading ? (
              <CardListSkeleton />
            ) : activeTab === 'my' ? (
              isClient ? (
                clientPosts.length === 0 ? (
                  empty(
                    'No posts yet',
                    <button type="button" onClick={() => setIsPostModalOpen(true)} className={PRIMARY_BUTTON}>
                      Post an opportunity
                    </button>
                  )
                ) : (
                  <ul className={LIST}>{clientPosts.map(renderPost)}</ul>
                )
              ) : myApplications.length === 0 ? (
                empty(
                  'No proposals yet',
                  <button type="button" onClick={() => setActiveTab('explore')} className={PRIMARY_BUTTON}>
                    Browse opportunities
                  </button>
                )
              ) : (
                <ul className={LIST}>{myApplications.map(renderProposal)}</ul>
              )
            ) : exploreError ? (
              <div role="alert">
                {empty(
                  "Couldn't load opportunities",
                  <button type="button" onClick={retryExplore} className={PRIMARY_BUTTON}>
                    Try again
                  </button>
                )}
              </div>
            ) : results.length === 0 ? (
              exploreProjects.length > 0 ? (
                empty(
                  'Nothing matches',
                  <button type="button" onClick={clearFilters} className={PRIMARY_BUTTON}>
                    Clear filters
                  </button>
                )
              ) : (
                empty(
                  'No open opportunities right now',
                  !isCreator ? (
                    <button type="button" onClick={() => (user ? setIsPostModalOpen(true) : goToLogin())} className={PRIMARY_BUTTON}>
                      Post an opportunity
                    </button>
                  ) : undefined
                )
              )
            ) : (
              <ul className={LIST}>{results.map(renderExplore)}</ul>
            )}
          </div>
        </section>

        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>

      {/* Opportunity details */}
      <ActionScreen open={!!d} onClose={() => setDetailsProject(null)} title="Opportunity" testId="opportunity-details" footer={detailsFooter}>
        {d && (
          <>
            <p className="text-[14px] text-gray-500 dark:text-[#71767b]">
              {formatCategory(d.category)}
              {d.createdAt && <> · Posted {timeAgo(d.createdAt)}</>}
            </p>
            <h2 className="mt-1 text-[22px] leading-snug font-semibold text-[#111827] dark:text-[#e7e9ea] break-words">{d.title}</h2>
            <div className="mt-4 flex items-center gap-3 min-w-0">
              <Avatar src={typeof d.clientId === 'object' && d.clientId?.avatar ? getAvatarUrl(d.clientId.avatar) : undefined} name={clientName(d)} size={40} />
              <span className="min-w-0">
                <span className="flex items-baseline gap-1 min-w-0">
                  {clientIdOf(d) ? (
                    <a href={`/client/${clientIdOf(d)}`} className="text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea] truncate hover:underline" data-testid="client-link">{clientName(d)}</a>
                  ) : (
                    <span className="text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea] truncate">{clientName(d)}</span>
                  )}
                  {clientVerified(d) && <VerifiedBadge size="sm" showTooltip={false} />}
                </span>
                {clientTrackRecord(d) && (
                  <span className="block text-[13px] text-gray-500 dark:text-[#71767b]" data-testid="client-record">{clientTrackRecord(d)}</span>
                )}
              </span>
            </div>
            <p className="mt-5 text-[15px] leading-relaxed whitespace-pre-line text-[#111827] dark:text-[#e7e9ea]">{d.description}</p>
            <div className="mt-5">
              <Row label="Budget">
                {budgetLabel(d.budget)}
                {d.budget?.negotiable && <span className="font-normal text-gray-500 dark:text-[#71767b]"> · negotiable</span>}
              </Row>
              {d.timeline && <Row label="Timing">{timelineLabel(d.timeline)}</Row>}
              {deadlineInfo(d.deadline) && <Row label="Deadline">{deadlineInfo(d.deadline)!.text.replace(/^Due /, '')}</Row>}
              <Row label="Proposals">{proposalCount(d)}</Row>
              {dApp && <Row label="Your quote">{formatMoney(dApp.proposedBudget?.amount, dApp.proposedBudget?.currency || 'USDC')}</Row>}
            </div>
            {d.deliverables && d.deliverables.length > 0 && (
              <div className="mt-5">
                <p className="text-[13px] text-gray-500 dark:text-[#71767b]">Deliverables</p>
                <ul className="mt-1 list-disc pl-5 text-[15px] text-[#111827] dark:text-[#e7e9ea] space-y-0.5">
                  {d.deliverables.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            {d.skillsRequired && d.skillsRequired.length > 0 && (
              <p className="mt-4 text-[15px] text-[#111827] dark:text-[#e7e9ea]">
                <span className="text-gray-500 dark:text-[#71767b]">Skills: </span>
                {d.skillsRequired.join(', ')}
              </p>
            )}
          </>
        )}
      </ActionScreen>

      {/* Client: proposals for a post */}
      <ActionScreen open={!!proposalsProject} onClose={() => setProposalsProject(null)} title="Proposals" testId="proposals-screen" footer={doneButton(() => setProposalsProject(null))}>
        {proposalsProject && loadingApplicationsFor === proposalsProject._id ? (
          <div className="py-12 flex justify-center">
            <Spinner size="sm" variant="primary" />
          </div>
        ) : proposals.length === 0 ? (
          <p className="py-10 text-center text-[15px] text-gray-500 dark:text-[#71767b]">No proposals yet.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {proposals.map((app) => {
              const name = personName(app.creatorId) || 'Creator';
              const creatorId = app.creatorId?._id || app.creatorId?.id;
              const canAccept = app.status === 'pending' && proposalsProject?.status === 'open';
              const [label] = proposalStatus(app, proposalsProject?.status);
              return (
                <li key={app._id} className="py-2" data-testid="proposal">
                  <div className="flex items-center gap-3">
                    <a href={creatorId ? `/creator/${creatorId}` : undefined} aria-label={`${name}'s profile`} className="shrink-0">
                      <Avatar src={app.creatorId?.avatar ? getAvatarUrl(app.creatorId.avatar) : undefined} name={name} size={44} />
                    </a>
                    <div className="flex-1 min-w-0">
                      <p className="flex items-baseline gap-1 text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea] min-w-0">
                        <a href={creatorId ? `/creator/${creatorId}` : undefined} className="truncate hover:underline" data-testid="proposal-profile">{name}</a>
                        {app.creatorId?.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
                      </p>
                      <p className="text-[14px] text-gray-500 dark:text-[#71767b] truncate">
                        {formatMoney(app.proposedBudget?.amount, app.proposedBudget?.currency || 'USDC')} · {app.proposedTimeline}
                      </p>
                    </div>
                    {!canAccept && <span className="text-[13px] text-gray-500 dark:text-[#71767b] shrink-0">{label}</span>}
                  </div>
                  <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-line text-[#111827] dark:text-[#e7e9ea]">{app.coverLetter}</p>
                  {(app.portfolioLinks || []).map((l, i) => (
                    <MenuRow key={i} icon={Link21} label={l.url.replace(/^https?:\/\//, '').split('/')[0]} href={l.url} />
                  ))}
                  <div className={cn('mt-3 grid gap-3', canAccept ? 'grid-cols-2' : 'grid-cols-1')}>
                    {creatorId && (
                      <a href={`/messages?user=${creatorId}`} className={CARD_SECONDARY}>
                        <Messages2 size={18} color="currentColor" variant="Linear" className="mr-1.5" />
                        Message
                      </a>
                    )}
                    {canAccept && (
                      <button
                        type="button"
                        disabled={!!acceptingApplicationId}
                        onClick={() => handleAcceptProposal(app)}
                        className={CARD_PRIMARY}
                      >
                        {acceptingApplicationId === app._id ? <Spinner size="sm" variant="white" /> : 'Accept'}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {actionError && <ErrorLine>{actionError}</ErrorLine>}
      </ActionScreen>

      {/* Client: fund escrow. The client pays the price plus the quoted network fee; the platform's share comes out of the creator's payout. */}
      <ActionScreen
        open={!!fundProject}
        onClose={() => setFundProject(null)}
        title="Fund escrow"
        busy={busy}
        testId="funding-screen"
        footer={
          <button type="button" onClick={handlePayEscrow} disabled={busy || isLoadingWallet || short || fundTotal === null} className={PRIMARY_BUTTON} data-testid="pay-button">
            {(busy || (fundTotal === null && fundingFee.loading)) && <Spinner size="sm" variant="white" />}
            {fundTotal !== null ? `Pay ${formatFee(fundTotal)}` : fundingFee.loading ? null : 'Pay'}
          </button>
        }
      >
        <div className="flex flex-col items-center text-center pt-4 pb-6">
          <p className="text-[40px] leading-none font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea]">{fundTotal !== null ? formatFee(fundTotal) : formatMoney(fundAmount, 'USDC')}</p>
          <p className="mt-3 text-[15px] text-gray-500 dark:text-[#71767b]">Held until you approve the work.</p>
        </div>
        <Row label="Price">{formatMoney(fundAmount, 'USDC')}</Row>
        <Row label="Network fee">
          <span aria-live="polite" data-testid="network-fee">{fundingFee.quote ? formatFee(fundingFee.quote.networkFee) : fundingFee.loading ? 'Checking…' : '—'}</span>
        </Row>
        <Row label="Your balance">
          <span aria-live="polite">{isLoadingWallet ? 'Checking…' : walletBalance !== null ? formatMoney(walletBalance, 'USDC') : 'Unavailable'}</span>
        </Row>
        {short && (
          <p className="mt-4 text-[14px] text-amber-700 dark:text-amber-400">
            You need {formatMoney(Math.ceil(((fundTotal ?? fundAmount ?? 0) - (walletBalance || 0)) * 100) / 100, 'USDC')} more.{' '}
            <a href="/wallet" className="font-medium text-[#9747FF] underline">
              Add funds
            </a>
          </p>
        )}
        {fundingFee.error && !fundingFee.loading && (
          <ErrorLine>
            {fundingFee.error}{' '}
            <button type="button" onClick={fundingFee.retry} className="underline cursor-pointer">Try again</button>
          </ErrorLine>
        )}
        {actionError && <ErrorLine>{actionError}</ErrorLine>}
      </ActionScreen>

      {/* Client: review delivered work and release */}
      <ActionScreen
        open={!!approveProject}
        onClose={() => setApproveProject(null)}
        title="Review work"
        busy={busy}
        testId="approve-screen"
        footer={
          <button type="button" onClick={handleRelease} disabled={busy} className={PRIMARY_BUTTON}>
            {busy && <Spinner size="sm" variant="white" />}
            Approve and release {formatMoney(approveProject?.acceptedAmount, 'USDC')}
          </button>
        }
      >
        {deliveredLink ? (
          <MenuRow icon={Link21} label={deliveredLink.replace(/^https?:\/\//, '').split('/')[0]} href={deliveredLink} testId="delivered-link" />
        ) : (
          <p className="text-[15px] text-gray-500 dark:text-[#71767b]">The work was delivered. Ask the creator for the link if you can’t find it.</p>
        )}
        <p className="mt-4 text-[15px] text-gray-500 dark:text-[#71767b]">
          Approving pays {personName(approveProject?.selectedCreatorId).split(' ')[0] || 'the creator'}. This can’t be undone.
        </p>
        {actionError && <ErrorLine>{actionError}</ErrorLine>}
      </ActionScreen>

      {/* Creator: send the work */}
      <ActionScreen
        open={!!submitProject}
        onClose={() => setSubmitProject(null)}
        title="Send work"
        busy={busy}
        testId="submit-screen"
        footer={
          <button type="button" onClick={handleSubmitWork} disabled={busy} className={PRIMARY_BUTTON}>
            {busy && <Spinner size="sm" variant="white" />}
            Send work
          </button>
        }
      >
        <p className="text-[15px] text-gray-500 dark:text-[#71767b]">Upload your files to Google Drive or Dropbox, then paste the share link.</p>
        <div className="mt-6 flex flex-col gap-6">
          <Input
            variant="line"
            type="url"
            inputMode="url"
            placeholder="https://drive.google.com/…"
            value={workLink}
            onChange={(e) => setWorkLink(e.target.value)}
            className="h-[44px] text-[16px]"
            aria-label="Link"
          />
          <Textarea
            variant="line"
            rows={3}
            placeholder="Short note (optional)"
            value={workNote}
            onChange={(e) => setWorkNote(e.target.value)}
            className="text-[16px] resize-none"
            aria-label="Note"
          />
        </div>
        {actionError && <ErrorLine>{actionError}</ErrorLine>}
      </ActionScreen>

      {/* Result (after the server confirms) */}
      <ActionScreen
        open={!!result}
        onClose={() => setResult(null)}
        title=""
        center
        footer={
          result?.href ? (
            <a href={result.href} className={PRIMARY_BUTTON} data-testid="result-done">
              {result.action || 'Open'}
            </a>
          ) : (
            <button type="button" onClick={() => setResult(null)} className={PRIMARY_BUTTON} data-testid="result-done">
              Done
            </button>
          )
        }
      >
        {result && <ResultView tone={result.tone} title={result.title} line={result.line} />}
      </ActionScreen>

      <PostOpportunityModal
        isOpen={isPostModalOpen}
        onClose={() => setIsPostModalOpen(false)}
        onSuccess={() => {
          fetchUserData();
          fetchExploreProjects();
          setActiveTab('my');
        }}
      />

      {applyProject && (
        <ApplyOpportunityModal
          isOpen={!!applyProject}
          onClose={() => setApplyProject(null)}
          project={applyProject}
          onSuccess={() => {
            fetchExploreProjects();
            fetchUserData();
          }}
        />
      )}
    </div>
  );
}
