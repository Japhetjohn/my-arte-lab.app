import * as React from "react"

import { cn } from "@/lib/utils"
import { LINE_INPUT } from "./fieldStyles"

export interface InputProps extends React.ComponentProps<"input"> {
  /** "line": the app's underlined field (the name is kept for older call sites). */
  variant?: "default" | "line" | "boxed";
}

function Input({ className, type, variant = "default", ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        variant === "line"
          ? LINE_INPUT
          : "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input h-[56px] w-full min-w-0 rounded-[10px] border bg-transparent px-[16px] py-1 text-[16px] shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
