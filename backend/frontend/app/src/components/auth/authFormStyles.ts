// Shared sizing for the sign-in / sign-up forms so fields and buttons stay identical.
// Sizes are in px on purpose: App.css drops the root font-size to 14px on phones,
// which would otherwise shrink every rem-based control on mobile.
// 16px input text also prevents iOS Safari from zooming on focus.
export const AUTH_FIELD_CLASS =
  'h-[56px] pl-[48px] bg-black/[0.04] border-0 border-transparent rounded-[14px] text-[16px] md:text-[16px] text-gray-900 placeholder:text-gray-500 shadow-none outline-none focus:bg-black/[0.06] focus-visible:ring-0 focus-visible:border-transparent autofill:shadow-[inset_0_0_0_1000px_#f5f5f5] autofill:[-webkit-text-fill-color:#111827] dark:bg-[#202327] dark:text-[#e7e9ea] dark:placeholder:text-[#71767b] dark:focus:bg-[#26292d]';

// Field without a leading icon.
export const AUTH_FIELD_NO_ICON_CLASS = 'pl-[16px]';
// Extra right padding for the password show/hide toggle.
export const AUTH_PASSWORD_FIELD_CLASS = `${AUTH_FIELD_CLASS} pr-[48px]`;

export const AUTH_BUTTON_CLASS =
  'w-full h-[56px] rounded-[14px] text-[16px] transition-all flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const AUTH_PRIMARY_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} bg-[#9747FF] hover:bg-[#8534f0] active:bg-[#7427dc] text-white font-semibold shadow-2xs hover:shadow-xs gap-2`;

// GoogleAuthButton carries its own sm:h-12 / sm:text-base, so those are restated here.
export const AUTH_GOOGLE_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} sm:h-[56px] sm:text-[16px] bg-black/[0.04] hover:bg-black/[0.07] border-0 border-transparent shadow-none dark:bg-[#202327] dark:hover:bg-[#26292d]`;

export const AUTH_SELECT_CLASS =
  'w-full h-[56px] px-[16px] bg-black/[0.04] border-0 rounded-[14px] text-[16px] text-gray-900 outline-none transition-colors cursor-pointer focus:bg-black/[0.06] dark:bg-[#202327] dark:text-[#e7e9ea] dark:focus:bg-[#26292d]';

export const AUTH_FORM_CLASS = 'space-y-[18px]';
export const AUTH_FIELD_GROUP_CLASS = 'space-y-[8px]';
export const AUTH_LABEL_CLASS = 'block text-[14px] leading-[1.3] font-medium text-[#414651]';
export const AUTH_ERROR_CLASS = 'text-[14px] leading-[1.4] text-red-500 font-medium';
export const AUTH_LINK_CLASS =
  'text-[14px] font-medium text-[#9747FF] hover:text-[#8534f0] hover:underline transition-colors';
export const AUTH_ICON_CLASS =
  'absolute left-[16px] top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-400 pointer-events-none';
export const AUTH_FOOTNOTE_CLASS = 'text-center text-[15px] leading-[1.45] text-gray-500 dark:text-[#71767b]';
