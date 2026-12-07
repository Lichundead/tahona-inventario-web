import type { TransaccionPublic } from "@/client"

const hora = new Intl.DateTimeFormat("es", { timeStyle: "short" })
const diaMes = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" })

export const horaCorta = (iso: string) => hora.format(new Date(iso))

// "Hoy 10:42", "Ayer 16:20" o "4 dic 15:10", en hora local
export function fechaMovimiento(iso: string, ahora = new Date()) {
  const d = new Date(iso)
  const dias = Math.round(
    (new Date(ahora).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) /
      86_400_000,
  )
  const dia = dias === 0 ? "Hoy" : dias === 1 ? "Ayer" : diaMes.format(d)
  return `${dia} ${hora.format(d)}`
}

// "+25 kg" o "−3 kg": la cantidad siempre es positiva y el tipo dice el signo
export const cantidadConSigno = (t: TransaccionPublic, unidad = "") =>
  `${t.tipo === "entrada" ? "+" : "−"}${t.cantidad} ${unidad}`.trim()

// "15 ene 2030" a partir de "2030-01-15", sin pasar por UTC (cambiaría el día)
export function fechaCorta(fecha: string) {
  const [y, m, d] = fecha.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("es", { dateStyle: "medium" })
}
