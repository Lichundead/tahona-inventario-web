import type { QueryClient } from "@tanstack/react-query"
import type { CellHookData } from "jspdf-autotable"

import {
  type ResumenProducto,
  TransaccionesService,
  type TransaccionPublic,
} from "@/client"
import { pesos } from "@/components/Productos/formato"
import { categoriasQueryOptions, productosQueryOptions } from "@/lib/queries"
import logoUrl from "/assets/images/tahona-logo.webp"
import { valorFinal, valorMermas, valorPromedio } from "./columns"
import { etiqueta, hoy, limites, mesActual } from "./periodo"

// Lo que llevan el PDF y el Excel, ya calculado: solo los productos con
// movimiento en el periodo y cada movimiento con quién lo registró
export type Informe = {
  diario: boolean
  titulo: string
  periodo: string
  archivo: string
  generado: string
  desde: Date
  hasta: Date
  totales: { entradas: number; salidas: number; ajustes: number }
  // Valor de todo el inventario al cierre, no solo de los productos listados
  valor: number
  // Valor de lo botado en el periodo, al último precio
  mermas: number
  productos: (ResumenProducto & { categoria: string; bajo: boolean })[]
  movimientos: Movimiento[]
  dias: { dia: string; entradas: number; salidas: number; ajustes: number }[]
}

type Movimiento = {
  fecha: Date
  tipo: "Entrada" | "Salida" | "Merma"
  ajuste: boolean
  producto: string
  categoria: string
  // Con signo: positiva entra a la bodega, negativa sale
  cantidad: number
  unidad: string
  queda: number
  vence: string | null
  costo: number | null
  registro: string
  nota: string
}

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const hora = new Intl.DateTimeFormat("es", { timeStyle: "short" })
const fechaHora = new Intl.DateTimeFormat("es", {
  dateStyle: "medium",
  timeStyle: "short",
})

// Todos los movimientos del periodo, del más antiguo al más reciente
async function movimientosDe(desde: string, hasta: string) {
  const todos: TransaccionPublic[] = []
  for (;;) {
    const { data } = await TransaccionesService.readTransacciones({
      query: { desde, hasta, skip: todos.length, limit: 1000 },
      throwOnError: true,
    })
    todos.push(...data.data)
    if (data.data.length === 0 || todos.length >= data.count) break
  }
  return todos.reverse()
}

export async function reunirInforme(
  periodo: string,
  resumen: ResumenProducto[],
  queryClient: QueryClient,
  usuario: string,
): Promise<Informe> {
  const limite = limites(periodo)
  const [lista, productos, categorias] = await Promise.all([
    movimientosDe(limite.desde, limite.hasta),
    queryClient.fetchQuery(productosQueryOptions),
    queryClient.fetchQuery(categoriasQueryOptions),
  ])
  const producto = new Map(productos.data.map((p) => [p.id, p]))
  const categoria = new Map(categorias.data.map((c) => [c.id, c.nombre]))
  const categoriaDe = (id: string) =>
    categoria.get(producto.get(id)?.categoria_id ?? "") ?? ""

  // Lo que queda tras cada movimiento: el stock al empezar el periodo más los
  // movimientos en orden
  const stock = new Map(resumen.map((r) => [r.producto_id, r.stock_inicial]))
  const movimientos = lista.map((t): Movimiento => {
    const p = producto.get(t.producto_id)
    const cantidad = t.tipo === "entrada" ? t.cantidad : -t.cantidad
    const queda = (stock.get(t.producto_id) ?? 0) + cantidad
    stock.set(t.producto_id, queda)
    return {
      fecha: new Date(t.fecha),
      tipo:
        t.tipo === "entrada"
          ? "Entrada"
          : t.motivo === "merma"
            ? "Merma"
            : "Salida",
      ajuste: !!t.es_ajuste,
      producto: p?.nombre ?? "Producto no disponible",
      categoria: categoriaDe(t.producto_id),
      cantidad,
      unidad: p?.unidad ?? "",
      queda,
      vence: t.fecha_vencimiento ?? null,
      costo: t.costo_unitario ?? null,
      registro: t.usuario ?? "",
      nota: t.nota ?? "",
    }
  })

  const cuenta = (f: (m: Movimiento) => boolean) => movimientos.filter(f).length
  // Agrupados por día local, en orden
  const porDia = new Map<string, Informe["dias"][number]>()
  for (const m of movimientos) {
    const dia = mayuscula(
      m.fecha.toLocaleDateString("es", { weekday: "long", day: "numeric" }),
    )
    const d = porDia.get(dia) ?? { dia, entradas: 0, salidas: 0, ajustes: 0 }
    if (m.ajuste) d.ajustes++
    else if (m.cantidad > 0) d.entradas++
    else d.salidas++
    porDia.set(dia, d)
  }

  const diario = periodo.length === 10
  const desde = new Date(limite.desde)
  const hasta = new Date(limite.hasta)
  // El mes en curso solo llega hasta hoy
  const enCurso =
    !diario && periodo === mesActual()
      ? ` · del 1 al ${Number(hoy().slice(8))} (mes en curso)`
      : ""

  return {
    diario,
    titulo: diario ? "Informe diario de bodega" : "Informe mensual de bodega",
    periodo: diario
      ? mayuscula(desde.toLocaleDateString("es", { dateStyle: "full" }))
      : mayuscula(etiqueta(periodo)) + enCurso,
    archivo: `informe-${diario ? "diario" : "mensual"}-${periodo}`,
    generado: `Generado el ${fechaHora.format(new Date())} por ${usuario}`,
    desde,
    hasta,
    totales: {
      entradas: cuenta((m) => !m.ajuste && m.cantidad > 0),
      salidas: cuenta((m) => !m.ajuste && m.cantidad < 0),
      ajustes: cuenta((m) => m.ajuste),
    },
    valor: resumen.reduce((s, r) => s + valorFinal(r), 0),
    mermas: resumen.reduce((s, r) => s + valorMermas(r), 0),
    productos: resumen
      .filter((r) => r.entradas || r.salidas || r.ajustes)
      .map((r) => ({
        ...r,
        categoria: categoriaDe(r.producto_id),
        bajo: r.stock_final < r.stock_minimo,
      })),
    movimientos,
    dias: [...porDia.values()],
  }
}

// Colores del sistema Tahona Pastelería
const CHOCOLATE = "#491a15"
const CREMA = "#faf8f4"
const ROJO = "#b42318"
const SECUNDARIO = "#5c4a44"
const LINEA = "#d9d0c3"

// La Helvetica de jsPDF solo cubre WinAnsi: el signo menos va como guion
const conSigno = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `-${-n}` : "—")
const fechaCorta = (fecha: string) => {
  const [y, m, d] = fecha.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("es", {
    day: "numeric",
    month: "short",
  })
}

// jsPDF no lee WebP: el logo se pasa a JPEG sobre blanco (la hoja es blanca), a
// un cuarto de tamaño. Como PNG pesaba medio mega por archivo
async function logoJpeg() {
  const img = new Image()
  img.src = logoUrl
  await img.decode()
  const canvas = document.createElement("canvas")
  canvas.width = img.naturalWidth / 4
  canvas.height = img.naturalHeight / 4
  const ctx = canvas.getContext("2d")
  if (ctx) {
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  }
  return {
    jpeg: canvas.toDataURL("image/jpeg", 0.9),
    proporcion: img.naturalWidth / img.naturalHeight,
  }
}

// Loaded on click so the libraries stay out of the initial bundle
export async function exportarPdf(informe: Informe) {
  const [{ jsPDF }, { autoTable }, logo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    logoJpeg(),
  ])
  const doc = new jsPDF({ format: "letter" })
  const ancho = doc.internal.pageSize.getWidth()
  const alto = doc.internal.pageSize.getHeight()
  const margen = 14
  const derecha = ancho - margen
  const finDe = () =>
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable
      .finalY

  doc.addImage(logo.jpeg, "JPEG", margen, 11, 11 * logo.proporcion, 11)
  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(CHOCOLATE)
  doc.text(informe.titulo, derecha, 17, { align: "right" })
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor("#2b120f")
  doc.text(informe.periodo, derecha, 22.5, { align: "right" })
  doc.setDrawColor(CHOCOLATE).setLineWidth(0.6)
  doc.line(margen, 26, derecha, 26)
  doc.setFontSize(8.5).setTextColor(SECUNDARIO)
  doc.text(
    `${informe.generado} · Solo productos con movimiento${informe.diario ? "" : " · El detalle de cada movimiento va en el Excel"}`,
    margen,
    31,
  )

  const comun = {
    theme: "grid" as const,
    margin: { left: margen, right: margen, top: 14, bottom: 16 },
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: 1.6,
      lineColor: LINEA,
      lineWidth: 0.1,
      textColor: "#2b120f",
    },
    headStyles: {
      fillColor: CHOCOLATE,
      textColor: CREMA,
      fontStyle: "bold" as const,
    },
    alternateRowStyles: { fillColor: CREMA },
  }
  const num = { halign: "right" } as const
  // columnStyles solo alinea el cuerpo: el encabezado y el pie de una columna
  // numérica se alinean igual que sus números
  const alinear =
    (columnas: number[]) =>
    ({ section, column, cell }: CellHookData) => {
      if (section !== "body" && columnas.includes(column.index))
        cell.styles.halign = "right"
    }

  const { totales } = informe
  autoTable(doc, {
    ...comun,
    startY: 34,
    head: [
      [
        "Entradas",
        "Salidas",
        "Ajustes",
        "Productos con movimiento",
        "Mermas",
        "Valor al cierre",
      ],
    ],
    body: [
      [
        totales.entradas,
        totales.salidas,
        totales.ajustes,
        informe.productos.length,
        pesos.format(informe.mermas),
        pesos.format(informe.valor),
      ],
    ],
    headStyles: { fillColor: "#ffffff", textColor: SECUNDARIO, fontSize: 8 },
    bodyStyles: { fontSize: 14, fontStyle: "bold" },
  })
  let y = finDe() + 6

  const bajos = informe.productos.filter((p) => p.bajo).map((p) => p.nombre)
  if (bajos.length) {
    doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(ROJO)
    const lineas = doc.splitTextToSize(
      `Bajo el mínimo al cierre (${bajos.length}): ${bajos.join(", ")}`,
      ancho - 2 * margen,
    )
    doc.text(lineas, margen, y)
    y += lineas.length * 4 + 2
  }

  const seccion = (titulo: string) => {
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(CHOCOLATE)
    doc.text(titulo, margen, y + 4)
    y += 6
  }

  if (informe.diario) {
    seccion("1. Movimientos del día, en orden")
    autoTable(doc, {
      ...comun,
      startY: y,
      head: [
        [
          "Hora",
          "Tipo",
          "Producto",
          "Cantidad",
          "Queda",
          "Vence",
          "Registró",
          "Nota",
        ],
      ],
      body: informe.movimientos.map((m) => [
        hora.format(m.fecha),
        m.ajuste ? `Ajuste (${m.tipo.toLowerCase()})` : m.tipo,
        m.producto,
        `${conSigno(m.cantidad)} ${m.unidad}`,
        `${m.queda} ${m.unidad}`,
        m.vence ? fechaCorta(m.vence) : "—",
        m.registro,
        m.nota || "—",
      ]),
      columnStyles: { 3: { ...num, fontStyle: "bold" }, 4: num },
      didParseCell: alinear([3, 4]),
    })
  } else {
    seccion("1. Movimientos por día")
    autoTable(doc, {
      ...comun,
      startY: y,
      head: [["Día", "Entradas", "Salidas", "Ajustes", "Total"]],
      body: informe.dias.map((d) => [
        d.dia,
        d.entradas,
        d.salidas,
        d.ajustes || "—",
        d.entradas + d.salidas + d.ajustes,
      ]),
      foot: [
        [
          "Total del periodo",
          totales.entradas,
          totales.salidas,
          totales.ajustes,
          totales.entradas + totales.salidas + totales.ajustes,
        ],
      ],
      footStyles: { fillColor: "#f1ece3", textColor: "#2b120f" },
      columnStyles: {
        1: num,
        2: num,
        3: num,
        4: { ...num, fontStyle: "bold" },
      },
      didParseCell: alinear([1, 2, 3, 4]),
    })
  }
  y = finDe() + 6

  seccion("2. Resumen por producto")
  const estado = 10
  autoTable(doc, {
    ...comun,
    startY: y,
    head: [
      [
        "Producto",
        "Inicial",
        "Entradas",
        "Salidas",
        "Mermas",
        "Ajustes",
        "Final",
        "Precio unitario",
        "Valor final",
        "Mínimo",
        "Estado",
      ],
    ],
    body: informe.productos.map((p) => [
      `${p.nombre}\n${p.unidad}`,
      p.stock_inicial,
      conSigno(p.entradas),
      conSigno(-p.salidas),
      conSigno(-p.mermas),
      conSigno(p.ajustes),
      p.stock_final,
      p.precio_unitario
        ? `${pesos.format(p.precio_unitario)}\nProm. ${pesos.format(p.precio_promedio)}`
        : "Sin precio",
      p.precio_unitario
        ? `${pesos.format(valorFinal(p))}\nProm. ${pesos.format(valorPromedio(p))}`
        : "—",
      p.stock_minimo,
      p.bajo ? "Stock bajo" : "OK",
    ]),
    columnStyles: {
      1: num,
      2: num,
      3: num,
      4: num,
      5: num,
      6: { ...num, fontStyle: "bold" },
      // Sin partir «Prom. $ 143.259» en dos líneas
      7: { ...num, cellWidth: "wrap" },
      8: { ...num, cellWidth: "wrap" },
      9: num,
    },
    didParseCell: (celda) => {
      alinear([1, 2, 3, 4, 5, 6, 7, 8, 9])(celda)
      const { section, column, cell } = celda
      if (section === "body" && column.index === estado && cell.raw !== "OK") {
        cell.styles.textColor = ROJO
        cell.styles.fontStyle = "bold"
      }
    },
  })

  // Pie y número de página en cada hoja
  const paginas = doc.getNumberOfPages()
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i)
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(SECUNDARIO)
    doc.text(
      `Tahona Pastelería · Inventario de bodega · ${informe.archivo}.pdf`,
      margen,
      alto - 8,
    )
    doc.text(`Página ${i} de ${paginas}`, derecha, alto - 8, {
      align: "right",
    })
  }
  doc.save(`${informe.archivo}.pdf`)
}

export async function exportarExcel(informe: Informe) {
  const { default: writeExcelFile } = await import("write-excel-file/browser")
  const encabezado = (titulos: string[]) =>
    titulos.map((value) => ({
      value,
      fontWeight: "bold" as const,
      backgroundColor: "#f4efe8",
      bottomBorderColor: CHOCOLATE,
      bottomBorderStyle: "medium" as const,
    }))
  // Excel no tiene zona horaria y la librería escribe la fecha en UTC: el día
  // local va como medianoche UTC para que no se corra al día anterior
  const dia = (d: Date) =>
    new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const fecha = (value: Date | null) =>
    value ? { value, type: Date, format: "dd/mm/yyyy" } : null
  const numero = (value: number) => ({ value, type: Number })
  // Sin precio, la celda queda vacía en vez de un 0 que parece un dato
  const moneda = (value: number) => ({
    ...numero(value),
    format: '"$" #,##0',
  })
  const dinero = (value: number | null) => (value ? moneda(value) : null)

  const movimientos = [
    encabezado([
      "Fecha",
      "Hora",
      "Tipo",
      "Ajuste",
      "Producto",
      "Categoría",
      "Cantidad",
      "Unidad",
      "Queda",
      "Vence",
      "Precio unitario",
      "Registró",
      "Nota",
    ]),
    ...informe.movimientos.map((m) => {
      const [y, mes, d] = (m.vence ?? "").split("-").map(Number)
      return [
        fecha(dia(m.fecha)),
        { value: hora.format(m.fecha) },
        { value: m.tipo },
        { value: m.ajuste ? "Sí" : "No" },
        { value: m.producto },
        { value: m.categoria },
        { ...numero(m.cantidad), fontWeight: "bold" as const },
        { value: m.unidad },
        numero(m.queda),
        fecha(m.vence ? new Date(Date.UTC(y, mes - 1, d)) : null),
        dinero(m.costo),
        { value: m.registro },
        { value: m.nota },
      ]
    }),
  ]

  const resumen = [
    encabezado([
      "Producto",
      "Categoría",
      "Unidad",
      "Movimientos",
      "Inicial",
      "Entradas",
      "Salidas",
      "Mermas",
      "Ajustes",
      "Final",
      "Precio unitario",
      "Precio promedio",
      "Valor final",
      "Valor promedio",
      "Mínimo",
      "Estado",
    ]),
    ...informe.productos.map((p) => [
      { value: p.nombre },
      { value: p.categoria },
      { value: p.unidad },
      numero(p.movimientos),
      numero(p.stock_inicial),
      numero(p.entradas),
      numero(p.salidas),
      numero(p.mermas),
      numero(p.ajustes),
      { ...numero(p.stock_final), fontWeight: "bold" as const },
      dinero(p.precio_unitario),
      dinero(p.precio_promedio),
      // Con precio y stock 0, el valor sí es $0
      p.precio_unitario ? moneda(valorFinal(p)) : null,
      p.precio_unitario ? moneda(valorPromedio(p)) : null,
      numero(p.stock_minimo),
      p.bajo
        ? { value: "Stock bajo", textColor: ROJO, fontWeight: "bold" as const }
        : { value: "OK" },
    ]),
  ]

  const ultimoInstante = new Date(informe.hasta.getTime() - 60_000)
  const informacion = [
    ["Informe", informe.diario ? "Diario" : "Mensual"],
    ["Periodo", informe.periodo],
    ["Desde", fechaHora.format(informe.desde)],
    ["Hasta", fechaHora.format(ultimoInstante)],
    ["Generado", informe.generado.replace(/^Generado /, "")],
    ["Incluye", "Solo productos con movimientos en el periodo"],
    ["Cantidad", "Positiva = entra a la bodega · negativa = sale"],
    ["Ajuste", "Sí = corrección de un conteo, no un movimiento real"],
    ["Mermas", "Parte de las salidas que se botó (lotes vencidos)"],
    ["Valor de mermas", pesos.format(informe.mermas)],
    ["Valor al cierre", pesos.format(informe.valor)],
    ["Movimientos", "Entradas y salidas registradas, sin contar ajustes"],
    ["Precio unitario", "El último que se pagó, a hoy. Vacío = sin precio"],
    [
      "Precio promedio",
      "Lo que costó cada unidad en promedio, según la cantidad de cada entrada",
    ],
    ["Valor final", "Stock final × precio unitario de hoy (no el del periodo)"],
    ["Valor promedio", "Stock final × precio promedio de hoy"],
  ].map(([clave, valor]) => [
    { value: clave, fontWeight: "bold" as const, backgroundColor: "#f4efe8" },
    { value: valor },
  ])

  await writeExcelFile([
    {
      data: movimientos,
      sheet: "Movimientos",
      columns: [12, 8, 10, 8, 30, 16, 11, 9, 9, 12, 14, 22, 30].map(
        (width) => ({
          width,
        }),
      ),
      stickyRowsCount: 1,
    },
    {
      data: resumen,
      sheet: "Resumen por producto",
      columns: [
        30, 16, 9, 12, 10, 10, 10, 10, 10, 10, 15, 15, 14, 15, 10, 12,
      ].map((width) => ({
        width,
      })),
      stickyRowsCount: 1,
    },
    {
      data: informacion,
      sheet: "Información",
      columns: [{ width: 16 }, { width: 60 }],
    },
  ]).toFile(`${informe.archivo}.xlsx`)
}
