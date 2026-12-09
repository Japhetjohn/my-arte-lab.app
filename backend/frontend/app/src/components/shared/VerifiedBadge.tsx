import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface VerifiedBadgeProps {
  className?: string;
  expiresAt?: string;
  showTooltip?: boolean;
  onClick?: () => void;
  size?: 'sm' | 'md' | 'lg';
}

// Scalloped seal: reads clearly as a verification mark at 14–20px, unlike a detailed illustration.
const SEAL_PATH =
  'M12 .8Q14.43 2.91 17.6 2.3Q18.65 5.35 21.7 6.4Q21.09 9.57 23.2 12Q21.09 14.43 21.7 17.6Q18.65 18.65 17.6 21.7Q14.43 21.09 12 23.2Q9.57 21.09 6.4 21.7Q5.35 18.65 2.3 17.6Q2.91 14.43 .8 12Q2.91 9.57 2.3 6.4Q5.35 5.35 6.4 2.3Q9.57 2.91 12 .8Z';

const SIZE_PX = { sm: 14, md: 16, lg: 20 } as const;

export function VerifiedBadge({ className, expiresAt, showTooltip = true, onClick, size = 'md' }: VerifiedBadgeProps) {
  const label = expiresAt
    ? `Verified until ${new Date(expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : 'Verified';
  const px = SIZE_PX[size];

  const badge = (
    <svg
      viewBox="0 0 24 24"
      width={px}
      height={px}
      role="img"
      aria-label={label}
      onClick={onClick}
      // Explicit width/height props set the default size; a w-/h- class passed by the caller still wins.
      className={cn('inline-block shrink-0 align-middle', onClick && 'cursor-pointer', className)}
    >
      <path d={SEAL_PATH} fill="#1D9BF0" />
      <path
        d="M7.6 12.3l2.9 2.9 5.9-6.1"
        fill="none"
        stroke="#fff"
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (!showTooltip) return badge;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent>
          <p>{label}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
