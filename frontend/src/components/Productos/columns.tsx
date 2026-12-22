import { Link } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"
import { ArrowDownToLine } from "lucide-react"

import type { ProductoPublic } from "@/client"
import { CeldaDoble } from "@/components/Common/CeldaDoble"
import type { DataTableFeatures } from "@/components/Common/DataTable"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { pesos, stockBajo, valor } from "./formato"
import { ProductoActionsMenu } from "./ProductoActionsMenu"
import { RestaurarProducto } from "./RestaurarProducto"

// Producto de la API más el nombre de su categoría, que añade la página
export type ProductoTableData = ProductoPublic & {
  categoria: string
}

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
      <CeldaDoble
        detalle={`Mín. ${row.original.stock_minimo ?? 0} ${row.original.unidad}`}
      >
        <span className={cn(stockBajo(row.original) && "text-destructive")}>
          {row.original.stock ?? 0} {row.original.unidad}
        </span>
      </CeldaDoble>
    ),
  },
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
    id: "valor",
    header: () => <span className="block text-right">Precio total</span>,
    cell: ({ row }) =>
      row.original.precio_unitario ? (
        <CeldaDoble
          detalle={`Prom. ${pesos.format(
            row.original.precio_promedio * (row.original.stock ?? 0),
          )}`}
        >
          {pesos.format(valor(row.original))}
        </CeldaDoble>
      ) : (
        <span className="block text-right text-muted-foreground">—</span>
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
    // Dato de configuración (se ve al editar): hasta 2xl deja sitio a las acciones
    meta: { className: "hidden 2xl:table-cell" },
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
        {/* Un eliminado no admite movimientos ni ediciones: solo restaurarlo */}
        {row.original.eliminado_en ? (
          <RestaurarProducto producto={row.original} />
        ) : (
          <>
            {/* Hasta 2xl solo el icono, con el texto en un tooltip, para que
                la tabla quepa en un portátil de 13" */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/entradas" search={{ producto: row.original.id }}>
                    <ArrowDownToLine aria-hidden />
                    <span className="sr-only 2xl:not-sr-only">
                      Registrar entrada
                    </span>
                    <span className="sr-only"> de {row.original.nombre}</span>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent className="2xl:hidden">
                Registrar entrada
              </TooltipContent>
            </Tooltip>
            <ProductoActionsMenu producto={row.original} />
          </>
        )}
      </div>
    ),
  },
]
