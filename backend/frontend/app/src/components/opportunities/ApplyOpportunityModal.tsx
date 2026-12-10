import { useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerDescription,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useIsMobile } from '@/hooks/use-mobile';
import { projectService } from '@/lib/api';
import { toast } from '@/components/ui/sonner';
import {
  Plus,
  Trash2,
  X,
  Send,
} from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import type { Project } from '@/types';
import { apiErrorMessage, budgetLabel, suggestedTurnaround, timelineLabel } from '@/lib/opportunities';

type FieldErrors = Partial<Record<'amount' | 'timeline' | 'coverLetter' | 'link', string>>;
const MIN_PROPOSAL_LENGTH = 20;

interface ApplyOpportunityModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  onSuccess?: () => void;
}

export function ApplyOpportunityModal({ isOpen, onClose, project, onSuccess }: ApplyOpportunityModalProps) {
  const isMobile = useIsMobile();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // A ref as well as state: a fast double click/Enter fires twice before React re-renders the disabled button.
  const submittingRef = useRef(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState('');

  const [proposedAmount, setProposedAmount] = useState(
    project.budget?.max ? String(project.budget.max) : '150'
  );
  const [proposedTimeline, setProposedTimeline] = useState(suggestedTurnaround(project.timeline));
  const [coverLetter, setCoverLetter] = useState('');
  const [portfolioLink, setPortfolioLink] = useState('');
  const [portfolioLinks, setPortfolioLinks] = useState<Array<{ url: string; title: string }>>([]);

  const handleAddLink = () => {
    const trimmed = portfolioLink.trim();
    if (!trimmed) return;
    if (!/^https?:\/\/\S+\.\S+/.test(trimmed)) {
      setErrors((e) => ({ ...e, link: 'Enter a full link starting with https://' }));
      return;
    }
    if (portfolioLinks.some((l) => l.url === trimmed)) {
      setErrors((e) => ({ ...e, link: 'You have already added this link.' }));
      return;
    }
    setErrors((e) => ({ ...e, link: undefined }));
    setPortfolioLinks([...portfolioLinks, { url: trimmed, title: 'Portfolio Work' }]);
    setPortfolioLink('');
  };

  const handleRemoveLink = (idx: number) => {
    setPortfolioLinks(portfolioLinks.filter((_, i) => i !== idx));
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const amt = Number(proposedAmount);
    if (!proposedAmount.trim() || !Number.isFinite(amt) || amt <= 0) next.amount = 'Enter your quote as a number above 0.';
    if (!proposedTimeline.trim()) next.timeline = 'Say how long the work will take, e.g. 5 days.';
    else if (proposedTimeline.trim().length > 200) next.timeline = 'Keep this under 200 characters.';
    const letter = coverLetter.trim();
    if (letter.length < MIN_PROPOSAL_LENGTH) {
      next.coverLetter = `Write at least ${MIN_PROPOSAL_LENGTH} characters (${letter.length} so far).`;
    }
    if (portfolioLink.trim()) next.link = 'Press Add to include this link, or clear the field.';
    return next;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setFormError('');

    const found = validate();
    setErrors(found);
    const firstInvalid = (['amount', 'timeline', 'coverLetter', 'link'] as const).find((k) => found[k]);
    if (firstInvalid) {
      document.getElementById(`apply-${firstInvalid}`)?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await projectService.applyToProject(project._id, {
        coverLetter: coverLetter.trim(),
        proposedBudget: {
          amount: Number(proposedAmount),
          currency: project.budget?.currency || 'USDC',
        },
        proposedTimeline: proposedTimeline.trim(),
        portfolioLinks,
      });

      toast.success('Proposal sent. You can follow it under My proposals.');
      onClose();
      onSuccess?.();
    } catch (error) {
      console.error('Failed to submit application:', error);
      const { message, reachedServer } = apiErrorMessage(error);
      if (/already applied/i.test(message)) {
        // Duplicate: the server keeps the first proposal. Close and refresh so the card shows its state.
        toast.info('You have already sent a proposal for this opportunity.');
        onClose();
        onSuccess?.();
      } else if (/no longer accepting/i.test(message)) {
        setFormError('This opportunity is no longer taking proposals.');
        onSuccess?.();
      } else if (!reachedServer) {
        setFormError('Your proposal was not sent: there is no connection to MyArteLab. Check your internet and try again.');
      } else {
        setFormError(message || 'Your proposal was not sent. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const fieldError = (key: keyof FieldErrors) =>
    errors[key] ? (
      <p id={`apply-${key}-error`} className="text-[14px] text-red-600 dark:text-red-400">
        {errors[key]}
      </p>
    ) : null;
  const errorProps = (key: keyof FieldErrors) => ({
    id: `apply-${key}`,
    'aria-invalid': !!errors[key] || undefined,
    'aria-describedby': errors[key] ? `apply-${key}-error` : undefined,
  });
  const errorBorder = (key: keyof FieldErrors) => (errors[key] ? 'border-red-500 dark:border-red-500' : '');

  const modalBody = (
    <form onSubmit={handleSubmit} noValidate aria-busy={isSubmitting} className="flex flex-col h-full max-h-[85vh]">
      {/* Header */}
      <div className="shrink-0 flex items-start justify-between pb-3.5 border-b border-[#DADDE1] dark:border-[#2f3032] px-5 sm:px-6 pt-5">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-gray-100 tracking-tight leading-tight line-clamp-2">
            Proposal for {project.title}
          </h2>
          <p className="text-[14px] text-gray-500 dark:text-gray-400 mt-0.5">
            Client budget {budgetLabel(project.budget)}
            {project.timeline ? ` · ${timelineLabel(project.timeline)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-11 h-11 rounded-full bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Form Content - Clean ash-divider rhythm */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
        {/* Proposed Budget & Timeline */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label htmlFor="apply-amount" className="text-[15px] font-semibold text-gray-700 dark:text-gray-300">
              Your quote ({project.budget?.currency || 'USDC'}) <span className="text-red-500" aria-hidden="true">*</span>
            </Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">
                USDC
              </span>
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={proposedAmount}
                onChange={(e) => setProposedAmount(e.target.value)}
                {...errorProps('amount')}
                className={`h-[56px] pl-14 rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] bg-white dark:bg-[#18191a] text-[16px] font-semibold ${errorBorder('amount')}`}
                required
              />
            </div>
            {fieldError('amount')}
          </div>

          <div className="space-y-1">
            <Label htmlFor="apply-timeline" className="text-[15px] font-semibold text-gray-700 dark:text-gray-300">
              Turnaround <span className="text-red-500" aria-hidden="true">*</span>
            </Label>
            <Input
              type="text"
              placeholder="e.g. 5 days, 2 weeks"
              maxLength={200}
              value={proposedTimeline}
              onChange={(e) => setProposedTimeline(e.target.value)}
              {...errorProps('timeline')}
              className={`h-[56px] rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] bg-white dark:bg-[#18191a] text-[16px] ${errorBorder('timeline')}`}
              required
            />
            {fieldError('timeline')}
          </div>
        </div>

        {/* Cover Letter / Pitch */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="apply-coverLetter" className="text-[15px] font-semibold text-gray-700 dark:text-gray-300">
              Your proposal <span className="text-red-500" aria-hidden="true">*</span>
            </Label>
            <span className="text-[13px] text-gray-500 tabular-nums">{coverLetter.length}/2000</span>
          </div>
          <Textarea
            rows={4}
            maxLength={2000}
            placeholder="Introduce yourself, explain how you will approach their goals, and cite relevant visual experience..."
            value={coverLetter}
            onChange={(e) => setCoverLetter(e.target.value)}
            {...errorProps('coverLetter')}
            className={`rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] bg-white dark:bg-[#18191a] text-[16px] resize-none leading-relaxed ${errorBorder('coverLetter')}`}
            required
          />
          {fieldError('coverLetter') || (
            <p className="text-[13px] text-gray-500 dark:text-gray-400">At least {MIN_PROPOSAL_LENGTH} characters.</p>
          )}
        </div>

        {/* Portfolio Samples / Links */}
        <div className="space-y-1.5">
          <Label htmlFor="apply-link" className="text-[15px] font-semibold text-gray-700 dark:text-gray-300">
            Portfolio links <span className="font-normal text-gray-500">(optional)</span>
          </Label>
          <div className="flex gap-2">
            <Input
              type="url"
              placeholder="https://myartelab.com/post/... or your site"
              value={portfolioLink}
              onChange={(e) => {
                setPortfolioLink(e.target.value);
                if (errors.link) setErrors((x) => ({ ...x, link: undefined }));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddLink();
                }
              }}
              {...errorProps('link')}
              className={`h-[56px] rounded-[10px] border border-[#DADDE1] dark:border-[#2f3032] bg-white dark:bg-[#18191a] text-[16px] ${errorBorder('link')}`}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddLink}
              className="min-h-[56px] rounded-[10px] border-[#9747FF]/30 text-[#9747FF] hover:bg-[#9747FF]/10 shrink-0 text-[15px] font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Add
            </Button>
          </div>

          {fieldError('link')}
          {portfolioLinks.length > 0 && (
            <div className="divide-y divide-[#DADDE1]/60 dark:divide-[#2f3032] border-t border-b border-[#DADDE1]/60 dark:border-[#2f3032] mt-2">
              {portfolioLinks.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between py-2 px-1 text-xs text-gray-800 dark:text-gray-200"
                >
                  <span className="truncate pr-2 font-mono text-[11px]">{item.url}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveLink(idx)}
                    className="w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-red-500 transition-colors cursor-pointer shrink-0"
                    aria-label={`Remove ${item.url}`}
                    title="Remove link"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {formError && (
        <p role="alert" className="shrink-0 mx-5 sm:mx-6 mb-3 rounded-[10px] border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-[14px] text-red-700 dark:text-red-300">
          {formError}
        </p>
      )}

      {/* Footer Actions */}
      <div className="shrink-0 flex items-center justify-end gap-3 p-4 border-t border-[#DADDE1] dark:border-[#2f3032] bg-white dark:bg-[#18191a]">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isSubmitting}
          className="flex-1 sm:flex-none rounded-[10px] px-5 text-[16px] font-medium cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={isSubmitting}
          className="flex-[2] sm:flex-none rounded-[10px] bg-[#9747FF] hover:bg-[#8534f0] text-white px-6 text-[16px] font-semibold shadow-xs cursor-pointer inline-flex items-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Spinner size="xs" variant="white" />
              <span>Sending…</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Send proposal</span>
            </>
          )}
        </Button>
      </div>
    </form>
  );

  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DrawerContent className="p-0 bg-white dark:bg-[#1a1b1c] rounded-t-2xl max-h-[92dvh] flex flex-col border-t border-[#DADDE1] dark:border-[#2f3032] shadow-2xl focus:outline-none z-[150]">
          <DrawerTitle className="sr-only">Submit Proposal</DrawerTitle>
          <DrawerDescription className="sr-only">
            Submit a proposal for this project
          </DrawerDescription>
          {modalBody}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg p-0 bg-white dark:bg-[#18191a] border border-[#DADDE1] dark:border-[#2f3032] rounded-2xl shadow-xl overflow-hidden">
        <DialogTitle className="sr-only">Submit Proposal</DialogTitle>
        <DialogDescription className="sr-only">
          Submit a proposal for this project
        </DialogDescription>
        {modalBody}
      </DialogContent>
    </Dialog>
  );
}
