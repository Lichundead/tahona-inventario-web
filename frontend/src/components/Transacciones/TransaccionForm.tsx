import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useForm } from "react-hook-form"
import { z } from "zod"

import {
  ProductosService,
  type TipoTransaccion,
  TransaccionesService,
} from "@/client"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

// Misma clave que la página de productos y el dashboard, así comparten la caché
export const productosQueryOptions = {
  queryKey: ["productos"],
  queryFn: async () =>
    (await ProductosService.readProductos({ query: { limit: 1000 } })).data,
}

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
})

type FormData = z.infer<typeof formSchema>

const defaultValues: FormData = {
  producto_id: "",
  cantidad: 1,
  fecha_vencimiento: "",
  nota: "",
  es_ajuste: false,
}

interface TransaccionFormProps {
  tipo: TipoTransaccion
}

// Formulario e historial de entradas o de salidas, según la prop tipo. Lo usan
// las páginas /entradas y /salidas
const TransaccionForm = ({ tipo }: TransaccionFormProps) => {
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const { user } = useAuth()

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
    mode: "onBlur",
    defaultValues,
  })

  const productoSeleccionado = productosResponse?.data.find(
    (producto) => producto.id === form.watch("producto_id"),
  )
  // CU-10: un ajuste corrige un conteo, no es un lote nuevo, así que no lleva
  // fecha de vencimiento
  const pideFecha =
    tipo === "entrada" &&
    !!productoSeleccionado?.alerta_caducidad &&
    !form.watch("es_ajuste")

  const mutation = useMutation({
    mutationFn: (data: FormData) =>
      TransaccionesService.createTransaccion({
        body: {
          tipo,
          producto_id: data.producto_id,
          cantidad: data.cantidad,
          fecha_vencimiento:
            (!data.es_ajuste && data.fecha_vencimiento) || undefined,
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
    },
  })

  // RN-10/RN-11: avisa si este movimiento abrió o cerró la alerta de stock.
  // shortcut: usa el stock en caché de antes del movimiento, así que un movimiento
  // simultáneo puede dejar el texto desactualizado; leer la alerta de la respuesta
  // de la API si eso llega a importar
  const avisoAlerta = (data: FormData) => {
    const producto = productosResponse?.data.find(
      (p) => p.id === data.producto_id,
    )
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

  const onSubmit = (data: FormData) => {
    if (pideFecha && !data.fecha_vencimiento) {
      form.setError("fecha_vencimiento", {
        message: "Indica la fecha de vencimiento",
      })
      return
    }

    // Aviso temprano con el stock que se ve en pantalla. El que decide es el
    // backend, que bloquea el producto y vuelve a comprobarlo (RNF-010)
    if (
      tipo === "salida" &&
      productoSeleccionado?.stock !== undefined &&
      data.cantidad > productoSeleccionado.stock
    ) {
      form.setError("cantidad", {
        message: `Stock disponible: ${productoSeleccionado.stock}`,
      })
      return
    }

    mutation.mutate(data)
  }

  const titulo = tipo === "entrada" ? "Registrar entrada" : "Registrar salida"

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border p-5">
        <h2 className="mb-4 text-lg font-semibold">{titulo}</h2>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4">
            <FormField
              control={form.control}
              name="producto_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Producto *</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    value={field.value}
                    disabled={loadingProductos}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue
                          placeholder={
                            loadingProductos
                              ? "Cargando productos..."
                              : "Selecciona un producto"
                          }
                        />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {productosResponse?.data.map((producto) => (
                        <SelectItem key={producto.id} value={producto.id}>
                          {producto.nombre} — Stock: {producto.stock ?? 0}{" "}
                          {producto.unidad ?? ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {productoSeleccionado && (
              <p className="text-sm text-muted-foreground">
                Stock actual: {productoSeleccionado.stock ?? 0}{" "}
                {productoSeleccionado.unidad ?? ""} · Mínimo:{" "}
                {productoSeleccionado.stock_minimo ?? 0}
                {(productoSeleccionado.stock ?? 0) <
                  (productoSeleccionado.stock_minimo ?? 0) && (
                  <Badge variant="destructive" className="ml-2">
                    Stock bajo
                  </Badge>
                )}
              </p>
            )}

            <FormField
              control={form.control}
              name="cantidad"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cantidad *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      {...field}
                      onChange={(event) =>
                        field.onChange(event.target.valueAsNumber)
                      }
                    />
                  </FormControl>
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
                    <FormLabel>Fecha de vencimiento *</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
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
                    <Input placeholder="Observaciones opcionales" {...field} />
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
                      Corrige el stock después de un conteo. Un ajuste de
                      entrada no pide fecha de vencimiento.
                    </FormDescription>
                  </FormItem>
                )}
              />
            )}

            <div className="flex justify-end">
              <LoadingButton type="submit" loading={mutation.isPending}>
                {titulo}
              </LoadingButton>
            </div>
          </form>
        </Form>
      </section>

      <section className="rounded-lg border p-5">
        <h2 className="mb-4 text-lg font-semibold">
          Historial de {tipo === "entrada" ? "entradas" : "salidas"}
        </h2>

        {loadingHistorial ? (
          <p className="text-sm text-muted-foreground">
            Cargando movimientos...
          </p>
        ) : historial?.data.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="p-3">Fecha</th>
                  <th className="p-3">Producto</th>
                  <th className="p-3">Cantidad</th>
                  <th className="p-3">Observaciones</th>
                </tr>
              </thead>
              <tbody>
                {historial.data.map((movimiento) => {
                  const producto = productosResponse?.data.find(
                    (item) => item.id === movimiento.producto_id,
                  )

                  return (
                    <tr key={movimiento.id} className="border-b">
                      <td className="p-3">
                        {new Date(movimiento.fecha).toLocaleString("es-CO")}
                      </td>
                      <td className="p-3">
                        <span className="flex items-center gap-2">
                          {producto?.nombre ?? "Producto no disponible"}
                          {movimiento.es_ajuste && (
                            <Badge variant="outline">Ajuste</Badge>
                          )}
                        </span>
                      </td>
                      <td className="p-3">{movimiento.cantidad}</td>
                      <td className="p-3">{movimiento.nota || "—"}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Todavía no hay movimientos registrados.
          </p>
        )}
      </section>
    </div>
  )
}

export default TransaccionForm
