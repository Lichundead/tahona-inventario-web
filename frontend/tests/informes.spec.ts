import { expect, test } from "@playwright/test"
import { createProducto, findRow } from "./utils/inventario"

// At any moment one of these is on a different date than UTC, so a page that
// took the day's bounds in UTC instead of local time fails in one of them
for (const timezoneId of ["Pacific/Pago_Pago", "Pacific/Kiritimati"]) {
  test.describe(`Resumen en ${timezoneId}`, () => {
    test.use({ timezoneId })

    test("El resumen del día y del mes incluye una entrada de hoy", async ({
      page,
      request,
    }) => {
      const { producto } = await createProducto(request, { entrada: 4 })
      const fila = [
        `${producto.nombre}unidad`,
        "0",
        "4",
        "0",
        "0",
        "0",
        "4",
        "Sin precio",
        "—",
      ]

      await page.goto("/informes")
      const row = await findRow(page, producto.nombre)
      await expect(row.getByRole("cell")).toHaveText(fila)

      // El calendario marca hoy con sus movimientos
      await page.getByRole("button", { name: "Abrir calendario" }).click()
      await expect(page.locator("[aria-current=date]")).toHaveAccessibleName(
        /, [1-9]\d* movimientos?$/,
      )
      await page.keyboard.press("Escape")

      await page.getByRole("tab", { name: "Mes" }).click()
      await expect(
        (await findRow(page, producto.nombre)).getByRole("cell"),
      ).toHaveText(fila)
    })
  })
}

test("El selector de mes empieza en el primer mes de la app", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2027, 1, 15))
  await page.goto("/informes")
  await page.getByRole("tab", { name: "Mes" }).click()
  await page.getByRole("combobox", { name: "Mes" }).click()
  await expect(page.getByRole("option")).toHaveText([
    "febrero de 2027",
    "enero de 2027",
    "diciembre de 2026",
    "noviembre de 2026",
  ])
})

test("Muestra el valor final y el valor al cierre", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, {
    precio_unitario: 2500,
    entrada: 4,
  })

  await page.goto("/informes")
  const row = await findRow(page, producto.nombre)
  const celdas = row.getByRole("cell")
  await expect(celdas.nth(-2)).toHaveText("$ 2.500Prom. $ 2.500")
  await expect(celdas.last()).toHaveText("$ 10.000Prom. $ 10.000")
  await expect(page.getByText("Valor al cierre")).toBeVisible()
})

test.describe("Exportar el resumen", () => {
  test("Descarga el resumen de un día en Excel", async ({ page, request }) => {
    await createProducto(request, { entrada: 4 })
    await page.goto("/informes")
    await page.getByLabel("Fecha").fill("2026-11-18")

    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Excel" }).click()
    expect((await download).suggestedFilename()).toBe(
      "informe-diario-2026-11-18.xlsx",
    )
  })

  test("Descarga el resumen del mes en Excel", async ({ page, request }) => {
    await createProducto(request, { entrada: 4 })
    await page.goto("/informes")
    await page.getByRole("tab", { name: "Mes" }).click()

    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Excel" }).click()
    expect((await download).suggestedFilename()).toMatch(
      /^informe-mensual-\d{4}-\d{2}\.xlsx$/,
    )
  })
})

test("Descarga el resumen de un día en PDF", async ({ page, request }) => {
  await createProducto(request, { entrada: 4 })
  await page.goto("/informes")
  await page.getByLabel("Fecha").fill("2026-11-18")

  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "PDF" }).click()
  expect((await download).suggestedFilename()).toBe(
    "informe-diario-2026-11-18.pdf",
  )
})

test("El calendario de Informes se usa como el nativo", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 2, 12))
  await page.goto("/informes")
  const fecha = page.getByLabel("Fecha")
  const abrir = page.getByRole("button", { name: "Abrir calendario" })
  const calendario = page.getByRole("dialog", { name: "Calendario" })
  const dia = (nombre: string) =>
    calendario.getByRole("button", { name: new RegExp(`^${nombre}`) })

  // El foco empieza en el día elegido, las flechas pasan de mes y Enter elige
  await abrir.click()
  await expect(dia("2 de diciembre de 2026")).toBeFocused()
  await expect(dia("3 de diciembre de 2026")).toBeDisabled()
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowLeft")
  await expect(dia("30 de noviembre de 2026")).toBeFocused()
  await expect(calendario.getByRole("combobox")).toHaveValue("2026-11")
  await page.keyboard.press("Enter")
  await expect(calendario).toBeHidden()
  await expect(abrir).toBeFocused()
  await expect(fecha).toHaveValue("2026-11-30")

  // También se abre con el teclado desde el campo, y Escape vuelve a él
  await fecha.press("Alt+ArrowDown")
  await expect(dia("30 de noviembre de 2026")).toBeFocused()
  await page.keyboard.press("PageDown")
  await expect(dia("2 de diciembre de 2026")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(calendario).toBeHidden()
  await expect(fecha).toBeFocused()
  await expect(fecha).toHaveValue("2026-11-30")

  await abrir.click()
  await calendario.getByRole("button", { name: "Borrar" }).click()
  await expect(fecha).toHaveValue("")
  await expect(page.getByText("Elige una fecha.")).toBeVisible()
  await abrir.click()
  await calendario.getByRole("button", { name: "Hoy" }).click()
  await expect(fecha).toHaveValue("2026-12-02")
})

test("Informes no pide /transacciones al cargar y la navegación reutiliza el usuario", async ({
  page,
}) => {
  const conteo = { me: 0, transaccionesEnInformes: 0 }
  let enInformes = false

  page.on("request", (req) => {
    const url = new URL(req.url())
    if (url.pathname === "/api/v1/users/me") conteo.me++
    if (enInformes && url.pathname === "/api/v1/transacciones/") {
      conteo.transaccionesEnInformes++
    }
  })

  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()

  await page.getByRole("link", { name: "Productos", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Productos" })).toBeVisible()

  enInformes = true
  await page.getByRole("link", { name: "Informes", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Informes" })).toBeVisible()

  expect(conteo.transaccionesEnInformes).toBe(0)
  expect(conteo.me).toBe(1)
})
