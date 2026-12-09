import React, { useEffect } from 'react';

interface AuthLayoutProps {
  children: React.ReactNode;
  title: React.ReactNode;
  subtitle?: string;
  illustration?: string;
  illustrationHeadline?: string;
  illustrationSubtext?: string;
  showBackButton?: boolean;
  /**
   * Minimal sign-in layout (used by Login): a single heading, a compact brand
   * mark instead of the large logo header, no illustration on mobile, and the
   * larger form typography. Other auth pages keep the default layout.
   */
  minimal?: boolean;
}

const DISPLAY_HEADING_CLASS =
  "font-['Andada_Pro',Georgia,serif] font-semibold leading-[1.08] tracking-[0.005em] text-gray-900";

export function AuthLayout({
  children,
  title,
  subtitle,
  illustration = '/images/auth-illustration.svg',
  minimal = false,
}: AuthLayoutProps) {
  // Minimal mode's display heading uses Andada Pro; load it only when needed.
  useEffect(() => {
    if (!minimal || document.getElementById('auth-display-font')) return;
    const link = document.createElement('link');
    link.id = 'auth-display-font';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Andada+Pro:wght@500;600&display=swap';
    document.head.appendChild(link);
  }, [minimal]);

  return (
    <div
      className={`min-h-[100dvh] w-full bg-white flex flex-col selection:bg-purple-100 selection:text-[#9747FF] ${
        minimal
          ? 'px-[20px] sm:px-6 lg:px-12 pt-[16px] pb-[max(16px,env(safe-area-inset-bottom))] lg:py-10 [-webkit-text-size-adjust:100%] [text-size-adjust:100%]' : 'px-4 sm:px-6 lg:px-12 py-4 sm:py-6 lg:py-10'
      }`}
    >
      {/* Main Content Area: Flex-1 grows to push mobile footer down when viewport has space */}
      <main className="w-full max-w-6xl mx-auto flex-1 flex flex-col justify-center items-center">
        <div className="w-full flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14 xl:gap-20 my-auto py-2">
          
          {/* ========================================================= */}
          {/* DESKTOP LEFT COLUMN — Taller Illustration                */}
          {/* ========================================================= */}
          <div className="hidden lg:flex lg:w-1/2 items-center justify-center select-none py-2">
            <div className={`w-full flex items-center justify-center${minimal ? ' flex-col' : ''}`}>
              {/* Desktop: display heading sits top-left, above the illustration */}
              {minimal && (
                <h1 className={`${DISPLAY_HEADING_CLASS} self-start mb-4 text-left text-[52px] xl:text-[56px]`}>{title}</h1>
              )}
              <img
                src={illustration}
                alt="Authentication illustration"
                className={`w-full h-auto object-contain ${
                  minimal ? 'max-h-[400px] xl:max-h-[460px]' : 'max-h-[560px] xl:max-h-[640px]'
                }`}
                loading="eager"
              />
            </div>
          </div>

          {/* ========================================================= */}
          {/* AUTH FORM COLUMN — Clean, Unboxed, Form Content          */}
          {/* ========================================================= */}
          <div className={`w-full lg:w-1/2 mx-auto flex flex-col justify-center ${minimal ? 'max-w-[480px] py-0 lg:py-2' : 'max-w-md py-2'}`}>
            {minimal ? (
              /* Mobile/tablet header: heading left, compact illustration right (no logo) */
              <div className="lg:hidden flex items-end justify-between gap-[12px] mb-[28px]">
                <h1 className={`${DISPLAY_HEADING_CLASS} shrink-0 text-[34px] min-[400px]:text-[37px]`}>{title}</h1>
                <img
                  src={illustration}
                  alt=""
                  aria-hidden="true"
                  className="min-w-0 w-[46%] max-w-[200px] h-auto object-contain object-right-bottom select-none max-[359px]:hidden"
                  loading="eager"
                />
              </div>
            ) : (
              <>
                {/* MyArteLab Brand Header */}
                <div className="mb-5 flex justify-center sm:justify-start">
                  <a
                    href="/home"
                    className="inline-flex items-center gap-2.5 group select-none cursor-pointer focus:outline-none"
                    aria-label="MyArteLab Home"
                  >
                    <img
                      src="/images/myartelab-logo.png"
                      alt="MyArteLab"
                      className="h-10 sm:h-11 md:h-12 w-auto object-contain transition-transform group-hover:scale-105"
                    />
                    <span className="font-bold text-2xl tracking-[-0.015em] text-gray-900 leading-none">
                      MyArteLab
                    </span>
                  </a>
                </div>

                {/* Mobile Illustration (Centered above form) */}
                <div className="lg:hidden flex justify-center mb-5 sm:mb-6 select-none">
                  <img
                    src={illustration}
                    alt="Authentication illustration"
                    className="w-44 sm:w-52 max-h-36 sm:max-h-40 h-auto object-contain"
                    loading="eager"
                  />
                </div>
              </>
            )}

            {/* Form Header (default layout only; minimal renders its heading above) */}
            {!minimal && (
              <div className="mb-5 sm:mb-6 text-center sm:text-left">
                <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs sm:text-sm text-gray-500 mt-1.5 leading-relaxed">
                    {subtitle}
                  </p>
                )}
              </div>
            )}

            {/* Form Fields & Actions */}
            <div className="w-full">
              {children}
            </div>

            {/* Desktop-only Legal Note under the form */}
            <div className={`hidden lg:block text-center ${minimal ? 'mt-10' : 'mt-6 pt-4'}`}>
              <p className="text-[11px] text-gray-400">
                By continuing, you agree to MyArteLab&apos;s{' '}
                <a href="/legal" className="text-gray-600 hover:text-[#9747FF] underline transition-colors">
                  Terms of Service
                </a>{' '}
                and{' '}
                <a href="/privacy-policy" className="text-gray-600 hover:text-[#9747FF] underline transition-colors">
                  Privacy Policy
                </a>.
              </p>
            </div>
          </div>

        </div>
      </main>

      {/* ========================================================= */}
      {/* MOBILE LEGAL FOOTER — Cleanly Anchored at Bottom of Page */}
      {/* ========================================================= */}
      <footer
        className={
          minimal
            ? 'lg:hidden w-full max-w-[480px] mx-auto mt-auto shrink-0 text-center pt-[24px]'
            : 'lg:hidden w-full mx-auto mt-auto shrink-0 text-center max-w-md pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom,20px))]'
        }
      >
        <p
          className={
            minimal
              ? 'text-[11px] leading-[1.5] text-gray-400 px-[8px]'
              : 'text-[11px] sm:text-xs text-gray-400 leading-relaxed px-4'
          }
        >
          By continuing, you agree to MyArteLab&apos;s{' '}
          <a href="/legal" className="min-h-0 min-w-0 text-gray-600 hover:text-[#9747FF] underline underline-offset-2 transition-colors">
            Terms of Service
          </a>{' '}
          and{' '}
          <a href="/privacy-policy" className="min-h-0 min-w-0 text-gray-600 hover:text-[#9747FF] underline underline-offset-2 transition-colors">
            Privacy Policy
          </a>.
        </p>
      </footer>
    </div>
  );
}
