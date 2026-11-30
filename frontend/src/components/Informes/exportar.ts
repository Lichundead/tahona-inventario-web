import type { ResumenProducto } from "@/client"
import { etiqueta } from "./periodo"

const encabezados = [
  "Producto",
  "Unidad",
  "Stock inicial",
  "Entradas",
  "Salidas",
  "Stock final",
]

const fila = (p: ResumenProducto) => [
  p.nombre,
  p.unidad,
  p.stock_inicial,
  p.entradas,
  p.salidas,
  p.stock_final,
]

const titulo = (periodo: string) =>
  `Resumen de inventario: ${etiqueta(periodo)}`

// Loaded on click so the library stays out of the initial bundle
export async function exportarExcel(periodo: string, data: ResumenProducto[]) {
  const { default: writeExcelFile } = await import("write-excel-file/browser")
  await writeExcelFile(
    [
      [{ value: titulo(periodo), fontWeight: "bold", columnSpan: 6 }],
      [],
      encabezados.map((value) => ({ value, fontWeight: "bold" as const })),
      ...data.map(fila),
    ],
    {
      sheet: "Resumen",
      columns: [{ width: 32 }, { width: 12 }, ...Array(4).fill({ width: 14 })],
      stickyRowsCount: 3,
    },
  ).toFile(`resumen-${periodo}.xlsx`)
}
