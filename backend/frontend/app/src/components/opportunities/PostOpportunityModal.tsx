import { useState } from 'react';
import { LINE_SELECT } from '@/components/ui/fieldStyles';
import { projectService } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { apiErrorMessage } from '@/lib/opportunities';
import { ActionScreen, ErrorLine, ResultView } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';
import type { Project } from '@/types';

interface PostOpportunityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (project: Project) => void;
}

/** Categories and timings allowed by the Project model. */
export const CATEGORIES: Array<[string, string]> = [
  ['photography', 'Photography'],
  ['videography', 'Videography'],
  ['graphic_design', 'Graphic design'],
  ['ui_ux_design', 'UI/UX design'],
  ['content_creation', 'Content creation'],
  ['ugc_creators', 'UGC'],
  ['creative_direction', 'Creative direction'],
  ['motion_graphics', 'Motion graphics'],
  ['crafts_handmade', 'Crafts & handmade'],
  ['other', 'Other'],
];
const TIMINGS: Array<[string, string]> = [
  ['urgent', 'Urgent'],
  ['1-week', 'Within 1 week'],
  ['2-weeks', 'Within 2 weeks'],
  ['1-month', 'Within 1 month'],
  ['2-months', 'Within 2 months'],
  ['3-months', 'Within 3 months'],
  ['flexible', 'Flexible'],
];

const FIELD = '';
const SELECT = LINE_SELECT;
const LABEL = 'block text-[14px] font-medium text-gray-500 dark:text-[#71767b]';

/** Post an opportunity: a full page on phones, a popup on desktop, the button at the bottom. */
export function PostOpportunityModal({ isOpen, onClose, onSuccess }: PostOpportunityModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('graphic_design');
  const [description, setDescription] = useState('');
  const [minBudget, setMinBudget] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [timeline, setTimeline] = useState('2-weeks');
  const [deadline, setDeadline] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [posted, setPosted] = useState<Project | null>(null);

  const reset = () => {
    setTitle('');
    setCategory('graphic_design');
    setDescription('');
    setMinBudget('');
    setMaxBudget('');
    setTimeline('2-weeks');
    setDeadline('');
    setError('');
    setPosted(null);
  };

  const close = () => {
    if (isSubmitting) return;
    const done = posted;
    reset();
    onClose();
    if (done) onSuccess?.(done);
  };

  const handleSubmit = async () => {
    const min = Number(minBudget);
    const max = Number(maxBudget || minBudget);
    if (title.trim().length < 5) return setError('Add a title (at least 5 characters).');
    if (description.trim().length < 20) return setError('Describe the work (at least 20 characters).');
    if (!Number.isFinite(min) || min < 10) return setError('Budget starts at 10 USDC.');
    if (!Number.isFinite(max) || max < min) return setError('The maximum can’t be below the minimum.');

    setIsSubmitting(true);
    setError('');
    try {
      const res = await projectService.createProject({
        title: title.trim(),
        description: description.trim(),
        category,
        budget: { min, max, currency: 'USDC', negotiable: true },
        timeline,
        deadline: deadline || undefined,
        projectType: 'one-time',
      });
      const project = res.data?.data?.project;
      if (!project) throw new Error('No project returned');
      setPosted(project);
    } catch (err) {
      const { message, reachedServer } = apiErrorMessage(err);
      setError(reachedServer ? message || 'Your opportunity was not posted.' : 'No connection. Your opportunity was not posted.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (posted) {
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
        <ResultView tone="success" title="Opportunity posted" line="Creators can now send you proposals." />
      </ActionScreen>
    );
  }

  return (
    <ActionScreen
      open={isOpen}
      onClose={close}
      title="Post an opportunity"
      busy={isSubmitting}
      testId="post-opportunity"
      footer={
        <button type="button" onClick={handleSubmit} disabled={isSubmitting} className={PRIMARY_BUTTON}>
          {isSubmitting && <Spinner size="sm" variant="white" />}
          Post
        </button>
      }
    >
      <div className="flex flex-col gap-[26px]">
        <label>
          <span className={LABEL}>Title</span>
          <Input variant="line" value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} maxLength={120} />
        </label>
        <label>
          <span className={LABEL}>What do you need done?</span>
          <Textarea variant="line" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>
          <span className={LABEL}>Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={SELECT}>
            {CATEGORIES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label>
            <span className={LABEL}>Min budget (USDC)</span>
            <Input
              variant="line"
              type="number"
              inputMode="decimal"
              min={10}
              placeholder="0"
              value={minBudget}
              onChange={(e) => setMinBudget(e.target.value)}
              className={FIELD}
              aria-label="Minimum budget"
            />
          </label>
          <label>
            <span className={LABEL}>Max budget (USDC)</span>
            <Input
              variant="line"
              type="number"
              inputMode="decimal"
              min={10}
              placeholder="0"
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              className={FIELD}
              aria-label="Maximum budget"
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <label>
            <span className={LABEL}>Timing</span>
            <select value={timeline} onChange={(e) => setTimeline(e.target.value)} className={SELECT}>
              {TIMINGS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={LABEL}>Deadline (optional)</span>
            <Input
              variant="line"
              type="date"
              value={deadline}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setDeadline(e.target.value)}
              className={cn(FIELD, 'cursor-pointer')}
              aria-label="Deadline"
            />
          </label>
        </div>
      </div>
      {error && <ErrorLine>{error}</ErrorLine>}
    </ActionScreen>
  );
}
