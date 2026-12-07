import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileText,
  House,
  Package,
  Users,
} from "lucide-react"

import { Logo } from "@/components/Common/Logo"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import useAuth from "@/hooks/useAuth"
import { type Item, Main } from "./Main"
import { User } from "./User"

// Iconos del README del sistema de diseño Tahona Pastelería
const items: Item[] = [
  { icon: House, title: "Dashboard", path: "/" },
  { icon: Package, title: "Productos", path: "/productos" },
  { icon: ArrowDownToLine, title: "Entradas", path: "/entradas" },
  { icon: ArrowUpFromLine, title: "Salidas", path: "/salidas" },
  { icon: FileText, title: "Informes", path: "/informes" },
]

const admin: Item[] = [{ icon: Users, title: "Usuarios", path: "/admin" }]

export function AppSidebar() {
  const { user: currentUser } = useAuth()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-6 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:items-center">
        <Logo variant="responsive" />
      </SidebarHeader>
      <SidebarContent>
        <Main items={items} />
        {/* El superusuario ve además la gestión de usuarios */}
        {currentUser?.is_superuser && (
          <Main label="Administración" items={admin} />
        )}
      </SidebarContent>
      <SidebarFooter>
        <User user={currentUser} />
      </SidebarFooter>
    </Sidebar>
  )
}

export default AppSidebar
