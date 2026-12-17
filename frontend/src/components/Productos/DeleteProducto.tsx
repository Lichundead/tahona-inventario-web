import { useMutation, useQueryClient } from "@tanstack/react-query"

import { type ProductoPublic, ProductosService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { LoadingButton } from "@/components/ui/loading-button"
import useCustomToast from "@/hooks/useCustomToast"
import type { DialogoControlado } from "@/hooks/useDialogosDeMenu"
import { handleError } from "@/utils"

interface DeleteProductoProps extends DialogoControlado {
  producto: ProductoPublic
}

const DeleteProducto = ({
  producto,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: DeleteProductoProps) => {
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  const mutation = useMutation({
    mutationFn: () =>
      ProductosService.deleteProducto({ path: { id: producto.id } }),
    // El mensaje dice si se borró o se ocultó, y si hubo ajuste de stock
    onSuccess: ({ data }) => {
      showSuccessToast(data.message)
      onOpenChange(false)
    },
    onError: handleError.bind(showErrorToast),
    // El ajuste de stock y el cierre de alertas cambian también estas pantallas
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["productos"] })
      queryClient.invalidateQueries({ queryKey: ["transacciones"] })
      queryClient.invalidateQueries({ queryKey: ["alertas"] })
      queryClient.invalidateQueries({ queryKey: ["informes"] })
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Eliminar {producto.nombre}</DialogTitle>
          <DialogDescription>
            Sale del catálogo y ya no admite movimientos. Si tiene movimientos,
            su historial se conserva en Informes y puedes restaurarlo desde el
            filtro Eliminados.
          </DialogDescription>
        </DialogHeader>
        {/* RN-06: el stock no desaparece sin un movimiento que lo explique */}
        {(producto.stock ?? 0) > 0 && (
          <p className="mt-4 rounded-lg bg-secondary px-4 py-3 text-sm">
            Quedan{" "}
            <strong className="font-semibold tabular-nums">
              {producto.stock} {producto.unidad}
            </strong>
            . Se registrará un ajuste de salida por esa cantidad para dejarlo en
            0.
          </p>
        )}
        <DialogFooter className="mt-4">
          <DialogClose asChild>
            <Button variant="outline" disabled={mutation.isPending}>
              Cancelar
            </Button>
          </DialogClose>
          <LoadingButton
            variant="destructive"
            loading={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Eliminar
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default DeleteProducto
