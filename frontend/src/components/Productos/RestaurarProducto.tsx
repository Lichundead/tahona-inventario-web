import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArchiveRestore } from "lucide-react"

import { type ProductoPublic, ProductosService } from "@/client"
import { LoadingButton } from "@/components/ui/loading-button"
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

// Devuelve al catálogo un producto eliminado. No pide confirmación: no borra
// nada y se puede volver a eliminar
export function RestaurarProducto({ producto }: { producto: ProductoPublic }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const mutation = useMutation({
    mutationFn: () =>
      ProductosService.restaurarProducto({ path: { id: producto.id } }),
    onSuccess: () =>
      showSuccessToast(
        `${producto.nombre} vuelve al catálogo con stock 0. Registra una entrada para reponerlo.`,
      ),
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["productos"] })
      queryClient.invalidateQueries({ queryKey: ["alertas"] })
    },
  })

  // La API también lo rechaza a quien no es superusuario
  if (!user?.is_superuser) return null
  return (
    <LoadingButton
      variant="outline"
      size="sm"
      loading={mutation.isPending}
      onClick={() => mutation.mutate()}
    >
      <ArchiveRestore aria-hidden />
      Restaurar<span className="sr-only"> {producto.nombre}</span>
    </LoadingButton>
  )
}
