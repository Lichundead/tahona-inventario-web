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

export async function exportarPdf(periodo: string, data: ResumenProducto[]) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ])
  // shortcut: the built-in Helvetica only covers WinAnsi (á, ñ, ¿, € are fine; emoji
  // are not), embed a TTF with doc.addFont if product names ever need more
  const doc = new jsPDF()
  const generado = new Date().toLocaleString("es", {
    dateStyle: "long",
    timeStyle: "short",
  })
  doc.setFontSize(16)
  doc.text("Resumen de inventario", 14, 18)
  doc.setFontSize(10)
  doc.text(`Periodo: ${etiqueta(periodo)}`, 14, 25)
  doc.text(`Generado el ${generado}`, 14, 30)
  const derecha = { halign: "right" } as const
  autoTable(doc, {
    startY: 36,
    head: [encabezados],
    body: data.map(fila),
    theme: "grid",
    // Tahona --primary and --primary-foreground
    headStyles: { fillColor: "#491a15", textColor: "#faf8f4" },
    columnStyles: { 2: derecha, 3: derecha, 4: derecha, 5: derecha },
  })
  doc.save(`resumen-${periodo}.pdf`)
}
