import React from 'react';

interface AuthLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  illustration?: string;
  illustrationHeadline?: string;
  illustrationSubtext?: string;
  showBackButton?: boolean;
  /**
   * Desktop only (lg+): drop the large brand header above the title, show a
   * compact logo in the form's upper-right corner instead, and use the larger
   * desktop form typography. Mobile rendering is unchanged.
   */
  compactDesktopBrand?: boolean;
}

export function AuthLayout({
  children,
  title,
  subtitle,
  illustration = '/images/auth-illustration.svg',
  compactDesktopBrand = false,
}: AuthLayoutProps) {
  return (
    <div className="min-h-[100dvh] w-full bg-white flex flex-col selection:bg-purple-100 selection:text-[#9747FF] px-4 sm:px-6 lg:px-12 py-4 sm:py-6 lg:py-10">
      {/* Main Content Area: Flex-1 grows to push mobile footer down when viewport has space */}
      <main className="w-full max-w-6xl mx-auto flex-1 flex flex-col justify-center items-center">
        <div className="w-full flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14 xl:gap-20 my-auto py-2">
          
          {/* ========================================================= */}
          {/* DESKTOP LEFT COLUMN — Taller Illustration                */}
          {/* ========================================================= */}
          <div className="hidden lg:flex lg:w-1/2 items-center justify-center select-none py-2">
            <div className="w-full flex items-center justify-center">
              <img
                src={illustration}
                alt="Authentication illustration"
                className="w-full max-h-[560px] xl:max-h-[640px] h-auto object-contain"
                loading="eager"
              />
            </div>
          </div>

          {/* ========================================================= */}
          {/* AUTH FORM COLUMN — Clean, Unboxed, Form Content          */}
          {/* ========================================================= */}
          <div className={`w-full lg:w-1/2 max-w-md mx-auto flex flex-col justify-center py-2${compactDesktopBrand ? ' lg:max-w-[30rem]' : ''}`}>
            {/* MyArteLab Brand Header */}
            <div className={`mb-5 flex justify-center sm:justify-start${compactDesktopBrand ? ' lg:hidden' : ''}`}>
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

            {/* Form Header: Concise Title and Subtitle */}
            <div
              className={`mb-5 sm:mb-6 text-center sm:text-left${
                compactDesktopBrand ? ' lg:mb-8 lg:flex lg:items-start lg:justify-between lg:gap-6' : ''
              }`}
            >
              <div className="min-w-0">
                <h1
                  className={`text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight${
                    compactDesktopBrand ? ' lg:text-[2.25rem] lg:leading-tight' : ''
                  }`}
                >
                  {title}
                </h1>
                {subtitle && (
                  <p
                    className={`text-xs sm:text-sm text-gray-500 mt-1.5 leading-relaxed${
                      compactDesktopBrand ? ' lg:text-base lg:mt-2' : ''
                    }`}
                  >
                    {subtitle}
                  </p>
                )}
              </div>

              {/* Desktop compact brand mark (upper-right of the form) */}
              {compactDesktopBrand && (
                <a
                  href="/home"
                  className="hidden lg:inline-flex shrink-0 items-center gap-1.5 mt-2 select-none opacity-80 hover:opacity-100 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/30 rounded-md"
                  aria-label="MyArteLab Home"
                >
                  <img src="/images/myartelab-logo.png" alt="" className="h-6 w-auto object-contain" />
                  <span className="text-sm font-semibold tracking-[-0.01em] text-gray-700 leading-none">
                    MyArteLab
                  </span>
                </a>
              )}
            </div>

            {/* Form Fields & Actions */}
            <div className="w-full">
              {children}
            </div>

            {/* Desktop-only Legal Note under the form */}
            <div className="hidden lg:block mt-6 pt-4 text-center">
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
      <footer className="lg:hidden w-full max-w-md mx-auto mt-auto pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom,20px))] text-center shrink-0">
        <p className="text-[11px] sm:text-xs text-gray-400 leading-relaxed px-4">
          By continuing, you agree to MyArteLab&apos;s{' '}
          <a href="/legal" className="text-gray-600 hover:text-[#9747FF] underline transition-colors">
            Terms of Service
          </a>{' '}
          and{' '}
          <a href="/privacy-policy" className="text-gray-600 hover:text-[#9747FF] underline transition-colors">
            Privacy Policy
          </a>.
        </p>
      </footer>
    </div>
  );
}
