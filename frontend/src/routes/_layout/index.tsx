import { useSuspenseQueries } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { type ReactNode, Suspense, useRef, useState } from "react"

import { AlertasService, InformesService, TransaccionesService } from "@/client"
import { ListaLotes, TablaReponer, Vacio } from "@/components/Dashboard/Alertas"
import { MasMovidos } from "@/components/Dashboard/MasMovidos"
import { hoy, limites } from "@/components/Informes/periodo"
import { pesos, valor as valorProducto } from "@/components/Productos/formato"
import { cantidadConSigno, horaCorta } from "@/components/Transacciones/formato"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { categoriasQueryOptions, productosQueryOptions } from "@/lib/queries"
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

type Pestana = "vencidos" | "reponer" | "por-vencer"

const plural = (n: number, uno: string, varios: string) =>
  `${n} ${n === 1 ? uno : varios}`

// Tarjeta de resumen. @container: el tamaño del número depende del ancho de la
// tarjeta, no de la ventana (guía card)
function Tarjeta({
  titulo,
  to,
  children,
  className,
}: {
  titulo: string
  // Con destino, el enlace va en el título y su ::after cubre la tarjeta: así
  // tiene nombre accesible y toda la tarjeta es clicable (guía card)
  to?: "/productos"
  children: ReactNode
  className?: string
}) {
  return (
    <article
      className={cn(
        "@container relative flex h-full flex-col gap-2 rounded-xl border bg-card p-4 transition-colors",
        to &&
          "has-[a:hover]:bg-accent has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50",
        className,
      )}
    >
      <h2 className="text-sm text-muted-foreground">
        {to ? (
          <Link
            to={to}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {titulo}
          </Link>
        ) : (
          titulo
        )}
      </h2>
      {children}
    </article>
  )
}

// Una línea de la tarjeta: etiqueta y cifra, como enlace o como botón
const claseLinea =
  "flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1 -mx-2 text-left text-sm transition-colors hover:bg-accent"

function Cifra({ n, alerta = false }: { n: number; alerta?: boolean }) {
  return (
    <span
      className={cn(
        "text-xl font-semibold tabular-nums",
        alerta && n > 0 && "text-destructive",
      )}
    >
      {n}
    </span>
  )
}

function DashboardContent() {
  const { desde, hasta } = limites(hoy())
  // Medianoche local de hace 30 días, para «Más movidos» y para ordenar
  // «Reponer» por consumo
  const hace30 = new Date(desde)
  hace30.setDate(hace30.getDate() - 30)
  // Las cinco peticiones salen a la vez: con useSuspenseQuery por separado,
  // cada una esperaba a que llegara la anterior
  const [
    { data: alertas },
    { data: productos },
    { data: categorias },
    { data: movimientos },
    { data: resumen },
  ] = useSuspenseQueries({
    queries: [
      // GET /alertas devuelve las alertas activas, la más reciente primero. Al
      // pedirlas, el backend revisa también las fechas de caducidad.
      // shortcut: con el límite por defecto (100) las alertas más antiguas
      // desaparecían de las pestañas; se piden hasta 1000, el máximo de la API.
      // Si alguna vez hay más activas, paginar o pedir el count por tipo
      {
        queryKey: ["alertas"],
        queryFn: async () =>
          (await AlertasService.readAlertas({ query: { limit: 1000 } })).data,
      },
      productosQueryOptions,
      categoriasQueryOptions,
      // shortcut: cuenta sobre los 100 movimientos más recientes del día; si un
      // día pasa de 100, pedir el count de la API por tipo
      {
        queryKey: ["transacciones", "hoy", desde],
        queryFn: async () =>
          (
            await TransaccionesService.readTransacciones({
              query: { desde, hasta, limit: 100 },
            })
          ).data,
      },
      {
        queryKey: ["informes", "resumen", hace30.toISOString(), hasta],
        queryFn: async () =>
          (
            await InformesService.readResumen({
              query: { desde: hace30.toISOString(), hasta },
            })
          ).data,
      },
    ],
  })

  const stock = alertas.data.filter((a) => a.tipo === "stock_minimo")
  // Un lote está vencido desde el día siguiente a su fecha, en hora local.
  // Las fechas son AAAA-MM-DD, así que se comparan como texto
  const lotes = alertas.data
    .filter((a) => a.tipo === "caducidad")
    .sort((a, b) =>
      (a.fecha_vencimiento ?? "").localeCompare(b.fecha_vencimiento ?? ""),
    )
  const vencidos = lotes.filter(
    (a) => a.fecha_vencimiento && a.fecha_vencimiento < hoy(),
  )
  const porVencer = lotes.filter((a) => !vencidos.includes(a))
  // Productos y categorías por id, para mostrar nombres en alertas y movimientos
  const porId = new Map(productos.data.map((p) => [p.id, p]))
  const nombresCategoria = new Map(categorias.data.map((c) => [c.id, c.nombre]))
  // Lo que salió por consumo: las salidas del resumen ya excluyen los ajustes
  const consumo = new Map(
    resumen.data.map((r) => [r.producto_id, r.salidas - r.mermas]),
  )

  const deTipo = (tipo: "entrada" | "salida") => {
    const lista = movimientos.data.filter((t) => t.tipo === tipo)
    return {
      total: lista.length,
      ultima: lista[0] && horaCorta(lista[0].fecha),
    }
  }
  const entradas = deTipo("entrada")
  const salidas = deTipo("salida")
  // porId incluye los eliminados, para nombrar sus movimientos; las cifras del
  // catálogo, no
  const activos = productos.data.filter((p) => !p.eliminado_en)
  const inventario = activos.reduce((s, p) => s + valorProducto(p), 0)
  const sinPrecio = activos.filter((p) => !p.precio_unitario).length

  // Se abre en lo más urgente que tenga algo
  const [pestana, setPestana] = useState<Pestana>(
    vencidos.length > 0
      ? "vencidos"
      : stock.length > 0 || porVencer.length === 0
        ? "reponer"
        : "por-vencer",
  )
  const pendientes = useRef<HTMLElement>(null)
  const abrir = (p: Pestana) => {
    setPestana(p)
    pendientes.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  const pestanas: { valor: Pestana; nombre: string; n: number }[] = [
    { valor: "vencidos", nombre: "Vencidos", n: vencidos.length },
    { valor: "reponer", nombre: "Reponer", n: stock.length },
    { valor: "por-vencer", nombre: "Por vencer", n: porVencer.length },
  ]

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Tarjeta
          titulo="Valor del inventario"
          to="/productos"
          className="sm:col-span-2 lg:col-span-1"
        >
          <span className="text-2xl font-semibold tabular-nums @min-[15rem]:text-3xl">
            {pesos.format(inventario)}
          </span>
          <span className="text-xs text-muted-foreground">
            Al último precio de cada producto
            {sinPrecio > 0 &&
              ` · ${plural(sinPrecio, "producto sin precio", "productos sin precio")}`}
          </span>
        </Tarjeta>
        <Tarjeta titulo="Atender">
          <ul className="grid">
            {pestanas.map((p) => (
              <li key={p.valor}>
                <button
                  type="button"
                  className={claseLinea}
                  onClick={() => abrir(p.valor)}
                >
                  {p.valor === "reponer" ? "Bajo el mínimo" : p.nombre}
                  <Cifra n={p.n} alerta={p.valor !== "por-vencer"} />
                </button>
              </li>
            ))}
          </ul>
        </Tarjeta>
        <Tarjeta titulo="Hoy">
          <ul className="grid">
            {(
              [
                ["/entradas", "Entradas", entradas],
                ["/salidas", "Salidas", salidas],
              ] as const
            ).map(([to, nombre, m]) => (
              <li key={to}>
                <Link to={to} className={claseLinea}>
                  <span>
                    {nombre}
                    <span className="block text-xs text-muted-foreground">
                      {m.ultima
                        ? `última a las ${m.ultima}`
                        : "ninguna todavía"}
                    </span>
                  </span>
                  <Cifra n={m.total} />
                </Link>
              </li>
            ))}
          </ul>
        </Tarjeta>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        {/* min-w-0: sin él, una tabla ancha estira la columna de la rejilla */}
        <section
          ref={pendientes}
          aria-labelledby="titulo-pendientes"
          className="min-w-0 scroll-mt-20 overflow-hidden rounded-xl border bg-card lg:col-span-2"
        >
          <Tabs
            value={pestana}
            onValueChange={(v) => setPestana(v as Pestana)}
            className="gap-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3">
              <h2 id="titulo-pendientes" className="text-base font-semibold">
                Pendientes
              </h2>
              <TabsList>
                {pestanas.map((p) => (
                  <TabsTrigger key={p.valor} value={p.valor} className="px-3">
                    {p.nombre}
                    <span className="tabular-nums text-muted-foreground">
                      {p.n}
                    </span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="vencidos">
              <ListaLotes alertas={vencidos} productos={porId} vencidos />
            </TabsContent>
            <TabsContent value="reponer">
              <TablaReponer
                alertas={stock}
                productos={porId}
                categorias={nombresCategoria}
                consumo={consumo}
              />
            </TabsContent>
            <TabsContent value="por-vencer">
              <ListaLotes
                alertas={porVencer}
                productos={porId}
                vencidos={false}
              />
            </TabsContent>
          </Tabs>
        </section>
        {/* Dos pestañas en un panel y no otro bloque: el dashboard del
            administrador recibirá además lo de contabilidad (plan 2027) */}
        <section
          aria-labelledby="titulo-movimientos"
          className="min-w-0 overflow-hidden rounded-xl border bg-card"
        >
          <Tabs defaultValue="hoy" className="gap-0">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3">
              <h2 id="titulo-movimientos" className="text-base font-semibold">
                Movimientos
              </h2>
              <TabsList>
                <TabsTrigger value="hoy">Hoy</TabsTrigger>
                <TabsTrigger value="mas-movidos">Más movidos</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="hoy">
              {movimientos.data.length === 0 ? (
                <Vacio>Todavía no hay movimientos hoy.</Vacio>
              ) : (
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
              )}
            </TabsContent>
            <TabsContent value="mas-movidos">
              <p className="px-5 pb-3 text-sm text-muted-foreground">
                Entradas y salidas registradas en los últimos 30 días.
              </p>
              <MasMovidos
                resumen={resumen.data.filter(
                  (r) => !porId.get(r.producto_id)?.eliminado_en,
                )}
              />
            </TabsContent>
            <div className="border-t px-5 py-3 text-sm">
              <Link
                to="/informes"
                className="font-medium underline-offset-4 hover:underline"
              >
                Ver en Informes
              </Link>
            </div>
          </Tabs>
        </section>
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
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
