import type { ColumnDef } from "@tanstack/react-table"

import type { ResumenProducto } from "@/client"
import type { DataTableFeatures } from "@/components/Common/DataTable"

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
  numero("ajustes", "Ajustes"),
  numero("stock_final", "Stock final"),
]
