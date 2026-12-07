import { createFileRoute } from "@tanstack/react-router"

import { AparienciaOpciones } from "@/components/Common/Appearance"
import CargaInicial from "@/components/UserSettings/CargaInicial"
import ChangePassword from "@/components/UserSettings/ChangePassword"
import UserInformation from "@/components/UserSettings/UserInformation"
import useAuth from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout/settings")({
  component: UserSettings,
  head: () => ({
    meta: [
      {
        title: "Mi cuenta - Tahona Inventario",
      },
    ],
  }),
})

// Perfil, contraseña y apariencia a la vista, sin pestañas
function UserSettings() {
  const { user: currentUser } = useAuth()

  if (!currentUser) {
    return null
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Mi cuenta</h1>
        <p className="text-muted-foreground">
          Tus datos, tu contraseña y cómo se ve la app
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <UserInformation />
        <ChangePassword />
      </div>

      <section
        aria-labelledby="titulo-apariencia"
        className="flex flex-col gap-4 rounded-xl border bg-card p-6"
      >
        <div className="grid gap-0.5">
          <h2 id="titulo-apariencia" className="text-base font-semibold">
            Apariencia
          </h2>
          <p className="text-sm text-muted-foreground">
            Se guarda en este navegador.
          </p>
        </div>
        <AparienciaOpciones />
      </section>

      {currentUser.is_superuser && <CargaInicial />}
    </div>
  )
}
