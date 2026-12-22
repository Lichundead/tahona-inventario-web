import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useForm } from "react-hook-form"

import { type TipoTransaccion, TransaccionesService } from "@/client"
import { InputPesos } from "@/components/Common/InputPesos"
import { leerPesos, pesos, promedioCon } from "@/components/Productos/formato"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { LoadingButton } from "@/components/ui/loading-button"
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { productosQueryOptions } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { z } from "@/lib/zod"
import { handleError } from "@/utils"
import { cantidadConSigno, fechaCorta, fechaMovimiento } from "./formato"
import ProductoBuscador from "./ProductoBuscador"

export { productosQueryOptions }

// Validación en el navegador antes de enviar. El backend vuelve a validar todo
const formSchema = z.object({
  producto_id: z.string().min(1, { message: "Selecciona un producto" }),
  cantidad: z
    .number({ error: "Indica una cantidad válida" })
    .int({ message: "La cantidad debe ser un número entero" })
    .positive({ message: "La cantidad debe ser mayor que cero" }),
  fecha_vencimiento: z.string().optional(),
  // Mismo límite que TransaccionBase.nota en el backend (max_length=255)
  nota: z.string().max(255, { message: "Máximo 255 caracteres" }).optional(),
  es_ajuste: z.boolean(),
  costo_unitario: z
    .string()
    .trim()
    // Vacío es «no lo sé»; 0 no es un precio
    .refine((v) => !v || !!leerPesos(v), {
      message: "Escríbelo en pesos, sin centavos",
    })
    .optional(),
})

type FormData = z.infer<typeof formSchema>

const defaultValues: FormData = {
  producto_id: "",
  cantidad: 1,
  fecha_vencimiento: "",
  nota: "",
  es_ajuste: false,
  costo_unitario: "",
}

interface TransaccionFormProps {
  tipo: TipoTransaccion
  // Producto elegido al llegar, p. ej. desde «Reponer» en el dashboard
  productoInicial?: string
}

const textos = {
  entrada: {
    titulo: "Registrar entrada",
    historial: "Entradas recientes",
    nota: "Proveedor, factura…",
    ajuste:
      "Corrige el stock después de un conteo. No crea lote ni pide fecha de vencimiento.",
  },
  salida: {
    titulo: "Registrar salida",
    historial: "Salidas recientes",
    nota: "Para qué: producción, merma…",
    ajuste: "Corrige el stock después de un conteo.",
  },
}

// Formulario e historial de entradas o de salidas, según la prop tipo. Lo usan
// las páginas /entradas y /salidas
const TransaccionForm = ({ tipo, productoInicial }: TransaccionFormProps) => {
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const { user } = useAuth()
  const texto = textos[tipo]

  const { data: productosResponse, isLoading: loadingProductos } = useQuery(
    productosQueryOptions,
  )

  const { data: historial, isLoading: loadingHistorial } = useQuery({
    queryKey: ["transacciones", tipo],
    queryFn: async () =>
      (
        await TransaccionesService.readTransacciones({
          query: { tipo, limit: 100 },
        })
      ).data,
  })

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    // Con onBlur, el error corregido se quitaba al ir a pulsar el botón: el botón
    // se movía bajo el cursor y el clic se perdía
    mode: "onTouched",
    defaultValues: { ...defaultValues, producto_id: productoInicial ?? "" },
  })

  // Todos, también los eliminados, para poner nombre a su historial
  const productos = new Map(productosResponse?.data.map((p) => [p.id, p]))
  // Un eliminado no admite movimientos: no se ofrece para elegir
  const activos = productosResponse?.data.filter((p) => !p.eliminado_en) ?? []
  const productoSeleccionado = productos.get(form.watch("producto_id"))
  // CU-10: un ajuste corrige un conteo, no es un lote nuevo, así que no lleva
  // fecha de vencimiento ni costo
  const esLote = tipo === "entrada" && !form.watch("es_ajuste")
  const pideFecha = esLote && !!productoSeleccionado?.alerta_caducidad

  // Los cinco productos movidos más recientemente, para elegirlos con un clic
  const recientes = [
    ...new Set(historial?.data.map((t) => t.producto_id)),
  ].flatMap((id) => activos.find((p) => p.id === id) ?? [])
  recientes.length = Math.min(recientes.length, 5)

  // Vista previa del stock que queda tras registrar
  const antes = productoSeleccionado?.stock ?? 0
  const minimo = productoSeleccionado?.stock_minimo ?? 0
  const cantidad = form.watch("cantidad")
  const valida = Number.isInteger(cantidad) && cantidad > 0
  const despues = tipo === "entrada" ? antes + cantidad : antes - cantidad
  const unidad = productoSeleccionado?.unidad ?? ""
  const costo = esLote ? leerPesos(form.watch("costo_unitario")) : undefined

  const mutation = useMutation({
    mutationFn: (data: FormData) =>
      TransaccionesService.createTransaccion({
        body: {
          tipo,
          producto_id: data.producto_id,
          cantidad: data.cantidad,
          fecha_vencimiento:
            (!data.es_ajuste && data.fecha_vencimiento) || undefined,
          costo_unitario: leerPesos(data.costo_unitario),
          nota: data.nota?.trim() || undefined,
          es_ajuste: data.es_ajuste,
        },
      }),
    onSuccess: (_, data) => {
      showSuccessToast(
        (tipo === "entrada"
          ? "Entrada registrada correctamente."
          : "Salida registrada correctamente.") + avisoAlerta(data),
      )
      form.reset(defaultValues)
    },
    onError: handleError.bind(showErrorToast),
    // Recarga stock, historiales y alertas para que todas las pantallas muestren
    // el movimiento sin recargar la página
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["productos"] })
      queryClient.invalidateQueries({ queryKey: ["transacciones"] })
      queryClient.invalidateQueries({ queryKey: ["alertas"] })
      queryClient.invalidateQueries({ queryKey: ["informes"] })
    },
  })

  // RN-10/RN-11: avisa si este movimiento abrió o cerró la alerta de stock.
  // shortcut: usa el stock en caché de antes del movimiento, así que un movimiento
  // simultáneo puede dejar el texto desactualizado; leer la alerta de la respuesta
  // de la API si eso llega a importar
  const avisoAlerta = (data: FormData) => {
    const producto = productos.get(data.producto_id)
    if (!producto) return ""
    const antes = producto.stock ?? 0
    const minimo = producto.stock_minimo ?? 0
    const despues =
      tipo === "entrada" ? antes + data.cantidad : antes - data.cantidad
    if (despues < minimo) {
      return antes < minimo
        ? " Sigue bajo el mínimo; su alerta sigue activa en el dashboard."
        : " Quedó bajo el mínimo; se generó una alerta en el dashboard."
    }
    return antes < minimo ? " El stock se recuperó y se cerró su alerta." : ""
  }

  const onSubmit = async (data: FormData) => {
    if (pideFecha && !data.fecha_vencimiento) {
      form.setError(
        "fecha_vencimiento",
        { message: "Indica la fecha de vencimiento" },
        { shouldFocus: true },
      )
      return
    }

    // Aviso temprano con el stock que se ve en pantalla. El que decide es el
    // backend, que bloquea el producto y vuelve a comprobarlo (RNF-010)
    if (
      tipo === "salida" &&
      productoSeleccionado?.stock !== undefined &&
      data.cantidad > productoSeleccionado.stock
    ) {
      // El formulario puede llevar rato abierto y otra persona pudo registrar una
      // entrada: antes de bloquear se pide el stock de nuevo. Si esa petición
      // falla, decide el backend
      const frescos = await queryClient
        .fetchQuery({ ...productosQueryOptions, staleTime: 0 })
        .catch(() => null)
      const stock = frescos?.data.find((p) => p.id === data.producto_id)?.stock
      if (stock !== undefined && data.cantidad > stock) {
        form.setError(
          "cantidad",
          {
            message: `No hay stock suficiente para esta salida (quedan ${stock} ${unidad}).`,
          },
          { shouldFocus: true },
        )
        return
      }
    }

    mutation.mutate(data)
  }

  return (
    // Formulario más estrecho hasta 2xl, para que el historial no parta los nombres
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
      <section
        aria-labelledby="titulo-registro"
        className="rounded-xl border bg-card p-6"
      >
        <h2 id="titulo-registro" className="mb-5 text-base font-semibold">
          {texto.titulo}
        </h2>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            // Valida zod con sus mensajes; required queda solo para anunciar
            // los campos obligatorios
            noValidate
            className="grid gap-5"
          >
            {recientes.length > 0 && (
              <fieldset className="grid gap-2">
                <legend className="mb-2 text-xs font-semibold text-muted-foreground">
                  Usados hace poco
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {recientes.map((p) => {
                    const elegido = p.id === productoSeleccionado?.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={elegido}
                        onClick={() =>
                          form.setValue("producto_id", p.id, {
                            shouldValidate: true,
                          })
                        }
                        className={cn(
                          "h-8 rounded-full border px-3 text-sm transition-colors",
                          elegido
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-card hover:bg-accent",
                        )}
                      >
                        {p.nombre}
                      </button>
                    )
                  })}
                </div>
              </fieldset>
            )}

            <FormField
              control={form.control}
              name="producto_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Producto <span aria-hidden="true">*</span>
                  </FormLabel>
                  <FormControl>
                    <ProductoBuscador
                      // Para que el formulario le dé el foco si falta elegirlo
                      ref={field.ref}
                      productos={activos}
                      value={field.value}
                      onChange={field.onChange}
                      disabled={loadingProductos}
                      required
                      className="pointer-coarse:h-12"
                      placeholder={
                        loadingProductos
                          ? "Cargando productos..."
                          : "Producto o proveedor"
                      }
                    />
                  </FormControl>
                  {productoSeleccionado && (
                    <FormDescription className="flex items-center gap-2">
                      <span>
                        Hay{" "}
                        <strong className="font-semibold text-foreground tabular-nums">
                          {antes} {unidad}
                        </strong>{" "}
                        · mínimo {minimo} {unidad}
                      </span>
                      <EstadoStock stock={antes} minimo={minimo} />
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className={cn("grid gap-4", pideFecha && "grid-cols-2")}>
              <FormField
                control={form.control}
                name="cantidad"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Cantidad <span aria-hidden="true">*</span>
                    </FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          step={1}
                          required
                          className="pr-14 text-base font-semibold tabular-nums pointer-coarse:h-12"
                          {...field}
                          onChange={(event) =>
                            field.onChange(event.target.valueAsNumber)
                          }
                        />
                      </FormControl>
                      {unidad && (
                        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                          {unidad}
                        </span>
                      )}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {pideFecha && (
                <FormField
                  control={form.control}
                  name="fecha_vencimiento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Fecha de vencimiento <span aria-hidden="true">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          required
                          className="pointer-coarse:h-12"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            {esLote && productoSeleccionado && (
              <FormField
                control={form.control}
                name="costo_unitario"
                // Al marcar «Es ajuste» se olvida: ni se envía ni su error
                // bloquea el formulario sin verse
                shouldUnregister
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Precio por {unidad}</FormLabel>
                    <FormControl>
                      <InputPesos className="pointer-coarse:h-12" {...field} />
                    </FormControl>
                    <FormDescription>
                      {productoSeleccionado.precio_unitario
                        ? `Último: ${pesos.format(productoSeleccionado.precio_unitario)}. `
                        : "Todavía sin precio. "}
                      Escribe el de esta compra aunque sea igual; si no lo
                      sabes, déjalo vacío.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="nota"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observaciones</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={texto.nota}
                      className="pointer-coarse:h-12"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {user?.is_superuser && (
              <FormField
                control={form.control}
                name="es_ajuste"
                render={({ field }) => (
                  <FormItem className="flex flex-wrap items-center gap-x-3">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <FormLabel className="font-normal">Es ajuste</FormLabel>
                    <FormDescription className="w-full">
                      {texto.ajuste}
                    </FormDescription>
                  </FormItem>
                )}
              />
            )}

            {productoSeleccionado && valida && (
              <output className="grid gap-3 rounded-lg bg-secondary px-4 py-3">
                <span className="flex items-center justify-between gap-3">
                  <span className="grid gap-0.5">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Stock después de registrar
                    </span>
                    <span className="font-semibold tabular-nums">
                      {antes} → {despues < 0 ? "no alcanza" : despues} {unidad}
                    </span>
                  </span>
                  {despues >= 0 && (
                    <EstadoStock stock={despues} minimo={minimo} />
                  )}
                </span>
                {!!costo && (
                  <>
                    <CambioPrecio
                      titulo="Precio unitario"
                      antes={productoSeleccionado.precio_unitario}
                      despues={costo}
                    />
                    <CambioPrecio
                      titulo="Precio promedio"
                      antes={productoSeleccionado.precio_promedio}
                      despues={promedioCon(
                        productoSeleccionado,
                        cantidad,
                        costo,
                      )}
                    />
                  </>
                )}
              </output>
            )}

            <LoadingButton
              type="submit"
              size="lg"
              className="w-full"
              // isSubmitting cubre la espera del stock en onSubmit: sin él, un
              // segundo clic registraría la salida dos veces
              loading={mutation.isPending || form.formState.isSubmitting}
            >
              {texto.titulo}
            </LoadingButton>
          </form>
        </Form>
      </section>

      <section
        aria-labelledby="titulo-historial"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <div className="grid gap-0.5 px-6 pt-5 pb-4">
          <h2 id="titulo-historial" className="text-base font-semibold">
            {texto.historial}
          </h2>
          <p className="text-sm text-muted-foreground">
            Los 100 más recientes. Para periodos anteriores, usa Informes.
          </p>
        </div>

        {loadingHistorial ? (
          <p className="border-t px-6 py-6 text-sm text-muted-foreground">
            Cargando movimientos...
          </p>
        ) : historial?.data.length ? (
          <section
            // biome-ignore lint/a11y/noNoninteractiveTabindex: tabla desplazable con el teclado (guía responsive-table)
            tabIndex={0}
            aria-labelledby="titulo-historial"
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-sm">
              <thead className="bg-sidebar text-xs text-muted-foreground">
                <tr className="border-y">
                  <th scope="col" className="px-6 py-2 font-medium">
                    Fecha
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Producto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Cantidad
                  </th>
                  {tipo === "entrada" && (
                    <th scope="col" className="px-3 py-2 font-medium">
                      Vence
                    </th>
                  )}
                  <th scope="col" className="px-3 py-2 font-medium">
                    Registró
                  </th>
                  <th scope="col" className="px-6 py-2 font-medium">
                    Observaciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {historial.data.map((movimiento) => {
                  const producto = productos.get(movimiento.producto_id)
                  return (
                    <tr key={movimiento.id} className="border-b last:border-0">
                      <td className="px-6 py-3 whitespace-nowrap text-muted-foreground">
                        <time dateTime={movimiento.fecha}>
                          {fechaMovimiento(movimiento.fecha)}
                        </time>
                      </td>
                      <td className="min-w-48 px-3 py-3 font-medium">
                        <span className="flex items-center gap-2">
                          {producto?.nombre ?? "Producto no disponible"}
                          {movimiento.es_ajuste && (
                            <Badge variant="outline">Ajuste</Badge>
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap">
                        {cantidadConSigno(movimiento, producto?.unidad)}
                        {movimiento.costo_unitario && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {pesos.format(movimiento.costo_unitario)} c/u
                          </span>
                        )}
                      </td>
                      {tipo === "entrada" && (
                        <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">
                          {movimiento.fecha_vencimiento
                            ? fechaCorta(movimiento.fecha_vencimiento)
                            : "—"}
                        </td>
                      )}
                      <td className="max-w-40 truncate px-3 py-3 text-muted-foreground">
                        {movimiento.usuario}
                      </td>
                      <td className="px-6 py-3 text-muted-foreground">
                        {movimiento.nota || "—"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        ) : (
          <p className="border-t px-6 py-6 text-sm text-muted-foreground">
            Todavía no hay movimientos registrados.
          </p>
        )}
      </section>
    </div>
  )
}

// "$ 12.000 → $ 13.000" en la vista previa de una entrada con precio
function CambioPrecio({
  titulo,
  antes,
  despues,
}: {
  titulo: string
  antes?: number
  despues: number
}) {
  return (
    <span className="grid gap-0.5">
      <span className="text-xs font-semibold text-muted-foreground">
        {titulo}
      </span>
      <span className="font-semibold tabular-nums">
        {antes ? pesos.format(antes) : "Sin precio"} → {pesos.format(despues)}
      </span>
    </span>
  )
}

// RN-10: la misma regla con que el backend abre la alerta de stock mínimo
function EstadoStock({ stock, minimo }: { stock: number; minimo: number }) {
  return stock < minimo ? (
    <Badge variant="destructive">Stock bajo</Badge>
  ) : (
    <Badge variant="secondary">OK</Badge>
  )
}

export default TransaccionForm
