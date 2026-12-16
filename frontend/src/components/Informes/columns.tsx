import type { ColumnDef } from "@tanstack/react-table"

import type { ResumenProducto } from "@/client"
import type { DataTableFeatures } from "@/components/Common/DataTable"
import { pesos } from "@/components/Productos/columns"

// Stock al cierre por el precio de hoy, no el del periodo
export const valorFinal = (r: ResumenProducto) =>
  r.precio_unitario * r.stock_final

// Lo botado en el periodo, también al precio de hoy
export const valorMermas = (r: ResumenProducto) => r.precio_unitario * r.mermas

const numero = (
  accessorKey: keyof ResumenProducto,
  header: string,
): ColumnDef<DataTableFeatures, ResumenProducto> => ({
  accessorKey,
  header: () => <span className="block text-right">{header}</span>,
  cell: ({ row }) => (
    <span className="block text-right tabular-nums">
      {row.original[accessorKey]}
    </span>
  ),
})

export const columns: ColumnDef<DataTableFeatures, ResumenProducto>[] = [
  {
    accessorKey: "nombre",
    header: "Producto",
    cell: ({ row }) => (
      <span className="font-medium">{row.original.nombre}</span>
    ),
  },
  {
    accessorKey: "unidad",
    header: "Unidad",
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.unidad}</span>
    ),
  },
  numero("stock_inicial", "Stock inicial"),
  numero("entradas", "Entradas"),
  numero("salidas", "Salidas"),
  numero("mermas", "De ellas, mermas"),
  numero("ajustes", "Ajustes"),
  numero("stock_final", "Stock final"),
  {
    id: "valor_final",
    header: () => <span className="block text-right">Valor final</span>,
    cell: ({ row }) =>
      row.original.precio_unitario ? (
        <span className="block text-right font-semibold tabular-nums">
          {pesos.format(valorFinal(row.original))}
        </span>
      ) : (
        <span className="block text-right text-muted-foreground">
          Sin precio
        </span>
      ),
  },
]
