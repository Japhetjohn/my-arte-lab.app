import { useState, useEffect, useCallback, useMemo } from 'react';
import { ConfirmationModal } from '@/components/modals/ConfirmationModal';
import { NewBookingModal } from '@/components/booking/NewBookingModal';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/contexts/AuthContext';
import { isSameAccount } from '@/lib/ownership';
import { getAvatarUrl } from '@/lib/imageUrl';
import { bookingWorkflowService, mergeBookingWithWorkflow, type BookingWorkflowItem } from '@/lib/bookingWorkflow';
import { BookingDetailsSheet } from '@/components/booking/BookingDetailsSheet';
import { bookingRole, priceForRole, sortBookings, statusView, type StatusTone } from '@/lib/bookingStatus';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar } from '@/components/layout/Rail';

interface CreatorInfo {
  id: string;
  name: string;
  avatar?: string;
  category?: string | string[];
  isVerified?: boolean;
}

/** Status word colours, the same family as the wallet's activity list. */
const TONE_TEXT: Record<StatusTone, string> = {
  action: 'text-[#7a2fe0] dark:text-[#b17cff]',
  waiting: 'text-amber-700 dark:text-amber-400',
  done: 'text-emerald-700 dark:text-emerald-400',
  stopped: 'text-gray-500 dark:text-gray-400',
  alert: 'text-red-600 dark:text-red-400',
};

/** The wallet's page-ending button. */
const END_BUTTON =
  'w-full h-[48px] rounded-[12px] bg-white dark:bg-[#18191a] border border-[#e5e7eb] dark:border-[#2f3032] shadow-[0_1px_2px_0_rgba(0,0,0,0.05)] text-[16px] text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04] inline-flex items-center justify-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40';

const PREVIEW_COUNT = 10;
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
  const filtered = useMemo(() => (fundedOnly ? sorted.filter((b) => b.paymentStatus === 'paid') : sorted), [sorted, fundedOnly]);
  const showAllBookings = () => {
    setFundedOnly(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('view');
    window.history.replaceState({}, '', url);
  };

  // Same page ending as the wallet: a short list, then one full-width button.
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? filtered : filtered.slice(0, PREVIEW_COUNT);
  const [selected, setSelected] = useState<BookingWorkflowItem | null>(null);

  const renderBooking = (b: BookingWorkflowItem) => {
    const role = roleOf(b);
    const other = role === 'client' ? b.creator : b.client;
    const otherName = other?.name || (role === 'client' ? 'Creator' : 'Client');
    const view = statusView(b, role);
    const price = priceForRole(b, role);

    return (
      <li key={b._id}>
        <button
          type="button"
          onClick={() => setSelected(b)}
          data-testid="booking-card"
          aria-haspopup="dialog"
          aria-label={`${b.serviceTitle}, ${otherName}, ${price.value}, ${view.label}. View details`}
          className="w-full min-h-[64px] py-2.5 px-2 flex items-center gap-3 text-left rounded-[14px] hover:bg-white dark:hover:bg-white/[0.04] active:bg-white transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
        >
          <span className="w-11 h-11 rounded-full overflow-hidden bg-gray-100 dark:bg-gray-800 shrink-0 flex items-center justify-center text-[15px] font-semibold text-gray-600 dark:text-gray-300">
            {other?.avatar ? <img src={getAvatarUrl(other.avatar)} alt="" className="w-full h-full object-cover" /> : otherName.charAt(0).toUpperCase()}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-medium text-[#111827] dark:text-gray-100 leading-snug truncate">{b.serviceTitle || 'Booking'}</span>
            <span className="block mt-0.5 text-[13px] text-gray-500 dark:text-gray-400 truncate">{otherName}</span>
          </span>
          <span className="shrink-0 text-right max-w-[50%]">
            <span className="block text-[15px] font-semibold tabular-nums whitespace-nowrap text-[#111827] dark:text-gray-100">{price.value}</span>
            <span data-testid="booking-status" className={cn('block mt-0.5 text-[12px] font-medium', TONE_TEXT[view.tone])}>{view.label}</span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <section aria-label="Bookings" className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto px-1 pt-4 lg:px-0 lg:pt-0 pb-10 flex flex-col gap-6 lg:gap-8">
          {/* Same type as the wallet greeting */}
          <header className="flex items-center justify-between gap-3">
            <h1 className="text-[18px] leading-[135%] font-semibold text-[#181d27] dark:text-gray-50 lg:text-[30px] lg:leading-[38px] lg:font-normal">
              Bookings
            </h1>
            {fundedOnly && (
              <button type="button" onClick={showAllBookings} className="min-h-[40px] px-2 -mr-2 rounded-[10px] text-[14px] font-medium text-[#9747FF] hover:bg-[#9747FF]/10 cursor-pointer">
                Show all
              </button>
            )}
          </header>

          {isLoading ? (
            <div className="py-16 flex items-center justify-center">
              <Spinner size="md" variant="primary" />
            </div>
          ) : loadError ? (
            <div role="alert" className="p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 flex items-center justify-between gap-3 text-[14px] text-red-700 dark:text-red-300">
              <span>Couldn't load bookings.</span>
              <button type="button" onClick={fetchBookings} className="shrink-0 min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-gray-800 font-semibold cursor-pointer">
                Try again
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center" data-testid="bookings-empty">
              <p className="text-[15px] text-[#4b5563] dark:text-gray-300">{fundedOnly && sorted.length > 0 ? 'Nothing in escrow' : 'No bookings yet'}</p>
              {fundedOnly && sorted.length > 0 ? (
                <button type="button" onClick={showAllBookings} className={cn(END_BUTTON, 'mt-6')}>Show all bookings</button>
              ) : (
                <a href={user?.role === 'creator' ? '/projects' : '/creators'} className={cn(END_BUTTON, 'mt-6')}>
                  {user?.role === 'creator' ? 'Browse opportunities' : 'Find a creator'}
                </a>
              )}
            </div>
          ) : (
            <div>
              <ul className="flex flex-col gap-1 -mx-2">{visible.map(renderBooking)}</ul>
              {filtered.length > PREVIEW_COUNT && (
                <div className="pt-5">
                  <button type="button" data-testid="bookings-more" onClick={() => setShowAll((v) => !v)} className={END_BUTTON}>
                    {showAll ? 'Show less' : 'View all'}
                  </button>
                </div>
              )}
              {showAll && total > bookings.length && (
                <p className="pt-3 text-center text-[13px] text-gray-500 dark:text-gray-400">
                  {bookings.length} of {total}
                </p>
              )}
            </div>
          )}
        </section>

        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>

      <BookingDetailsSheet
        booking={selected}
        role={selected ? roleOf(selected) : 'viewer'}
        onClose={() => setSelected(null)}
        onCancel={(b) => {
          setSelected(null);
          setCancelReason('');
          setCancellingBooking(b);
        }}
      />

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
            <p className="text-[14px] text-gray-600 dark:text-gray-400">Nothing was charged. This can't be undone.</p>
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
