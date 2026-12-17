import { expect, type Page, test } from "@playwright/test"
import {
  createProducto,
  createProductoPorVencer,
  findRow,
  valorInventario,
} from "./utils/inventario"

async function registrar(
  page: Page,
  tipo: "entrada" | "salida",
  nombre: string,
  cantidad: number,
) {
  await page.goto(`/${tipo}s`)
  await page.getByRole("combobox", { name: "Producto" }).fill(nombre)
  await page.getByRole("option", { name: nombre }).click()
  await page.getByLabel("Cantidad").fill(String(cantidad))
  await page.getByRole("button", { name: `Registrar ${tipo}` }).click()
}

// The panels render once the alertas load, so a count of 0 isn't read while loading
async function abrirDashboard(page: Page, pestana?: string) {
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Pendientes" })).toBeVisible()
  if (pestana) {
    await page.getByRole("tab", { name: new RegExp(`^${pestana}`) }).click()
  }
}

test("Una salida bajo el mínimo abre la alerta y una entrada la cierra", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, {
    stock_minimo: 5,
    entrada: 10,
  })
  const alerta = page.getByRole("row").filter({ hasText: producto.nombre })

  await abrirDashboard(page, "Reponer")
  await expect(alerta).toHaveCount(0)

  await registrar(page, "salida", producto.nombre, 8)
  await expect(page.getByText("se generó una alerta")).toBeVisible()
  await abrirDashboard(page, "Reponer")
  await expect(alerta).toContainText("2 de 5 unidad")
  await expect(
    alerta.getByRole("progressbar", { name: `Stock de ${producto.nombre}` }),
  ).toHaveAttribute("value", "2")
  await expect(alerta.getByRole("link", { name: /Reponer/ })).toHaveAttribute(
    "href",
    `/entradas?producto=${producto.id}`,
  )

  await registrar(page, "entrada", producto.nombre, 10)
  await expect(page.getByText("se cerró su alerta")).toBeVisible()
  await abrirDashboard(page, "Reponer")
  await expect(alerta).toHaveCount(0)
})

test("Reponer muestra primero lo que más se consume", async ({
  page,
  request,
}) => {
  // A se consume más (8) pero B está más cerca de quedarse sin stock (3 de 5)
  const { producto: a } = await createProducto(request, {
    stock_minimo: 15,
    entrada: 20,
  })
  const { producto: b } = await createProducto(request, {
    stock_minimo: 5,
    entrada: 10,
  })
  await registrar(page, "salida", a.nombre, 8)
  await expect(page.getByText("se generó una alerta")).toBeVisible()
  await registrar(page, "salida", b.nombre, 7)
  await expect(page.getByText("se generó una alerta")).toBeVisible()

  await abrirDashboard(page, "Reponer")
  const filas = page
    .getByRole("region", { name: "Qué reponer" })
    .getByRole("row")
  await expect(filas.filter({ hasText: a.nombre })).toContainText(
    "8 unidad al mes",
  )
  const nombres = await filas.allInnerTexts()
  const pos = (n: string) => nombres.findIndex((t) => t.includes(n))
  expect(pos(a.nombre)).toBeLessThan(pos(b.nombre))
})

test("Crear un producto con mínimo abre su alerta en el dashboard", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, { stock_minimo: 3 })

  await abrirDashboard(page, "Reponer")

  await expect(
    page.getByRole("row").filter({ hasText: producto.nombre }),
  ).toContainText("0 de 3 unidad")
})

test("Descarta una alerta de caducidad tras confirmar", async ({
  page,
  request,
}) => {
  const { producto } = await createProductoPorVencer(request)
  // Solo la pestaña: «Movimientos de hoy» también lista el producto
  const alerta = page
    .getByRole("tabpanel")
    .getByRole("listitem")
    .filter({ hasText: producto.nombre })
  const abrir = alerta.getByRole("button", {
    name: `Descartar alerta de ${producto.nombre}`,
  })
  const dialogo = page.getByRole("dialog")

  await abrirDashboard(page, "Por vencer")
  await expect(alerta).toContainText("vence el")

  // Cancelar keeps the alert, and focus starts on the safe action
  await abrir.click()
  await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused()
  await dialogo.getByRole("button", { name: "Cancelar" }).click()
  await expect(dialogo).toHaveCount(0)
  await expect(alerta).toHaveCount(1)

  await abrir.click()
  await dialogo.getByRole("button", { name: "Descartar", exact: true }).click()
  await expect(page.getByText("descartada")).toBeVisible()
  await expect(alerta).toHaveCount(0)

  await abrirDashboard(page, "Por vencer")
  await expect(alerta).toHaveCount(0)
})

test("Un lote vencido sale en Vencidos y no en Por vencer", async ({
  page,
  request,
}) => {
  const { producto } = await createProductoPorVencer(request, -2)
  const alerta = page
    .getByRole("tabpanel")
    .getByRole("listitem")
    .filter({ hasText: producto.nombre })

  await abrirDashboard(page, "Por vencer")
  await expect(alerta).toHaveCount(0)

  // La tarjeta «Atender» abre la pestaña
  await page.getByRole("button", { name: /^Vencidos/ }).click()
  await expect(page.getByRole("tab", { name: /^Vencidos/ })).toHaveAttribute(
    "aria-selected",
    "true",
  )
  await expect(alerta).toContainText("Quedan 3 de 3")
  await expect(alerta).toContainText("venció el")
  await expect(
    alerta.getByRole("button", {
      name: `Descartar alerta de ${producto.nombre}`,
    }),
  ).toBeVisible()
})

test("Da de baja un lote vencido como merma", async ({ page, request }) => {
  const { producto } = await createProductoPorVencer(request, -2)
  const alerta = page
    .getByRole("tabpanel")
    .getByRole("listitem")
    .filter({ hasText: producto.nombre })
  const dialogo = page.getByRole("dialog")

  await abrirDashboard(page, "Vencidos")
  await alerta
    .getByRole("button", { name: `Dar de baja lote de ${producto.nombre}` })
    .click()
  // Viene con lo que queda del lote; se corrige con el conteo
  const cantidad = dialogo.getByLabel("Cantidad a botar")
  await expect(cantidad).toHaveValue("3")
  await cantidad.fill("2")
  await dialogo.getByRole("button", { name: "Dar de baja" }).click()

  await expect(page.getByText("dado de baja como merma")).toBeVisible()
  await expect(alerta).toHaveCount(0)
  await page.goto("/productos")
  await expect(await findRow(page, producto.nombre)).toContainText("1 unidad")
})

test("Las alertas de stock mínimo no se pueden descartar", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, { stock_minimo: 3 })

  await abrirDashboard(page, "Reponer")
  const alerta = page.getByRole("row").filter({ hasText: producto.nombre })
  await expect(alerta).toContainText("0 de 3 unidad")
  await expect(alerta.getByRole("button", { name: /Descartar/ })).toHaveCount(0)
})

test("Muestra el valor del inventario y enlaza al catálogo", async ({
  page,
  request,
}) => {
  await createProducto(request, { precio_unitario: 2500, entrada: 4 })
  const pesos = new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  })
  const enlace = page.getByRole("link", { name: "Valor del inventario" })
  const tarjeta = page.getByRole("article").filter({ has: enlace })

  // Otras pruebas crean productos en paralelo: se compara con la API en el
  // mismo momento y se reintenta si el total cambió entre medias
  await expect(async () => {
    await page.goto("/")
    const esperado = pesos.format(await valorInventario(request))
    await expect(tarjeta).toContainText(esperado, { timeout: 1000 })
  }).toPass()

  // El ::after del enlace cubre la tarjeta: un clic en cualquier punto navega
  await tarjeta.click()
  await expect(page).toHaveURL(/\/productos$/)
})
