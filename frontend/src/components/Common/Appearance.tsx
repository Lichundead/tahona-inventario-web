import { Monitor, Moon, Sun } from "lucide-react"

import { type Theme, useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type LucideIcon = React.FC<React.SVGProps<SVGSVGElement>>

const ICON_MAP: Record<Theme, LucideIcon> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
}

const OPCIONES: { valor: Theme; nombre: string; muestra: string }[] = [
  { valor: "light", nombre: "Claro", muestra: "bg-[#faf8f4]" },
  { valor: "dark", nombre: "Oscuro", muestra: "bg-[#1b1715]" },
  {
    valor: "system",
    nombre: "Como el sistema",
    muestra: "bg-[linear-gradient(90deg,#faf8f4_50%,#1b1715_50%)]",
  },
]

// Tema elegido con radios, en Mi cuenta. Se guarda en este navegador
export const AparienciaOpciones = () => {
  const { setTheme, theme } = useTheme()

  return (
    <fieldset className="grid gap-3 sm:grid-cols-3 sm:max-w-xl">
      <legend className="sr-only">Tema</legend>
      {OPCIONES.map((o) => {
        const Icon = ICON_MAP[o.valor]
        return (
          <label
            key={o.valor}
            className="flex cursor-pointer flex-col gap-2.5 rounded-lg border p-2.5 has-checked:border-2 has-checked:border-primary has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className={`h-14 rounded-md border ${o.muestra}`}
            />
            <span className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="tema"
                value={o.valor}
                checked={theme === o.valor}
                onChange={() => setTheme(o.valor)}
                className="accent-primary"
              />
              <Icon className="size-4 text-muted-foreground" aria-hidden />
              {o.nombre}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

export const Appearance = () => {
  const { setTheme } = useTheme()

  return (
    <div className="flex items-center justify-center">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button data-testid="theme-button" variant="outline" size="icon">
            <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            <span className="sr-only">Cambiar tema</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            data-testid="light-mode"
            onClick={() => setTheme("light")}
          >
            <Sun className="mr-2 h-4 w-4" />
            Claro
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="dark-mode"
            onClick={() => setTheme("dark")}
          >
            <Moon className="mr-2 h-4 w-4" />
            Oscuro
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTheme("system")}>
            <Monitor className="mr-2 h-4 w-4" />
            Sistema
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
