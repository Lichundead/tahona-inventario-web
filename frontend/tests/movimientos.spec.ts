import { expect, type Page, test } from "@playwright/test"
import {
  createProducto,
  createProductoConCaducidad,
  findRow,
  registrarEntrada,
} from "./utils/inventario"
import { createUser } from "./utils/privateApi"
import { randomEmail, randomPassword } from "./utils/random"
import { logInUser } from "./utils/user"

async function elegirProducto(page: Page, nombre: string) {
  const campo = page.getByRole("combobox", { name: "Producto" })
  await campo.fill(nombre)
  await page.getByRole("option", { name: nombre }).click()
  await expect(campo).toHaveValue(nombre)
}

test("Busca el producto por su categoría y lo elige con el teclado", async ({
  page,
  request,
}) => {
  const { producto, categoria } = await createProducto(request, { entrada: 2 })
  const { producto: otro } = await createProducto(request)

  await page.goto("/salidas")
  const campo = page.getByRole("combobox", { name: "Producto" })
  // En minúsculas y sin el prefijo: basta con una parte del nombre de la categoría
  await campo.fill(categoria.nombre.toLowerCase().replace("categoria ", ""))
  await expect(page.getByRole("option")).toHaveCount(1)
  await expect(page.getByRole("option")).toContainText(producto.nombre)
  await expect(page.getByRole("option", { name: otro.nombre })).toHaveCount(0)

  await campo.press("Enter")
  await expect(campo).toHaveValue(producto.nombre)
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expect(page.getByText("Hay 2 unidad")).toBeVisible()

  await campo.fill("no existe ningun producto asi")
  await expect(
    page.getByText("Ningún producto ni proveedor coincide"),
  ).toBeVisible()
  // Escape vuelve al producto elegido
  await campo.press("Escape")
  await expect(campo).toHaveValue(producto.nombre)
  // Desde «Reponer» del dashboard el producto llega ya elegido
  await page.goto(`/entradas?producto=${producto.id}`)
  await expect(page.getByRole("combobox", { name: "Producto" })).toHaveValue(
    producto.nombre,
  )
})

// En Chrome la rueda cambia el valor de un campo numérico con foco
test("La rueda del ratón no cambia la cantidad", async ({ page, request }) => {
  const { producto } = await createProducto(request, { entrada: 2 })

  await page.goto("/entradas")
  await elegirProducto(page, producto.nombre)
  const cantidad = page.getByLabel("Cantidad")
  await cantidad.fill("5")
  await cantidad.hover()
  await page.mouse.wheel(0, -100)
  await page.mouse.wheel(0, 100)
  await page.mouse.wheel(0, 100)

  await expect(cantidad).toHaveValue("5")
})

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

test("Sin producto elegido, el error lleva el foco a su campo", async ({
  page,
}) => {
  await page.goto("/entradas")
  const campo = page.getByRole("combobox", { name: "Producto" })
  // Desactivado mientras cargan los productos: así no puede recibir el foco
  await expect(campo).toBeEnabled()
  await page.getByRole("button", { name: "Registrar entrada" }).click()
  await expect(page.getByText("Selecciona un producto")).toBeVisible()
  await expect(campo).toBeFocused()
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
  await expect(page.getByLabel("Fecha de vencimiento")).toBeFocused()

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

test("Acepta la salida si otra persona registró stock después de abrir la página", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, { entrada: 3 })

  await page.goto("/salidas")
  await elegirProducto(page, producto.nombre)
  await expect(page.getByText("Hay 3 unidad")).toBeVisible()
  // La página sigue mostrando el stock de cuando se abrió
  await registrarEntrada(request, producto.id, 10)
  await page.getByLabel("Cantidad").fill("5")
  await page.getByRole("button", { name: "Registrar salida" }).click()

  await expect(page.getByText("Salida registrada")).toBeVisible()
  await page.goto("/productos")
  await expect(await findRow(page, producto.nombre)).toContainText("8 unidad")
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

test("El precio de una entrada pasa a ser el último y mueve el promedio", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, {
    precio_unitario: 100_000,
    entrada: 10,
  })

  await page.goto("/entradas")
  await elegirProducto(page, producto.nombre)
  await expect(page.getByText("Último: $ 100.000")).toBeVisible()
  await page.getByLabel("Cantidad").fill("2")
  const costo = page.getByLabel("Precio por unidad")
  await costo.fill("130.000,50")
  await costo.blur()
  await expect(page.getByText("en pesos, sin centavos")).toBeVisible()
  // Con punto de miles: un campo numérico lo leería como 130
  await costo.fill("130.000")
  await expect(page.getByText("$ 100.000 → $ 130.000")).toBeVisible()
  await expect(page.getByText("$ 100.000 → $ 105.000")).toBeVisible()
  await page.getByRole("button", { name: "Registrar entrada" }).click()

  await expect(page.getByText("Entrada registrada")).toBeVisible()
  await expect(
    page.getByRole("row").filter({ hasText: producto.nombre }).first(),
  ).toContainText("$ 130.000 c/u")
  await page.goto("/productos")
  const row = await findRow(page, producto.nombre)
  const celdas = row.getByRole("cell")
  await expect(celdas.nth(3)).toHaveText("$ 130.000Prom. $ 105.000")
  await expect(celdas.nth(4)).toHaveText("$ 1.560.000Prom. $ 1.260.000")
})

test("Un ajuste no lleva precio, aunque se haya escrito antes", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, { precio_unitario: 1000 })

  await page.goto("/entradas")
  await elegirProducto(page, producto.nombre)
  await page.getByLabel("Precio por unidad").fill("mal escrito")
  await page.getByLabel("Precio por unidad").blur()
  await expect(page.getByText("en pesos, sin centavos")).toBeVisible()
  await page.getByLabel("Es ajuste").check()
  await expect(page.getByLabel("Precio por unidad")).toHaveCount(0)
  await page.getByRole("button", { name: "Registrar entrada" }).click()

  await expect(page.getByText("Entrada registrada")).toBeVisible()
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

  test("Anota el precio aunque no pueda editar el producto", async ({
    page,
    request,
  }) => {
    const { producto } = await createProducto(request)
    const email = randomEmail()
    const password = randomPassword()
    await createUser({ email, password })
    await logInUser(page, email, password)

    await page.goto("/entradas")
    await elegirProducto(page, producto.nombre)
    await page.getByLabel("Precio por unidad").fill("8000")
    // El último precio y el promedio empiezan iguales
    await expect(page.getByText("Sin precio → $ 8.000")).toHaveCount(2)
    await page.getByRole("button", { name: "Registrar entrada" }).click()
    await expect(page.getByText("Entrada registrada")).toBeVisible()
  })
})
