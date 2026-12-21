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
        producto.nombre,
        "unidad",
        "0",
        "4",
        "0",
        "0",
        "0",
        "4",
        "Sin precio",
      ]

      await page.goto("/informes")
      const row = await findRow(page, producto.nombre)
      await expect(row.getByRole("cell")).toHaveText(fila)

      await page.getByRole("tab", { name: "Mes" }).click()
      await expect(
        (await findRow(page, producto.nombre)).getByRole("cell"),
      ).toHaveText(fila)
    })
  })
}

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
  await expect(row.getByRole("cell").last()).toHaveText("$ 10.000")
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

test("Informes no pide /transacciones al cargar y la navegación reutiliza usuario y categorías", async ({
  page,
}) => {
  const conteo = { me: 0, categorias: 0, transaccionesEnInformes: 0 }
  let enInformes = false

  page.on("request", (req) => {
    const url = new URL(req.url())
    if (url.pathname === "/api/v1/users/me") conteo.me++
    if (url.pathname === "/api/v1/categorias/") conteo.categorias++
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
  expect(conteo.categorias).toBe(1)
})
