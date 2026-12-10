import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from '@/components/ui/drawer';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/contexts/AuthContext';
import { getAvatarUrl, getImageUrl } from '@/lib/imageUrl';
import {
  bookingWorkflowService,
  type BookingWorkflowItem,
} from '@/lib/bookingWorkflow';
import { uploadService } from '@/lib/api';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSEO } from '@/hooks/useSEO';
import {
  ArrowLeft,
  MessageSquare,
  Check,
  CheckCircle2,
  AlertCircle,
  UploadCloud,
  ExternalLink,
  Download,
  Star,
  Package,
  ShieldCheck,
  RotateCcw,
  Send,
  Eye,
  Lock,
  DollarSign,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar, RailSection, RailStat, RailAvatar } from '@/components/layout/Rail';
import { BookingStatusPill } from '@/components/booking/BookingStatusPill';
import { formatCategory } from '@/lib/formatCategory';
import {
  bookingRole,
  bookingTiming,
  escrowView,
  formatDate,
  formatMoney,
  hasActiveCounter as bookingHasActiveCounter,
  priceBreakdown,
  priceForRole,
  statusView,
  TRANSACTION_LABEL,
} from '@/lib/bookingStatus';

interface BookingDetailProps {
  bookingId?: string;
}

export function BookingDetail({ bookingId: propBookingId }: BookingDetailProps = {}) {
  const { user } = useAuth();
  useSEO({ title: 'Booking Details', noindex: true });
  const isMobile = useIsMobile();
  const urlMatch = typeof window !== 'undefined' ? window.location.pathname.match(/\/bookings\/(.+)/) : null;
  const id = propBookingId || urlMatch?.[1];

  const [booking, setBooking] = useState<BookingWorkflowItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // Escrow Funding Modal state
  const [isFundingModalOpen, setIsFundingModalOpen] = useState(false);
  const [walletAvailableBalance, setWalletAvailableBalance] = useState<number | null>(null);
  const [walletEscrowBalance, setWalletEscrowBalance] = useState<number | null>(null);
  const [walletCheckFailed, setWalletCheckFailed] = useState(false);
  const [isLoadingWallet, setIsLoadingWallet] = useState(false);
  const [isSubmittingFunding, setIsSubmittingFunding] = useState(false);
  const [fundingError, setFundingError] = useState('');
  // Refs as well as state: two fast clicks can fire before React re-renders the disabled button,
  // and a second payment/release request must never be sent.
  const fundingInFlight = useRef(false);
  const approvalInFlight = useRef(false);
  const [approvalError, setApprovalError] = useState('');

  // Submission Modal state
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [submissionTitle, setSubmissionTitle] = useState('');
  const [submissionDesc, setSubmissionDesc] = useState('');
  const [submissionLinks, setSubmissionLinks] = useState('');
  const [submissionFiles, setSubmissionFiles] = useState<string[]>([]);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isSubmittingWork, setIsSubmittingWork] = useState(false);

  // Revision Modal state
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [revisionNotes, setRevisionNotes] = useState('');
  const [isSubmittingRevision, setIsSubmittingRevision] = useState(false);

  // Approval & Rating Modal state
  const [isApprovalModalOpen, setIsApprovalModalOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);

  // Counter proposal modal state
  const [isCounterModalOpen, setIsCounterModalOpen] = useState(false);
  const [counterAmount, setCounterAmount] = useState('');
  const [isSubmittingCounter, setIsSubmittingCounter] = useState(false);

  // Decline modal state (Type A centered modal)
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');

  // Image lightbox preview modal
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Description show more/less state
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);

  useEffect(() => {
    if (id) {
      fetchBookingDetails();
    }
  }, [id]);

  // ?action=submit|review|fund opens the matching dialog once the booking has loaded, and only when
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
      setIsSubmitModalOpen(true);
    } else if (action === 'review' && role === 'client' && (booking.status === 'delivered' || (booking.status === 'completed' && !booking.review))) {
      setApprovalError('');
      setIsApprovalModalOpen(true);
    } else if (action === 'fund' && role === 'client' && booking.status === 'awaiting_payment' && !counter) {
      openFunding();
    }
    // openFunding is stable for this purpose; run once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking, urlActionHandled, user?.id]);

  const fetchBookingDetails = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const item = await bookingWorkflowService.getBooking(id!);
      setBooking(item);
    } catch (err: any) {
      console.error('Error loading booking:', err);
      setError(err.response?.data?.error || err.message || 'Booking could not be loaded');
      toast.error("We couldn't load booking details.");
    } finally {
      setIsLoading(false);
    }
  };

  // GET /wallet returns { data: { wallet: { availableBalance, escrowBalance, ... } } }. An unknown balance
  // stays null (never shown as 0): the server re-checks the balance when the payment is submitted.
  const fetchWalletBalance = async () => {
    setIsLoadingWallet(true);
    setWalletCheckFailed(false);
    try {
      const res = await api.get('/wallet');
      const wallet = res.data?.data?.wallet;
      const avail = Number(wallet?.availableBalance);
      setWalletAvailableBalance(Number.isFinite(avail) ? Math.floor(avail * 100) / 100 : null);
      const held = Number(wallet?.escrowBalance);
      setWalletEscrowBalance(Number.isFinite(held) ? held : null);
      if (!Number.isFinite(avail)) setWalletCheckFailed(true);
    } catch {
      setWalletAvailableBalance(null);
      setWalletEscrowBalance(null);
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

  const isClient = user?.id === booking?.client?._id;
  const isCreator = user?.id === booking?.creator?._id;
  const otherParty = isClient ? booking?.creator : booking?.client;

  // Escrow Funding
  const handleConfirmFunding = async () => {
    if (!booking || fundingInFlight.current) return;
    fundingInFlight.current = true;
    try {
      setIsSubmittingFunding(true);
      setFundingError('');
      // Success is only shown after the server confirms the escrow payment was recorded.
      await bookingWorkflowService.payBooking(booking._id);
      toast.success(`Payment confirmed. ${formatMoney(booking.amount, booking.currency)} is now held in escrow.`);
      setIsFundingModalOpen(false);
      fetchBookingDetails();
    } catch (err: any) {
      const msg = err.response
        ? err.response?.data?.error || err.response?.data?.message || 'The payment was not completed.'
        : 'No connection to MyArteLab. The payment was not sent; check your connection and try again.';
      setFundingError(`${msg.replace(/\.?$/, '.')} Nothing was charged.`);
    } finally {
      fundingInFlight.current = false;
      setIsSubmittingFunding(false);
    }
  };

  // Creator Accepts Booking Request -> moves to awaiting_payment
  const handleAcceptRequest = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.acceptBooking(booking._id);
      toast.success('Booking accepted. The client has been notified to fund escrow.');
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't accept this booking.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Creator Declines Booking Request
  const handleDeclineRequest = () => {
    if (!booking) return;
    setDeclineReason('');
    setIsDeclineModalOpen(true);
  };

  const handleConfirmDecline = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.rejectBooking(booking._id, declineReason.trim() || 'Declined by creator');
      toast.success('Booking request declined.');
      setIsDeclineModalOpen(false);
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't decline this booking.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Client Accepts Counter Offer -> moves to awaiting_payment at new amount
  const handleAcceptCounter = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.acceptCounterProposal(booking._id);
      toast.success('Counter offer accepted. You can now fund the project.');
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't accept the counter offer.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Client Declines Counter Offer
  const handleRejectCounter = async () => {
    if (!booking) return;
    try {
      setIsProcessingAction(true);
      await bookingWorkflowService.rejectCounterProposal(booking._id);
      toast.success('Counter offer declined.');
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't decline the counter offer.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Creator Sends Counter Offer
  const handleSendCounter = async () => {
    if (!booking) return;
    const amountNum = parseFloat(counterAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      toast.error('Please enter a valid amount.');
      return;
    }
    try {
      setIsSubmittingCounter(true);
      await bookingWorkflowService.counterProposal(booking._id, amountNum);
      toast.success(`Counter offer of ${amountNum} USDC sent.`);
      setIsCounterModalOpen(false);
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't send your counter offer.");
    } finally {
      setIsSubmittingCounter(false);
    }
  };

  // File Upload for Deliverables
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploadingFile(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const res = await uploadService.uploadImage(file);
          const url = res.data?.data?.url || res.data?.url;
          if (url) {
            setSubmissionFiles((prev) => [...prev, url]);
          }
        } catch {
          setSubmissionFiles((prev) => [...prev, URL.createObjectURL(file)]);
        }
      }
    } finally {
      setIsUploadingFile(false);
    }
  };

  // Creator Submits Work
  const handleSubmitWork = async () => {
    if (!booking) return;
    if (!submissionTitle.trim()) {
      toast.error('Please enter a title for this delivery.');
      return;
    }

    const linksArray = submissionLinks
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    try {
      setIsSubmittingWork(true);
      await bookingWorkflowService.submitDeliverables(booking._id, {
        title: submissionTitle.trim(),
        description: submissionDesc.trim(),
        files: submissionFiles,
        fileUrl: submissionFiles[0] || '',
        links: linksArray,
      });

      toast.success('Work submitted. The client has been notified for review.');
      setIsSubmitModalOpen(false);
      setSubmissionTitle('');
      setSubmissionDesc('');
      setSubmissionLinks('');
      setSubmissionFiles([]);
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't submit your deliverables.");
    } finally {
      setIsSubmittingWork(false);
    }
  };

  // Client Requests Revision
  const handleRequestRevision = async () => {
    if (!booking) return;
    if (!revisionNotes.trim()) {
      toast.error('Please describe what changes are needed.');
      return;
    }

    try {
      setIsSubmittingRevision(true);
      await bookingWorkflowService.requestRevision(booking._id, revisionNotes.trim());
      toast.success('Revision requested. The creator has been notified.');
      setIsRevisionModalOpen(false);
      setRevisionNotes('');
      fetchBookingDetails();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "We couldn't submit your revision request.");
    } finally {
      setIsSubmittingRevision(false);
    }
  };

  // Client Approves Project & Releases Escrow
  const handleApproveProject = async () => {
    if (!booking || approvalInFlight.current) return;
    approvalInFlight.current = true;
    const releasing = booking.status === 'delivered';
    try {
      setIsSubmittingApproval(true);
      setApprovalError('');
      // Errors propagate from the service: success is only shown once the server confirms.
      const updated = await bookingWorkflowService.approveAndComplete(booking._id, {
        rating,
        comment: reviewComment.trim(),
      });

      if (!releasing) {
        toast.success('Review saved. Thank you.');
      } else if (updated?.paymentStatus === 'released') {
        toast.success(`Approved. ${formatMoney(updated.creatorAmount ?? priceBreakdown(booking).net, booking.currency)} was released to ${booking.creator.name}.`);
      } else {
        toast.success('Approved. The booking is complete.');
      }
      setIsApprovalModalOpen(false);
      fetchBookingDetails();
    } catch (err: any) {
      const msg = err.response
        ? err.response?.data?.error || 'The approval was not completed.'
        : 'No connection to MyArteLab. Nothing was released; check your connection and try again.';
      setApprovalError(releasing ? `${msg.replace(/\.?$/, '.')} The payment is still held in escrow.` : msg);
    } finally {
      approvalInFlight.current = false;
      setIsSubmittingApproval(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-28 text-gray-400">
        <Spinner size="lg" variant="primary" />
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Project not available</h2>
        <p className="text-xs text-gray-500">{error || 'This project could not be found.'}</p>
        <Button
          onClick={() => (window.location.href = '/bookings')}
          className="min-h-[44px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold px-5"
        >
          Back to bookings
        </Button>
      </div>
    );
  }

  // Shared status / price / escrow presentation (same wording as the bookings list)
  const role = bookingRole(booking, user?.id);
  const view = statusView(booking, role);
  const price = priceForRole(booking, role);
  const breakdown = priceBreakdown(booking);
  const timing = bookingTiming(booking);
  const escrow = escrowView(booking, role);
  const transactions = booking.transactions || [];
  const showStepper = !['cancelled', 'disputed'].includes(booking.status);

  // Stepper phase mapping (5 unified phases)
  const getTimelineSteps = () => {
    const isRevision = !!(booking.revisionRequests && booking.revisionRequests.length > 0) && booking.status === 'in_progress';
    const isFundedOrBeyond = ['confirmed', 'in_progress', 'delivered', 'completed'].includes(booking.status);
    const isDeliveredOrDone = ['delivered', 'completed'].includes(booking.status);

    return [
      {
        id: 'submitted',
        label: 'Request sent',
        active: true,
        done: true,
      },
      {
        id: 'accepted',
        label: 'Accepted',
        active: booking.status !== 'pending',
        done: booking.status !== 'pending',
      },
      {
        id: 'funded',
        label: 'Escrow funded',
        active: isFundedOrBeyond || booking.status === 'awaiting_payment',
        done: isFundedOrBeyond,
      },
      {
        id: 'in_progress',
        label: isRevision ? 'Revision in progress' : 'In production',
        active: isFundedOrBeyond,
        done: isDeliveredOrDone,
      },
      {
        id: 'completed',
        label: 'Completed',
        active: booking.status === 'completed',
        done: booking.status === 'completed',
      },
    ];
  };

  const timelineSteps = getTimelineSteps();
  const completedStepsCount = timelineSteps.filter((s) => s.done).length;
  const firstIncompleteIdx = timelineSteps.findIndex((s) => !s.done);
  const activeStepIdx = firstIncompleteIdx !== -1 ? firstIncompleteIdx : timelineSteps.length - 1;
  const currentStep = timelineSteps[activeStepIdx];
  const progressPercentage = (completedStepsCount / (timelineSteps.length - 1)) * 100;

  const deliverables = booking.expectedDeliverables || [];
  const submissions = booking.submissions || [];
  const referenceImages = booking.attachments || [];
  const hasActiveCounterOffer = !!(
    booking.counterProposal &&
    !booking.counterProposal.applied &&
    booking.counterProposal.amount
  );
  const latestRevision = booking.revisionRequests && booking.revisionRequests.length > 0
    ? booking.revisionRequests[booking.revisionRequests.length - 1]
    : null;
  const isLongDescription = (booking.serviceDescription || '').length > 240;
  const deliverablesCount = deliverables.length;

  /** Price, fee, where the money is, and the user's own transaction records for this booking. */
  const renderPaymentSummary = (rail: boolean) => {
    const cur = booking.currency;
    const body = (
      <div className="space-y-3" data-testid={rail ? 'payment-summary-rail' : 'payment-summary'}>
        <dl className="space-y-1.5 text-[14px]">
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600 dark:text-gray-400">Booking price</dt>
            <dd className="font-semibold text-gray-900 dark:text-gray-100">{formatMoney(breakdown.total, cur)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600 dark:text-gray-400">Platform fee ({breakdown.rate}%)</dt>
            <dd className="text-gray-800 dark:text-gray-200">{formatMoney(breakdown.fee, cur)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600 dark:text-gray-400">{role === 'creator' ? 'You receive' : 'Creator receives'}</dt>
            <dd className="text-gray-800 dark:text-gray-200">{formatMoney(breakdown.net, cur)}</dd>
          </div>
        </dl>
        <div className="pt-2 border-t border-[#DADDE1] dark:border-[#2f3032]">
          <p className="text-[14px] font-semibold text-gray-900 dark:text-gray-100">{escrow.label}</p>
          <p className="text-[14px] text-gray-600 dark:text-gray-400 leading-snug">{escrow.detail}</p>
        </div>
        {transactions.length > 0 && (
          <div className="pt-2 border-t border-[#DADDE1] dark:border-[#2f3032]">
            <p className="text-[14px] font-semibold text-gray-900 dark:text-gray-100">Your transactions</p>
            <ul className="mt-1 space-y-2">
              {transactions.map((t) => (
                <li key={t.transactionId} className="text-[14px]">
                  <div className="flex justify-between gap-3">
                    <span className="text-gray-700 dark:text-gray-300">{TRANSACTION_LABEL[t.type] || formatCategory(t.type)}</span>
                    <span className="font-medium text-gray-900 dark:text-gray-100">
                      {t.type === 'payment' ? '−' : '+'}
                      {formatMoney(t.amount, t.currency)}
                    </span>
                  </div>
                  <div className="text-[12px] text-gray-500 dark:text-gray-400">
                    {formatCategory(t.status)} · {formatDate(t.completedAt || t.createdAt)} ·{' '}
                    <span className="font-mono break-all">{t.transactionId}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[12px] text-gray-500 dark:text-gray-400">
          Booking reference <span className="font-mono break-all">{booking.bookingId || booking._id}</span>
        </p>
        <a href="/wallet" className="inline-flex items-center min-h-[40px] text-[14px] font-medium text-[#9747FF] hover:underline">
          View balances and history in Wallet
        </a>
      </div>
    );
    if (rail) return <RailSection title="Payment & escrow">{body}</RailSection>;
    return (
      <section aria-label="Payment and escrow" className="rounded-xl border border-[#DADDE1] dark:border-[#2f3032] p-3">
        <h3 className="text-[14px] font-bold text-gray-500 dark:text-gray-400 mb-2">Payment &amp; escrow</h3>
        {body}
      </section>
    );
  };

  const renderStatusAction = () => {
    // 1. Creator - Pending request
    if (isCreator && booking.status === 'pending') {
      return (
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-800/40">
          <div className="text-xs text-gray-700 dark:text-gray-300">
            <span className="font-semibold text-gray-900 dark:text-gray-100">{booking.client.name}</span> sent you a project proposal for <strong className="text-[#9747FF]">{booking.amount} {booking.currency}</strong>.
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              onClick={handleAcceptRequest}
              disabled={isProcessingAction}
              className="h-[56px] px-4 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs cursor-pointer"
            >
              {isProcessingAction ? <Spinner size="sm" variant="white" className="mr-1" /> : null}
              Accept booking
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setCounterAmount(String(booking.amount));
                setIsCounterModalOpen(true);
              }}
              disabled={isProcessingAction}
              className="h-[56px] px-3 text-[16px] font-semibold rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] text-[#9747FF] hover:bg-purple-50 dark:hover:bg-purple-950/30 cursor-pointer"
            >
              Counter offer
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleDeclineRequest}
              disabled={isProcessingAction}
              className="h-[56px] px-2.5 text-[16px] rounded-[10px] text-gray-500 hover:text-rose-600 cursor-pointer"
            >
              Decline
            </Button>
          </div>
        </div>
      );
    }

    // 2. Client - Counter offer received
    if (isClient && hasActiveCounterOffer) {
      return (
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-800/40">
          <div className="text-xs text-gray-700 dark:text-gray-300">
            <span className="font-semibold text-gray-900 dark:text-gray-100">{booking.creator.name}</span> proposed a counter offer of <strong className="text-[#9747FF]">{booking.counterProposal?.amount} {booking.currency}</strong> (originally {booking.amount} {booking.currency}).
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              onClick={handleAcceptCounter}
              disabled={isProcessingAction}
              className="h-[56px] px-4 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs cursor-pointer"
            >
              {isProcessingAction ? <Spinner size="sm" variant="white" className="mr-1" /> : null}
              Accept offer
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleRejectCounter}
              disabled={isProcessingAction}
              className="h-[56px] px-3 text-[16px] font-semibold rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] text-gray-700 dark:text-gray-300 cursor-pointer"
            >
              Decline
            </Button>
          </div>
        </div>
      );
    }

    // 3. Client - Escrow funding required
    if (isClient && booking.status === 'awaiting_payment') {
      return (
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-800/40">
          <div className="text-xs text-gray-700 dark:text-gray-300">
            Proposal accepted. Deposit <strong className="text-gray-900 dark:text-gray-100">{booking.amount} {booking.currency}</strong> into escrow to begin production.
          </div>
          <Button
            size="sm"
            onClick={openFunding}
            className="h-[56px] px-4 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Fund escrow</span>
          </Button>
        </div>
      );
    }

    // 4. Creator - Awaiting client escrow deposit
    if (isCreator && booking.status === 'awaiting_payment') {
      return (
        <div className="pt-2 p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Accepted. Awaiting client deposit of {booking.amount} {booking.currency} into escrow before work begins.</span>
        </div>
      );
    }

    // 5. Revision requested
    if (latestRevision && booking.status === 'in_progress') {
      return (
        <div className="pt-2 p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revision requested by {booking.client.name}</span>
            </div>
            {isCreator && (
              <Button
                size="sm"
                onClick={() => setIsSubmitModalOpen(true)}
                className="h-[56px] px-3 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs cursor-pointer"
              >
                Submit revised work
              </Button>
            )}
          </div>
          <p className="text-gray-700 dark:text-gray-300 italic">
            "{latestRevision.notes}"
          </p>
        </div>
      );
    }

    // 6. Client - Deliverables ready for review
    if (isClient && booking.status === 'delivered') {
      return (
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/40">
          <div className="text-xs text-gray-700 dark:text-gray-300">
            Deliverables are ready for your review. Inspect the files below, then approve or request revisions.
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              onClick={() => { setApprovalError(''); setIsApprovalModalOpen(true); }}
              className="h-[56px] px-4 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs cursor-pointer"
            >
              Approve &amp; release funds
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsRevisionModalOpen(true)}
              className="h-[56px] px-3 text-[16px] font-semibold rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] text-gray-700 dark:text-gray-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              Request revision
            </Button>
          </div>
        </div>
      );
    }

    // 7. Client - Completed but not rated yet
    if (booking.status === 'completed' && isClient && !booking.review) {
      return (
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/40">
          <div className="text-xs text-gray-700 dark:text-gray-300">
            Project completed. Leave a review for {booking.creator.name}.
          </div>
          <Button
            size="sm"
            onClick={() => { setApprovalError(''); setIsApprovalModalOpen(true); }}
            className="h-[56px] px-4 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs cursor-pointer"
          >
            <Star className="w-3.5 h-3.5 mr-1 fill-current" />
            Leave a review
          </Button>
        </div>
      );
    }

    // Everything else: say what happens next (waiting, done, cancelled, disputed, creator in progress).
    return (
      <div
        className={cn(
          'pt-2 p-3 rounded-xl border text-[15px] flex flex-wrap items-center justify-between gap-3',
          view.tone === 'alert'
            ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 text-rose-900 dark:text-rose-200'
            : 'border-[#DADDE1] dark:border-[#2f3032] bg-gray-50/60 dark:bg-white/[0.02] text-gray-700 dark:text-gray-300'
        )}
        data-testid="next-step"
      >
        <p>{view.next}</p>
        {view.action === 'submit' && role === 'creator' && (
          <Button
            size="sm"
            onClick={() => setIsSubmitModalOpen(true)}
            className="h-[44px] px-4 text-[15px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white cursor-pointer"
          >
            {view.actionLabel}
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="w-full relative">
      {/* 3-Column Desktop Layout (Preserved platform architecture) */}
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
            Interactive Project Workspace, Clean Horizontal Dividers
           ========================================================================= */}
        <section className="col-span-1 lg:col-span-6 flex flex-col gap-6">
          
          {/* Top Bar: Back & ID */}
          <div className="flex items-center justify-between pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <a
              href="/bookings"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400 hover:text-[#9747FF] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to bookings</span>
            </a>

            <div className="flex items-center gap-2">
              <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                {booking.bookingId || booking._id.slice(-8)}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => (window.location.href = `/messages?user=${otherParty?._id}`)}
                className="h-[56px] text-[16px] rounded-[10px] border-[#DADDE1] dark:border-[#2f3032] text-gray-700 dark:text-gray-200"
              >
                <MessageSquare className="w-3.5 h-3.5 mr-1" />
                Message {otherParty?.name?.split(' ')[0] || ''}
              </Button>
            </div>
          </div>

          {/* =========================================================================
              SECTION A: BOOKING SUMMARY & STATUS (Compact, Status-Aware, Contextual)
             ========================================================================= */}
          <div className="pb-5 border-b border-[#DADDE1] dark:border-[#2f3032] space-y-4">
            {/* The other party */}
            {(() => {
              const other = role === 'creator' ? booking.client : booking.creator;
              const otherRole = role === 'creator' ? 'Client' : 'Creator';
              const profileHref = role === 'creator' ? undefined : `/creators/${booking.creator._id}`;
              const avatar = (
                <span className="w-11 h-11 rounded-full overflow-hidden bg-gray-200 dark:bg-gray-700 shrink-0 flex items-center justify-center font-semibold text-gray-700 dark:text-gray-200">
                  {other?.avatar ? <img src={getAvatarUrl(other.avatar)} alt="" className="w-full h-full object-cover" /> : (other?.name || 'U')[0]?.toUpperCase()}
                </span>
              );
              return (
                <div className="flex items-center gap-3">
                  {profileHref ? <a href={profileHref} aria-hidden="true" tabIndex={-1}>{avatar}</a> : avatar}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {profileHref ? (
                        <a href={profileHref} className="font-semibold text-[16px] text-gray-900 dark:text-gray-100 hover:text-[#9747FF] truncate">
                          {other?.name}
                        </a>
                      ) : (
                        <span className="font-semibold text-[16px] text-gray-900 dark:text-gray-100 truncate">{other?.name}</span>
                      )}
                      {other?.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
                      <span className="text-[13px] text-gray-500 dark:text-gray-400">· {otherRole}</span>
                    </div>
                    <p className="text-[14px] text-gray-500 dark:text-gray-400">Requested {formatDate(booking.createdAt)}</p>
                  </div>
                </div>
              );
            })()}

            {/* Project Title & Category */}
            <div className="space-y-1">
              <span className="text-[14px] font-medium text-gray-500 dark:text-gray-400">
                {formatCategory(booking.category)}
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100 tracking-tight leading-snug">
                {booking.serviceTitle}
              </h1>
            </div>

            {/* Key facts */}
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-[#DADDE1] dark:border-[#2f3032]">
              <div>
                <dt className="text-[13px] text-gray-500 dark:text-gray-400">Status</dt>
                <dd className="mt-1"><BookingStatusPill label={view.label} tone={view.tone} /></dd>
              </div>
              <div>
                <dt className="text-[13px] text-gray-500 dark:text-gray-400">{price.label}</dt>
                <dd className="mt-0.5 text-[15px] font-semibold text-gray-900 dark:text-gray-100">{price.value}</dd>
                {price.detail && <dd className="text-[12px] text-gray-500 dark:text-gray-400">{price.detail}</dd>}
              </div>
              <div>
                <dt className="text-[13px] text-gray-500 dark:text-gray-400">Timing</dt>
                <dd className={cn('mt-0.5 text-[14px] font-medium', timing.overdue ? 'text-rose-700 dark:text-rose-300' : 'text-gray-800 dark:text-gray-200')}>
                  {timing.text || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-gray-500 dark:text-gray-400">Payment</dt>
                <dd className="mt-0.5 text-[14px] font-medium text-gray-800 dark:text-gray-200">{escrow.label}</dd>
              </div>
            </dl>

            {/* Milestone Progress Tracker (forward path only: hidden for cancelled / disputed bookings) */}
            {showStepper && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Project milestones
                  </h4>
                  <span className="text-gray-300 dark:text-gray-700">•</span>
                  <span className="text-xs font-semibold text-[#9747FF]">
                    {booking.status === 'completed'
                      ? 'All milestones completed'
                      : `Step ${activeStepIdx + 1} of ${timelineSteps.length}: ${currentStep?.label}`}
                  </span>
                </div>
                <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500 hidden sm:inline-block">
                  {completedStepsCount} of {timelineSteps.length} complete
                </span>
              </div>

              {/* Stepper Track */}
              <div className="relative pt-1 pb-1">
                <div className="absolute top-[14px] sm:top-[16px] left-[10%] right-[10%] h-0.5 bg-gray-200 dark:bg-[#2f3032] -translate-y-1/2 z-0">
                  <div
                    className="h-full bg-[#9747FF] transition-all duration-500 ease-out"
                    style={{ width: `${Math.min(100, Math.max(0, progressPercentage))}%` }}
                  />
                </div>

                <div className="relative z-10 grid grid-cols-5 gap-1">
                  {timelineSteps.map((step, idx) => {
                    const isDone = step.done;
                    const isCurrent = idx === activeStepIdx && booking.status !== 'completed';

                    return (
                      <div key={step.id} className="flex flex-col items-center text-center">
                        <div
                          className={cn(
                            'w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all',
                            isDone
                              ? 'bg-[#9747FF] text-white shadow-xs'
                              : isCurrent
                              ? 'bg-white dark:bg-[#18191a] border-2 border-[#9747FF] text-[#9747FF] ring-4 ring-[#9747FF]/15'
                              : 'bg-white dark:bg-[#18191a] border border-gray-300 dark:border-gray-700 text-gray-400 dark:text-gray-500'
                          )}
                        >
                          {isDone ? (
                            <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5]" />
                          ) : (
                            <span className="text-[11px] sm:text-xs">{idx + 1}</span>
                          )}
                        </div>

                        <span
                          className={cn(
                            'text-[10px] sm:text-xs mt-2 text-center font-medium leading-tight max-w-[64px] sm:max-w-[85px] transition-colors',
                            isCurrent
                              ? 'text-[#9747FF] font-bold'
                              : isDone
                              ? 'text-gray-900 dark:text-gray-100 font-semibold'
                              : 'text-gray-400 dark:text-gray-500'
                          )}
                        >
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            )}

            {/* Contextual Action Callout (Display only the action relevant to current status) */}
            {renderStatusAction()}

            {/* Payment & escrow summary on small screens (the right rail shows it on desktop) */}
            <div className="lg:hidden">
              {renderPaymentSummary(false)}
            </div>
          </div>

          {/* =========================================================================
              SECTION B: PROJECT BRIEF & SCOPE (Unified Brief, Notes & Moodboards)
             ========================================================================= */}
          <div className="space-y-3 pb-5 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <h3 className="font-bold text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Project brief &amp; scope
            </h3>

            {/* Description with Show More / Show Less */}
            <div className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap">
              {isLongDescription && !isDescriptionExpanded ? (
                <>
                  <p>{booking.serviceDescription.slice(0, 240)}...</p>
                  <button
                    type="button"
                    onClick={() => setIsDescriptionExpanded(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#9747FF] hover:underline mt-1 cursor-pointer"
                  >
                    <span>Show more</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <p>{booking.serviceDescription}</p>
                  {isLongDescription && (
                    <button
                      type="button"
                      onClick={() => setIsDescriptionExpanded(false)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#9747FF] hover:underline mt-1 cursor-pointer"
                    >
                      <span>Show less</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Special Client Instructions / Notes */}
            {booking.metadata?.notes && (
              <div className="p-3 rounded-xl border-l-2 border-[#9747FF] bg-purple-50/40 dark:bg-purple-950/20 text-xs">
                <span className="font-semibold text-gray-900 dark:text-gray-100 block mb-0.5">Special instructions:</span>
                <p className="italic text-gray-600 dark:text-gray-400">{booking.metadata.notes}</p>
              </div>
            )}

            {/* Reference Files & Moodboards Gallery (only if provided) */}
            {referenceImages.length > 0 && (
              <div className="space-y-2 pt-2">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                  Reference files &amp; moodboards ({referenceImages.length})
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {referenceImages.map((imgUrl, i) => (
                    <div
                      key={i}
                      onClick={() => setPreviewImageUrl(getImageUrl(imgUrl))}
                      className="relative rounded-xl overflow-hidden border border-[#DADDE1] dark:border-[#2f3032] aspect-video group cursor-pointer bg-gray-100 dark:bg-gray-800"
                    >
                      <img
                        src={getImageUrl(imgUrl)}
                        alt={`Reference ${i + 1}`}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                        <Eye className="w-4 h-4" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* =========================================================================
              SECTION C: DELIVERABLES & SUBMISSIONS (Unified Deliverables & Stream)
             ========================================================================= */}
          <div className="space-y-4 pb-5 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Deliverables &amp; submissions ({deliverablesCount})
              </h3>
              {isCreator && ['in_progress', 'confirmed'].includes(booking.status) && (
                <Button
                  size="sm"
                  onClick={() => setIsSubmitModalOpen(true)}
                  className="h-[56px] px-4 text-[16px] font-semibold rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Submit work</span>
                </Button>
              )}
            </div>

            {/* Deliverables Checklist */}
            <div className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">
              {deliverables.map((del) => (
                <div key={del.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Package className="w-4 h-4 text-[#9747FF] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-xs sm:text-sm text-gray-900 dark:text-gray-100">
                        {del.title}
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Format: <span className="font-medium text-gray-700 dark:text-gray-300">{del.format}</span>
                      </p>
                      {del.description && (
                        <p className="text-xs text-gray-400 mt-0.5">{del.description}</p>
                      )}
                    </div>
                  </div>

                  <span
                    className={cn(
                      'text-[10px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 uppercase',
                      del.status === 'approved' && 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-300',
                      del.status === 'submitted' && 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
                      del.status === 'in_progress' && 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
                      del.status === 'pending' && 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                    )}
                  >
                    {del.status}
                  </span>
                </div>
              ))}
            </div>

            {/* Work Submissions Stream */}
            {submissions.length > 0 ? (
              <div className="pt-2 space-y-3">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
                  Work submissions ({submissions.length})
                </span>

                <div className="divide-y divide-[#DADDE1] dark:divide-[#2f3032]">
                  {submissions.map((sub, idx) => (
                    <div key={sub.id || idx} className="py-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[11px] px-2.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/50 text-[#9747FF]">
                            Version {sub.version || idx + 1}
                          </span>
                          <h4 className="font-semibold text-xs sm:text-sm text-gray-900 dark:text-gray-100">
                            {sub.title}
                          </h4>
                        </div>
                        <span className="text-[11px] text-gray-400">
                          {new Date(sub.uploadedAt).toLocaleDateString()}
                        </span>
                      </div>

                      {sub.description && (
                        <p className="text-xs text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap">
                          {sub.description}
                        </p>
                      )}

                      {/* Files Attached */}
                      {sub.files && sub.files.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {sub.files.map((file, fIdx) => (
                            <a
                              key={fIdx}
                              href={getImageUrl(file)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-gray-800 border border-[#DADDE1] dark:border-[#2f3032] text-xs font-medium text-gray-800 dark:text-gray-200 hover:text-[#9747FF] transition-colors"
                            >
                              <Download className="w-3.5 h-3.5 text-[#9747FF]" />
                              <span>Deliverable file {fIdx + 1}</span>
                            </a>
                          ))}
                        </div>
                      )}

                      {/* External Links */}
                      {sub.links && sub.links.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {sub.links.map((link, lIdx) => (
                            <a
                              key={lIdx}
                              href={link}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-purple-50 dark:bg-purple-950/40 text-xs font-semibold text-[#9747FF] hover:underline"
                            >
                              <span>{link.replace(/^https?:\/\//, '').split('/')[0]}</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-4 text-center">
                <p className="text-xs text-gray-500 dark:text-gray-400 italic">
                  No work submitted yet. Uploaded deliverables and files will appear here once shared by the creator.
                </p>
              </div>
            )}
          </div>

          {/* =========================================================================
              SECTION D: COMPLETED REVIEW & RATING (When Project is Completed)
             ========================================================================= */}
          {booking.status === 'completed' && booking.review && (
            <div className="py-4 border-b border-[#DADDE1] dark:border-[#2f3032] space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="font-bold text-xs uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    Project completed &amp; reviewed
                  </h4>
                </div>
                <div className="flex items-center gap-1 text-amber-500 font-bold text-xs">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className={cn(
                        'w-3.5 h-3.5',
                        i < booking.review!.rating ? 'fill-current text-amber-500' : 'text-gray-300'
                      )}
                    />
                  ))}
                  <span className="ml-1 text-gray-900 dark:text-gray-100">{booking.review.rating}.0</span>
                </div>
              </div>

              {booking.review.comment && (
                <p className="text-xs text-gray-700 dark:text-gray-300 italic leading-relaxed">
                  "{booking.review.comment}"
                </p>
              )}
            </div>
          )}
        </section>

        {/* =========================================================================
            RIGHT COLUMN (lg:col-span-3, hidden on mobile/tablet)
            Participants, Escrow Security & Timeline Summary
           ========================================================================= */}
        <aside className="hidden lg:flex flex-col gap-6 lg:col-span-3 sticky top-20">
          
          <RailSection title="People">
            <a href={`/creators/${booking.creator._id}`} className="flex items-center gap-3 py-1.5 group">
              <RailAvatar src={booking.creator.avatar} name={booking.creator.name} />
              <span className="min-w-0">
                <span className="flex items-center gap-1">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate group-hover:underline">
                    {booking.creator.name}
                  </span>
                  {booking.creator.isVerified && <VerifiedBadge className="w-3.5 h-3.5" showTooltip={false} />}
                </span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">Creator</span>
              </span>
            </a>
            <div className="flex items-center gap-3 py-1.5">
              <RailAvatar src={booking.client.avatar} name={booking.client.name} />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{booking.client.name}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">Client</span>
              </span>
            </div>
          </RailSection>

          {renderPaymentSummary(true)}

          <RailSection title="Dates">
            <RailStat label="Start" value={new Date(booking.startDate).toLocaleDateString()} />
            <RailStat label="Target completion" value={new Date(booking.endDate).toLocaleDateString()} />
            {booking.completedAt && (
              <RailStat label="Completed" value={new Date(booking.completedAt).toLocaleDateString()} />
            )}
          </RailSection>
        </aside>
      </div>

      {/* =========================================================================
          MODALS & DRAWERS (Responsive mobile Drawer / desktop Dialog)
         ========================================================================= */}

      {/* 1. Escrow Funding — everything the client needs before committing money */}
      {(() => {
        const cur = booking.currency;
        const short = walletAvailableBalance !== null && walletAvailableBalance < booking.amount;
        const body = (
          <div className="space-y-4" data-testid="funding-body">
            <dl className="space-y-1.5 text-[15px]">
              <div className="flex justify-between gap-3">
                <dt className="text-gray-600 dark:text-gray-400">You pay into escrow</dt>
                <dd className="font-bold text-gray-900 dark:text-gray-100">{formatMoney(breakdown.total, cur)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-[14px]">
                <dt className="text-gray-500 dark:text-gray-400">{booking.creator.name} receives on approval</dt>
                <dd className="text-gray-800 dark:text-gray-200">{formatMoney(breakdown.net, cur)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-[14px]">
                <dt className="text-gray-500 dark:text-gray-400">Platform fee ({breakdown.rate}%, included)</dt>
                <dd className="text-gray-800 dark:text-gray-200">{formatMoney(breakdown.fee, cur)}</dd>
              </div>
              <div className="flex justify-between gap-3 pt-1.5 border-t border-[#DADDE1] dark:border-[#2f3032]">
                <dt className="text-gray-600 dark:text-gray-400">Your available balance</dt>
                <dd className="font-semibold text-gray-900 dark:text-gray-100" aria-live="polite">
                  {isLoadingWallet ? 'Checking…' : walletAvailableBalance !== null ? formatMoney(walletAvailableBalance, cur) : 'Unavailable'}
                </dd>
              </div>
              {walletEscrowBalance !== null && walletEscrowBalance > 0 && (
                <div className="flex justify-between gap-3 text-[14px]">
                  <dt className="text-gray-500 dark:text-gray-400">Already held in escrow</dt>
                  <dd className="text-gray-800 dark:text-gray-200">{formatMoney(walletEscrowBalance, cur)}</dd>
                </div>
              )}
            </dl>

            {walletCheckFailed && !isLoadingWallet && (
              <p className="text-[14px] text-gray-600 dark:text-gray-400">
                We couldn't check your balance right now. You can still continue: the payment is checked again before anything moves.
              </p>
            )}

            {short ? (
              <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-[14px] text-amber-900 dark:text-amber-200 space-y-2">
                <p>
                  You need {formatMoney(Math.round((booking.amount - (walletAvailableBalance || 0)) * 100) / 100, cur)} more in your available balance.
                  Add USDC (Solana) to your wallet, then come back to fund escrow.
                </p>
                <a href="/wallet" className="inline-flex items-center justify-center w-full h-[44px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold">
                  Add funds to wallet
                </a>
              </div>
            ) : (
              <ul className="text-[14px] text-gray-600 dark:text-gray-400 space-y-1 list-disc pl-5">
                <li>{formatMoney(breakdown.total, cur)} is reserved from your available balance and shown as "Held in escrow" in your Wallet.</li>
                <li>It is released to {booking.creator.name} only when you approve the delivered work.</li>
                <li>Once funded, you can no longer cancel this booking yourself. If the work needs changes, request a revision.</li>
              </ul>
            )}

            {fundingError && (
              <p role="alert" className="rounded-[10px] border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-[14px] text-red-700 dark:text-red-300">
                {fundingError}
              </p>
            )}

            <div className="flex items-center gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setIsFundingModalOpen(false)}
                disabled={isSubmittingFunding}
                className="min-h-[44px] flex-1 sm:flex-none rounded-[10px] text-[15px] px-4 border-[#DADDE1] dark:border-[#2f3032]"
              >
                Not now
              </Button>
              <Button
                onClick={handleConfirmFunding}
                disabled={isSubmittingFunding || isLoadingWallet || short}
                className="min-h-[44px] flex-[2] sm:flex-1 rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold px-5"
              >
                {isSubmittingFunding ? (
                  <>
                    <Spinner size="sm" variant="white" className="mr-1" />
                    Processing payment…
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 mr-1" />
                    Pay {formatMoney(breakdown.total, cur)} into escrow
                  </>
                )}
              </Button>
            </div>
          </div>
        );
        const onOpenChange = (open: boolean) => !isSubmittingFunding && setIsFundingModalOpen(open);
        return isMobile ? (
          <Drawer open={isFundingModalOpen} onOpenChange={onOpenChange}>
            <DrawerContent className="p-4 bg-white dark:bg-[#18191a] border-[#DADDE1] dark:border-[#2f3032] max-h-[92dvh] overflow-y-auto">
              <DrawerHeader className="text-left px-0 pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
                <DrawerTitle className="text-[17px] font-bold text-gray-900 dark:text-gray-100">Fund escrow</DrawerTitle>
                <DrawerDescription className="text-[14px] text-gray-500">For "{booking.serviceTitle}"</DrawerDescription>
              </DrawerHeader>
              <div className="py-4">{body}</div>
            </DrawerContent>
          </Drawer>
        ) : (
          <Dialog open={isFundingModalOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] p-5 rounded-2xl">
              <DialogHeader className="pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
                <DialogTitle className="text-[17px] font-bold text-gray-900 dark:text-gray-100">Fund escrow</DialogTitle>
                <DialogDescription className="text-[14px] text-gray-500">For "{booking.serviceTitle}"</DialogDescription>
              </DialogHeader>
              <div className="pt-2">{body}</div>
            </DialogContent>
          </Dialog>
        );
      })()}

      {/* 2. Creator Submit Deliverables Modal */}
      <Dialog open={isSubmitModalOpen} onOpenChange={setIsSubmitModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] p-5">
          <DialogHeader className="pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <DialogTitle className="text-base font-bold text-gray-900 dark:text-gray-100">
              Submit deliverables
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              Share completed files, design assets, or project links for client review.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="space-y-1">
              <label className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                Delivery title <span className="text-[#9747FF]">*</span>
              </label>
              <Input
                variant="line"
                placeholder="e.g. Final Vector Package & Style Guide v1"
                value={submissionTitle}
                onChange={(e) => setSubmissionTitle(e.target.value)}
                className="h-[56px] text-[16px]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                Notes or instructions
              </label>
              <Textarea
                variant="line"
                rows={3}
                placeholder="Explain the updates made, file structure, or how to inspect the work..."
                value={submissionDesc}
                onChange={(e) => setSubmissionDesc(e.target.value)}
                className="text-[16px] resize-none"
              />
            </div>

            {/* File Upload */}
            <div className="space-y-1">
              <label className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                Upload assets or files
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="file"
                  multiple
                  onChange={handleFileUpload}
                  className="text-xs text-gray-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:bg-purple-50 file:text-[#9747FF] hover:file:bg-purple-100"
                />
                {isUploadingFile && <Spinner size="sm" variant="primary" />}
              </div>
              {submissionFiles.length > 0 && (
                <p className="text-[11px] text-emerald-600 font-medium">
                  {submissionFiles.length} file(s) attached
                </p>
              )}
            </div>

            {/* Links */}
            <div className="space-y-1">
              <label className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                External links (one per line)
              </label>
              <Textarea
                variant="line"
                rows={2}
                placeholder="https://www.figma.com/file/..., https://github.com/..."
                value={submissionLinks}
                onChange={(e) => setSubmissionLinks(e.target.value)}
                className="text-[16px] font-mono resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DADDE1] dark:border-[#2f3032]">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsSubmitModalOpen(false)}
                disabled={isSubmittingWork}
                className="min-h-[44px] rounded-[10px] border-[#DADDE1] dark:border-[#2f3032] text-[15px] px-4"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSubmitWork}
                disabled={isSubmittingWork}
                className="min-h-[44px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold px-5"
              >
                {isSubmittingWork ? <Spinner size="sm" variant="white" className="mr-1" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                Submit work
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 3. Client Request Revision Modal */}
      <Dialog open={isRevisionModalOpen} onOpenChange={setIsRevisionModalOpen}>
        <DialogContent className="max-w-md rounded-2xl bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] p-5">
          <DialogHeader className="pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <DialogTitle className="text-base font-bold text-gray-900 dark:text-gray-100">
              Request revision
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              Describe the changes or refinements you would like {booking.creator.name} to make.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <label className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                Revision details <span className="text-[#9747FF]">*</span>
              </label>
              <Textarea
                variant="line"
                rows={4}
                placeholder="Describe what needs adjustment (e.g., color tweaks, missing asset formats, copy changes)..."
                value={revisionNotes}
                onChange={(e) => setRevisionNotes(e.target.value)}
                className="text-[16px] resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DADDE1] dark:border-[#2f3032]">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsRevisionModalOpen(false)}
                disabled={isSubmittingRevision}
                className="min-h-[44px] rounded-[10px] border-[#DADDE1] dark:border-[#2f3032] text-[15px] px-4"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleRequestRevision}
                disabled={isSubmittingRevision}
                className="min-h-[44px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold px-5"
              >
                {isSubmittingRevision ? <Spinner size="sm" variant="white" className="mr-1" /> : <RotateCcw className="w-3.5 h-3.5 mr-1" />}
                Send revision request
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 4. Client Approval & Rating Modal */}
      <Dialog open={isApprovalModalOpen} onOpenChange={setIsApprovalModalOpen}>
        <DialogContent className="max-w-md rounded-2xl bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] p-5">
          <DialogHeader className="pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <DialogTitle className="text-base font-bold text-gray-900 dark:text-gray-100">
              {booking.status === 'delivered' ? 'Approve and release payment' : `Review ${booking.creator.name}`}
            </DialogTitle>
            <DialogDescription className="text-[14px] text-gray-500">
              {booking.status === 'delivered'
                ? 'Only approve once the delivered work meets what you agreed. This cannot be undone.'
                : 'Your rating is shown on their profile.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {booking.status === 'delivered' && (
              <dl className="space-y-1.5 text-[14px] rounded-xl border border-[#DADDE1] dark:border-[#2f3032] p-3" data-testid="release-breakdown">
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600 dark:text-gray-400">Held in escrow</dt>
                  <dd className="font-semibold text-gray-900 dark:text-gray-100">{formatMoney(breakdown.total, booking.currency)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600 dark:text-gray-400">Released to {booking.creator.name}</dt>
                  <dd className="text-gray-900 dark:text-gray-100">{formatMoney(breakdown.net, booking.currency)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600 dark:text-gray-400">Platform fee ({breakdown.rate}%)</dt>
                  <dd className="text-gray-900 dark:text-gray-100">{formatMoney(breakdown.fee, booking.currency)}</dd>
                </div>
              </dl>
            )}
            {/* Interactive Stars */}
            <div className="space-y-2 text-center py-2">
              <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                Rate your experience:
              </span>
              <div className="flex items-center justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`${star} star${star === 1 ? '' : 's'}`}
                    aria-pressed={star === rating}
                    className="w-[44px] h-[44px] flex items-center justify-center rounded-full hover:scale-110 transition-transform cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
                  >
                    <Star
                      className={cn(
                        'w-7 h-7',
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-gray-300 dark:text-gray-700'
                      )}
                    />
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 font-medium">
                {rating === 5 && 'Outstanding work! Highly recommended.'}
                {rating === 4 && 'Great results and communication.'}
                {rating === 3 && 'Met expectations.'}
                {rating < 3 && 'Needs improvement.'}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-[15px] font-semibold text-gray-800 dark:text-gray-200">
                Review (optional)
              </label>
              <Textarea
                variant="line"
                rows={3}
                placeholder="Share a few words about the quality, communication, and overall experience..."
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                className="text-[16px] resize-none"
              />
            </div>

            {approvalError && (
              <p role="alert" className="rounded-[10px] border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-[14px] text-red-700 dark:text-red-300">
                {approvalError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DADDE1] dark:border-[#2f3032]">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsApprovalModalOpen(false)}
                disabled={isSubmittingApproval}
                className="min-h-[44px] rounded-[10px] border-[#DADDE1] dark:border-[#2f3032] text-[15px] px-4"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleApproveProject}
                disabled={isSubmittingApproval}
                className="min-h-[44px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold px-5"
              >
                {isSubmittingApproval ? <Spinner size="sm" variant="white" className="mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                {isSubmittingApproval
                  ? booking.status === 'delivered' ? 'Releasing…' : 'Saving…'
                  : booking.status === 'delivered' ? `Approve and release ${formatMoney(breakdown.net, booking.currency)}` : 'Submit review'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 5. Counter Proposal Modal */}
      <Dialog open={isCounterModalOpen} onOpenChange={setIsCounterModalOpen}>
        <DialogContent className="max-w-md rounded-2xl bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] p-5">
          <DialogHeader className="pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <DialogTitle className="text-base font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#9747FF]" />
              <span>Send counter offer</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              Propose a revised budget for this project.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="flex justify-between text-xs py-1 border-b border-[#DADDE1]/60 dark:border-[#2f3032]">
              <span className="text-gray-500">Original budget:</span>
              <span className="font-semibold text-gray-900 dark:text-gray-100">
                {booking.amount} {booking.currency}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[15px] font-medium text-gray-700 dark:text-gray-300">
                Your proposed budget ({booking.currency})
              </label>
              <div className="relative">
                <DollarSign className="absolute left-0 top-2.5 h-4 w-4 text-gray-400 pointer-events-none" />
                <Input
                  type="number"
                  min="1"
                  step="0.01"
                  variant="line"
                  placeholder="Enter revised amount"
                  value={counterAmount}
                  onChange={(e) => setCounterAmount(e.target.value)}
                  className="h-[56px] pl-6 text-[16px] font-semibold"
                />
              </div>
              {Number(counterAmount) > 0 && (
                <p className="text-[14px] text-gray-600 dark:text-gray-400" aria-live="polite">
                  You would receive {formatMoney(Math.round(Number(counterAmount) * (100 - breakdown.rate)) / 100, booking.currency)} after the{' '}
                  {breakdown.rate}% platform fee. The client must accept the new price before paying.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DADDE1] dark:border-[#2f3032]">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsCounterModalOpen(false)}
                disabled={isSubmittingCounter}
                className="min-h-[44px] rounded-[10px] border-[#DADDE1] dark:border-[#2f3032] text-[15px] px-4"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSendCounter}
                disabled={isSubmittingCounter}
                className="min-h-[44px] rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white text-[15px] font-semibold px-5"
              >
                {isSubmittingCounter ? <Spinner size="sm" variant="white" className="mr-1" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                Send counter offer
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Decline Booking Modal (Type A: Centered Modal on both mobile & desktop) */}
      <Dialog open={isDeclineModalOpen} onOpenChange={setIsDeclineModalOpen}>
        <DialogContent className="w-full max-w-[calc(100%-2rem)] sm:max-w-md rounded-2xl bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] p-5">
          <DialogHeader className="pb-3 border-b border-[#DADDE1] dark:border-[#2f3032]">
            <DialogTitle className="text-base font-bold text-gray-900 dark:text-gray-100">
              Decline booking request
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              Let the client know why you cannot take on this project.
            </DialogDescription>
          </DialogHeader>
          <div className="py-3">
            <label className="text-[15px] font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">
              Reason for declining (optional)
            </label>
            <Textarea
              variant="line"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="e.g. Schedule conflict, project scope outside current focus..."
              rows={3}
              className="w-full text-[16px] resize-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DADDE1] dark:border-[#2f3032]">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDeclineModalOpen(false)}
              className="text-[16px] h-[56px] px-4 rounded-[10px] cursor-pointer"
              disabled={isProcessingAction}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmDecline}
              disabled={isProcessingAction}
              className="bg-red-600 hover:bg-red-700 text-white font-semibold text-[16px] h-[56px] px-4 rounded-[10px] cursor-pointer"
            >
              {isProcessingAction ? <Spinner size="sm" variant="white" className="mr-1" /> : null}
              Decline booking
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 6. Lightbox Preview Modal */}
      {previewImageUrl && (
        <Dialog open={!!previewImageUrl} onOpenChange={() => setPreviewImageUrl(null)}>
          <DialogContent className="max-w-3xl p-2 bg-black/95 border-none rounded-2xl overflow-hidden">
            <div className="relative flex items-center justify-center min-h-[300px]">
              <img
                src={previewImageUrl}
                alt="Enlarged preview"
                className="max-h-[80vh] w-auto object-contain rounded-lg"
              />
              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/90 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
