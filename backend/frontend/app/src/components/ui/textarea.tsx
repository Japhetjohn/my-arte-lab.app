import * as React from "react"

import { cn } from "@/lib/utils"
import { LINE_TEXTAREA } from "./fieldStyles"

export interface TextareaProps extends React.ComponentProps<"textarea"> {
  /** "line": the app's underlined field (the name is kept for older call sites). */
  variant?: "default" | "line" | "boxed";
}

function Textarea({ className, variant = "default", ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        variant === "line"
          ? LINE_TEXTAREA
          : "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-[112px] w-full rounded-[10px] border bg-transparent px-[16px] py-[14px] text-[16px] shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
