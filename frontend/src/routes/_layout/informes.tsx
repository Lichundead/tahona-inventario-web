import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Suspense, useState } from "react"

import { InformesService } from "@/client"
import { DataTable } from "@/components/Common/DataTable"
import { columns } from "@/components/Informes/columns"
import {
  etiqueta,
  hoy,
  limites,
  mesActual,
  ultimosMeses,
} from "@/components/Informes/periodo"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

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

function Resumen({ periodo }: { periodo: string }) {
  const { desde, hasta } = limites(periodo)
  const { data: resumen } = useSuspenseQuery({
    queryKey: ["informes", "resumen", desde, hasta],
    queryFn: async () =>
      (await InformesService.readResumen({ query: { desde, hasta } })).data,
  })

  if (resumen.data.length === 0) {
    return (
      <p className="rounded-md border p-8 text-center text-muted-foreground">
        Todavía no hay productos en el catálogo.
      </p>
    )
  }

  return <DataTable columns={columns} data={resumen.data} />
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
          Movimientos e inventario por periodo, exportables a PDF y Excel
        </p>
      </div>
      <Tabs value={modo} onValueChange={setModo} className="gap-4">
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
            <SelectContent>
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
        <section aria-label={`Resumen de ${etiqueta(periodo)}`}>
          <h2 className="mb-3 text-lg font-semibold first-letter:uppercase">
            {etiqueta(periodo)}
          </h2>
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
        </section>
      ) : (
        <p className="text-muted-foreground">Elige una fecha.</p>
      )}
    </div>
  )
}
