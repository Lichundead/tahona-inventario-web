import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarClock,
  type LucideIcon,
  Package,
  PackageMinus,
} from "lucide-react"
import { Suspense } from "react"

import { AlertasService } from "@/client"
import { AlertasCaducidad, AlertasStock } from "@/components/Dashboard/Alertas"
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

const hoy = new Intl.DateTimeFormat("es", { dateStyle: "full" })

function Indicador({
  to,
  Icon,
  valor,
  etiqueta,
  tono,
}: {
  to: "/productos" | "/entradas"
  Icon: LucideIcon
  valor: number
  etiqueta: string
  // Solo se colorea cuando hay algo que atender
  tono?: "stock" | "caducidad"
}) {
  return (
    <Link
      to={to}
      className="rounded-xl border bg-card p-3 transition-colors sm:p-4 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <article className="flex items-center gap-4">
        <span
          className={cn(
            "hidden size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground sm:flex",
            tono === "stock" && "bg-destructive/10 text-destructive",
            tono === "caducidad" && "bg-chart-5/15 text-chart-5",
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <div>
          <p className="text-2xl font-semibold tabular-nums">{valor}</p>
          <p className="text-xs text-muted-foreground sm:text-sm">{etiqueta}</p>
        </div>
      </article>
    </Link>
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

  const stock = alertas.data.filter((a) => a.tipo === "stock_minimo")
  const caducidad = alertas.data.filter((a) => a.tipo === "caducidad")
  // Productos por id, para mostrar el nombre y el stock en cada alerta
  const porId = new Map(productos.data.map((p) => [p.id, p]))

  return (
    <>
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <Indicador
          to="/productos"
          Icon={Package}
          valor={productos.count}
          etiqueta="Productos en catálogo"
        />
        <Indicador
          to="/productos"
          Icon={PackageMinus}
          valor={stock.length}
          etiqueta="Bajo el stock mínimo"
          tono={stock.length > 0 ? "stock" : undefined}
        />
        <Indicador
          to="/entradas"
          Icon={CalendarClock}
          valor={caducidad.length}
          etiqueta="Lotes por vencer"
          tono={caducidad.length > 0 ? "caducidad" : undefined}
        />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AlertasStock alertas={stock} productos={porId} />
        <AlertasCaducidad alertas={caducidad} productos={porId} />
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
          <p className="text-muted-foreground first-letter:uppercase">
            {hoy.format(new Date())}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild>
            <Link to="/entradas">
              <ArrowDownToLine aria-hidden />
              Registrar entrada
            </Link>
          </Button>
          <Button asChild variant="outline">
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
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-20 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-48 rounded-xl" />
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </div>
  )
}
