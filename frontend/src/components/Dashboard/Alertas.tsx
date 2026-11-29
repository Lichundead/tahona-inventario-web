import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CalendarClock, CircleCheck, PackageMinus, X } from "lucide-react"
import { type ReactNode, useState } from "react"

import {
  type AlertaPublic,
  AlertasService,
  type ProductoPublic,
} from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { LoadingButton } from "@/components/ui/loading-button"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

const rtf = new Intl.RelativeTimeFormat("es", { numeric: "auto" })
const UNIDADES = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
] as const

// Fecha relativa ("hace 5 minutos", "ayer"); la exacta queda en <time dateTime>
function hace(iso: string) {
  const segundos = (Date.parse(iso) - Date.now()) / 1000
  for (const [unidad, s] of UNIDADES) {
    if (Math.abs(segundos) >= s)
      return rtf.format(Math.round(segundos / s), unidad)
  }
  return "ahora mismo"
}

function Hace({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="text-xs text-muted-foreground">
      {hace(iso)}
    </time>
  )
}

// Tarjeta con título, contador y lista de alertas, o un mensaje si no hay ninguna
function Panel({
  titulo,
  icono,
  total,
  vacio,
  children,
}: {
  titulo: string
  icono: ReactNode
  total: number
  vacio: string
  children: ReactNode
}) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex items-center gap-2 border-b py-4">
        {icono}
        <h2 className="font-semibold">{titulo}</h2>
        <Badge variant="secondary" className="ml-auto tabular-nums">
          {total}
        </Badge>
      </CardHeader>
      <CardContent className="px-0">
        {total === 0 ? (
          <p
            role="status"
            className="flex items-center gap-2 p-6 text-sm text-muted-foreground"
          >
            <CircleCheck className="size-4 shrink-0" aria-hidden />
            {vacio}
          </p>
        ) : (
          <ul className="divide-y">{children}</ul>
        )}
      </CardContent>
    </Card>
  )
}

// Alertas de stock mínimo. No tienen botón de descartar: se cierran solas cuando
// una entrada repone el stock
export function AlertasStock({
  alertas,
  productos,
}: {
  alertas: AlertaPublic[]
  productos: Map<string, ProductoPublic>
}) {
  return (
    <Panel
      titulo="Stock bajo"
      icono={<PackageMinus className="size-5 text-destructive" aria-hidden />}
      total={alertas.length}
      vacio="Todos los productos están sobre su stock mínimo."
    >
      {alertas.map((alerta) => {
        const p = productos.get(alerta.producto_id)
        if (!p) return null
        const stock = p.stock ?? 0
        const minimo = p.stock_minimo ?? 0
        return (
          <li key={alerta.id} className="grid gap-2 px-6 py-4">
            <div className="flex items-baseline justify-between gap-4">
              <Link
                to="/productos"
                className="font-medium underline-offset-4 hover:underline"
              >
                {p.nombre}
              </Link>
              <span className="shrink-0 text-sm tabular-nums">
                <span className="font-semibold text-destructive">{stock}</span>{" "}
                <span className="text-muted-foreground">
                  de {minimo} {p.unidad}
                </span>
              </span>
            </div>
            <progress
              value={stock}
              max={minimo}
              aria-label={`Stock de ${p.nombre}: ${stock} de ${minimo} ${p.unidad}`}
              className="h-2 w-full appearance-none overflow-clip rounded-full border-0 bg-secondary [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-destructive [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-destructive"
            />
            <Hace iso={alerta.fecha_generacion} />
          </li>
        )
      })}
    </Panel>
  )
}

// Pide confirmación porque una alerta de caducidad descartada no vuelve a
// aparecer para ese lote
function DescartarAlerta({
  alerta,
  producto,
}: {
  alerta: AlertaPublic
  producto: string
}) {
  const [isOpen, setIsOpen] = useState(false)
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const descartar = useMutation({
    mutationFn: () => AlertasService.cerrarAlerta({ path: { id: alerta.id } }),
    onSuccess: () => {
      showSuccessToast(`Alerta de ${producto} descartada.`)
      setIsOpen(false)
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["alertas"] }),
  })

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <X aria-hidden="true" />
          Descartar<span className="sr-only"> alerta de {producto}</span>
        </Button>
      </DialogTrigger>
      {/* Cancelar es el primer control enfocable, así Radix enfoca la opción segura al abrir */}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Descartar alerta de {producto}</DialogTitle>
          <DialogDescription>
            {alerta.mensaje}. La alerta de este lote no volverá a aparecer,
            aunque siga sin consumirse.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4">
          <DialogClose asChild>
            <Button variant="outline" disabled={descartar.isPending}>
              Cancelar
            </Button>
          </DialogClose>
          <LoadingButton
            variant="destructive"
            loading={descartar.isPending}
            onClick={() => descartar.mutate()}
          >
            Descartar
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Lotes que vencen en DIAS_AVISO_CADUCIDAD días o menos y todavía tienen stock
export function AlertasCaducidad({
  alertas,
  productos,
}: {
  alertas: AlertaPublic[]
  productos: Map<string, ProductoPublic>
}) {
  return (
    <Panel
      titulo="Lotes por vencer"
      icono={<CalendarClock className="size-5 text-chart-5" aria-hidden />}
      total={alertas.length}
      vacio="Ningún lote con stock vence en los próximos días."
    >
      {alertas.map((alerta) => (
        <li
          key={alerta.id}
          className="flex items-center justify-between gap-4 px-6 py-4"
        >
          <div className="grid gap-1">
            <Link
              to="/productos"
              className="font-medium underline-offset-4 hover:underline"
            >
              {alerta.mensaje}
            </Link>
            <Hace iso={alerta.fecha_generacion} />
          </div>
          <DescartarAlerta
            alerta={alerta}
            producto={productos.get(alerta.producto_id)?.nombre ?? "producto"}
          />
        </li>
      ))}
    </Panel>
  )
}
