// Shared sizing for the sign-in / sign-up forms so fields and buttons stay identical.
// Sizes are in px on purpose: App.css drops the root font-size to 14px on phones,
// which would otherwise shrink every rem-based control on mobile.
// 16px input text also prevents iOS Safari from zooming on focus.
export const AUTH_FIELD_CLASS =
  'h-[56px] pl-[48px] bg-white border-gray-300 rounded-[10px] text-[16px] md:text-[16px] text-gray-900 placeholder:text-gray-400 focus-visible:border-[#9747FF] focus-visible:ring-[#9747FF]/20 autofill:shadow-[inset_0_0_0_1000px_#fff] autofill:[-webkit-text-fill-color:#111827]';

// Field without a leading icon.
export const AUTH_FIELD_NO_ICON_CLASS = 'pl-[16px]';
// Extra right padding for the password show/hide toggle.
export const AUTH_PASSWORD_FIELD_CLASS = `${AUTH_FIELD_CLASS} pr-[48px]`;

export const AUTH_BUTTON_CLASS =
  'w-full h-[56px] rounded-[10px] text-[16px] lg:text-[17px] transition-all flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const AUTH_PRIMARY_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} bg-[#9747FF] hover:bg-[#8534f0] active:bg-[#7427dc] text-white font-semibold shadow-2xs hover:shadow-xs gap-2`;

// GoogleAuthButton carries its own sm:h-12 / sm:text-base, so those are restated here.
export const AUTH_GOOGLE_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} sm:h-[56px] sm:text-[16px] border-gray-300 hover:border-gray-400`;

export const AUTH_SELECT_CLASS =
  'w-full h-[56px] px-[16px] bg-white border border-gray-300 rounded-[10px] text-[16px] text-gray-900 outline-none transition-all cursor-pointer focus:border-[#9747FF] focus:ring-[3px] focus:ring-[#9747FF]/20';

export const AUTH_FORM_CLASS = 'space-y-[18px]';
export const AUTH_FIELD_GROUP_CLASS = 'space-y-[8px]';
export const AUTH_LABEL_CLASS = 'block text-[15px] leading-[20px] font-semibold text-gray-800';
export const AUTH_ERROR_CLASS = 'text-[14px] leading-[20px] text-red-500 font-medium';
export const AUTH_LINK_CLASS =
  'text-[14px] font-medium text-[#9747FF] hover:text-[#8534f0] hover:underline transition-colors';
export const AUTH_ICON_CLASS =
  'absolute left-[16px] top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400 pointer-events-none';
export const AUTH_FOOTNOTE_CLASS = 'text-center text-[15px] leading-[22px] text-gray-500';
