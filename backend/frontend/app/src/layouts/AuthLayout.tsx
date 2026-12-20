import React from 'react';

interface AuthLayoutProps {
  children: React.ReactNode;
  title: React.ReactNode;
  subtitle?: string;
  /** Kept so existing pages compile; the layout is the same everywhere now. */
  illustration?: string;
  illustrationHeadline?: string;
  illustrationSubtext?: string;
  showBackButton?: boolean;
  minimal?: boolean;
}

/**
 * Sign in, sign up and the other account screens: one narrow column, like the rest of the app.
 * A short heading, the form, and the legal line at the bottom. Same on phone and desktop.
 */
export function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  return (
    <div className="min-h-[100dvh] w-full flex flex-col bg-white dark:bg-black px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))] [-webkit-text-size-adjust:100%] [text-size-adjust:100%] selection:bg-purple-100 selection:text-[#9747FF] dark:selection:bg-[#9747FF]/20">
      <main className="w-full max-w-[400px] mx-auto flex-1 flex flex-col pt-6 sm:pt-0 sm:justify-center sm:py-10">
        <h1 className="text-[24px] leading-[1.25] font-bold tracking-[-0.01em] text-[#111827] dark:text-[#e7e9ea]">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] leading-[1.5] text-gray-500 dark:text-[#71767b]">{subtitle}</p>}

        <div className="mt-6 w-full">{children}</div>
      </main>

      <footer className="w-full max-w-[400px] mx-auto pt-6 text-center">
        <p className="text-[12px] leading-[1.5] text-gray-400 dark:text-[#71767b]">
          By continuing, you agree to our{' '}
          <a href="/legal" className="underline underline-offset-2 hover:text-[#9747FF]">Terms</a> and{' '}
          <a href="/privacy-policy" className="underline underline-offset-2 hover:text-[#9747FF]">Privacy Policy</a>.
        </p>
      </footer>
    </div>
  );
}
