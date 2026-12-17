import { EllipsisVertical, Pencil, Trash2 } from "lucide-react"

import type { UserPublic } from "@/client"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import useAuth from "@/hooks/useAuth"
import { useDialogosDeMenu } from "@/hooks/useDialogosDeMenu"
import DeleteUser from "./DeleteUser"
import EditUser from "./EditUser"

interface UserActionsMenuProps {
  user: UserPublic
}

export const UserActionsMenu = ({ user }: UserActionsMenuProps) => {
  const { boton, vez, abrir, onMenuCloseAutoFocus, dialogo } =
    useDialogosDeMenu<"editar" | "eliminar">()
  const { user: currentUser } = useAuth()

  if (user.id === currentUser?.id) {
    return null
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={boton}
            variant="ghost"
            size="icon"
            aria-label={`Acciones de ${user.email}`}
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
            Editar usuario
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => abrir("eliminar")}
          >
            <Trash2 />
            Eliminar usuario
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditUser key={`editar-${vez}`} user={user} {...dialogo("editar")} />
      <DeleteUser
        key={`eliminar-${vez}`}
        id={user.id}
        {...dialogo("eliminar")}
      />
    </>
  )
}
