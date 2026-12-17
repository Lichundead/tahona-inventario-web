import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"

import { Footer } from "@/components/Common/Footer"
import AppSidebar from "@/components/Sidebar/AppSidebar"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { isLoggedIn } from "@/hooks/useAuth"

// Marco común de las páginas de routes/_layout/: menú lateral, cabecera y pie.
// Antes de cargar cualquiera de ellas comprueba la sesión y, sin token, lleva al
// login.
export const Route = createFileRoute("/_layout")({
  component: Layout,
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({
        to: "/login",
      })
    }
  },
})

function Layout() {
  return (
    <SidebarProvider>
      {/* Con teclado, salta los enlaces del menú lateral en cada página */}
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow-md"
      >
        Saltar al contenido
      </a>
      <AppSidebar />
      {/* min-w-0: una tabla ancha hace scroll en su caja, no ensancha la página */}
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ml-1 text-muted-foreground" />
        </header>
        {/* En portátiles de 13" (unos 650 px de alto visibles) cada píxel vertical
            cuenta: el margen grande queda para pantallas de 1536 px o más */}
        <main
          id="contenido"
          tabIndex={-1}
          className="flex-1 p-4 outline-none md:p-6 2xl:p-8"
        >
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
        <Footer />
      </SidebarInset>
    </SidebarProvider>
  )
}
