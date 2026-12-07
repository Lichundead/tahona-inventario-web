import { Link as RouterLink, useRouterState } from "@tanstack/react-router"
import { CircleUser, LogOut } from "lucide-react"

import type { UserPublic } from "@/client"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import useAuth from "@/hooks/useAuth"
import { getInitials } from "@/utils"
import { activoClassName } from "./Main"

// Pie del menú: quién inició sesión y, a la vista, Mi cuenta y Cerrar sesión
export function User({ user }: { user?: UserPublic | null }) {
  const { logout } = useAuth()
  const { isMobile, setOpenMobile } = useSidebar()
  const currentPath = useRouterState().location.pathname

  if (!user) return null

  const nombre = user.full_name || user.email

  return (
    <SidebarMenu className="border-t pt-2">
      <SidebarMenuItem className="flex items-center gap-2.5 px-2 py-1.5 group-data-[collapsible=icon]:hidden">
        <Avatar className="size-8">
          <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
            {getInitials(nombre)}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-sm font-medium">{nombre}</p>
          <p className="text-xs text-muted-foreground">
            {user.is_superuser ? "Administrador" : "Usuario"}
          </p>
        </div>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip="Mi cuenta"
          isActive={currentPath === "/settings"}
          className={activoClassName}
          asChild
        >
          <RouterLink
            to="/settings"
            onClick={() => isMobile && setOpenMobile(false)}
          >
            <CircleUser />
            <span>Mi cuenta</span>
          </RouterLink>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Cerrar sesión" onClick={() => logout()}>
          <LogOut />
          <span>Cerrar sesión</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
