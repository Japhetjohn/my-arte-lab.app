import { useRef, useState } from 'react';
import { projectService } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { apiErrorMessage, budgetLabel, clientName, suggestedTurnaround } from '@/lib/opportunities';
import { ActionScreen, ErrorLine, ResultView, type ResultTone } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';
import type { Project } from '@/types';

const MIN_PROPOSAL_LENGTH = 20;
const FIELD = 'h-[44px] text-[16px]';
const LABEL = 'block text-[13px] text-gray-500 dark:text-[#71767b]';

interface ApplyOpportunityModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  onSuccess?: () => void;
}

/** Send a proposal: quote, turnaround, a short pitch and an optional work link. Button at the bottom. */
export function ApplyOpportunityModal({ isOpen, onClose, project, onSuccess }: ApplyOpportunityModalProps) {
  const [amount, setAmount] = useState(project.budget?.max ? String(project.budget.max) : '');
  const [turnaround, setTurnaround] = useState(suggestedTurnaround(project.timeline));
  const [pitch, setPitch] = useState('');
  const [link, setLink] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // A ref as well as state: a fast double tap fires twice before React re-renders the disabled button.
  const submittingRef = useRef(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ tone: ResultTone; title: string; line: string } | null>(null);

  const cur = project.budget?.currency || 'USDC';
  const client = clientName(project).split(' ')[0] || 'The client';

  const close = () => {
    if (isSubmitting) return;
    const sent = !!result;
    onClose();
    if (sent) onSuccess?.();
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return setError('Enter your quote.');
    if (!turnaround.trim()) return setError('Say how long the work takes, e.g. 5 days.');
    if (pitch.trim().length < MIN_PROPOSAL_LENGTH) return setError(`Write at least ${MIN_PROPOSAL_LENGTH} characters about how you’d do it.`);
    const url = link.trim();
    if (url && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(url)) return setError('Paste a link that starts with https://');

    submittingRef.current = true;
    setIsSubmitting(true);
    setError('');
    try {
      await projectService.applyToProject(project._id, {
        coverLetter: pitch.trim(),
        proposedBudget: { amount: amt, currency: cur },
        proposedTimeline: turnaround.trim().slice(0, 200),
        portfolioLinks: url ? [{ url, title: 'Work sample' }] : [],
      });
      setResult({ tone: 'success', title: 'Proposal sent', line: `${client} reviews it next. You’ll be notified.` });
    } catch (err) {
      const { message, reachedServer } = apiErrorMessage(err);
      if (/already applied/i.test(message)) {
        setResult({ tone: 'waiting', title: 'Already sent', line: 'You sent a proposal for this opportunity before.' });
      } else if (/no longer accepting/i.test(message)) {
        setError('This opportunity is no longer taking proposals.');
      } else {
        setError(reachedServer ? message || 'Your proposal was not sent.' : 'No connection. Your proposal was not sent.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (result) {
    return (
      <ActionScreen
        open={isOpen}
        onClose={close}
        title=""
        center
        footer={
          <button type="button" onClick={close} className={PRIMARY_BUTTON} data-testid="result-done">
            Done
          </button>
        }
      >
        <ResultView tone={result.tone} title={result.title} line={result.line} />
      </ActionScreen>
    );
  }

  return (
    <ActionScreen
      open={isOpen}
      onClose={close}
      title="Submit proposal"
      busy={isSubmitting}
      testId="apply-screen"
      footer={
        <button type="button" onClick={handleSubmit} disabled={isSubmitting} className={PRIMARY_BUTTON}>
          {isSubmitting && <Spinner size="sm" variant="white" />}
          Send proposal
        </button>
      }
    >
      <p className="text-[15px] text-gray-500 dark:text-[#71767b]">
        {project.title} · {budgetLabel(project.budget)}
      </p>
      <div className="mt-6 flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-4">
          <label>
            <span className={LABEL}>Your quote ({cur})</span>
            <Input
              variant="line"
              type="number"
              inputMode="decimal"
              min={1}
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={FIELD}
              aria-label="Your quote"
            />
          </label>
          <label>
            <span className={LABEL}>Turnaround</span>
            <Input
              variant="line"
              placeholder="e.g. 5 days"
              value={turnaround}
              onChange={(e) => setTurnaround(e.target.value)}
              className={FIELD}
              aria-label="Turnaround"
              maxLength={200}
            />
          </label>
        </div>
        <Textarea
          variant="line"
          rows={4}
          placeholder="How you’d do it"
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
          className="text-[16px] resize-none"
          aria-label="Proposal"
        />
        <Input
          variant="line"
          type="url"
          inputMode="url"
          placeholder="Link to similar work (optional)"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          className="h-[52px] text-[16px]"
          aria-label="Work link"
        />
      </div>
      {error && <ErrorLine>{error}</ErrorLine>}
    </ActionScreen>
  );
}
