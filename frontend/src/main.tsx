import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query"
import { createRouter, RouterProvider } from "@tanstack/react-router"
import { AxiosError } from "axios"
import { StrictMode } from "react"
import ReactDOM from "react-dom/client"
import { z } from "zod"
import { client } from "./client/client.gen"
import { ThemeProvider } from "./components/theme-provider"
import { Toaster } from "./components/ui/sonner"
import "./index.css"
import { routeTree } from "./routeTree.gen"

// El cliente de src/client lo genera scripts/generate-client.sh a partir del
// OpenAPI del backend. Aquí se le dice a qué URL llamar y que envíe en cada
// petición el token guardado al iniciar sesión.
client.setConfig({
  baseURL: import.meta.env.VITE_API_URL ?? "",
  auth: () => localStorage.getItem("access_token") || "",
})

// Zod no prueba new Function: la CSP lo bloquea y el navegador lo registra
// como error en cada carga, aunque Zod lo capture. Valida igual sin eso
z.config({ jitless: true })

// Si la API rechaza el token con 401 (caducó, no es válido, o el usuario se borró
// o desactivó), se borra y se vuelve al login. Un 403 es falta de permisos: la
// sesión sigue y el error se muestra en un toast.
const handleApiError = (error: Error) => {
  if (error instanceof AxiosError && error.response?.status === 401) {
    localStorage.removeItem("access_token")
    window.location.href = "/login"
  }
}
// TanStack Query guarda en caché las respuestas de la API bajo una clave, como
// ["productos"] o ["alertas"], y las vuelve a pedir cuando un cambio las invalida
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: handleApiError,
  }),
  mutationCache: new MutationCache({
    onError: handleApiError,
  }),
})

const router = createRouter({ routeTree })
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster richColors closeButton />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
