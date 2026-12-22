// A periodo is "YYYY-MM-DD" (a day) or "YYYY-MM" (a month), in local time
const pad = (n: number) => String(n).padStart(2, "0")

export const aFecha = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const hoy = () => aFecha(new Date())

export const mesActual = () => hoy().slice(0, 7)

// Local midnights, so a movement at 8 p.m. stays in its own day
export function limites(periodo: string) {
  const [y, m, d] = periodo.split("-").map(Number)
  const desde = d ? new Date(y, m - 1, d) : new Date(y, m - 1, 1)
  const hasta = d ? new Date(y, m - 1, d + 1) : new Date(y, m, 1)
  return { desde: desde.toISOString(), hasta: hasta.toISOString() }
}

export function etiqueta(periodo: string) {
  const [y, m, d] = periodo.split("-").map(Number)
  return d
    ? new Date(y, m - 1, d).toLocaleDateString("es", { dateStyle: "long" })
    : new Date(y, m - 1, 1).toLocaleDateString("es", {
        month: "long",
        year: "numeric",
      })
}

// The app started this month and the server dates every movement, so earlier
// months are always empty
const PRIMER_MES = "2026-11"

// The current month and up to 23 before it, back to PRIMER_MES
export function ultimosMeses() {
  const ahora = new Date()
  return Array.from({ length: 24 }, (_, i) => {
    const d = new Date(ahora.getFullYear(), ahora.getMonth() - i, 1)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
  }).filter((mes) => mes >= PRIMER_MES)
}
