// Shared sizing for the sign-in / sign-up forms so fields and buttons stay identical.
// text-base (16px) on inputs also prevents iOS Safari from zooming on focus.
export const AUTH_FIELD_CLASS =
  'h-14 pl-12 bg-white border-gray-300 rounded-lg text-base md:text-base text-gray-900 placeholder:text-gray-400 focus-visible:border-[#9747FF] focus-visible:ring-[#9747FF]/20 autofill:shadow-[inset_0_0_0_1000px_#fff] autofill:[-webkit-text-fill-color:#111827]';

export const AUTH_BUTTON_CLASS =
  'w-full h-14 rounded-lg text-base lg:text-[17px] transition-all flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const AUTH_PRIMARY_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} bg-[#9747FF] hover:bg-[#8534f0] active:bg-[#7427dc] text-white font-semibold shadow-2xs hover:shadow-xs gap-2`;

// GoogleAuthButton carries its own sm:h-12, so sm:h-14 is restated here.
export const AUTH_GOOGLE_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} sm:h-14 border-gray-300 hover:border-gray-400`;

export const AUTH_LABEL_CLASS = 'text-sm font-semibold text-gray-800';
export const AUTH_ERROR_CLASS = 'text-sm text-red-500 font-medium';
export const AUTH_ICON_CLASS =
  'absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400 pointer-events-none';
