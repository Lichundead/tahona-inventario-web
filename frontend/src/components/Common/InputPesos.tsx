import type { ComponentProps } from "react"

import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

// Campo para un valor en pesos; se lee con leerPesos. Es de texto porque
// type="number" lee «130.000» como 130, sin error
export function InputPesos({
  className,
  ...props
}: ComponentProps<typeof Input>) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground"
      >
        $
      </span>
      <Input
        inputMode="numeric"
        autoComplete="off"
        className={cn("pl-7 tabular-nums", className)}
        {...props}
      />
    </div>
  )
}
