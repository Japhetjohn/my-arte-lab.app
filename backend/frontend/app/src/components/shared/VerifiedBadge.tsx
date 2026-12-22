import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface VerifiedBadgeProps {
  className?: string;
  expiresAt?: string;
  showTooltip?: boolean;
  onClick?: () => void;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * The purple verified badge, centred on the capital letters of the text beside it in any font, on any
 * device. It sits on the text baseline in a box exactly one cap-height tall and the image is centred in
 * that box. The parent row must align its items on the baseline (flex items-baseline), not centre them.
 */
export function VerifiedBadge({ className, expiresAt, showTooltip = true, onClick, size = 'md' }: VerifiedBadgeProps) {
  const formatExpiry = (dateStr?: string) => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  // A permanent (team) badge is stored with a far-future end date: no date to show.
  const hasEnd = !!expiresAt && new Date(expiresAt).getFullYear() < 9000;
  const tooltipText = hasEnd ? `Verified until ${formatExpiry(expiresAt)}` : 'Verified';

  const px = size === 'sm' ? 14 : size === 'lg' ? 18 : 16;

  const img = (
    <img
      src="/images/verified-badge.png"
      alt="Verified"
      width={px}
      height={px}
      style={{ width: px, height: px, top: '50%', transform: 'translateY(-50%)' }}
      className="absolute left-0 max-w-none object-contain cursor-pointer"
      onClick={onClick}
    />
  );

  return (
    <span
      data-verified-badge=""
      className={cn('vbadge relative inline-block shrink-0 align-baseline', className)}
      style={{ width: px }}
    >
      {showTooltip ? (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>{img}</TooltipTrigger>
            <TooltipContent>
              <p>{tooltipText}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        img
      )}
    </span>
  );
}
