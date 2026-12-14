import { useQuery } from "@tanstack/react-query"
import { Check, Search } from "lucide-react"
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"

import type { ProductoPublic } from "@/client"
import { categoriasQueryOptions } from "@/components/Productos/ProductoForm"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

// Sin tildes ni mayúsculas: "azucar" encuentra "AZÚCAR"
const clave = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

// El nombre con las palabras buscadas resaltadas. clave() conserva la longitud de
// un texto en NFC ("Ñ" → "n"), así que sus posiciones valen para el original
const resaltar = (nombre: string, palabras: string[]): ReactNode => {
  const base = clave(nombre)
  if (!palabras.length || base.length !== nombre.length) return nombre
  const marcado = Array<boolean>(nombre.length).fill(false)
  for (const w of palabras) {
    for (let i = base.indexOf(w); i !== -1; i = base.indexOf(w, i + w.length)) {
      marcado.fill(true, i, i + w.length)
    }
  }
  const partes: ReactNode[] = []
  for (let desde = 0, i = 1; i <= nombre.length; i++) {
    if (i < nombre.length && marcado[i] === marcado[desde]) continue
    const tramo = nombre.slice(desde, i)
    partes.push(
      marcado[desde] ? (
        <mark
          key={desde}
          className="rounded-sm bg-primary/15 font-semibold text-inherit"
        >
          {tramo}
        </mark>
      ) : (
        tramo
      ),
    )
    desde = i
  }
  return partes
}

interface ProductoBuscadorProps
  extends Omit<ComponentProps<"input">, "value" | "onChange"> {
  productos: ProductoPublic[]
  value: string
  onChange: (id: string) => void
}

// Campo para elegir un producto escribiendo: filtra por nombre o por categoría
// (el proveedor). Patrón ARIA de combobox con lista: flechas, Enter y Escape.
// Los demás props (id, aria-describedby… de FormControl) van al input
const ProductoBuscador = ({
  productos,
  value,
  onChange,
  className,
  ...props
}: ProductoBuscadorProps) => {
  const { data: categoriasResponse } = useQuery(categoriasQueryOptions)
  // null: no se está escribiendo, el campo muestra el producto elegido
  const [texto, setTexto] = useState<string | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [activo, setActivo] = useState(0)
  const [anuncio, setAnuncio] = useState("")
  const lista = useRef<HTMLDivElement>(null)
  const listaId = useId()

  const categorias = new Map(
    categoriasResponse?.data.map((c) => [c.id, c.nombre]),
  )
  const elegido = productos.find((p) => p.id === value)
  // Cada palabra escrita tiene que estar en el nombre o en la categoría
  const palabras = clave(texto ?? "")
    .split(/\s+/)
    .filter(Boolean)
  const resultados = productos
    .filter((p) => {
      const donde = clave(`${p.nombre} ${categorias.get(p.categoria_id) ?? ""}`)
      return palabras.every((w) => donde.includes(w))
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))

  // Lectores de pantalla: cuántos resultados hay, cuando se deja de teclear
  const total = abierto ? resultados.length : null
  useEffect(() => {
    if (total === null) return setAnuncio("")
    const t = setTimeout(
      () =>
        setAnuncio(
          total === 0
            ? "Sin resultados"
            : `${total} ${total === 1 ? "producto" : "productos"}`,
        ),
      500,
    )
    return () => clearTimeout(t)
  }, [total])

  useEffect(() => {
    lista.current
      ?.querySelector(`[data-indice="${activo}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [activo])

  const cerrar = () => {
    setAbierto(false)
    setTexto(null)
  }
  const elegir = (p: ProductoPublic) => {
    onChange(p.id)
    cerrar()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      if (!abierto) {
        setAbierto(true)
        setActivo(0)
        return
      }
      const paso = e.key === "ArrowDown" ? 1 : -1
      setActivo((i) => Math.min(Math.max(i + paso, 0), resultados.length - 1))
    } else if (e.key === "Enter" && abierto) {
      // Enter elige el producto; no envía el formulario
      e.preventDefault()
      if (resultados[activo]) elegir(resultados[activo])
    } else if (e.key === "Escape" && abierto) {
      e.preventDefault()
      cerrar()
    }
  }

  return (
    <div className="relative">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        {...props}
        role="combobox"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={abierto}
        aria-controls={listaId}
        aria-activedescendant={
          abierto && resultados[activo] ? `${listaId}-${activo}` : undefined
        }
        className={cn("pl-8", className)}
        value={texto ?? elegido?.nombre ?? ""}
        onChange={(e) => {
          setTexto(e.target.value)
          setAbierto(true)
          setActivo(0)
        }}
        onClick={() => setAbierto(true)}
        onKeyDown={onKeyDown}
        onBlur={cerrar}
      />
      {abierto && (
        <div
          ref={lista}
          id={listaId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          // Que el clic no quite el foco del campo antes de elegir
          onMouseDown={(e) => e.preventDefault()}
        >
          {resultados.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              Ningún producto ni proveedor coincide
            </p>
          )}
          {resultados.map((p, i) => {
            const bajo = (p.stock ?? 0) < (p.stock_minimo ?? 0)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado lo maneja el campo (aria-activedescendant)
              // biome-ignore lint/a11y/useFocusableInteractive: el foco se queda en el campo; la opción activa la marca aria-activedescendant
              <div
                key={p.id}
                id={`${listaId}-${i}`}
                data-indice={i}
                role="option"
                aria-selected={i === activo}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm pointer-coarse:py-3",
                  i === activo && "bg-accent text-accent-foreground",
                )}
                onMouseEnter={() => setActivo(i)}
                onClick={() => elegir(p)}
              >
                <Check
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0",
                    p.id !== value && "invisible",
                  )}
                />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">
                    {resaltar(p.nombre, palabras)}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {categorias.get(p.categoria_id)}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 text-right text-xs tabular-nums",
                    bajo ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {p.stock ?? 0} {p.unidad}
                  {bajo && <span className="block">bajo mínimo</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}
      <span aria-live="polite" className="sr-only">
        {anuncio}
      </span>
    </div>
  )
}

export default ProductoBuscador
