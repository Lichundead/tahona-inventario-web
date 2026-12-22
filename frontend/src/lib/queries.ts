import { CategoriasService, ProductosService } from "@/client"

// La comparte el diálogo de categorías: una categoría nueva aparece enseguida en
// los selectores (Categorias y CargaInicial invalidan la clave). Sin staleTime:
// se revalida junto a los productos, así uno con una categoría creada en otro
// equipo no sale sin nombre.
export const categoriasQueryOptions = {
  queryKey: ["categorias"],
  queryFn: async () =>
    (await CategoriasService.readCategorias({ query: { limit: 1000 } })).data,
}

// Misma clave que la página de productos y el dashboard, así comparten la caché.
// Vive fuera de los formularios para no arrastrar react-hook-form ni Radix al
// bundle inicial.
export const productosQueryOptions = {
  queryKey: ["productos"],
  queryFn: async () =>
    (await ProductosService.readProductos({ query: { limit: 1000 } })).data,
}

// ?producto=<id> en /entradas y /salidas elige el producto al llegar. Validar
// sin Zod en la definición de ruta evita cargar Zod en el chunk raíz.
export const busquedaMovimiento = (
  search: Record<string, unknown>,
): { producto?: string } => ({
  producto: typeof search.producto === "string" ? search.producto : undefined,
})

// ?estado=bajo abre la lista filtrada en /productos, p. ej. desde el dashboard
export const busquedaProductos = (
  search: Record<string, unknown>,
): { estado?: "bajo" } => ({
  estado: search.estado === "bajo" ? "bajo" : undefined,
})
