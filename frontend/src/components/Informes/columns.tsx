import type { ColumnDef } from "@tanstack/react-table"

import type { ResumenProducto } from "@/client"
import { CeldaDoble } from "@/components/Common/CeldaDoble"
import type { DataTableFeatures } from "@/components/Common/DataTable"
import { pesos } from "@/components/Productos/formato"

// Stock al cierre por el último precio de hoy, no el del periodo
export const valorFinal = (r: ResumenProducto) =>
  r.precio_unitario * r.stock_final

// Lo botado en el periodo, también al último precio
export const valorMermas = (r: ResumenProducto) => r.precio_unitario * r.mermas

export const valorPromedio = (r: ResumenProducto) =>
  r.precio_promedio * r.stock_final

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
      <span className="font-medium">
        {row.original.nombre}
        <span className="block text-xs font-normal text-muted-foreground">
          {row.original.unidad}
        </span>
      </span>
    ),
  },
  numero("stock_inicial", "Inicial"),
  numero("entradas", "Entradas"),
  numero("salidas", "Salidas"),
  numero("mermas", "Mermas"),
  numero("ajustes", "Ajustes"),
  numero("stock_final", "Final"),
  {
    accessorKey: "precio_unitario",
    // En dos líneas para que la tabla quepa en un portátil de 13"
    header: () => (
      <span className="block text-right">
        Precio
        <br />
        unitario
      </span>
    ),
    cell: ({ row }) =>
      row.original.precio_unitario ? (
        <CeldaDoble
          detalle={`Prom. ${pesos.format(row.original.precio_promedio)}`}
        >
          {pesos.format(row.original.precio_unitario)}
        </CeldaDoble>
      ) : (
        <span className="block text-right text-muted-foreground">
          Sin precio
        </span>
      ),
  },
  {
    id: "valor_final",
    header: () => <span className="block text-right">Valor final</span>,
    cell: ({ row }) =>
      row.original.precio_unitario ? (
        <CeldaDoble
          detalle={`Prom. ${pesos.format(valorPromedio(row.original))}`}
        >
          {pesos.format(valorFinal(row.original))}
        </CeldaDoble>
      ) : (
        <span className="block text-right text-muted-foreground">—</span>
      ),
  },
]
