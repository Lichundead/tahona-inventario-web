import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CircleCheck } from "lucide-react"
import { type ReactNode, useState } from "react"

import {
  type AlertaPublic,
  AlertasService,
  type ProductoPublic,
} from "@/client"
import { Badge } from "@/components/ui/badge"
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
import { LoadingButton } from "@/components/ui/loading-button"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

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
      {vacio ? (
        <p
          role="status"
          className="flex items-center gap-2 border-t px-5 py-6 text-sm text-muted-foreground"
        >
          <CircleCheck className="size-4 shrink-0" aria-hidden />
          {vacio}
        </p>
      ) : (
        children
      )}
      {pie && <div className="border-t px-5 py-3 text-sm">{pie}</div>}
    </section>
  )
}

// Alertas de stock mínimo, la más urgente primero (menos stock respecto a su
// mínimo). No se descartan: se cierran solas cuando una entrada repone el stock
export function AlertasStock({
  alertas,
  productos,
  categorias,
}: {
  alertas: AlertaPublic[]
  productos: Map<string, ProductoPublic>
  categorias: Map<string, string>
}) {
  const filas = alertas
    .flatMap((a) => productos.get(a.producto_id) ?? [])
    .map((p) => ({ p, stock: p.stock ?? 0, minimo: p.stock_minimo ?? 0 }))
    .sort((a, b) => a.stock / (a.minimo || 1) - b.stock / (b.minimo || 1))

  return (
    <Panel
      id="titulo-reponer"
      titulo="Qué reponer"
      descripcion="Bajo su stock mínimo, el más urgente primero. Se cierran solas al registrar la entrada."
      contador={
        filas.length > 0 && (
          <Badge variant="destructive" className="tabular-nums">
            {filas.length} {filas.length === 1 ? "producto" : "productos"}
          </Badge>
        )
      }
      vacio={
        filas.length === 0
          ? "Todos los productos están sobre su stock mínimo."
          : undefined
      }
      pie={
        filas.length > 0 && (
          <Link
            to="/productos"
            search={{ estado: "bajo" }}
            className="font-medium underline-offset-4 hover:underline"
          >
            Ver en Productos
          </Link>
        )
      }
    >
      {/* Región con foco para poder desplazar la tabla con el teclado si no cabe */}
      <section
        // biome-ignore lint/a11y/noNoninteractiveTabindex: tabla desplazable con el teclado (guía responsive-table)
        tabIndex={0}
        aria-labelledby="titulo-reponer"
        className="overflow-x-auto"
      >
        <table className="w-full text-sm">
          <thead className="bg-sidebar text-xs text-muted-foreground">
            <tr className="border-y text-left">
              <th scope="col" className="px-5 py-2 font-medium">
                Producto
              </th>
              <th scope="col" className="w-1/3 px-3 py-2 font-medium">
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
            {filas.map(({ p, stock, minimo }) => (
              <tr key={p.id} className="border-b last:border-b-0">
                <th scope="row" className="px-5 py-3 text-left font-medium">
                  {p.nombre}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {categorias.get(p.categoria_id)}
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
      id="titulo-vence"
      titulo="Vence pronto"
      contador={
        alertas.length > 0 && (
          <Badge variant="secondary" className="tabular-nums">
            {alertas.length} {alertas.length === 1 ? "lote" : "lotes"}
          </Badge>
        )
      }
      vacio={
        alertas.length === 0
          ? "Ningún lote con stock vence en los próximos días."
          : undefined
      }
    >
      <ul>
        {alertas.map((alerta) => (
          <li
            key={alerta.id}
            className="flex items-center justify-between gap-3 border-t px-5 py-3"
          >
            <span className="text-sm font-medium">{alerta.mensaje}</span>
            <DescartarAlerta
              alerta={alerta}
              producto={productos.get(alerta.producto_id)?.nombre ?? "producto"}
            />
          </li>
        ))}
      </ul>
    </Panel>
  )
}
