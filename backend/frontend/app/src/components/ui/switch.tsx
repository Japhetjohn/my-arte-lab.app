"use client"

import * as React from "react"
import * as SwitchPrimitive from "@radix-ui/react-switch"

import { cn } from "@/lib/utils"

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer data-[state=checked]:bg-[#9747FF] data-[state=unchecked]:bg-[#d5d8dd] dark:data-[state=unchecked]:bg-[#333639] focus-visible:ring-[#9747FF]/40 inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full border border-transparent p-[2px] transition-colors outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "bg-white pointer-events-none block size-[22px] rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.25)] ring-0 transition-transform duration-200 data-[state=checked]:translate-x-[16px] data-[state=unchecked]:translate-x-0"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
