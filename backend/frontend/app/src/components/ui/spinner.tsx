import React from 'react';
import { cn } from '@/lib/utils';

export interface SpinnerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'primary' | 'white' | 'current' | 'muted';
  srLabel?: string;
}

const sizePx: Record<NonNullable<SpinnerProps['size']>, number> = {
  xs: 12,
  sm: 16,
  md: 22,
  lg: 28,
  xl: 40,
};

const variantClasses: Record<NonNullable<SpinnerProps['variant']>, string> = {
  primary: 'text-[#9747FF]',
  white: 'text-white',
  current: 'text-current',
  muted: 'text-gray-400 dark:text-gray-500',
};

/**
 * The MyArteLab spinner: a soft ring with a rounded arc turning on it.
 */
export function Spinner({
  size = 'sm',
  variant = 'primary',
  srLabel = 'Loading',
  className,
  style,
  ...props
}: SpinnerProps) {
  const px = sizePx[size];
  return (
    <div
      role="status"
      aria-label={srLabel}
      className={cn('inline-flex shrink-0 pointer-events-none', variantClasses[variant], className)}
      style={{ width: px, height: px, ...style }}
      {...props}
    >
      <svg viewBox="0 0 24 24" fill="none" className="w-full h-full animate-spin motion-reduce:animate-none" style={{ animationDuration: '0.7s' }} aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2.5" />
        <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {srLabel && <span className="sr-only">{srLabel}</span>}
    </div>
  );
}

/** While the app starts: the brand mark, gently breathing, on the page background. */
export function SplashScreen() {
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#fafafa] dark:bg-[#121212]" role="status" aria-label="Loading">
      <img src="/brand/logo-mark.png" alt="" className="w-14 h-14 select-none mal-breathe" draggable={false} />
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
          <p className="mt-4 text-sm font-medium text-gray-600 dark:text-gray-300">
            {message}
          </p>
        )}
        {subMessage && (
          <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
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
          <span className="text-xs text-gray-500 dark:text-gray-400">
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
        <p className="mt-3 text-sm font-medium text-gray-500 dark:text-gray-400">
          {message}
        </p>
      )}
      {subMessage && (
        <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
          {subMessage}
        </p>
      )}
    </div>
  );
}
