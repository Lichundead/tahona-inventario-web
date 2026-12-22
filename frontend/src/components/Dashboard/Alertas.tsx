import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CircleCheck } from "lucide-react"
import { type ReactNode, useState } from "react"

import {
  type AlertaPublic,
  AlertasService,
  type ProductoPublic,
} from "@/client"
import { fechaCorta } from "@/components/Transacciones/formato"
import { Button } from "@/components/ui/button"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingButton } from "@/components/ui/loading-button"
import useCustomToast from "@/hooks/useCustomToast"
import { cn } from "@/lib/utils"
import { handleError } from "@/utils"

// Mensaje de "nada que atender" dentro de un panel
export function Vacio({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex items-center gap-2 border-t px-5 py-6 text-sm text-muted-foreground"
    >
      <CircleCheck className="size-4 shrink-0" aria-hidden />
      {children}
    </p>
  )
}

// Tarjeta del dashboard: título, descripción y contador arriba, contenido o un
// mensaje si no hay nada que atender, y un pie opcional
export function Panel({
  id,
  titulo,
  descripcion,
  contador,
  vacio,
  pie,
  children,
}: {
  id: string
  titulo: string
  descripcion?: string
  contador?: ReactNode
  vacio?: string
  pie?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
        <div className="grid gap-0.5">
          <h2 id={id} className="text-base font-semibold">
            {titulo}
          </h2>
          {descripcion && (
            <p className="text-sm text-muted-foreground">{descripcion}</p>
          )}
        </div>
        {contador}
      </div>
      {vacio ? <Vacio>{vacio}</Vacio> : children}
      {pie && <div className="border-t px-5 py-3 text-sm">{pie}</div>}
    </section>
  )
}

// Alertas de stock mínimo, primero lo que más se consume (unidades por consumo
// en 30 días); a igual consumo, la más urgente (menos stock respecto a su
// mínimo). No se descartan: se cierran solas cuando una entrada repone el stock
export function TablaReponer({
  alertas,
  productos,
  categorias,
  consumo,
}: {
  alertas: AlertaPublic[]
  productos: Map<string, ProductoPublic>
  categorias: Map<string, string>
  consumo: Map<string, number>
}) {
  const filas = alertas
    .flatMap((a) => productos.get(a.producto_id) ?? [])
    .map((p) => ({
      p,
      stock: p.stock ?? 0,
      minimo: p.stock_minimo ?? 0,
      usado: consumo.get(p.id) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.usado - a.usado ||
        a.stock / (a.minimo || 1) - b.stock / (b.minimo || 1),
    )

  if (filas.length === 0) {
    return <Vacio>Todos los productos están sobre su stock mínimo.</Vacio>
  }
  return (
    <>
      <p className="px-5 pb-3 text-sm text-muted-foreground">
        Primero lo que más se consume (últimos 30 días). Se cierran solas al
        registrar la entrada.
      </p>
      {/* Región con foco para poder desplazar la tabla con el teclado si no cabe */}
      <section
        // biome-ignore lint/a11y/noNoninteractiveTabindex: tabla desplazable con el teclado (guía responsive-table)
        tabIndex={0}
        aria-label="Qué reponer"
        className="overflow-x-auto"
      >
        <table className="w-full text-sm">
          <thead className="bg-sidebar text-xs text-muted-foreground">
            <tr className="border-y text-left">
              <th scope="col" className="px-5 py-2 font-medium">
                Producto
              </th>
              <th scope="col" className="w-1/4 px-3 py-2 font-medium">
                Stock / mínimo
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Faltan
              </th>
              <th scope="col" className="px-5 py-2">
                <span className="sr-only">Acción</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ p, stock, minimo, usado }) => (
              <tr key={p.id} className="border-b last:border-b-0">
                <th scope="row" className="px-5 py-3 text-left font-medium">
                  {p.nombre}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {categorias.get(p.categoria_id)} · {usado} {p.unidad} al mes
                  </span>
                </th>
                <td className="px-3 py-3">
                  <span className="tabular-nums">
                    <span className="font-semibold text-destructive">
                      {stock}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      de {minimo} {p.unidad}
                    </span>
                  </span>
                  <progress
                    value={stock}
                    max={minimo}
                    aria-label={`Stock de ${p.nombre}: ${stock} de ${minimo} ${p.unidad}`}
                    className="mt-1.5 block h-1.5 w-full appearance-none overflow-clip rounded-full border-0 bg-secondary [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-destructive [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-destructive"
                  />
                </td>
                <td className="px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap">
                  {minimo - stock} {p.unidad}
                </td>
                <td className="px-5 py-3 text-right">
                  <Button asChild variant="outline" size="sm">
                    <Link to="/entradas" search={{ producto: p.id }}>
                      Reponer<span className="sr-only"> {p.nombre}</span>
                    </Link>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="border-t px-5 py-3 text-sm">
        <Link
          to="/productos"
          search={{ estado: "bajo" }}
          className="font-medium underline-offset-4 hover:underline"
        >
          Ver en Productos
        </Link>
      </div>
    </>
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
        <Button variant="ghost" size="sm">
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

// Bota un lote vencido: registra la salida como merma y cierra su alerta. La
// cantidad viene calculada (lo que entró primero sale primero) y se puede
// corregir con el conteo físico
function DarDeBaja({
  alerta,
  producto,
}: {
  alerta: AlertaPublic
  producto: ProductoPublic | undefined
}) {
  const nombre = producto?.nombre ?? "producto"
  const [isOpen, setIsOpen] = useState(false)
  const [cantidad, setCantidad] = useState(String(alerta.lote_restante || 1))
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const baja = useMutation({
    mutationFn: () =>
      AlertasService.darDeBaja({
        path: { id: alerta.id },
        body: { cantidad: Number(cantidad) },
      }),
    onSuccess: () => {
      showSuccessToast(`Lote de ${nombre} dado de baja como merma.`)
      setIsOpen(false)
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["productos"] })
      queryClient.invalidateQueries({ queryKey: ["transacciones"] })
      queryClient.invalidateQueries({ queryKey: ["alertas"] })
      queryClient.invalidateQueries({ queryKey: ["informes"] })
    },
  })

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Dar de baja<span className="sr-only"> lote de {nombre}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            baja.mutate()
          }}
        >
          <DialogHeader>
            <DialogTitle>Dar de baja lote de {nombre}</DialogTitle>
            <DialogDescription>
              Se registra como merma: baja el stock y cierra la alerta. La
              cantidad es un cálculo; corrígela si el conteo no coincide.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 grid gap-2">
            <Label htmlFor={`baja-${alerta.id}`}>
              Cantidad a botar ({producto?.unidad ?? "unidades"})
            </Label>
            <Input
              id={`baja-${alerta.id}`}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              required
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
            />
          </div>
          <DialogFooter className="mt-4">
            <DialogClose asChild>
              <Button variant="outline" disabled={baja.isPending}>
                Cancelar
              </Button>
            </DialogClose>
            <LoadingButton
              type="submit"
              variant="destructive"
              loading={baja.isPending}
            >
              Dar de baja
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// Lotes con stock cuya fecha ya pasó (vencidos) o llega en
// DIAS_AVISO_CADUCIDAD días o menos (por vencer), el más próximo primero
export function ListaLotes({
  alertas,
  productos,
  vencidos,
}: {
  alertas: AlertaPublic[]
  productos: Map<string, ProductoPublic>
  vencidos: boolean
}) {
  if (alertas.length === 0) {
    return (
      <Vacio>
        {vencidos
          ? "Ningún lote con stock está vencido."
          : "Ningún lote con stock vence en los próximos días."}
      </Vacio>
    )
  }
  return (
    <ul>
      {alertas.map((alerta) => {
        const p = productos.get(alerta.producto_id)
        return (
          <li
            key={alerta.id}
            className="flex items-center justify-between gap-3 border-t px-5 py-3"
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">
                {p?.nombre ?? "Producto no disponible"}
              </span>
              <span
                className={cn(
                  "block text-xs",
                  vencidos ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {alerta.fecha_vencimiento
                  ? `Quedan ${alerta.lote_restante} de ${alerta.lote_cantidad} ${p?.unidad ?? ""} · ${
                      vencidos ? "venció" : "vence"
                    } el ${fechaCorta(alerta.fecha_vencimiento)}`
                  : alerta.mensaje}
              </span>
            </span>
            <span className="flex shrink-0 gap-1">
              {vencidos && <DarDeBaja alerta={alerta} producto={p} />}
              <DescartarAlerta
                alerta={alerta}
                producto={p?.nombre ?? "producto"}
              />
            </span>
          </li>
        )
      })}
    </ul>
  )
}
