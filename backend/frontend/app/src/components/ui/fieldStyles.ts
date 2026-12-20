// The app's form field: no box, just a thin line under the value that turns purple on focus.
// The line is an inset shadow so it never fights border classes passed in by a caller.
export const UNDERLINE =
  'bg-transparent dark:bg-transparent border-0 rounded-none shadow-[inset_0_-1px_0_#d5d8dd] dark:shadow-[inset_0_-1px_0_#333639] focus:shadow-[inset_0_-1.5px_0_#9747FF] dark:focus:shadow-[inset_0_-1.5px_0_#9747FF] focus:bg-transparent dark:focus:bg-transparent aria-invalid:shadow-[inset_0_-1.5px_0_#ef4444] dark:aria-invalid:shadow-[inset_0_-1.5px_0_#ef4444]';

const TEXT =
  'text-[16px] text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-400 dark:placeholder:text-[#71767b] outline-none focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 transition-shadow disabled:cursor-not-allowed disabled:opacity-50';

export const LINE_INPUT = `w-full min-w-0 h-[44px] px-0 py-2 ${UNDERLINE} ${TEXT}`;
export const LINE_TEXTAREA = `w-full min-h-[44px] px-0 py-[10px] ${UNDERLINE} ${TEXT} field-sizing-content resize-none`;
export const LINE_SELECT = `w-full h-[44px] px-0 ${UNDERLINE} ${TEXT} cursor-pointer`;
