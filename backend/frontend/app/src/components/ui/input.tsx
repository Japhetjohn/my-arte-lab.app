import * as React from "react"

import { cn } from "@/lib/utils"

export interface InputProps extends React.ComponentProps<"input"> {
  /** "line": the app's soft filled field (the name is kept for older call sites). */
  variant?: "default" | "line" | "boxed";
}

function Input({ className, type, variant = "default", ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        variant === "line"
          ? "w-full min-h-[52px] bg-black/[0.04] dark:bg-white/[0.06] border-0 rounded-[14px] px-4 py-3 text-[16px] text-[#111827] dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-500 shadow-none outline-none focus-visible:outline-none focus:outline-none focus-visible:ring-0 focus:ring-0 focus:bg-black/[0.06] dark:focus:bg-white/[0.09] transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:bg-red-50 dark:aria-invalid:bg-red-950/30"
          : "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input h-[56px] w-full min-w-0 rounded-[10px] border bg-transparent px-[16px] py-1 text-[16px] shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
