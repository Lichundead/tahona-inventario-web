import { Link } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"

import type { ProductoPublic } from "@/client"
import type { DataTableFeatures } from "@/components/Common/DataTable"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ProductoActionsMenu } from "./ProductoActionsMenu"

// Producto de la API más el nombre de su categoría, que añade la página
export type ProductoTableData = ProductoPublic & {
  categoria: string
}

// RN-10: la misma regla con que el backend abre la alerta de stock mínimo
export const stockBajo = (p: ProductoPublic) =>
  (p.stock ?? 0) < (p.stock_minimo ?? 0)

export const columns: ColumnDef<DataTableFeatures, ProductoTableData>[] = [
  {
    accessorKey: "nombre",
    header: "Producto",
    cell: ({ row }) => (
      <span className="font-medium">{row.original.nombre}</span>
    ),
  },
  {
    accessorKey: "categoria",
    header: "Categoría",
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.categoria}</span>
    ),
  },
  {
    accessorKey: "stock",
    header: () => <span className="block text-right">Stock</span>,
    cell: ({ row }) => (
      <span
        className={cn(
          "block text-right font-semibold tabular-nums",
          stockBajo(row.original) && "text-destructive",
        )}
      >
        {row.original.stock ?? 0} {row.original.unidad}
      </span>
    ),
  },
  {
    accessorKey: "stock_minimo",
    header: () => <span className="block text-right">Mínimo</span>,
    cell: ({ row }) => (
      <span className="block text-right tabular-nums text-muted-foreground">
        {row.original.stock_minimo ?? 0} {row.original.unidad}
      </span>
    ),
  },
  {
    id: "estado",
    header: "Estado",
    cell: ({ row }) =>
      stockBajo(row.original) ? (
        <Badge variant="destructive">Stock bajo</Badge>
      ) : (
        <Badge variant="secondary">OK</Badge>
      ),
  },
  {
    accessorKey: "alerta_caducidad",
    header: "Caducidad",
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {row.original.alerta_caducidad ? "Avisa" : "—"}
      </span>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Acciones</span>,
    cell: ({ row }) => (
      <div className="flex items-center justify-end gap-1">
        <Button asChild variant="ghost" size="sm">
          <Link to="/entradas" search={{ producto: row.original.id }}>
            Registrar entrada
            <span className="sr-only"> de {row.original.nombre}</span>
          </Link>
        </Button>
        <ProductoActionsMenu producto={row.original} />
      </div>
    ),
  },
]
