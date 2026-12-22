import { useQuery } from "@tanstack/react-query"
import { ArrowDown, ArrowUp, CalendarDays } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

import { InformesService } from "@/client"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { aFecha, etiqueta, hoy, mesActual, ultimosMeses } from "./periodo"

const PANEL = "informe-dia-panel"

// De menos a más movimientos. El texto encima pasa de 4.5:1 en los dos temas
const TONOS = [
  "bg-chart-5/20",
  "bg-chart-5/45 dark:bg-chart-5/35",
  "bg-chart-5/80 dark:bg-chart-5/50",
]

const PASOS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
}

const FOCO =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
const BOTON_MES = `flex size-7 items-center justify-center rounded-sm enabled:hover:bg-accent pointer-coarse:size-10 ${FOCO}`
const ENLACE = `rounded-sm px-1 py-0.5 font-medium hover:underline pointer-coarse:py-2 ${FOCO}`

const enPalabras = (n: number) =>
  `${n || "sin"} ${n === 1 ? "movimiento" : "movimientos"}`

interface Props {
  dia: string
  onChange: (dia: string) => void
}

function Calendario({ dia, onChange }: Props) {
  // Del más reciente al más antiguo
  const meses = ultimosMeses()
  const minimo = `${meses[meses.length - 1] ?? mesActual()}-01`
  const maximo = hoy()
  const acotar = (f: string) => (f < minimo ? minimo : f > maximo ? maximo : f)

  // El día donde está el teclado; el mes a la vista es el suyo
  const [foco, setFoco] = useState(() => acotar(dia || maximo))
  const [sobre, setSobre] = useState<string>()
  const mes = foco.slice(0, 7)
  const i = meses.indexOf(mes)
  const [y, m, d] = foco.split("-").map(Number)

  // Seis semanas desde el lunes de la primera, con los días de los meses vecinos
  const lunes = 1 - ((new Date(y, m - 1, 1).getDay() + 6) % 7)
  const dias = Array.from({ length: 42 }, (_, n) =>
    aFecha(new Date(y, m - 1, lunes + n)),
  )
  const desde = new Date(y, m - 1, lunes).toISOString()
  const hasta = new Date(y, m - 1, lunes + 42).toISOString()
  const { data: conteos, isError } = useQuery({
    queryKey: ["informes", "dias", desde, hasta],
    queryFn: async () =>
      (await InformesService.readDias({ query: { desde, hasta } })).data,
  })
  const tope = Math.max(...Object.values(conteos ?? {}))

  // El mismo día en otro mes, o el último si ese mes es más corto
  const enMes = (otro: string) => {
    const [oy, om] = otro.split("-").map(Number)
    const ultimo = new Date(oy, om, 0).getDate()
    return acotar(aFecha(new Date(oy, om - 1, Math.min(d, ultimo))))
  }

  const tabla = useRef<HTMLTableElement>(null)
  const enfocar = () =>
    tabla.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus()
  // Al abrir, el foco va al día elegido
  useEffect(enfocar, [])

  function moverFoco(e: KeyboardEvent) {
    const otroMes = { PageUp: meses[i + 1], PageDown: meses[i - 1] }[e.key]
    const nuevo = otroMes
      ? enMes(otroMes)
      : acotar(aFecha(new Date(y, m - 1, d + (PASOS[e.key] ?? 0))))
    if (nuevo === foco) return
    e.preventDefault()
    // El día nuevo puede estar en un mes sin pintar todavía
    flushSync(() => setFoco(nuevo))
    enfocar()
  }

  return (
    <>
      <div className="flex items-center pl-1">
        <select
          aria-label="Ir al mes"
          value={mes}
          onChange={(e) => setFoco(enMes(e.target.value))}
          className={cn("mr-auto cursor-pointer py-1 font-bold", FOCO)}
        >
          {meses.map((otro) => (
            <option key={otro} value={otro}>
              {etiqueta(otro)}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Mes anterior"
          disabled={!meses[i + 1]}
          onClick={() => setFoco(enMes(meses[i + 1]))}
          className={BOTON_MES}
        >
          <ArrowUp className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Mes siguiente"
          disabled={!meses[i - 1]}
          onClick={() => setFoco(enMes(meses[i - 1]))}
          className={BOTON_MES}
        >
          <ArrowDown className="size-4" />
        </button>
      </div>
      <table
        ref={tabla}
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA permite grid en una tabla y así se recorre con flechas
        role="grid"
        onKeyDown={moverFoco}
        onPointerLeave={() => setSobre(undefined)}
        className="w-full border-separate border-spacing-0.5 text-center tabular-nums"
      >
        <caption className="sr-only" aria-live="polite">
          {etiqueta(mes)}
        </caption>
        <thead>
          <tr>
            {["lunes", "martes", "miércoles", "jueves", "viernes"]
              .concat("sábado", "domingo")
              .map((nombre) => (
                <th key={nombre} abbr={nombre} className="h-6 font-normal">
                  {nombre[0].toUpperCase()}
                </th>
              ))}
          </tr>
        </thead>
        <tbody>
          {[0, 7, 14, 21, 28, 35].map((inicio) => (
            <tr key={inicio}>
              {dias.slice(inicio, inicio + 7).map((fecha, n) => {
                const movimientos = conteos?.[inicio + n] ?? 0
                const elegido = fecha === dia
                return (
                  <td key={n} className="p-0">
                    <button
                      type="button"
                      tabIndex={fecha === foco ? 0 : -1}
                      popoverTarget={PANEL}
                      popoverTargetAction="hide"
                      aria-pressed={elegido}
                      aria-current={fecha === maximo ? "date" : undefined}
                      aria-label={`${etiqueta(fecha)}${conteos ? `, ${enPalabras(movimientos)}` : ""}`}
                      disabled={fecha < minimo || fecha > maximo}
                      onClick={() => onChange(fecha)}
                      onPointerEnter={() => setSobre(fecha)}
                      className={cn(
                        "mx-auto block size-6.5 rounded-sm ring-inset ring-input enabled:hover:ring-1 aria-[current=date]:ring-1 pointer-coarse:size-10",
                        FOCO,
                        fecha.slice(0, 7) !== mes && "text-muted-foreground",
                        movimientos > 0 && [
                          "text-foreground",
                          TONOS[
                            Math.ceil((movimientos / tope) * TONOS.length) - 1
                          ],
                        ],
                        elegido &&
                          "bg-primary font-bold text-primary-foreground dark:bg-primary",
                      )}
                    >
                      {Number(fecha.slice(8))}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          popoverTarget={PANEL}
          popoverTargetAction="hide"
          onClick={() => onChange("")}
          className={ENLACE}
        >
          Borrar
        </button>
        {/* El color no es la única señal: aquí sale el número del día */}
        <span className="text-muted-foreground first-letter:uppercase">
          {isError
            ? "No se pudo cargar"
            : conteos && enPalabras(conteos[dias.indexOf(sobre ?? foco)] ?? 0)}
        </span>
        <button
          type="button"
          popoverTarget={PANEL}
          popoverTargetAction="hide"
          onClick={() => onChange(maximo)}
          className={ENLACE}
        >
          Hoy
        </button>
      </div>
    </>
  )
}

// El campo es el nativo, para poder escribir la fecha. El calendario es propio
// porque el del navegador no deja marcar días
export function SelectorDia({ dia, onChange }: Props) {
  const [abierto, setAbierto] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  return (
    <>
      <Label htmlFor="informe-dia">Fecha</Label>
      <div className="relative w-fit [anchor-name:--informe-dia]">
        <Input
          id="informe-dia"
          type="date"
          className="w-fit pr-10 supports-[-moz-appearance:none]:pr-3 [&::-webkit-calendar-picker-indicator]:hidden"
          max={hoy()}
          value={dia}
          onChange={(e) => onChange(e.target.value)}
          // Firefox abre su calendario al pulsar el campo
          onClick={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            // Las teclas con que el navegador abriría el suyo
            if (
              e.key === " " ||
              e.key === "F4" ||
              (e.altKey && e.key === "ArrowDown")
            ) {
              e.preventDefault()
              panel.current?.showPopover()
            }
          }}
        />
        {/* Con el mismo fondo que el campo: tapa el icono de Firefox, que no se
            puede ocultar */}
        <button
          type="button"
          aria-label="Abrir calendario"
          popoverTarget={PANEL}
          className={cn(
            "absolute inset-y-px right-px flex w-9 items-center justify-center rounded-md bg-card dark:bg-linear-to-r dark:from-input/30 dark:to-input/30",
            FOCO,
          )}
        >
          <CalendarDays className="size-4" />
        </button>
      </div>
      {/* Sin anchor positioning queda centrado en la pantalla */}
      <div
        ref={panel}
        id={PANEL}
        popover="auto"
        role="dialog"
        aria-label="Calendario"
        onToggle={(e) => setAbierto(e.newState === "open")}
        className="m-auto rounded-md border bg-popover p-2 text-xs text-popover-foreground shadow-md [position-anchor:--informe-dia] supports-[position-area:block-end]:inset-auto supports-[position-area:block-end]:m-0 supports-[position-area:block-end]:[position-area:block-end_span-inline-end] supports-[position-area:block-end]:[position-try-fallbacks:flip-block,flip-inline]"
      >
        {abierto && <Calendario dia={dia} onChange={onChange} />}
      </div>
    </>
  )
}
