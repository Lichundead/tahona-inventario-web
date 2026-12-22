import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { FileSpreadsheet, FileText } from "lucide-react"
import { Suspense, useState } from "react"

import { InformesService } from "@/client"
import { DataTable } from "@/components/Common/DataTable"
import { Panel } from "@/components/Dashboard/Alertas"
import { MasMovidos } from "@/components/Dashboard/MasMovidos"
import { columns, valorFinal, valorMermas } from "@/components/Informes/columns"
import {
  exportarExcel,
  exportarPdf,
  reunirInforme,
} from "@/components/Informes/exportar"
import {
  etiqueta,
  hoy,
  limites,
  mesActual,
  ultimosMeses,
} from "@/components/Informes/periodo"
import { pesos } from "@/components/Productos/formato"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingButton } from "@/components/ui/loading-button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"

export const Route = createFileRoute("/_layout/informes")({
  component: Informes,
  head: () => ({
    meta: [
      {
        title: "Informes - Tahona Inventario",
      },
    ],
  }),
})

function Total({
  etiqueta,
  valor,
  detalle,
}: {
  etiqueta: string
  valor: number | string
  detalle: string
}) {
  // @container: un valor en pesos baja de tamaño si la tarjeta es estrecha
  return (
    <div className="@container flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-4">
      <span className="text-sm text-muted-foreground">{etiqueta}</span>
      <span className="text-2xl font-semibold tabular-nums @min-[15rem]:text-3xl">
        {valor}
      </span>
      <span className="text-xs text-muted-foreground">{detalle}</span>
    </div>
  )
}

function Resumen({ periodo }: { periodo: string }) {
  const { desde, hasta } = limites(periodo)
  // Una sola petición trae el resumen por producto y los conteos de entradas y
  // salidas del periodo (ajustes incluidos)
  const { data: resumen } = useSuspenseQuery({
    queryKey: ["informes", "resumen", desde, hasta],
    queryFn: async () =>
      (await InformesService.readResumen({ query: { desde, hasta } })).data,
  })
  const { entradas, salidas } = resumen
  const valorCierre = resumen.data.reduce((s, r) => s + valorFinal(r), 0)
  const valorBotado = resumen.data.reduce((s, r) => s + valorMermas(r), 0)
  const conMerma = resumen.data.filter((p) => p.mermas).length
  const conMovimiento = resumen.data.filter(
    (p) => p.entradas || p.salidas || p.ajustes,
  ).length
  const { showErrorToast } = useCustomToast()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  // El informe se arma al pulsar: pide los movimientos del periodo
  const informe = () =>
    reunirInforme(
      periodo,
      resumen.data,
      queryClient,
      user?.full_name || user?.email || "",
    )
  const excel = useMutation({
    mutationFn: async () => exportarExcel(await informe()),
    onError: () => showErrorToast("No se pudo generar el archivo de Excel"),
  })
  const pdf = useMutation({
    mutationFn: async () => exportarPdf(await informe()),
    onError: () => showErrorToast("No se pudo generar el PDF"),
  })

  if (resumen.data.length === 0) {
    return (
      <p className="rounded-md border p-8 text-center text-muted-foreground">
        Todavía no hay productos en el catálogo.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Total etiqueta="Entradas" valor={entradas} detalle="movimientos" />
        <Total etiqueta="Salidas" valor={salidas} detalle="movimientos" />
        <Total
          etiqueta="Mermas"
          valor={pesos.format(valorBotado)}
          detalle={`${conMerma} ${conMerma === 1 ? "producto" : "productos"}, al último precio`}
        />
        <Total
          etiqueta="Productos con movimiento"
          valor={conMovimiento}
          detalle={`de ${resumen.data.length} en el catálogo`}
        />
        <Total
          etiqueta="Valor al cierre"
          valor={pesos.format(valorCierre)}
          detalle="todo el inventario, al último precio"
        />
      </div>
      <section
        aria-labelledby="titulo-resumen"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <h2 id="titulo-resumen" className="text-base font-semibold">
            Resumen de {etiqueta(periodo)}
          </h2>
          <div className="flex gap-2">
            <LoadingButton
              variant="outline"
              loading={excel.isPending}
              onClick={() => excel.mutate()}
            >
              {!excel.isPending && <FileSpreadsheet />}
              Exportar Excel
            </LoadingButton>
            <LoadingButton
              variant="outline"
              loading={pdf.isPending}
              onClick={() => pdf.mutate()}
            >
              {!pdf.isPending && <FileText />}
              Exportar PDF
            </LoadingButton>
          </div>
        </div>
        <DataTable columns={columns} data={resumen.data} />
      </section>
      <Panel
        id="titulo-mas-movidos"
        titulo="Más movidos"
        descripcion={`Entradas y salidas registradas, ${etiqueta(periodo)}`}
      >
        <MasMovidos resumen={resumen.data} />
      </Panel>
    </div>
  )
}

function Informes() {
  const [modo, setModo] = useState("dia")
  const [dia, setDia] = useState(hoy)
  const [mes, setMes] = useState(mesActual)
  const periodo = modo === "dia" ? dia : mes

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Informes</h1>
        <p className="text-muted-foreground">
          Cuánto entró y salió de cada producto en un día o un mes
        </p>
      </div>
      <Tabs
        value={modo}
        onValueChange={setModo}
        className="flex-row flex-wrap items-end gap-4 rounded-xl border bg-card px-5 py-4"
      >
        <TabsList aria-label="Tipo de resumen">
          <TabsTrigger value="dia">Día</TabsTrigger>
          <TabsTrigger value="mes">Mes</TabsTrigger>
        </TabsList>
        <TabsContent value="dia" className="flex flex-col gap-2">
          <Label htmlFor="informe-dia">Fecha</Label>
          <Input
            id="informe-dia"
            type="date"
            className="w-fit"
            max={hoy()}
            value={dia}
            onChange={(e) => setDia(e.target.value)}
          />
        </TabsContent>
        <TabsContent value="mes" className="flex flex-col gap-2">
          <Label htmlFor="informe-mes">Mes</Label>
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger id="informe-mes" className="w-fit min-w-48">
              <SelectValue />
            </SelectTrigger>
            {/* Unos 8 meses a la vista; el resto, con scroll dentro de la lista */}
            <SelectContent className="max-h-[min(18rem,var(--radix-select-content-available-height))]">
              {ultimosMeses().map((m) => (
                <SelectItem key={m} value={m}>
                  {etiqueta(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </TabsContent>
      </Tabs>
      {periodo ? (
        <div>
          <Suspense
            fallback={
              <div className="flex flex-col gap-3" aria-busy="true">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            }
          >
            <Resumen periodo={periodo} />
          </Suspense>
        </div>
      ) : (
        <p className="text-muted-foreground">Elige una fecha.</p>
      )}
    </div>
  )
}
