import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { ConfirmationModal } from '@/components/modals/ConfirmationModal';
import { NewBookingModal } from '@/components/booking/NewBookingModal';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/contexts/AuthContext';
import { isSameAccount } from '@/lib/ownership';
import { getAvatarUrl } from '@/lib/imageUrl';
import { bookingWorkflowService, mergeBookingWithWorkflow, type BookingWorkflowItem } from '@/lib/bookingWorkflow';
import { BookingStatusPill } from '@/components/booking/BookingStatusPill';
import {
  actionHref,
  bookingRole,
  bookingTiming,
  canCancel,
  escrowView,
  formatMoney,
  priceForRole,
  sortBookings,
  statusView,
} from '@/lib/bookingStatus';
import { formatCategory } from '@/lib/formatCategory';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import { MoreVertical, MessageSquare } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar, RailSection, RailStat, RailText, RailLink } from '@/components/layout/Rail';

interface CreatorInfo {
  id: string;
  name: string;
  avatar?: string;
  category?: string | string[];
  isVerified?: boolean;
}

const BUTTON_BASE =
  'relative inline-flex items-center justify-center gap-1.5 h-[44px] px-4 rounded-[10px] text-[15px] font-semibold whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';
const PRIMARY_BUTTON = `${BUTTON_BASE} bg-[#9747FF] hover:bg-[#8534f0] text-white`;
const SECONDARY_BUTTON = `${BUTTON_BASE} border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.05]`;

const PAGE_SIZE = 100;

export function Bookings() {
  const { user } = useAuth();
  useSEO({ title: 'Bookings', noindex: true });
  const userId = String(user?.id || (user as { _id?: string } | null)?._id || '');
  const [bookings, setBookings] = useState<BookingWorkflowItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // New Booking Modal (triggered by URL ?creator=...)
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [selectedCreator, setSelectedCreator] = useState<CreatorInfo | null>(null);

  // Cancel Booking Modal
  const [cancellingBooking, setCancellingBooking] = useState<BookingWorkflowItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  const fetchBookings = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(false);
      const res = await api.get('/bookings', { params: { limit: PAGE_SIZE } });
      const list = (res.data?.data?.bookings || []).map(mergeBookingWithWorkflow);
      setBookings(list);
      setTotal(res.data?.data?.pagination?.total ?? list.length);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchCreatorAndOpenModal = useCallback(
    async (creatorId: string) => {
      try {
        // Invariant: Never allow self-booking
        if (user && isSameAccount(user, { id: creatorId, _id: creatorId })) {
          toast.error('You cannot book your own account for a creative project.');
          return;
        }

        const response = await api.get(`/creators/${creatorId}`);
        const creator = response.data.data?.creator;
        if (creator) {
          if (isSameAccount(user, creator)) {
            toast.error('You cannot book your own account for a creative project.');
            return;
          }

          setSelectedCreator({
            id: creator.id || creator._id,
            name: creator.name || `${creator.firstName || ''} ${creator.lastName || ''}`.trim() || 'Creator',
            avatar: creator.avatar,
            category: creator.category,
            isVerified: creator.isVerified,
          });
          setIsBookingModalOpen(true);
        }
      } catch {
        toast.error("We couldn't load creator details right now.");
      }
    },
    [user]
  );

  // Check for creator query param in URL on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const creatorId = params.get('creator');
    if (creatorId) {
      fetchCreatorAndOpenModal(creatorId);
      const url = new URL(window.location.href);
      url.searchParams.delete('creator');
      window.history.replaceState({}, '', url);
    }
    // Run once on mount, as before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleConfirmCancel = async () => {
    if (!cancellingBooking) return;
    try {
      setIsCancelling(true);
      await bookingWorkflowService.cancelBooking(cancellingBooking._id, cancelReason.trim() || 'Cancelled by user');
      toast.success('Booking cancelled.');
      setCancellingBooking(null);
      fetchBookings();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Couldn't cancel this booking. Please try again.");
    } finally {
      setIsCancelling(false);
    }
  };

  const roleOf = useCallback((b: BookingWorkflowItem) => bookingRole(b, userId), [userId]);
  const sorted = useMemo(() => sortBookings(bookings, roleOf), [bookings, roleOf]);

  // Display-only filter opened from the wallet ("View bookings"): bookings whose payment is still held in escrow.
  const [fundedOnly, setFundedOnly] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'active'
  );
  const visible = useMemo(() => (fundedOnly ? sorted.filter((b) => b.paymentStatus === 'paid') : sorted), [sorted, fundedOnly]);
  const showAllBookings = () => {
    setFundedOnly(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('view');
    window.history.replaceState({}, '', url);
  };

  // Overview: counts and escrow, using the same rule as the wallet (paid bookings that are confirmed,
  // in progress or delivered).
  const overview = useMemo(() => {
    let needsAction = 0;
    let active = 0;
    let completed = 0;
    let heldAsClient = 0;
    let incomingAsCreator = 0;
    bookings.forEach((b) => {
      const role = roleOf(b);
      const v = statusView(b, role);
      if (v.tone === 'action' && v.action !== 'leave-review') needsAction++;
      if (['confirmed', 'in_progress', 'delivered'].includes(b.status)) active++;
      if (b.status === 'completed') completed++;
      if (b.paymentStatus === 'paid' && ['confirmed', 'in_progress', 'delivered'].includes(b.status)) {
        if (role === 'client') heldAsClient += b.amount || 0;
        if (role === 'creator') incomingAsCreator += b.creatorAmount ?? b.amount ?? 0;
      }
    });
    return { needsAction, active, completed, heldAsClient, incomingAsCreator };
  }, [bookings, roleOf]);

  const renderBooking = (b: BookingWorkflowItem) => {
    const role = roleOf(b);
    const other = role === 'client' ? b.creator : b.client;
    const otherName = other?.name || (role === 'client' ? 'Creator' : 'Client');
    const view = statusView(b, role);
    const price = priceForRole(b, role);
    const timing = bookingTiming(b);
    const escrow = escrowView(b, role);
    const titleId = `booking-title-${b._id}`;
    const href = `/bookings/${b._id}`;
    const showCancel = canCancel(b) && (role === 'client' || role === 'creator');

    return (
      <li key={b._id}>
        <article aria-labelledby={titleId} className="p-4 sm:p-5" data-testid="booking-card">
          {/* Who */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-full overflow-hidden bg-gray-200 dark:bg-gray-700 shrink-0 flex items-center justify-center text-[15px] font-semibold text-gray-700 dark:text-gray-200">
                {other?.avatar ? (
                  <img src={getAvatarUrl(other.avatar)} alt="" className="w-full h-full object-cover" />
                ) : (
                  otherName.charAt(0).toUpperCase()
                )}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[15px] font-semibold text-gray-900 dark:text-gray-100 min-w-0">
                  <span className="truncate">{otherName}</span>
                  {other?.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
                </p>
                <p className="text-[14px] text-gray-500 dark:text-gray-400 truncate">
                  {role === 'client' ? 'Creator' : role === 'creator' ? 'Client' : 'Booking'}
                  {b.category ? ` · ${formatCategory(b.category)}` : ''}
                </p>
              </div>
            </div>
            <BookingStatusPill label={view.label} tone={view.tone} />
          </div>

          {/* What */}
          <h2 id={titleId} className="mt-3 text-[17px] font-semibold text-gray-900 dark:text-gray-100 leading-snug">
            <a href={href} className="hover:text-[#9747FF] outline-none focus-visible:underline focus-visible:decoration-2 focus-visible:decoration-[#9747FF]">
              {b.serviceTitle}
            </a>
          </h2>

          {/* Next step */}
          {view.next && (
            <p className={cn('mt-1 text-[15px] leading-snug', view.tone === 'action' ? 'text-gray-900 dark:text-gray-100' : 'text-gray-600 dark:text-gray-400')}>
              {view.next}
            </p>
          )}

          {/* Key facts */}
          <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-gray-600 dark:text-gray-400">
            <div className="flex gap-1">
              <dt>{price.label}</dt>
              <dd className="font-semibold text-gray-900 dark:text-gray-100">{price.value}</dd>
            </div>
            {timing.text && (
              <div>
                <dt className="sr-only">Timing</dt>
                <dd className={cn(timing.overdue && 'text-rose-700 dark:text-rose-300 font-medium')}>{timing.text}</dd>
              </div>
            )}
            <div className="flex gap-1">
              <dt className="sr-only">Payment</dt>
              <dd>{escrow.label}</dd>
            </div>
          </dl>

          {/* Actions */}
          <div className="mt-3 pt-3 border-t border-[#DADDE1] dark:border-[#2f3032] flex items-center gap-2">
            {view.action ? (
              <a href={actionHref(b, view.action)} className={cn(PRIMARY_BUTTON, 'flex-1 sm:flex-none')}>
                {view.actionLabel}
              </a>
            ) : (
              <a href={href} className={cn(SECONDARY_BUTTON, 'flex-1 sm:flex-none')}>
                View booking
              </a>
            )}
            {other?._id && (
              <a href={`/messages?user=${other._id}`} className={SECONDARY_BUTTON} aria-label={`Message ${otherName}`}>
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Message</span>
              </a>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="ml-auto w-[44px] h-[44px] shrink-0 flex items-center justify-center rounded-[10px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
                  aria-label={`More options for ${b.serviceTitle}`}
                >
                  <MoreVertical className="w-5 h-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] rounded-xl shadow-md p-1 min-w-[190px]"
              >
                <DropdownMenuItem onSelect={() => (window.location.href = href)} className="text-[15px] min-h-[40px] cursor-pointer">
                  Open booking
                </DropdownMenuItem>
                {role === 'client' && b.creator?._id && (
                  <DropdownMenuItem
                    onSelect={() => (window.location.href = `/creators/${b.creator._id}`)}
                    className="text-[15px] min-h-[40px] cursor-pointer"
                  >
                    View creator profile
                  </DropdownMenuItem>
                )}
                {showCancel && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setCancelReason('');
                      setCancellingBooking(b);
                    }}
                    className="text-[15px] min-h-[40px] text-rose-600 cursor-pointer"
                  >
                    {role === 'creator' && b.status === 'pending' ? 'Cancel request' : 'Cancel booking'}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </article>
      </li>
    );
  };

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: profile summary & primary navigation */}
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        {/* CENTRE: bookings */}
        <section aria-label="Bookings" className="col-span-1 lg:col-span-9 xl:col-span-6 w-full max-w-[680px] mx-auto flex flex-col pb-16">
          <div className="-mx-3 sm:mx-0 bg-white dark:bg-[#18191a] border-y sm:border border-[#DADDE1] dark:border-[#2f3032] sm:rounded-t-xl px-4 pt-4 pb-3">
            <div className="flex items-baseline justify-between gap-3">
              <h1 className="text-[22px] sm:text-[24px] font-bold text-gray-900 dark:text-gray-100">Bookings</h1>
              {!isLoading && !loadError && bookings.length > 0 && (
                <p className="text-[14px] text-gray-500 dark:text-gray-400" aria-live="polite">
                  {overview.needsAction > 0
                    ? `${overview.needsAction} ${overview.needsAction === 1 ? 'needs' : 'need'} your action`
                    : `${total} ${total === 1 ? 'booking' : 'bookings'}`}
                </p>
              )}
            </div>
            {/* Escrow summary for small screens (the rail shows it on wide screens) */}
            {!isLoading && !loadError && (overview.heldAsClient > 0 || overview.incomingAsCreator > 0) && (
              <p className="xl:hidden mt-1 text-[14px] text-gray-600 dark:text-gray-400">
                {overview.heldAsClient > 0 && <>Held in escrow: <strong className="font-semibold text-gray-900 dark:text-gray-100">{formatMoney(overview.heldAsClient)}</strong>. </>}
                {overview.incomingAsCreator > 0 && <>Due to you on approval: <strong className="font-semibold text-gray-900 dark:text-gray-100">{formatMoney(overview.incomingAsCreator)}</strong>. </>}
                <a href="/wallet" className="text-[#9747FF] font-medium hover:underline">View in wallet</a>
              </p>
            )}
          </div>

          <div className="-mx-3 sm:mx-0 bg-white dark:bg-[#18191a] border-b sm:border-x border-[#DADDE1] dark:border-[#2f3032] sm:rounded-b-xl">
            {isLoading ? (
              <div className="py-24 flex items-center justify-center">
                <Spinner size="md" variant="primary" />
              </div>
            ) : loadError ? (
              <div className="py-16 px-6 text-center" role="alert">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">Bookings could not be loaded</p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400">Check your connection and try again.</p>
                <button type="button" onClick={fetchBookings} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                  Try again
                </button>
              </div>
            ) : fundedOnly && sorted.length > 0 && visible.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">No funds are held in escrow right now</p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400">None of your bookings has a payment waiting to be released or refunded.</p>
                <button type="button" onClick={showAllBookings} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                  Show all bookings
                </button>
              </div>
            ) : sorted.length === 0 ? (
              <div className="py-16 px-6 text-center">
                <p className="text-[16px] font-semibold text-gray-900 dark:text-gray-100">No bookings yet</p>
                <p className="mt-1 text-[15px] text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                  {user?.role === 'creator'
                    ? 'When a client books you, the request appears here for you to accept, decline or price.'
                    : 'Book a creator and your request appears here. You only pay, into escrow, after they accept.'}
                </p>
                <a href={user?.role === 'creator' ? '/projects' : '/creators'} className={cn(PRIMARY_BUTTON, 'mt-4')}>
                  {user?.role === 'creator' ? 'Browse opportunities' : 'Find a creator'}
                </a>
              </div>
            ) : (
              <>
                {fundedOnly && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#DADDE1] dark:border-[#2f3032] bg-[#9747FF]/[0.04]">
                    <p className="text-[14px] text-gray-700 dark:text-gray-300">
                      Showing {visible.length} {visible.length === 1 ? 'booking' : 'bookings'} with funds held in escrow
                    </p>
                    <button
                      type="button"
                      onClick={showAllBookings}
                      className="min-h-[40px] px-2 rounded-[8px] text-[14px] font-semibold text-[#9747FF] hover:bg-[#9747FF]/10 cursor-pointer"
                    >
                      Show all bookings
                    </button>
                  </div>
                )}
                <ul className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">{visible.map(renderBooking)}</ul>
                {total > bookings.length && (
                  <p className="px-4 py-3 text-[14px] text-gray-500 dark:text-gray-400 border-t border-[#DADDE1] dark:border-[#2f3032]">
                    Showing your {bookings.length} most recent bookings of {total}.
                  </p>
                )}
              </>
            )}
          </div>
        </section>

        {/* RIGHT: overview and where the money is */}
        <aside className="hidden xl:flex flex-col gap-6 xl:col-span-3 sticky top-20">
          <RailSection title="Overview">
            <RailStat label="Need your action" value={overview.needsAction} emphasis={overview.needsAction > 0} />
            <RailStat label="Active" value={overview.active} />
            <RailStat label="Completed" value={overview.completed} />
          </RailSection>

          <RailSection title="Escrow">
            {overview.heldAsClient > 0 && <RailStat label="Held for your bookings" value={formatMoney(overview.heldAsClient)} emphasis />}
            {overview.incomingAsCreator > 0 && <RailStat label="Due to you on approval" value={formatMoney(overview.incomingAsCreator)} emphasis />}
            <RailText className="mt-1">
              Clients fund escrow after a creator accepts. The money stays reserved in the client's wallet and is released to the
              creator only when the client approves the work. Funds in escrow are not part of your available balance.
            </RailText>
            <RailLink href="/wallet">See balances and transactions in Wallet</RailLink>
          </RailSection>
        </aside>
      </div>

      {/* New Booking Modal (when navigating with ?creator=...) */}
      {selectedCreator && (
        <NewBookingModal
          isOpen={isBookingModalOpen}
          onClose={() => {
            setIsBookingModalOpen(false);
            setSelectedCreator(null);
          }}
          creator={selectedCreator}
          onSuccess={() => {
            fetchBookings();
            setIsBookingModalOpen(false);
            setSelectedCreator(null);
          }}
        />
      )}

      {/* Cancel confirmation */}
      <ConfirmationModal
        isOpen={!!cancellingBooking}
        onClose={() => !isCancelling && setCancellingBooking(null)}
        onConfirm={handleConfirmCancel}
        title="Cancel this booking?"
        description={
          <div className="space-y-3 pt-1 text-left">
            <p className="text-[14px] text-gray-600 dark:text-gray-400">
              {cancellingBooking?.serviceTitle ? <>"{cancellingBooking.serviceTitle}" will be marked as cancelled. </> : null}
              No payment has been taken for this booking, so nothing is refunded. This cannot be undone.
            </p>
            <label className="block">
              <span className="sr-only">Reason for cancelling (optional)</span>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason (optional)"
                maxLength={300}
                className="w-full text-[16px] px-0 py-2 border-0 border-b border-[#DADDE1] dark:border-[#2f3032] rounded-none bg-transparent text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:ring-0 focus:border-[#9747FF] transition-colors"
              />
            </label>
          </div>
        }
        confirmLabel="Cancel booking"
        cancelLabel="Keep booking"
        variant="destructive"
        isLoading={isCancelling}
      />
    </div>
  );
}
