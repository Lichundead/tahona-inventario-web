import { createFileRoute } from "@tanstack/react-router"

import TransaccionForm from "@/components/Transacciones/TransaccionForm"

export const Route = createFileRoute("/_layout/entradas")({
  component: Entradas,
  head: () => ({
    meta: [{ title: "Entradas - Tahona Inventario" }],
  }),
})

// Entradas y Salidas usan el mismo formulario; solo cambia la prop tipo
function Entradas() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Entradas</h1>
        <p className="text-muted-foreground">
          Registra los insumos que llegan a la bodega
        </p>
      </div>
      <TransaccionForm tipo="entrada" />
    </div>
  )
}
