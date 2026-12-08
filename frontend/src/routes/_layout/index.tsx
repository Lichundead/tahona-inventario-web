import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { Suspense } from "react"

import { AlertasService, TransaccionesService } from "@/client"
import {
  AlertasCaducidad,
  AlertasStock,
  Panel,
} from "@/components/Dashboard/Alertas"
import { hoy, limites } from "@/components/Informes/periodo"
import { pesos, valor as valorProducto } from "@/components/Productos/columns"
import { categoriasQueryOptions } from "@/components/Productos/ProductoForm"
import { cantidadConSigno, horaCorta } from "@/components/Transacciones/formato"
import { productosQueryOptions } from "@/components/Transacciones/TransaccionForm"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_layout/")({
  component: Dashboard,
  head: () => ({
    meta: [
      {
        title: "Dashboard - Tahona Inventario",
      },
    ],
  }),
})

const fechaLarga = new Intl.DateTimeFormat("es", { dateStyle: "full" })

function Indicador({
  to,
  search = {},
  etiqueta,
  valor,
  detalle,
  alerta = false,
  className,
}: {
  to?: "/productos" | "/entradas" | "/salidas"
  search?: { estado?: "bajo" }
  etiqueta: string
  valor: number | string
  detalle: string
  // Rojo solo cuando hay algo que atender
  alerta?: boolean
  className?: string
}) {
  const contenido = (
    <>
      <span className="text-sm text-muted-foreground">{etiqueta}</span>
      <span
        className={cn(
          "text-3xl font-semibold tabular-nums",
          alerta && "text-destructive",
        )}
      >
        {valor}
      </span>
      <span className="text-xs text-muted-foreground">{detalle}</span>
    </>
  )
  const clases = cn(
    "flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-4",
    className,
  )
  return to ? (
    <Link
      to={to}
      search={search}
      className={cn(clases, "transition-colors hover:bg-accent")}
    >
      {contenido}
    </Link>
  ) : (
    <div className={clases}>{contenido}</div>
  )
}

function DashboardContent() {
  // GET /alertas devuelve las alertas activas, la más reciente primero. Al
  // pedirlas, el backend revisa también las fechas de caducidad
  const { data: alertas } = useSuspenseQuery({
    queryKey: ["alertas"],
    queryFn: async () => (await AlertasService.readAlertas()).data,
  })
  const { data: productos } = useSuspenseQuery(productosQueryOptions)
  const { data: categorias } = useSuspenseQuery(categoriasQueryOptions)
  const { desde, hasta } = limites(hoy())
  // shortcut: cuenta sobre los 100 movimientos más recientes del día; si un día
  // pasa de 100, pedir el count de la API por tipo
  const { data: movimientos } = useSuspenseQuery({
    queryKey: ["transacciones", "hoy", desde],
    queryFn: async () =>
      (
        await TransaccionesService.readTransacciones({
          query: { desde, hasta, limit: 100 },
        })
      ).data,
  })

  const stock = alertas.data.filter((a) => a.tipo === "stock_minimo")
  const caducidad = alertas.data.filter((a) => a.tipo === "caducidad")
  // Productos y categorías por id, para mostrar nombres en alertas y movimientos
  const porId = new Map(productos.data.map((p) => [p.id, p]))
  const nombresCategoria = new Map(categorias.data.map((c) => [c.id, c.nombre]))

  const deTipo = (tipo: "entrada" | "salida") => {
    const lista = movimientos.data.filter((t) => t.tipo === tipo)
    return {
      total: lista.length,
      detalle: lista[0]
        ? `última a las ${horaCorta(lista[0].fecha)}`
        : "ninguna todavía",
    }
  }
  const entradas = deTipo("entrada")
  const salidas = deTipo("salida")
  const inventario = productos.data.reduce((s, p) => s + valorProducto(p), 0)
  const sinPrecio = productos.data.filter((p) => !p.precio_unitario).length

  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-6">
        {/* Ocupa dos columnas: un valor en pesos tiene muchas cifras */}
        <Indicador
          to="/productos"
          className="col-span-2"
          etiqueta="Valor del inventario"
          valor={pesos.format(inventario)}
          detalle={
            sinPrecio === 0
              ? "al precio de hoy"
              : sinPrecio === 1
                ? "1 producto sin precio"
                : `${sinPrecio} productos sin precio`
          }
        />
        <Indicador
          to="/productos"
          search={{ estado: "bajo" }}
          etiqueta="Bajo el mínimo"
          valor={stock.length}
          detalle={`de ${productos.count} productos`}
          alerta={stock.length > 0}
        />
        <Indicador
          etiqueta="Lotes por vencer"
          valor={caducidad.length}
          detalle="con stock, vencen pronto"
        />
        <Indicador
          to="/entradas"
          etiqueta="Entradas hoy"
          valor={entradas.total}
          detalle={entradas.detalle}
        />
        <Indicador
          to="/salidas"
          etiqueta="Salidas hoy"
          valor={salidas.total}
          detalle={salidas.detalle}
        />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <AlertasStock
            alertas={stock}
            productos={porId}
            categorias={nombresCategoria}
          />
        </div>
        <div className="flex flex-col gap-6">
          <AlertasCaducidad alertas={caducidad} productos={porId} />
          <Panel
            id="titulo-movimientos"
            titulo="Movimientos de hoy"
            contador={
              <Link
                to="/informes"
                className="shrink-0 text-sm font-medium underline-offset-4 hover:underline"
              >
                Informe del día
              </Link>
            }
            vacio={
              movimientos.data.length === 0
                ? "Todavía no hay movimientos hoy."
                : undefined
            }
          >
            <ul>
              {movimientos.data.slice(0, 8).map((t) => {
                const p = porId.get(t.producto_id)
                return (
                  <li
                    key={t.id}
                    className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t px-5 py-2.5"
                  >
                    <time
                      dateTime={t.fecha}
                      className="text-xs text-muted-foreground tabular-nums"
                    >
                      {horaCorta(t.fecha)}
                    </time>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {p?.nombre ?? "Producto no disponible"}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {t.tipo === "entrada" ? "Entrada" : "Salida"}
                        {t.es_ajuste && " (ajuste)"} · {t.usuario}
                      </span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums whitespace-nowrap">
                      {cantidadConSigno(t, p?.unidad)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  )
}

function Dashboard() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground">
            <span className="inline-block first-letter:uppercase">
              {fechaLarga.format(new Date())}
            </span>{" "}
            · Lo que hay que atender hoy en la bodega
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild size="lg">
            <Link to="/entradas">
              <ArrowDownToLine aria-hidden />
              Registrar entrada
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link to="/salidas">
              <ArrowUpFromLine aria-hidden />
              Registrar salida
            </Link>
          </Button>
        </div>
      </div>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-24 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-64 rounded-xl" />
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </div>
  )
}
