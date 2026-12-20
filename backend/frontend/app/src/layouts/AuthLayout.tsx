import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface AuthLayoutProps {
  children: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** The screen's buttons, right after the fields (main action first). */
  actions?: React.ReactNode;
  /** Shows a back arrow in the top bar. */
  onBack?: () => void;
  /** "2 of 4" in the top bar for step flows. */
  step?: { current: number; total: number };
  /** Terms line at the bottom of the page. */
  legal?: boolean;
  /** Kept so existing pages compile. */
  illustration?: string;
  illustrationHeadline?: string;
  illustrationSubtext?: string;
  showBackButton?: boolean;
  minimal?: boolean;
}

/**
 * Account screens: a slim top bar (back, wordmark, step), a heading set like the wallet greeting,
 * underlined fields with room between them, and the buttons straight after. Same on desktop.
 */
export function AuthLayout({ children, title, subtitle, actions, onBack, step, legal = false }: AuthLayoutProps) {
  return (
    <div className="min-h-[100dvh] w-full flex flex-col bg-white dark:bg-black px-6 pt-[env(safe-area-inset-top)] pb-[max(20px,env(safe-area-inset-bottom))] [-webkit-text-size-adjust:100%] [text-size-adjust:100%] selection:bg-purple-100 selection:text-[#9747FF] dark:selection:bg-[#9747FF]/20">
      <div className="w-full max-w-[420px] mx-auto flex-1 flex flex-col sm:flex-none sm:my-auto sm:py-10">
        <header className="relative h-[56px] shrink-0 flex items-center justify-between">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="-ml-2 w-10 h-10 rounded-full inline-flex items-center justify-center text-[#111827] dark:text-[#e7e9ea] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] outline-none cursor-pointer"
            >
              <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
            </button>
          ) : (
            <span />
          )}
          <a href="/home" className="absolute left-1/2 -translate-x-1/2 text-[18px] font-semibold tracking-tight text-[#9747FF] outline-none">
            MyArteLab
          </a>
          {step ? (
            <span className="text-[14px] tabular-nums text-gray-500 dark:text-[#71767b]" aria-label={`Step ${step.current} of ${step.total}`}>
              {step.current} of {step.total}
            </span>
          ) : (
            <span />
          )}
        </header>

        <h1 className="mt-10 text-[26px] leading-[1.25] font-semibold tracking-[-0.01em] text-[#181d27] dark:text-[#e7e9ea]">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] leading-[1.5] text-[#4b5563] dark:text-[#71767b]">{subtitle}</p>}

        <div className="mt-10 w-full">{children}</div>

        {actions && <div className="mt-12 w-full flex flex-col gap-4">{actions}</div>}

        {legal && (
          <p className="mt-auto pt-10 text-center text-[12px] leading-[1.5] text-gray-400 dark:text-[#71767b]">
            By continuing, you agree to our{' '}
            <a href="/legal" className="underline underline-offset-2 text-gray-400 dark:text-[#71767b] visited:text-gray-400 hover:text-[#9747FF]">Terms</a> and{' '}
            <a href="/privacy-policy" className="underline underline-offset-2 text-gray-400 dark:text-[#71767b] visited:text-gray-400 hover:text-[#9747FF]">Privacy Policy</a>.
          </p>
        )}
      </div>
    </div>
  );
}

/** "or" between the main button and Google. */
export function AuthOr() {
  return <p className="text-center text-[14px] text-gray-400 dark:text-[#71767b]">or</p>;
}
