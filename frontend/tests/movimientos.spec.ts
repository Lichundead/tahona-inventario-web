import { expect, type Page, test } from "@playwright/test"
import {
  createProducto,
  createProductoConCaducidad,
  findRow,
} from "./utils/inventario"
import { createUser } from "./utils/privateApi"
import { randomEmail, randomPassword } from "./utils/random"
import { logInUser } from "./utils/user"

async function elegirProducto(page: Page, nombre: string) {
  await page.getByRole("combobox", { name: "Producto" }).click()
  // Keyboard, not click: in a long Radix list the click sometimes lands mid-scroll and selects nothing
  await page.getByRole("option", { name: nombre }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("combobox", { name: "Producto" })).toContainText(
    nombre,
  )
}

test("Registra una entrada y actualiza el stock", async ({ page, request }) => {
  const { producto } = await createProducto(request, { entrada: 2 })

  await page.goto("/entradas")
  await elegirProducto(page, producto.nombre)
  await expect(page.getByText("Hay 2 unidad")).toBeVisible()
  await expect(page.getByLabel("Fecha de vencimiento")).toHaveCount(0)
  await page.getByLabel("Cantidad").fill("5")
  await page.getByLabel("Observaciones").fill("Proveedor de prueba")
  await page.getByRole("button", { name: "Registrar entrada" }).click()

  await expect(page.getByText("Entrada registrada")).toBeVisible()
  const row = (await findRow(page, producto.nombre)).filter({
    hasText: "Proveedor de prueba",
  })
  await expect(row.getByRole("cell").nth(2)).toHaveText("+5 unidad")

  await page.goto("/productos")
  await expect(await findRow(page, producto.nombre)).toContainText("7 unidad")
})

test("Pide la fecha de vencimiento si el producto la exige", async ({
  page,
  request,
}) => {
  const { producto } = await createProductoConCaducidad(request)

  await page.goto("/entradas")
  await elegirProducto(page, producto.nombre)
  await page.getByLabel("Cantidad").fill("3")
  await page.getByRole("button", { name: "Registrar entrada" }).click()
  await expect(page.getByText("Indica la fecha de vencimiento")).toBeVisible()

  await page.getByLabel("Fecha de vencimiento").fill("2030-01-15")
  await page.getByRole("button", { name: "Registrar entrada" }).click()

  await expect(page.getByText("Entrada registrada")).toBeVisible()
  await expect(await findRow(page, producto.nombre)).toHaveCount(1)
})

test("Registra una salida y descuenta el stock", async ({ page, request }) => {
  const { producto } = await createProducto(request, { entrada: 10 })

  await page.goto("/salidas")
  await elegirProducto(page, producto.nombre)
  await expect(page.getByText("Hay 10 unidad")).toBeVisible()
  await expect(page.getByLabel("Fecha de vencimiento")).toHaveCount(0)
  await page.getByLabel("Cantidad").fill("4")
  await page.getByRole("button", { name: "Registrar salida" }).click()

  await expect(page.getByText("Salida registrada")).toBeVisible()
  const row = await findRow(page, producto.nombre)
  await expect(row.getByRole("cell").nth(2)).toHaveText("−4 unidad")

  await page.goto("/productos")
  await expect(await findRow(page, producto.nombre)).toContainText("6 unidad")
})

test("Rechaza una salida mayor que el stock", async ({ page, request }) => {
  const { producto } = await createProducto(request, { entrada: 3 })

  await page.goto("/salidas")
  await elegirProducto(page, producto.nombre)
  await page.getByLabel("Cantidad").fill("5")
  await page.getByRole("button", { name: "Registrar salida" }).click()

  // The form stops it before calling the API (RN-04)
  await expect(
    page.getByText(
      "No hay stock suficiente para esta salida (quedan 3 unidad).",
    ),
  ).toBeVisible()
  await expect(page.getByText("Salida registrada")).toHaveCount(0)
  await page.goto("/productos")
  await expect(await findRow(page, producto.nombre)).toContainText("3 unidad")
})

test("Registra un ajuste de entrada sin fecha de vencimiento", async ({
  page,
  request,
}) => {
  const { producto } = await createProductoConCaducidad(request)

  await page.goto("/entradas")
  await elegirProducto(page, producto.nombre)
  await expect(page.getByLabel("Fecha de vencimiento")).toBeVisible()
  await page.getByLabel("Es ajuste").check()
  await expect(page.getByLabel("Fecha de vencimiento")).toHaveCount(0)
  await page.getByLabel("Cantidad").fill("2")
  await page.getByRole("button", { name: "Registrar entrada" }).click()

  await expect(page.getByText("Entrada registrada")).toBeVisible()
  await expect(await findRow(page, producto.nombre)).toContainText("Ajuste")
})

test.describe("Usuario normal", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("No ve la casilla de ajuste", async ({ page }) => {
    const email = randomEmail()
    const password = randomPassword()
    await createUser({ email, password })
    await logInUser(page, email, password)

    for (const ruta of ["/entradas", "/salidas"]) {
      await page.goto(ruta)
      await expect(page.getByLabel("Cantidad")).toBeVisible()
      await expect(page.getByLabel("Es ajuste")).toHaveCount(0)
    }
  })
})
