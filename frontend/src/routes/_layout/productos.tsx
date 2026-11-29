import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { Suspense } from "react"

import { ProductosService } from "@/client"
import { DataTable } from "@/components/Common/DataTable"
import Categorias from "@/components/Productos/Categorias"
import { columns, type ProductoTableData } from "@/components/Productos/columns"
import ProductoForm, {
  categoriasQueryOptions,
} from "@/components/Productos/ProductoForm"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import useAuth from "@/hooks/useAuth"

// shortcut: carga todo el catálogo en una petición; paginar en el servidor si pasa
// de unos 1000 productos
const LIMIT = 1000

export const Route = createFileRoute("/_layout/productos")({
  component: Productos,
  head: () => ({
    meta: [
      {
        title: "Productos - Tahona Inventario",
      },
    ],
  }),
})

// useSuspenseQuery suspende el componente hasta tener los datos; mientras tanto
// se ve el esqueleto del <Suspense> de Productos
function ProductosTableContent() {
  const { data: productos } = useSuspenseQuery({
    queryKey: ["productos"],
    queryFn: async () =>
      (await ProductosService.readProductos({ query: { limit: LIMIT } })).data,
  })
  const { data: categorias } = useSuspenseQuery(categoriasQueryOptions)

  if (productos.data.length === 0) {
    return (
      <p className="rounded-md border p-8 text-center text-muted-foreground">
        Todavía no hay productos en el catálogo.
      </p>
    )
  }

  // La API devuelve categoria_id; la tabla muestra el nombre de la categoría
  const nombres = new Map(categorias.data.map((c) => [c.id, c.nombre]))
  const tableData: ProductoTableData[] = productos.data.map((p) => ({
    ...p,
    categoria: nombres.get(p.categoria_id) ?? "",
  }))

  return <DataTable columns={columns} data={tableData} />
}

function Productos() {
  const { user } = useAuth()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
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
