import { createFileRoute } from "@tanstack/react-router"

import TransaccionForm from "@/components/Transacciones/TransaccionForm"
import { busquedaMovimiento } from "@/lib/queries"

export const Route = createFileRoute("/_layout/salidas")({
  component: Salidas,
  validateSearch: busquedaMovimiento,
  head: () => ({
    meta: [{ title: "Salidas - Tahona Inventario" }],
  }),
})

// Entradas y Salidas usan el mismo formulario; solo cambia la prop tipo
function Salidas() {
  const { producto } = Route.useSearch()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Salidas</h1>
        <p className="text-muted-foreground">
          Registra lo que sale de la bodega hacia producción o por merma.
        </p>
      </div>
      <TransaccionForm
        key={producto}
        tipo="salida"
        productoInicial={producto}
      />
    </div>
  )
}
