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

// Lo que vale lo que hay en bodega, al precio de hoy
export const valor = (p: ProductoPublic) =>
  (p.precio_unitario ?? 0) * (p.stock ?? 0)
