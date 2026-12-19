import { ActionScreen, ResultView } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';

interface SuccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Kept for older callers; the result badge is used instead. */
  illustration?: string;
}

/** A finished step: the round tick, a title, one line, one button at the bottom. */
export function SuccessModal({ isOpen, onClose, title, message, actionLabel = 'Continue', onAction }: SuccessModalProps) {
  return (
    <ActionScreen
      open={isOpen}
      onClose={onClose}
      title=""
      center
      testId="success"
      footer={
        <button type="button" onClick={onAction || onClose} className={PRIMARY_BUTTON}>
          {actionLabel}
        </button>
      }
    >
      <ResultView tone="success" title={title} line={message} />
    </ActionScreen>
  );
}
