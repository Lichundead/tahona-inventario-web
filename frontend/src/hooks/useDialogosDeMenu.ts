import { useRef, useState } from "react"

// Lo que recibe un diálogo que se abre desde un menú, sin DialogTrigger propio
export type DialogoControlado = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus: (e: Event) => void
}

// Diálogos que se abren desde un menú desplegable. Van al lado del menú, no
// dentro: si viven dentro, al cerrarse los dos a la vez Radix devuelve el foco
// al botón del menú mientras el diálogo aún oculta la página con aria-hidden, y
// Chrome lo bloquea con un aviso.
export function useDialogosDeMenu<T extends string>() {
  const [abierto, setAbierto] = useState<T | null>(null)
  // Cada apertura monta el diálogo de nuevo, con los datos de ese momento: si
  // no, tras guardar el formulario mostraría los valores de antes
  const [vez, setVez] = useState(0)
  const boton = useRef<HTMLButtonElement>(null)
  const abriendo = useRef(false)

  return {
    boton,
    vez,
    abrir: (dialogo: T) => {
      abriendo.current = true
      setVez((v) => v + 1)
      setAbierto(dialogo)
    },
    // Si se cierra para abrir un diálogo, el foco ya está en él: no se devuelve
    // al botón, que el diálogo acaba de ocultar
    onMenuCloseAutoFocus: (e: Event) => {
      if (abriendo.current) e.preventDefault()
      abriendo.current = false
    },
    dialogo: (dialogo: T): DialogoControlado => ({
      open: abierto === dialogo,
      onOpenChange: (open) => setAbierto(open ? dialogo : null),
      // Sin DialogTrigger, Radix no sabe adónde devolver el foco al cerrar
      onCloseAutoFocus: (e) => {
        e.preventDefault()
        boton.current?.focus()
      },
    }),
  }
}
