import type { ProductoPublic } from "@/client"

// Aparte de columns.tsx, que arrastra el menú de acciones y sus formularios: el
// dashboard y los informes solo necesitan esto

// RN-10: la misma regla con que el backend abre la alerta de stock mínimo
export const stockBajo = (p: ProductoPublic) =>
  (p.stock ?? 0) < (p.stock_minimo ?? 0)

// Costo en pesos colombianos, sin centavos
export const pesos = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
})

// Lo que vale lo que hay en bodega, al último precio. Es el que se suma en los
// totales del inventario
export const valor = (p: ProductoPublic) =>
  (p.precio_unitario ?? 0) * (p.stock ?? 0)

// Precio promedio del producto si entra esa cantidad a ese costo. Solo para la
// vista previa: el que se guarda lo calcula crud.registrar_transaccion, con la
// misma fórmula
export function promedioCon(
  p: ProductoPublic,
  cantidad: number,
  costo: number,
) {
  const stock = p.stock ?? 0
  return p.precio_promedio
    ? Math.round(
        (stock * p.precio_promedio + cantidad * costo) / (stock + cantidad),
      )
    : costo
}

// Pesos sin centavos escritos con o sin puntos de miles, o undefined si no lo
// son. Va con InputPesos
const PESOS = /^(0|[1-9]\d*|[1-9]\d{0,2}(\.\d{3})+)$/
export const leerPesos = (texto = "") =>
  PESOS.test(texto.trim()) ? Number(texto.replace(/\./g, "")) : undefined
