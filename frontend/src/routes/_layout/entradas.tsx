import { createFileRoute } from "@tanstack/react-router"

import TransaccionForm from "@/components/Transacciones/TransaccionForm"
import { busquedaMovimiento } from "@/lib/queries"

export const Route = createFileRoute("/_layout/entradas")({
  component: Entradas,
  validateSearch: busquedaMovimiento,
  head: () => ({
    meta: [{ title: "Entradas - Tahona Inventario" }],
  }),
})

// Entradas y Salidas usan el mismo formulario; solo cambia la prop tipo
function Entradas() {
  const { producto } = Route.useSearch()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Entradas</h1>
        <p className="text-muted-foreground">
          Registra lo que llega a la bodega. El formulario queda listo para la
          siguiente.
        </p>
      </div>
      <TransaccionForm
        key={producto}
        tipo="entrada"
        productoInicial={producto}
      />
    </div>
  )
}
