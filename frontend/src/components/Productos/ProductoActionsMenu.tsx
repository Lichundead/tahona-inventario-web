import { EllipsisVertical, Pencil, Trash2 } from "lucide-react"

import type { ProductoPublic } from "@/client"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import useAuth from "@/hooks/useAuth"
import { useDialogosDeMenu } from "@/hooks/useDialogosDeMenu"
import DeleteProducto from "./DeleteProducto"
import ProductoForm from "./ProductoForm"

export const ProductoActionsMenu = ({
  producto,
}: {
  producto: ProductoPublic
}) => {
  const { boton, vez, abrir, onMenuCloseAutoFocus, dialogo } =
    useDialogosDeMenu<"editar" | "eliminar">()
  const { user } = useAuth()

  // La API también rechaza estas acciones a quien no es superusuario; aquí solo
  // se oculta el menú
  if (!user?.is_superuser) return null

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={boton}
            variant="ghost"
            size="icon"
            aria-label={`Acciones de ${producto.nombre}`}
          >
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={onMenuCloseAutoFocus}
        >
          <DropdownMenuItem onSelect={() => abrir("editar")}>
            <Pencil />
            Editar
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => abrir("eliminar")}
          >
            <Trash2 />
            Eliminar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ProductoForm
        key={`editar-${vez}`}
        producto={producto}
        {...dialogo("editar")}
      />
      <DeleteProducto
        key={`eliminar-${vez}`}
        producto={producto}
        {...dialogo("eliminar")}
      />
    </>
  )
}
