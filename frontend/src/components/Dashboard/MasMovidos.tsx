import type { ResumenProducto } from "@/client"
import { Vacio } from "./Alertas"

// Los cinco productos con más entradas y salidas registradas. Se ordena por
// registros y no por cantidad: 40 botellas no son más que 3 bultos. El título y
// el periodo los pone cada página
export function MasMovidos({ resumen }: { resumen: ResumenProducto[] }) {
  const filas = resumen
    .filter((r) => r.movimientos > 0)
    .sort((a, b) => b.movimientos - a.movimientos)
    .slice(0, 5)

  if (filas.length === 0) {
    return <Vacio>No hay movimientos en este periodo.</Vacio>
  }
  return (
    <ol>
      {filas.map((r, i) => (
        <li
          key={r.producto_id}
          className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-3 border-t px-5 py-2.5"
        >
          <span
            aria-hidden="true"
            className="text-sm text-muted-foreground tabular-nums"
          >
            {i + 1}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">
              {r.nombre}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              Entraron {r.entradas} · salieron {r.salidas} {r.unidad}
            </span>
          </span>
          <span className="text-sm font-semibold tabular-nums">
            {r.movimientos}
            <span className="sr-only"> movimientos</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
