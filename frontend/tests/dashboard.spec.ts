import { expect, type Page, test } from "@playwright/test"
import {
  createProducto,
  createProductoPorVencer,
  valorInventario,
} from "./utils/inventario"

async function registrar(
  page: Page,
  tipo: "entrada" | "salida",
  nombre: string,
  cantidad: number,
) {
  await page.goto(`/${tipo}s`)
  await page.getByRole("combobox").click()
  await page.getByRole("option", { name: new RegExp(nombre) }).click()
  await page.getByLabel("Cantidad").fill(String(cantidad))
  await page.getByRole("button", { name: `Registrar ${tipo}` }).click()
}

// The panels render once the alertas load, so a count of 0 isn't read while loading
async function abrirDashboard(page: Page) {
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Qué reponer" })).toBeVisible()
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

  await abrirDashboard(page)
  await expect(alerta).toHaveCount(0)

  await registrar(page, "salida", producto.nombre, 8)
  await expect(page.getByText("se generó una alerta")).toBeVisible()
  await abrirDashboard(page)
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
  await abrirDashboard(page)
  await expect(alerta).toHaveCount(0)
})

test("Crear un producto con mínimo abre su alerta en el dashboard", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, { stock_minimo: 3 })

  await abrirDashboard(page)

  await expect(
    page.getByRole("row").filter({ hasText: producto.nombre }),
  ).toContainText("0 de 3 unidad")
})

test("Descarta una alerta de caducidad tras confirmar", async ({
  page,
  request,
}) => {
  const { producto } = await createProductoPorVencer(request)
  // Solo el panel de caducidad: «Movimientos de hoy» también lista el producto
  const alerta = page
    .getByRole("region", { name: "Vence pronto" })
    .getByRole("listitem")
    .filter({ hasText: producto.nombre })
  const abrir = alerta.getByRole("button", {
    name: `Descartar alerta de ${producto.nombre}`,
  })
  const dialogo = page.getByRole("dialog")

  await abrirDashboard(page)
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

  await abrirDashboard(page)
  await expect(alerta).toHaveCount(0)
})

test("Las alertas de stock mínimo no se pueden descartar", async ({
  page,
  request,
}) => {
  const { producto } = await createProducto(request, { stock_minimo: 3 })

  await abrirDashboard(page)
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
  const indicador = page.getByRole("link", { name: /Valor del inventario/ })

  // Otras pruebas crean productos en paralelo: se compara con la API en el
  // mismo momento y se reintenta si el total cambió entre medias
  await expect(async () => {
    await page.goto("/")
    const esperado = pesos.format(await valorInventario(request))
    await expect(indicador).toContainText(esperado, { timeout: 1000 })
  }).toPass()

  await indicador.click()
  await expect(page).toHaveURL(/\/productos$/)
})
