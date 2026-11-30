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
      const fila = [producto.nombre, "unidad", "0", "4", "0", "4"]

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
