import { useState, useEffect, useRef } from 'react';
import { DetailSkeleton } from '@/components/ui/skeletons';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { useAuth, api } from '@/contexts/AuthContext';
import { getAvatarUrl, getImageUrl } from '@/lib/imageUrl';
import { bookingWorkflowService, type BookingWorkflowItem } from '@/lib/bookingWorkflow';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import { ArrowLeft, Star, X } from 'lucide-react';
import {
  TickCircle,
  DocumentText,
  Box,
  Edit2,
  EmptyWallet,
  Star1,
  Messages2,
  Profile,
  CloseCircle,
  Copy,
  DocumentDownload,
  Link21,
} from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar } from '@/components/layout/Rail';
import { formatCategory } from '@/lib/formatCategory';
import {
  bookingRole,
  canCancel,
  escrowView,
  formatDate,
  formatMoney,
  hasActiveCounter as bookingHasActiveCounter,
  priceBreakdown,
  priceForRole,
  statusView,
  TRANSACTION_LABEL,
  formatExactMoney,
} from '@/lib/bookingStatus';
import { useNetworkFee, formatFee } from '@/lib/networkFee';
import { ActionScreen, Avatar, ErrorLine, Fact, MenuRow, ResultView, StatusDot, type ResultTone } from '@/components/booking/BookingScreen';
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXT_BUTTON } from '@/components/booking/bookingStyles';

interface BookingDetailProps {
  bookingId?: string;
}

type Panel = 'brief' | 'delivered' | 'changes' | 'payment' | 'review' | null;

/** Server message from an axios-style error, if any. */
const serverError = (err: unknown): string | undefined => {
  const r = (err as { response?: { data?: { error?: string; message?: string } } })?.response;
  return r?.data?.error || r?.data?.message;
};
const hasResponse = (err: unknown) => !!(err as { response?: unknown })?.response;

const LINE_FIELD = 'text-[16px]';

export function BookingDetail({ bookingId: propBookingId }: BookingDetailProps = {}) {
  const { user } = useAuth();
  useSEO({ title: 'Booking', noindex: true });
  const urlMatch = typeof window !== 'undefined' ? window.location.pathname.match(/\/bookings\/(.+)/) : null;
  const id = propBookingId || urlMatch?.[1];

  const [booking, setBooking] = useState<BookingWorkflowItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // Result screen, shown only after the server confirms an action.
  const [result, setResult] = useState<{ tone: ResultTone; title: string; line?: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);

  // Escrow funding
  const [isFundingModalOpen, setIsFundingModalOpen] = useState(false);
  const [walletAvailableBalance, setWalletAvailableBalance] = useState<number | null>(null);
  const [walletCheckFailed, setWalletCheckFailed] = useState(false);
  const [isLoadingWallet, setIsLoadingWallet] = useState(false);
  const [isSubmittingFunding, setIsSubmittingFunding] = useState(false);
  const [fundingError, setFundingError] = useState('');
  // Refs as well as state: two fast taps can fire before React re-renders the disabled button,
  // and a second payment/release request must never be sent.
  const fundingInFlight = useRef(false);
  const approvalInFlight = useRef(false);
  const [approvalError, setApprovalError] = useState('');

  // Submit work
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [submissionDesc, setSubmissionDesc] = useState('');
  const [submissionLink, setSubmissionLink] = useState('');
  const [isSubmittingWork, setIsSubmittingWork] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Revision
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [revisionNotes, setRevisionNotes] = useState('');
  const [isSubmittingRevision, setIsSubmittingRevision] = useState(false);
  const [revisionError, setRevisionError] = useState('');

  // Approve / review
  const [isApprovalModalOpen, setIsApprovalModalOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);

  // Counter offer
  const [isCounterModalOpen, setIsCounterModalOpen] = useState(false);
  const [counterAmount, setCounterAmount] = useState('');
  const [isSubmittingCounter, setIsSubmittingCounter] = useState(false);
  const [counterError, setCounterError] = useState('');

  // Decline (creator) and cancel
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState('');

  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  useEffect(() => {
    if (id) fetchBookingDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // ?action=submit|review|fund opens the matching step once the booking has loaded, and only when
  // that action is permitted for this person and status (the server re-checks every action anyway).
  const [urlActionHandled, setUrlActionHandled] = useState(false);
  useEffect(() => {
    if (!booking || urlActionHandled || typeof window === 'undefined') return;
    setUrlActionHandled(true);
    const action = new URLSearchParams(window.location.search).get('action');
    if (!action) return;
    const role = bookingRole(booking, user?.id);
    const counter = bookingHasActiveCounter(booking);
    if (action === 'submit' && role === 'creator' && ['confirmed', 'in_progress'].includes(booking.status)) {
      openSubmit();
    } else if (action === 'review' && role === 'client' && (booking.status === 'delivered' || (booking.status === 'completed' && !booking.review))) {
      openApproval();
    } else if (action === 'fund' && role === 'client' && booking.status === 'awaiting_payment' && !counter) {
      openFunding();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking, urlActionHandled, user?.id]);

  const fetchBookingDetails = async () => {
    try {
      setIsLoading((v) => v && !booking);
      setError(null);
      const item = await bookingWorkflowService.getBooking(id!);
      setBooking(item);
    } catch (err) {
      setError(serverError(err) || 'Booking could not be loaded');
    } finally {
      setIsLoading(false);
    }
  };

  // GET /wallet returns { data: { wallet: { availableBalance, ... } } }. An unknown balance stays null
  // (never shown as 0): the server re-checks the balance when the payment is submitted.
  const fetchWalletBalance = async () => {
    setIsLoadingWallet(true);
    setWalletCheckFailed(false);
    try {
      const res = await api.get('/wallet');
      const avail = Number(res.data?.data?.wallet?.availableBalance);
      setWalletAvailableBalance(Number.isFinite(avail) ? Math.floor(avail * 100) / 100 : null);
      if (!Number.isFinite(avail)) setWalletCheckFailed(true);
    } catch {
      setWalletAvailableBalance(null);
      setWalletCheckFailed(true);
    } finally {
      setIsLoadingWallet(false);
    }
  };

  const openFunding = () => {
    setFundingError('');
    fetchWalletBalance();
    setIsFundingModalOpen(true);
  };
  const openSubmit = () => {
    setSubmitError('');
    setIsSubmitModalOpen(true);
  };
  const openApproval = () => {
    setApprovalError('');
    setIsApprovalModalOpen(true);
  };

  const isClient = user?.id === booking?.client?._id;
  // The network fee for paying this booking, quoted live by the server while the pay screen is open.
  const fundingFee = useNetworkFee(isFundingModalOpen && booking?._id ? { for: 'booking', id: booking._id } : null);
  const isCreator = user?.id === booking?.creator?._id;
  const otherParty = isClient ? booking?.creator : booking?.client;
  const otherFirst = (otherParty?.name || '').split(' ')[0] || (isClient ? 'the creator' : 'the client');

  const done = (r: { tone: ResultTone; title: string; line?: string }) => {
    setResult(r);
    fetchBookingDetails();
  };

  // Escrow funding
  const handleConfirmFunding = async () => {
    if (!booking || fundingInFlight.current) return;
    fundingInFlight.current = true;
    try {
      setIsSubmittingFunding(true);
      setFundingError('');
      // Success is only shown after the server confirms the escrow payment was recorded.
      await bookingWorkflowService.payBooking(booking._id);
      setIsFundingModalOpen(false);
      done({ tone: 'escrow', title: 'Payment held in escrow', line: `${formatMoney(booking.amount, booking.currency)} is released when you approve the work.` });
    } catch (err) {
      const msg = hasResponse(err)
        ? serverError(err) || 'The payment was not completed.'
        : 'No connection. The payment was not sent.';
      setFundingError(`${msg.replace(/\.?$/, '.')} Nothing was charged.`);
    } finally {
      fundingInFlight.current = false;
      setIsSubmittingFunding(false);
    }
  };

  const handleAcceptRequest = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.acceptBooking(booking._id);
      done({ tone: 'success', title: 'Booking accepted', line: `${otherFirst} funds escrow next.` });
    } catch (err) {
      toast.error(serverError(err) || "Couldn't accept this booking.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleConfirmDecline = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      setActionError('');
      await bookingWorkflowService.rejectBooking(booking._id, declineReason.trim() || 'Declined by creator');
      setIsDeclineModalOpen(false);
      done({ tone: 'success', title: 'Request declined' });
    } catch (err) {
      setActionError(serverError(err) || "Couldn't decline this booking.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      setActionError('');
      await bookingWorkflowService.cancelBooking(booking._id, cancelReason.trim() || 'Cancelled by user');
      setIsCancelOpen(false);
      done({ tone: 'success', title: 'Booking cancelled', line: 'Nothing was charged.' });
    } catch (err) {
      setActionError(serverError(err) || "Couldn't cancel this booking.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleAcceptCounter = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.acceptCounterProposal(booking._id);
      done({ tone: 'success', title: 'Offer accepted', line: 'Fund escrow to start.' });
    } catch (err) {
      toast.error(serverError(err) || "Couldn't accept the offer.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleRejectCounter = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.rejectCounterProposal(booking._id);
      done({ tone: 'success', title: 'Offer declined' });
    } catch (err) {
      toast.error(serverError(err) || "Couldn't decline the offer.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleSendCounter = async () => {
    if (!booking) return;
    const amountNum = parseFloat(counterAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setCounterError('Enter an amount.');
      return;
    }
    try {
      setIsSubmittingCounter(true);
      setCounterError('');
      await bookingWorkflowService.counterProposal(booking._id, amountNum);
      setIsCounterModalOpen(false);
      done({ tone: 'waiting', title: 'Offer sent', line: `${formatMoney(amountNum, booking.currency)}. ${otherFirst} can accept or decline.` });
    } catch (err) {
      setCounterError(serverError(err) || "Couldn't send your offer.");
    } finally {
      setIsSubmittingCounter(false);
    }
  };

  // Work is delivered as a share link (Google Drive, Dropbox, WeTransfer...) plus a short note.
  const handleSubmitWork = async () => {
    if (!booking) return;
    const link = submissionLink.trim();
    if (!/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(link)) {
      setSubmitError('Paste a link that starts with https://');
      return;
    }
    try {
      setIsSubmittingWork(true);
      setSubmitError('');
      await bookingWorkflowService.submitDeliverables(booking._id, {
        title: 'Delivery',
        description: submissionDesc.trim(),
        files: [],
        fileUrl: '',
        links: [link],
      });
      setIsSubmitModalOpen(false);
      setSubmissionDesc('');
      setSubmissionLink('');
      done({ tone: 'success', title: 'Work sent', line: `${otherFirst} reviews it next.` });
    } catch (err) {
      setSubmitError(serverError(err) || "Couldn't send your work.");
    } finally {
      setIsSubmittingWork(false);
    }
  };

  const handleRequestRevision = async () => {
    if (!booking) return;
    if (!revisionNotes.trim()) {
      setRevisionError('Say what should change.');
      return;
    }
    try {
      setIsSubmittingRevision(true);
      setRevisionError('');
      await bookingWorkflowService.requestRevision(booking._id, revisionNotes.trim());
      setIsRevisionModalOpen(false);
      setRevisionNotes('');
      done({ tone: 'waiting', title: 'Revision requested', line: 'Payment stays in escrow.' });
    } catch (err) {
      setRevisionError(serverError(err) || "Couldn't send your request.");
    } finally {
      setIsSubmittingRevision(false);
    }
  };

  const handleApproveProject = async () => {
    if (!booking || approvalInFlight.current) return;
    approvalInFlight.current = true;
    const releasing = booking.status === 'delivered';
    try {
      setIsSubmittingApproval(true);
      setApprovalError('');
      // Errors propagate from the service: success is only shown once the server confirms.
      const updated = await bookingWorkflowService.approveAndComplete(booking._id, { rating, comment: reviewComment.trim() });
      setIsApprovalModalOpen(false);
      if (!releasing) {
        done({ tone: 'success', title: 'Review saved' });
      } else if (updated?.paymentStatus === 'released') {
        done({
          tone: 'success',
          title: 'Payment released',
        });
      } else {
        done({ tone: 'success', title: 'Approved' });
      }
    } catch (err) {
      const msg = hasResponse(err) ? serverError(err) || 'The approval was not completed.' : 'No connection. Nothing was released.';
      setApprovalError(releasing ? `${msg.replace(/\.?$/, '.')} The payment is still in escrow.` : msg);
    } finally {
      approvalInFlight.current = false;
      setIsSubmittingApproval(false);
    }
  };

  const copyId = (value: string) => {
    navigator.clipboard?.writeText(value).then(
      () => toast.success('Booking ID copied'),
      () => toast.error("Couldn't copy")
    );
  };

  if (isLoading) {
    return (
      <DetailSkeleton />
    );
  }

  if (error || !booking) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <p className="text-[16px] text-[#4b5563] dark:text-[#e7e9ea]">Booking not found</p>
        <a href="/bookings" className={cn(SECONDARY_BUTTON, 'mt-6')}>
          Back to bookings
        </a>
      </div>
    );
  }

  const role = bookingRole(booking, user?.id);
  const view = statusView(booking, role);
  const price = priceForRole(booking, role);
  const breakdown = priceBreakdown(booking);
  const escrow = escrowView(booking, role);
  // Clients don't see the platform's share; it comes out of the creator's payout.
  const transactions = (booking.transactions || []).filter((t) => role === 'creator' || t.type !== 'platform_fee');
  const deliverables = booking.expectedDeliverables || [];
  const submissions = booking.submissions || [];
  const referenceImages = booking.attachments || [];
  const hasActiveCounterOffer = !!(booking.counterProposal && !booking.counterProposal.applied && booking.counterProposal.amount);
  const latestRevision = booking.revisionRequests?.length ? booking.revisionRequests[booking.revisionRequests.length - 1] : null;
  const other = role === 'creator' ? booking.client : booking.creator;
  const ref = booking.bookingId || booking._id.slice(-8).toUpperCase();
  const cur = booking.currency;
  const shortDate = (s?: string) => (s ? formatDate(s).replace(` ${new Date().getFullYear()}`, '') : '—');
  // Creators decline a new request instead of cancelling it.
  const showCancel = canCancel(booking) && (isClient || (isCreator && booking.status !== 'pending'));

  /** The next step for this person, as full-width buttons (only what they can do now). */
  const renderActions = () => {
    if (isCreator && booking.status === 'pending') {
      return (
        <>
          <button type="button" onClick={handleAcceptRequest} disabled={isProcessingAction} className={PRIMARY_BUTTON}>
            {isProcessingAction && <Spinner size="sm" variant="white" />}
            Accept booking
          </button>
          <button
            type="button"
            onClick={() => {
              setCounterAmount(String(booking.amount));
              setCounterError('');
              setIsCounterModalOpen(true);
            }}
            disabled={isProcessingAction}
            className={SECONDARY_BUTTON}
          >
            Suggest a price
          </button>
          <button
            type="button"
            onClick={() => {
              setDeclineReason('');
              setActionError('');
              setIsDeclineModalOpen(true);
            }}
            disabled={isProcessingAction}
            className={cn(TEXT_BUTTON, 'text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10')}
          >
            Decline
          </button>
        </>
      );
    }
    if (isClient && hasActiveCounterOffer) {
      return (
        <>
          <button type="button" onClick={handleAcceptCounter} disabled={isProcessingAction} className={PRIMARY_BUTTON}>
            {isProcessingAction && <Spinner size="sm" variant="white" />}
            Accept {formatMoney(booking.counterProposal?.amount, cur)}
          </button>
          <button type="button" onClick={handleRejectCounter} disabled={isProcessingAction} className={SECONDARY_BUTTON}>
            Decline offer
          </button>
        </>
      );
    }
    if (isClient && booking.status === 'awaiting_payment') {
      return (
        <button type="button" onClick={openFunding} className={PRIMARY_BUTTON} data-testid="fund-escrow">
          Fund escrow
        </button>
      );
    }
    if (isCreator && ['confirmed', 'in_progress'].includes(booking.status)) {
      return (
        <button type="button" onClick={openSubmit} className={PRIMARY_BUTTON}>
          {latestRevision && booking.status === 'in_progress' ? 'Submit revised work' : 'Submit work'}
        </button>
      );
    }
    if (isClient && booking.status === 'delivered') {
      return (
        <>
          <button type="button" onClick={openApproval} className={PRIMARY_BUTTON}>
            Approve
          </button>
          <button
            type="button"
            onClick={() => {
              setRevisionError('');
              setIsRevisionModalOpen(true);
            }}
            className={SECONDARY_BUTTON}
          >
            Request changes
          </button>
        </>
      );
    }
    if (isClient && booking.status === 'completed') {
      return (
        <>
          {!booking.review && (
            <button type="button" onClick={openApproval} className={PRIMARY_BUTTON}>
              Leave a review
            </button>
          )}
          <a href={`/bookings?creator=${booking.creator._id}`} className={booking.review ? PRIMARY_BUTTON : SECONDARY_BUTTON}>
            Book again
          </a>
        </>
      );
    }
    if (isClient && booking.status === 'cancelled') {
      return (
        <a href={`/bookings?creator=${booking.creator._id}`} className={PRIMARY_BUTTON}>
          Book again
        </a>
      );
    }
    return null;
  };

  const actions = renderActions();
  // What paying costs: the price plus the network fee for moving it at release (quoted, never guessed).
  const fundingTotal = fundingFee.quote ? fundingFee.quote.total : null;
  const short = walletAvailableBalance !== null && fundingTotal !== null && walletAvailableBalance < fundingTotal;

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <section aria-label="Booking" className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto px-1 lg:px-0 pb-10 flex flex-col">
          {/* Back */}
          <a
            href="/bookings"
            aria-label="Back to bookings"
            className="w-[44px] h-[44px] -ml-[10px] flex items-center justify-center rounded-full text-gray-800 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06]"
          >
            <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
          </a>

          {/* ID and status */}
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-[14px] text-gray-500 dark:text-[#71767b] truncate">#{ref}</span>
            <StatusDot tone={view.tone} label={view.label} />
          </div>

          {/* Who and what */}
          <div className="mt-5 flex items-center gap-4">
            {role !== 'creator' && other?._id ? (
              <a href={`/creator/${other._id}`} aria-label={`${other?.name || 'Creator'}'s profile`} className="shrink-0">
                <Avatar src={other?.avatar ? getAvatarUrl(other.avatar) : undefined} name={other?.name} size={64} />
              </a>
            ) : (
              <Avatar src={other?.avatar ? getAvatarUrl(other.avatar) : undefined} name={other?.name} size={64} />
            )}
            <div className="min-w-0">
              <h1 className="text-[22px] leading-[1.25] font-semibold text-[#111827] dark:text-[#e7e9ea] break-words">{booking.serviceTitle}</h1>
              <p className="mt-1 flex items-center gap-1 text-[14px] text-gray-500 dark:text-[#71767b] min-w-0">
                <span className="truncate">
                  {booking.category ? `${formatCategory(booking.category)} · ` : ''}
                  {other?.name || (role === 'creator' ? 'Client' : 'Creator')}
                </span>
                {other?.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
              </p>
            </div>
          </div>

          {/* Key facts, two columns */}
          <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-5">
            <Fact label="Start" value={shortDate(booking.startDate)} />
            <Fact label={booking.status === 'completed' && booking.completedAt ? 'Completed' : 'Due'} value={shortDate(booking.status === 'completed' && booking.completedAt ? booking.completedAt : booking.endDate)} />
            <Fact label={price.label} value={price.value} />
            <Fact label="Payment" value={escrow.label} />
            {hasActiveCounterOffer && <Fact label="New price" value={formatMoney(booking.counterProposal?.amount, cur)} />}
          </dl>

          {/* Next step */}
          {actions && <div className="mt-8 flex flex-col gap-3">{actions}</div>}

          {/* Everything else, as rows */}
          <div className="mt-8 flex flex-col">
            <MenuRow
              icon={TickCircle}
              label="Booking ID"
              value={ref}
              chevron={false}
              onClick={() => copyId(ref)}
              trailing={<Copy size={18} color="currentColor" variant="Linear" className="shrink-0 text-gray-500 dark:text-[#71767b]" />}
            />
            <MenuRow icon={DocumentText} label="Brief" onClick={() => setPanel('brief')} testId="row-brief" />
            {submissions.length > 0 && (
              <MenuRow icon={Box} label="Delivered work" value={String(submissions.length)} onClick={() => setPanel('delivered')} testId="row-delivered" />
            )}
            {latestRevision && ['in_progress', 'delivered'].includes(booking.status) && (
              <MenuRow icon={Edit2} label="Changes requested" onClick={() => setPanel('changes')} />
            )}
            <MenuRow icon={EmptyWallet} label="Payment" value={escrow.label} onClick={() => setPanel('payment')} testId="row-payment" />
            {booking.review && (
              <MenuRow icon={Star1} label="Review" value={`${booking.review.rating}.0 ★`} onClick={() => setPanel('review')} />
            )}
            {otherParty?._id && <MenuRow icon={Messages2} label={`Message ${otherFirst}`} href={`/messages?user=${otherParty._id}`} />}
            {isClient && booking.creator?._id && <MenuRow icon={Profile} label="View profile" href={`/creators/${booking.creator._id}`} />}
            {showCancel && (
              <MenuRow
                icon={CloseCircle}
                label="Cancel booking"
                danger
                onClick={() => {
                  setCancelReason('');
                  setActionError('');
                  setIsCancelOpen(true);
                }}
                testId="row-cancel"
              />
            )}
          </div>
        </section>

        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>

      {/* ============================ Panels (read-only) ============================ */}

      <ActionScreen open={panel === 'brief'} onClose={() => setPanel(null)} title="Brief">
        <div className="flex flex-col gap-7 text-[15px]">
          <p className="whitespace-pre-wrap leading-relaxed text-[#111827] dark:text-[#e7e9ea]">{booking.serviceDescription || 'No brief added.'}</p>
          {booking.metadata?.notes && (
            <div>
              <p className="text-[13px] text-gray-500 dark:text-[#71767b]">Notes</p>
              <p className="mt-1 whitespace-pre-wrap text-[#111827] dark:text-[#e7e9ea]">{booking.metadata.notes}</p>
            </div>
          )}
          {deliverables.length > 0 && (
            <div>
              <p className="text-[13px] text-gray-500 dark:text-[#71767b]">Deliverables</p>
              <ul className="mt-2 flex flex-col gap-3">
                {deliverables.map((d) => (
                  <li key={d.id}>
                    <p className="font-medium text-[#111827] dark:text-[#e7e9ea]">{d.title}</p>
                    {(d.format || d.description) && (
                      <p className="text-[14px] text-gray-500 dark:text-[#71767b]">{[d.format, d.description].filter(Boolean).join(' · ')}</p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {referenceImages.length > 0 && (
            <div>
              <p className="text-[13px] text-gray-500 dark:text-[#71767b]">References</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {referenceImages.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPreviewImageUrl(getImageUrl(img))}
                    aria-label={`View reference ${i + 1}`}
                    className="aspect-square overflow-hidden rounded-[10px] bg-gray-100 dark:bg-[#16181c] cursor-pointer"
                  >
                    <img src={getImageUrl(img)} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </ActionScreen>

      <ActionScreen open={panel === 'delivered'} onClose={() => setPanel(null)} title="Delivered work">
        <div className="flex flex-col gap-6">
          {[...submissions].reverse().map((sub, idx) => {
            const files = sub.files || [];
            const links = sub.links || [];
            const named = sub.title && !['Delivery', 'Deliverable Submitted'].includes(sub.title);
            return (
              <div key={sub.id || idx}>
                <p className="text-[13px] text-gray-500 dark:text-[#71767b]">
                  Version {sub.version || submissions.length - idx} · {shortDate(sub.uploadedAt)}
                </p>
                {named && <p className="mt-1 text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{sub.title}</p>}
                {sub.description && <p className="mt-1 text-[15px] whitespace-pre-wrap text-[#111827] dark:text-[#e7e9ea]">{sub.description}</p>}
                {(files.length > 0 || links.length > 0) && (
                  <div className="mt-2 flex flex-col">
                    {links.map((link, l) => (
                      <MenuRow key={`l${l}`} icon={Link21} label={link.replace(/^https?:\/\//, '').split('/')[0]} href={link} />
                    ))}
                    {files.map((file, f) => (
                      <MenuRow key={`f${f}`} icon={DocumentDownload} label={`File ${f + 1}`} href={getImageUrl(file)} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ActionScreen>

      <ActionScreen open={panel === 'changes'} onClose={() => setPanel(null)} title="Changes requested">
        <p className="text-[13px] text-gray-500 dark:text-[#71767b]">{latestRevision ? shortDate(latestRevision.requestedAt) : ''}</p>
        <p className="mt-1 text-[15px] whitespace-pre-wrap leading-relaxed text-[#111827] dark:text-[#e7e9ea]">{latestRevision?.notes}</p>
      </ActionScreen>

      <ActionScreen open={panel === 'payment'} onClose={() => setPanel(null)} title="Payment">
        <div className="flex flex-col items-center text-center pt-2 pb-6">
          <p className="text-[36px] leading-none font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea]">{formatMoney(breakdown.total, cur)}</p>
          <p className="mt-2 text-[15px] font-medium text-gray-600 dark:text-[#e7e9ea]">{escrow.label}</p>
        </div>
        <div className="text-[15px]">
          {/* Clients pay the price only. The platform's share comes out of the creator's payout when the booking completes. */}
          {(role === 'creator'
            ? [
                ['Price', formatMoney(breakdown.total, cur)],
                [`Platform fee (${breakdown.rate}%)`, formatMoney(breakdown.fee, cur)],
                ['You receive', formatMoney(breakdown.net, cur)],
              ]
            : booking.networkFee
              ? [
                  ['Price', formatMoney(breakdown.total, cur)],
                  ['Network fee', formatFee(booking.networkFee)],
                  ['You paid', formatExactMoney(breakdown.total + booking.networkFee, cur)],
                ]
              : [['You pay', formatMoney(breakdown.total, cur)]]
          ).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 min-h-[48px]">
              <span className="text-gray-500 dark:text-[#71767b]">{k}</span>
              <span className="font-medium text-[#111827] dark:text-[#e7e9ea]">{v}</span>
            </div>
          ))}
        </div>
        {transactions.length > 0 && (
          <div className="mt-6">
            <p className="text-[13px] text-gray-500 dark:text-[#71767b]">Transactions</p>
            <div className="mt-1">
              {transactions.map((t) => (
                <div key={t.transactionId} className="flex items-center justify-between gap-3 min-h-[56px]">
                  <span className="min-w-0">
                    <span className="block text-[15px] text-[#111827] dark:text-[#e7e9ea]">{TRANSACTION_LABEL[t.type] || formatCategory(t.type)}</span>
                    <span className="block text-[13px] text-gray-500 dark:text-[#71767b]">
                      {formatCategory(t.status)} · {shortDate(t.completedAt || t.createdAt)}
                      {t.networkFee ? ` · incl. ${formatFee(t.networkFee)} network fee` : ''}
                    </span>
                  </span>
                  <span className="text-[15px] font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea] whitespace-nowrap">{t.networkFee ? formatFee(Math.round((t.amount + t.networkFee) * 1e6) / 1e6) : formatMoney(t.amount, t.currency)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <a href="/wallet" className={cn(SECONDARY_BUTTON, 'mt-6')}>
          Open wallet
        </a>
      </ActionScreen>

      <ActionScreen open={panel === 'review'} onClose={() => setPanel(null)} title="Review">
        <div className="flex flex-col items-center text-center pt-4">
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star key={s} className={cn('w-7 h-7', s <= (booking.review?.rating || 0) ? 'fill-amber-400 text-amber-400' : 'text-gray-300 dark:text-gray-700')} />
            ))}
          </div>
          {booking.review?.comment && <p className="mt-4 text-[15px] text-gray-700 dark:text-[#e7e9ea] whitespace-pre-wrap">{booking.review.comment}</p>}
        </div>
      </ActionScreen>

      {/* ============================ Actions ============================ */}

      <ActionScreen
        open={isFundingModalOpen}
        onClose={() => setIsFundingModalOpen(false)}
        title="Fund escrow"
        busy={isSubmittingFunding}
        testId="funding-screen"
        footer={
          short ? (
            <a href="/wallet" className={PRIMARY_BUTTON}>
              Add funds
            </a>
          ) : (
            <button
              type="button"
              onClick={handleConfirmFunding}
              disabled={isSubmittingFunding || isLoadingWallet || fundingTotal === null}
              className={PRIMARY_BUTTON}
              data-testid="pay-button"
            >
              {isSubmittingFunding ? (
                <>
                  <Spinner size="sm" variant="white" /> Processing…
                </>
              ) : fundingTotal === null ? (
                fundingFee.loading ? <Spinner size="sm" variant="white" /> : 'Pay'
              ) : (
                `Pay ${formatFee(fundingTotal)}`
              )}
            </button>
          )
        }
      >
        <div className="flex flex-col items-center text-center pt-4 pb-6">
          <p className="text-[40px] leading-none font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea]">{fundingTotal !== null ? formatFee(fundingTotal) : formatMoney(breakdown.total, cur)}</p>
          <p className="mt-3 text-[15px] text-gray-500 dark:text-[#71767b]">Held until you approve the work.</p>
        </div>
        <div className="text-[15px]">
          <div className="flex items-center justify-between gap-3 min-h-[48px]">
            <span className="text-gray-500 dark:text-[#71767b]">Price</span>
            <span className="font-medium">{formatMoney(breakdown.total, cur)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 min-h-[48px]" data-testid="network-fee">
            <span className="text-gray-500 dark:text-[#71767b]">Network fee</span>
            <span className="font-medium tabular-nums" aria-live="polite">
              {fundingFee.quote ? formatFee(fundingFee.quote.networkFee) : fundingFee.loading ? 'Checking…' : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 min-h-[48px]">
            <span className="text-gray-500 dark:text-[#71767b]">Your balance</span>
            <span className="font-medium" aria-live="polite">
              {isLoadingWallet ? 'Checking…' : walletAvailableBalance !== null ? formatMoney(walletAvailableBalance, cur) : 'Unavailable'}
            </span>
          </div>
        </div>
        {short && (
          <p className="mt-4 text-[14px] text-amber-700 dark:text-amber-400">
            You need {formatMoney(Math.ceil(((fundingTotal ?? booking.amount) - (walletAvailableBalance || 0)) * 100) / 100, cur)} more.
          </p>
        )}
        {walletCheckFailed && !isLoadingWallet && <p className="mt-4 text-[14px] text-gray-500 dark:text-[#71767b]">Balance unavailable. It's checked again when you pay.</p>}
        {fundingFee.error && !fundingFee.loading && (
          <ErrorLine>
            {fundingFee.error}{' '}
            <button type="button" onClick={fundingFee.retry} className="underline cursor-pointer">Try again</button>
          </ErrorLine>
        )}
        {fundingError && <ErrorLine>{fundingError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        title={latestRevision && booking.status === 'in_progress' ? 'Send revised work' : 'Send work'}
        busy={isSubmittingWork}
        footer={
          <button type="button" onClick={handleSubmitWork} disabled={isSubmittingWork} className={PRIMARY_BUTTON}>
            {isSubmittingWork && <Spinner size="sm" variant="white" />}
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
            value={submissionLink}
            onChange={(e) => setSubmissionLink(e.target.value)}
            className={cn('h-[44px]', LINE_FIELD)}
            aria-label="Link"
          />
          <Textarea
            variant="line"
            rows={3}
            placeholder="Short note (optional)"
            value={submissionDesc}
            onChange={(e) => setSubmissionDesc(e.target.value)}
            className={cn(LINE_FIELD, 'resize-none')}
            aria-label="Note"
          />
        </div>
        {submitError && <ErrorLine>{submitError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={isRevisionModalOpen}
        onClose={() => setIsRevisionModalOpen(false)}
        title="Request revision"
        busy={isSubmittingRevision}
        footer={
          <button type="button" onClick={handleRequestRevision} disabled={isSubmittingRevision} className={PRIMARY_BUTTON}>
            {isSubmittingRevision && <Spinner size="sm" variant="white" />}
            Send request
          </button>
        }
      >
        <Textarea variant="line" rows={5} placeholder="What should change?" value={revisionNotes} onChange={(e) => setRevisionNotes(e.target.value)} className={cn(LINE_FIELD, 'resize-none')} aria-label="What should change" />
        {revisionError && <ErrorLine>{revisionError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={isApprovalModalOpen}
        onClose={() => setIsApprovalModalOpen(false)}
        title={booking.status === 'delivered' ? 'Approve work' : 'Leave a review'}
        busy={isSubmittingApproval}
        footer={
          <button type="button" onClick={handleApproveProject} disabled={isSubmittingApproval} className={PRIMARY_BUTTON}>
            {isSubmittingApproval && <Spinner size="sm" variant="white" />}
            {booking.status === 'delivered' ? `Release ${formatMoney(breakdown.total, cur)}` : 'Submit review'}
          </button>
        }
      >
        {booking.status === 'delivered' && (
          <div className="flex flex-col items-center text-center pt-2 pb-6" data-testid="release-breakdown">
            <p className="text-[40px] leading-none font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea]">{formatMoney(breakdown.total, cur)}</p>
            <p className="mt-3 text-[15px] text-gray-500 dark:text-[#71767b]">
              To {otherFirst}. This can't be undone.
            </p>
          </div>
        )}
        <div className="flex items-center justify-center gap-1 py-2">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              onClick={() => setRating(star)}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
              aria-pressed={star === rating}
              className="w-[48px] h-[48px] flex items-center justify-center rounded-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
            >
              <Star className={cn('w-8 h-8', star <= rating ? 'fill-amber-400 text-amber-400' : 'text-gray-300 dark:text-gray-700')} />
            </button>
          ))}
        </div>
        <Textarea variant="line" rows={3} placeholder="Review (optional)" value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} className={cn(LINE_FIELD, 'mt-4 resize-none')} aria-label="Review" />
        {approvalError && <ErrorLine>{approvalError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={isCounterModalOpen}
        onClose={() => setIsCounterModalOpen(false)}
        title="Suggest a price"
        busy={isSubmittingCounter}
        footer={
          <button type="button" onClick={handleSendCounter} disabled={isSubmittingCounter} className={PRIMARY_BUTTON}>
            {isSubmittingCounter && <Spinner size="sm" variant="white" />}
            Send offer
          </button>
        }
      >
        <div className="flex flex-col items-center text-center pt-4 pb-2">
          <div className="flex items-baseline justify-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="0.01"
              value={counterAmount}
              onChange={(e) => setCounterAmount(e.target.value)}
              aria-label={`Your price in ${cur}`}
              className="w-[180px] bg-transparent text-center text-[40px] leading-none font-semibold tabular-nums text-[#111827] dark:text-[#e7e9ea] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <span className="text-[18px] font-medium text-gray-500 dark:text-[#71767b]">{cur}</span>
          </div>
          <p className="mt-3 text-[15px] text-gray-500 dark:text-[#71767b]">Was {formatMoney(booking.amount, cur)}</p>
          {Number(counterAmount) > 0 && (
            <p className="mt-1 text-[14px] text-gray-500 dark:text-[#71767b]" aria-live="polite">
              You receive {formatMoney(Math.round(Number(counterAmount) * (100 - breakdown.rate)) / 100, cur)}
            </p>
          )}
        </div>
        {counterError && <ErrorLine>{counterError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={isDeclineModalOpen}
        onClose={() => setIsDeclineModalOpen(false)}
        title="Decline request"
        busy={isProcessingAction}
        footer={
          <button type="button" onClick={handleConfirmDecline} disabled={isProcessingAction} className={DANGER_BUTTON}>
            {isProcessingAction && <Spinner size="sm" variant="white" />}
            Decline
          </button>
        }
      >
        <Textarea variant="line" rows={3} placeholder="Reason (optional)" value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} className={cn(LINE_FIELD, 'resize-none')} aria-label="Reason" />
        {actionError && <ErrorLine>{actionError}</ErrorLine>}
      </ActionScreen>

      <ActionScreen
        open={isCancelOpen}
        onClose={() => setIsCancelOpen(false)}
        title="Cancel booking"
        busy={isProcessingAction}
        testId="cancel-screen"
        footer={
          <button type="button" onClick={handleConfirmCancel} disabled={isProcessingAction} className={DANGER_BUTTON}>
            {isProcessingAction && <Spinner size="sm" variant="white" />}
            Cancel booking
          </button>
        }
      >
        <p className="text-[15px] text-gray-500 dark:text-[#71767b]">Nothing was charged. This can't be undone.</p>
        <Textarea variant="line" rows={3} placeholder="Reason (optional)" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={cn(LINE_FIELD, 'mt-4 resize-none')} aria-label="Reason" />
        {actionError && <ErrorLine>{actionError}</ErrorLine>}
      </ActionScreen>

      {/* Result, after the server confirms */}
      <ActionScreen
        open={!!result}
        onClose={() => setResult(null)}
        title=""
        center
        footer={
          <button type="button" onClick={() => setResult(null)} className={PRIMARY_BUTTON} data-testid="result-done">
            Done
          </button>
        }
      >
        {result && <ResultView tone={result.tone} title={result.title} line={result.line} />}
      </ActionScreen>

      {/* Reference image preview */}
      <Dialog open={!!previewImageUrl} onOpenChange={() => setPreviewImageUrl(null)}>
        <DialogContent showCloseButton={false} className="max-w-3xl p-2 bg-black/95 border-0 rounded-[20px] overflow-hidden">
          <DialogTitle className="sr-only">Reference</DialogTitle>
          <DialogDescription className="sr-only">Enlarged reference image</DialogDescription>
          <div className="relative flex items-center justify-center min-h-[300px]">
            {previewImageUrl && <img src={previewImageUrl} alt="Reference" className="max-h-[80vh] w-auto object-contain rounded-[12px]" />}
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              aria-label="Close"
              className="absolute top-2 right-2 w-10 h-10 flex items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/90"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
