// Account screens: a small label with a thin line under the value (like the reference), and the
// buttons straight after the fields. Sizes are px on purpose (App.css shrinks rem on phones);
// 16px input text also stops iOS from zooming on focus.

import { UNDERLINE } from '@/components/ui/fieldStyles';
export { UNDERLINE };

export const AUTH_FIELD_CLASS = `h-[44px] w-full px-0 ${UNDERLINE} text-[16px] md:text-[16px] text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-400 dark:placeholder:text-[#71767b] outline-none focus-visible:ring-0 focus-visible:border-transparent [transition:box-shadow_150ms,background-color_600000s] autofill:[-webkit-text-fill-color:#111827] dark:autofill:[-webkit-text-fill-color:#e7e9ea]`;

// Kept for pages that still pass it; fields have no icons.
export const AUTH_FIELD_NO_ICON_CLASS = 'pl-0';
// Room for the password show/hide toggle.
export const AUTH_PASSWORD_FIELD_CLASS = `${AUTH_FIELD_CLASS} h-[44px] pl-0 pr-[40px]`;

export const AUTH_BUTTON_CLASS =
  'w-full h-[52px] rounded-[14px] text-[16px] font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer outline-none disabled:opacity-50 disabled:cursor-not-allowed';

export const AUTH_PRIMARY_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} bg-[#9747FF] hover:bg-[#8534f0] active:bg-[#7427dc] text-white shadow-[0_8px_20px_-8px_rgba(151,71,255,0.6)]`;

// Second action: soft fill, same height.
export const AUTH_GOOGLE_BUTTON_CLASS = `${AUTH_BUTTON_CLASS} sm:h-[52px] sm:text-[16px] font-medium bg-black/[0.04] hover:bg-black/[0.07] dark:bg-[#16181c] dark:hover:bg-[#202327] border-0 text-[#111827] dark:text-[#e7e9ea] shadow-none`;

export const AUTH_SELECT_CLASS = `h-[44px] w-full px-0 ${UNDERLINE} text-[16px] text-[#111827] dark:text-[#e7e9ea] outline-none cursor-pointer`;

export const AUTH_FORM_CLASS = 'space-y-[26px]';
export const AUTH_FIELD_GROUP_CLASS = 'space-y-[2px]';
export const AUTH_LABEL_CLASS = 'block text-[14px] font-medium text-gray-500 dark:text-[#71767b]';
export const AUTH_ERROR_CLASS = 'pt-1.5 text-[14px] leading-[1.4] text-red-500';
export const AUTH_LINK_CLASS = 'text-[14px] font-medium text-[#9747FF] hover:underline';
export const AUTH_ICON_CLASS = 'hidden';
export const AUTH_FOOTNOTE_CLASS = 'text-center text-[15px] leading-[1.45] text-gray-500 dark:text-[#71767b]';
