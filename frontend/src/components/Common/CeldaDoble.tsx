import type { ReactNode } from "react"

// Celda numérica de dos líneas: el dato y, debajo y en gris, su referencia. Así
// el último precio y el promedio caben sin duplicar columnas
export function CeldaDoble({
  children,
  detalle,
}: {
  children: ReactNode
  detalle: ReactNode
}) {
  return (
    <span className="block text-right tabular-nums">
      <span className="block font-semibold">{children}</span>
      <span className="block text-xs text-muted-foreground">{detalle}</span>
    </span>
  )
}
