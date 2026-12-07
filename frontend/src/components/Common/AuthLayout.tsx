import { Appearance } from "@/components/Common/Appearance"
import { Logo } from "@/components/Common/Logo"

interface AuthLayoutProps {
  children: React.ReactNode
}

// Login, recuperar y restablecer contraseña: a la izquierda la portada de la
// marca (el README del sistema reserva el rojo para ella), a la derecha el
// formulario. La portada siempre va en chocolate, también en tema oscuro
export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between gap-12 bg-[#491a15] px-16 py-14 text-[#faf8f4] lg:flex">
        <Logo variant="full" className="h-24 self-start" asLink={false} />
        <div className="flex max-w-md flex-col gap-5">
          <span aria-hidden className="h-1 w-14 rounded-full bg-brand" />
          <p className="text-5xl leading-tight font-semibold tracking-tight">
            Inventario de bodega
          </p>
          <p className="text-lg leading-relaxed text-[#e8d9cc]">
            Lo que entra y sale de la bodega, al día y en un solo lugar:
            harinas, lácteos, chocolates y envases.
          </p>
        </div>
        <p className="text-sm text-[#d4bfb2]">
          Tahona Pastelería · Uso interno del equipo
        </p>
      </aside>
      <main className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex items-center justify-between lg:justify-end">
          <Logo variant="full" className="h-10 lg:hidden" asLink={false} />
          <Appearance />
        </div>
        <div className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-sm">{children}</div>
        </div>
        <p className="text-xs text-muted-foreground">
          Tahona Pastelería · Inventario de bodega
        </p>
      </main>
    </div>
  )
}
