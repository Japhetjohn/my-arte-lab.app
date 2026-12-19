import * as React from "react"

import { cn } from "@/lib/utils"

export interface TextareaProps extends React.ComponentProps<"textarea"> {
  /** "line": the app's soft filled field (the name is kept for older call sites). */
  variant?: "default" | "line" | "boxed";
}

function Textarea({ className, variant = "default", ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        variant === "line"
          ? "w-full min-h-[96px] bg-black/[0.04] dark:bg-white/[0.06] border-0 rounded-[14px] px-4 py-3 text-[16px] text-[#111827] dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-500 shadow-none outline-none focus-visible:outline-none focus:outline-none focus-visible:ring-0 focus:ring-0 focus:bg-black/[0.06] dark:focus:bg-white/[0.09] transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:bg-red-50 dark:aria-invalid:bg-red-950/30 resize-y"
          : "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-[112px] w-full rounded-[10px] border bg-transparent px-[16px] py-[14px] text-[16px] shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
