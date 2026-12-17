import { useSuspenseQueries } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Plus, Search } from "lucide-react"
import { Suspense, useState } from "react"
import { z } from "zod"

import { DataTable } from "@/components/Common/DataTable"
import Categorias from "@/components/Productos/Categorias"
import {
  columns,
  type ProductoTableData,
  pesos,
  stockBajo,
  valor,
} from "@/components/Productos/columns"
import ProductoForm, {
  categoriasQueryOptions,
} from "@/components/Productos/ProductoForm"
import { productosQueryOptions } from "@/components/Transacciones/TransaccionForm"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import useAuth from "@/hooks/useAuth"
import { cn } from "@/lib/utils"

// ?estado=bajo abre la lista filtrada, p. ej. desde el dashboard
const busqueda = z.object({
  estado: z.enum(["bajo"]).optional().catch(undefined),
})

export const Route = createFileRoute("/_layout/productos")({
  component: Productos,
  validateSearch: busqueda,
  head: () => ({
    meta: [
      {
        title: "Productos - Tahona Inventario",
      },
    ],
  }),
})

const TODAS = "todas"

type Vista = "todos" | "bajo" | "eliminados"

// useSuspenseQueries suspende el componente hasta tener los datos; mientras
// tanto se ve el esqueleto del <Suspense> de Productos. Las dos peticiones salen
// a la vez, no una tras otra
function ProductosTableContent() {
  // shortcut: productosQueryOptions carga todo el catálogo en una petición;
  // paginar en el servidor si pasa de unos 1000 productos
  const [{ data: productos }, { data: categorias }] = useSuspenseQueries({
    queries: [productosQueryOptions, categoriasQueryOptions],
  })
  const { estado } = Route.useSearch()
  const [texto, setTexto] = useState("")
  const [categoria, setCategoria] = useState(TODAS)
  const [eleccion, setVista] = useState<Vista>(
    estado === "bajo" ? "bajo" : "todos",
  )
  const { user } = useAuth()

  if (productos.data.length === 0) {
    return (
      <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
        Todavía no hay productos en el catálogo.
      </p>
    )
  }

  // La API devuelve categoria_id; la tabla muestra el nombre de la categoría
  const nombres = new Map(categorias.data.map((c) => [c.id, c.nombre]))
  const conCategoria: ProductoTableData[] = productos.data.map((p) => ({
    ...p,
    categoria: nombres.get(p.categoria_id) ?? "",
  }))
  // La API devuelve también los eliminados; el catálogo son los activos
  const todos = conCategoria.filter((p) => !p.eliminado_en)
  const eliminados = conCategoria.filter((p) => p.eliminado_en)
  // Al restaurar el último eliminado su filtro desaparece: vuelve a Todos
  const vista =
    eleccion === "eliminados" && eliminados.length === 0 ? "todos" : eleccion
  const bajos = todos.filter(stockBajo).length
  const buscado = texto.trim().toLocaleLowerCase("es")
  const filas = (vista === "eliminados" ? eliminados : todos).filter(
    (p) =>
      (vista !== "bajo" || stockBajo(p)) &&
      (categoria === TODAS || p.categoria_id === categoria) &&
      p.nombre.toLocaleLowerCase("es").includes(buscado),
  )
  // Suma todas las filas filtradas, no solo la página que se ve
  const total = filas.reduce((suma, p) => suma + valor(p), 0)
  const sinPrecio = filas.filter((p) => !p.precio_unitario).length

  const filtros: { valor: Vista; etiqueta: string }[] = [
    { valor: "todos", etiqueta: "Todos" },
    { valor: "bajo", etiqueta: `Stock bajo (${bajos})` },
    // Solo la administración puede restaurarlos, y solo si hay alguno
    ...(user?.is_superuser && eliminados.length > 0
      ? [
          {
            valor: "eliminados" as const,
            etiqueta: `Eliminados (${eliminados.length})`,
          },
        ]
      : []),
  ]

  return (
    <section
      aria-label="Catálogo"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Buscar producto"
            placeholder="Buscar producto"
            className="pl-9"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger aria-label="Categoría" className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas las categorías</SelectItem>
            {categorias.data.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nombre}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <fieldset className="flex gap-0.5 rounded-lg bg-secondary p-0.5">
          <legend className="sr-only">Filtrar por estado</legend>
          {filtros.map((f) => (
            <button
              key={f.valor}
              type="button"
              aria-pressed={vista === f.valor}
              onClick={() => setVista(f.valor)}
              className={cn(
                "h-8 rounded-md px-3 text-sm transition-colors",
                vista === f.valor
                  ? "bg-card font-medium shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f.etiqueta}
            </button>
          ))}
        </fieldset>
        <span role="status" className="ml-auto text-sm text-muted-foreground">
          {filas.length} de {todos.length} productos
        </span>
      </div>
      <DataTable columns={columns} data={filas} />
      <div
        role="status"
        className="flex flex-wrap items-baseline justify-end gap-x-3 border-t px-5 py-3 text-sm"
      >
        {sinPrecio > 0 && (
          <span className="text-muted-foreground">
            {sinPrecio === 1
              ? "1 producto sin precio"
              : `${sinPrecio} productos sin precio`}
          </span>
        )}
        <span>
          Valor en bodega:{" "}
          <span className="font-semibold tabular-nums">
            {pesos.format(total)}
          </span>
        </span>
      </div>
    </section>
  )
}

function Productos() {
  const { user } = useAuth()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Productos</h1>
          <p className="text-muted-foreground">
            Catálogo con el stock actual de cada producto
          </p>
        </div>
        {/* Solo se ocultan los botones: la API responde 403 a un usuario normal */}
        {user?.is_superuser && (
          <div className="flex gap-2">
            <Categorias />
            <ProductoForm
              trigger={
                <Button>
                  <Plus className="mr-2" />
                  Añadir producto
                </Button>
              }
            />
          </div>
        )}
      </div>
      <Suspense
        fallback={
          <div className="flex flex-col gap-3" aria-busy="true">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        }
      >
        <ProductosTableContent />
      </Suspense>
    </div>
  )
}
