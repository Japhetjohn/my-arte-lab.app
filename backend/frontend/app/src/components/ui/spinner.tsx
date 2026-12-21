import React from 'react';
import { cn } from '@/lib/utils';
import { Bone, DetailSkeleton, PostSkeleton, ProfileSkeleton, SettingsSkeleton, TitledListSkeleton, WalletSkeleton } from '@/components/ui/skeletons';

export interface SpinnerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'primary' | 'white' | 'current' | 'muted';
  srLabel?: string;
}

/** Dot diameter and the gap between dots, per size. */
const dotPx: Record<NonNullable<SpinnerProps['size']>, [number, number]> = {
  xs: [4, 3],
  sm: [5, 4],
  md: [7, 5],
  lg: [9, 6],
  xl: [11, 8],
};

const variantClasses: Record<NonNullable<SpinnerProps['variant']>, string> = {
  primary: 'text-[#9747FF]',
  white: 'text-white',
  current: 'text-current',
  muted: 'text-gray-400 dark:text-[#71767b]',
};

/**
 * The MyArteLab loader: three dots bouncing one after another.
 */
export function Spinner({
  size = 'sm',
  variant = 'primary',
  srLabel = 'Loading',
  className,
  style,
  ...props
}: SpinnerProps) {
  const [dot, gap] = dotPx[size];
  return (
    <div
      role="status"
      aria-label={srLabel}
      data-testid="loading-dots"
      className={cn('inline-flex shrink-0 items-center pointer-events-none', variantClasses[variant], className)}
      style={{ gap, height: dot * 3, ...style }}
      {...props}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          aria-hidden="true"
          className="mal-dot block rounded-full bg-current"
          style={{ width: dot, height: dot, animationDelay: `${i * 0.15}s` }}
        />
      ))}
      {srLabel && <span className="sr-only">{srLabel}</span>}
    </div>
  );
}

/** The skeleton of the page at `path`, so the start-up screen already looks like the page that is coming. */
function startupShape(path: string): React.ReactNode | null {
  const p = path.replace(/\/+$/, '') || '/';
  if (/^\/(login|register|forgot-password|reset-password|verify-email|onboarding)/.test(p)) return null;
  if (p === '/wallet') return <WalletSkeleton />;
  if (p === '/settings' || p === '/profile') return <SettingsSkeleton />;
  if (/^\/creators?\/./.test(p)) return <ProfileSkeleton />;
  if (/^\/(bookings?|support)\/./.test(p)) return <DetailSkeleton />;
  if (/^\/(bookings|projects|opportunities|creators)$/.test(p)) return <TitledListSkeleton cards />;
  if (/^\/(notifications|messages|support)$/.test(p)) return <TitledListSkeleton />;
  return <PostSkeleton count={3} />;
}

/** While the app starts: the shape of the page being opened (top bar + its content) in soft pulsing grey. */
export function SplashScreen() {
  const shape = startupShape(window.location.pathname);
  if (shape === null) return <div className="fixed inset-0 z-[90] bg-white dark:bg-black" data-testid="app-skeleton" />;
  return (
    <div className="fixed inset-0 z-[90] bg-[#fafafa] dark:bg-black overflow-hidden" data-testid="app-skeleton">
      <div className="h-[64px] px-4 lg:px-8 flex items-center justify-between pt-[env(safe-area-inset-top)]">
        <Bone className="h-6 w-32" />
        <Bone className="w-9 h-9" />
      </div>
      <div className="mx-auto w-full max-w-[600px] px-4 pt-6">{shape}</div>
    </div>
  );
}

export interface LoadingStateProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'page' | 'section' | 'inline';
  size?: SpinnerProps['size'];
  spinnerVariant?: SpinnerProps['variant'];
  message?: string;
  subMessage?: string;
}

/**
 * Standard container loading state with clean typography and no layout jumps.
 */
export function LoadingState({
  variant = 'section',
  size,
  spinnerVariant = 'primary',
  message,
  subMessage,
  className,
  ...props
}: LoadingStateProps) {
  const defaultSize = variant === 'page' ? 'lg' : variant === 'section' ? 'md' : 'sm';
  const resolvedSize = size || defaultSize;

  if (variant === 'page') {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center min-h-[60vh] py-20 animate-in fade-in duration-150',
          className
        )}
        {...props}
      >
        <Spinner size={resolvedSize} variant={spinnerVariant} />
        {message && (
          <p className="mt-4 text-sm font-medium text-gray-600 dark:text-[#e7e9ea]">
            {message}
          </p>
        )}
        {subMessage && (
          <p className="mt-1 text-xs text-gray-400 dark:text-[#71767b]">
            {subMessage}
          </p>
        )}
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <div
        className={cn('inline-flex items-center gap-2', className)}
        {...props}
      >
        <Spinner size={resolvedSize} variant={spinnerVariant} />
        {message && (
          <span className="text-xs text-gray-500 dark:text-[#71767b]">
            {message}
          </span>
        )}
      </div>
    );
  }

  // variant === 'section'
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center py-16 px-4 text-center animate-in fade-in duration-150',
        className
      )}
      {...props}
    >
      <Spinner size={resolvedSize} variant={spinnerVariant} />
      {message && (
        <p className="mt-3 text-sm font-medium text-gray-500 dark:text-[#71767b]">
          {message}
        </p>
      )}
      {subMessage && (
        <p className="mt-1 text-xs text-gray-400 dark:text-[#71767b]">
          {subMessage}
        </p>
      )}
    </div>
  );
}
