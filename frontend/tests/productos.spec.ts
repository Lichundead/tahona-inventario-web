import { expect, test } from "@playwright/test"
import { createProducto, findRow } from "./utils/inventario"
import { createUser } from "./utils/privateApi"
import { randomEmail, randomPassword } from "./utils/random"
import { logInUser } from "./utils/user"

test("Lista un producto con su categoría y stock", async ({
  page,
  request,
}) => {
  const { producto, categoria } = await createProducto(request, {
    stock_minimo: 2,
    entrada: 3,
  })

  await page.goto("/productos")

  const row = await findRow(page, producto.nombre)
  await expect(row).toContainText(categoria.nombre)
  await expect(row).toContainText("3 unidad")
  await expect(row).toContainText("OK")
})

test("Marca los productos bajo el stock mínimo", async ({ page, request }) => {
  const { producto } = await createProducto(request, { stock_minimo: 5 })

  await page.goto("/productos")

  await expect(await findRow(page, producto.nombre)).toContainText("Stock bajo")
})

test("Muestra el valor de cada producto y el total filtrado", async ({
  page,
  request,
}) => {
  const grupo = `Valor ${Math.random().toString(36).substring(7)}`
  const { producto: harina } = await createProducto(request, {
    nombre: `${grupo} harina`,
    precio_unitario: 2500,
    entrada: 4,
  })
  await createProducto(request, {
    nombre: `${grupo} azucar`,
    precio_unitario: 1000,
    entrada: 3,
  })
  const { producto: sal } = await createProducto(request, {
    nombre: `${grupo} sal`,
    entrada: 5,
  })

  await page.goto("/productos")
  await page.getByLabel("Buscar producto").fill(grupo)

  const conPrecio = await findRow(page, harina.nombre)
  await expect(conPrecio).toContainText("$ 2.500")
  await expect(conPrecio).toContainText("$ 10.000")
  await expect(await findRow(page, sal.nombre)).toContainText("Sin precio")
  const total = page.getByRole("status").filter({ hasText: "Valor en bodega" })
  await expect(total).toContainText("$ 13.000")
  await expect(total).toContainText("1 producto sin precio")
})

test.describe("Gestión de productos (superusuario)", () => {
  test("Crea un producto desde el formulario", async ({ page, request }) => {
    const { categoria } = await createProducto(request)
    const nombre = `Nuevo ${Math.random().toString(36).substring(7)}`

    await page.goto("/productos")
    await page.getByRole("button", { name: "Añadir producto" }).click()
    await page.getByLabel("Nombre").fill(nombre)
    await page.getByRole("combobox").click()
    await page.getByRole("option", { name: categoria.nombre }).click()
    await page.getByLabel("Unidad").fill("bulto")
    await page.getByLabel("Stock mínimo").fill("4")
    await page.getByLabel("Precio unitario").fill("15000")
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Producto creado")).toBeVisible()
    // Search instead of findRow: the list refetches after creating, and paging stale data skips the new row
    await page.getByRole("searchbox", { name: "Buscar producto" }).fill(nombre)
    const row = page.getByRole("row").filter({ hasText: nombre })
    await expect(row).toContainText("0 bulto")
    await expect(row).toContainText("Stock bajo")
    await row.getByRole("button", { name: `Acciones de ${nombre}` }).click()
    await page.getByRole("menuitem", { name: "Editar" }).click()
    await expect(page.getByLabel("Precio unitario")).toHaveValue("15000")
  })

  test("En una pantalla baja se llega a Guardar y el error lleva el foco a su campo", async ({
    page,
  }) => {
    // Teléfono en horizontal: el diálogo es más alto que la pantalla
    await page.setViewportSize({ width: 667, height: 375 })
    await page.goto("/productos")
    await page.getByRole("button", { name: "Añadir producto" }).click()
    await page.getByLabel("Nombre").fill("Sin categoría")
    const guardar = page.getByRole("button", { name: "Guardar" })
    await guardar.scrollIntoViewIfNeeded()
    await expect(guardar).toBeInViewport({ ratio: 1 })

    await guardar.click()
    await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused()
  })

  test("Edita el precio unitario de un producto", async ({ page, request }) => {
    const { producto } = await createProducto(request, {
      precio_unitario: 2500,
    })
    const editar = async () => {
      const row = await findRow(page, producto.nombre)
      await row
        .getByRole("button", { name: `Acciones de ${producto.nombre}` })
        .click()
      await page.getByRole("menuitem", { name: "Editar" }).click()
    }

    await page.goto("/productos")
    await editar()
    const precio = page.getByLabel("Precio unitario")
    await expect(precio).toHaveValue("2500")
    for (const mal of ["-1", "3.000,50", ""]) {
      await precio.fill(mal)
      await precio.blur()
      await expect(page.getByText("en pesos, sin centavos")).toBeVisible()
    }
    // Con punto de miles: un campo numérico lo leería como 3
    await precio.fill("3.000")
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Producto actualizado")).toBeVisible()
    await page.reload()
    await editar()
    await expect(page.getByLabel("Precio unitario")).toHaveValue("3000")
    // El promedio solo lo mueven las entradas, o quien lo corrija aquí
    await expect(page.getByLabel("Precio promedio")).toHaveValue("2500")
  })

  // El diálogo va fuera del menú: se monta de nuevo en cada apertura y, al
  // cerrarse, devuelve el foco al botón sin que Chrome bloquee el aria-hidden
  test("Reabre el diálogo con los datos guardados y devuelve el foco", async ({
    page,
    request,
  }) => {
    const { producto } = await createProducto(request, {
      precio_unitario: 2500,
    })
    const avisos: string[] = []
    page.on("console", (m) => {
      if (m.text().includes("aria-hidden")) avisos.push(m.text())
    })
    const acciones = page.getByRole("button", {
      name: `Acciones de ${producto.nombre}`,
    })

    await page.goto("/productos")
    await findRow(page, producto.nombre)
    await acciones.click()
    await page.getByRole("menuitem", { name: "Editar" }).click()
    await page.getByLabel("Precio unitario").fill("3000")
    await page.getByRole("button", { name: "Guardar" }).click()
    await expect(page.getByText("Producto actualizado")).toBeVisible()
    await expect(acciones).toBeFocused()

    await acciones.click()
    await page.getByRole("menuitem", { name: "Editar" }).click()
    await expect(page.getByLabel("Precio unitario")).toHaveValue("3000")
    await page.getByRole("button", { name: "Cancelar" }).click()
    await expect(acciones).toBeFocused()
    expect(avisos).toEqual([])
  })

  test("Edita el stock mínimo de un producto", async ({ page, request }) => {
    const { producto } = await createProducto(request, { stock_minimo: 5 })

    await page.goto("/productos")
    const row = await findRow(page, producto.nombre)
    await row
      .getByRole("button", { name: `Acciones de ${producto.nombre}` })
      .click()
    await page.getByRole("menuitem", { name: "Editar" }).click()
    await page.getByLabel("Stock mínimo").fill("0")
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Producto actualizado")).toBeVisible()
    await page.reload()
    await expect(await findRow(page, producto.nombre)).toContainText("OK")
  })

  test("Elimina un producto sin movimientos", async ({ page, request }) => {
    const { producto } = await createProducto(request)

    await page.goto("/productos")
    const row = await findRow(page, producto.nombre)
    await row
      .getByRole("button", { name: `Acciones de ${producto.nombre}` })
      .click()
    await page.getByRole("menuitem", { name: "Eliminar" }).click()
    await page.getByRole("button", { name: "Eliminar" }).click()

    await expect(page.getByText("Producto eliminado")).toBeVisible()
    await page.reload()
    await expect(await findRow(page, producto.nombre)).toHaveCount(0)
  })

  test("Elimina un producto con movimientos y lo restaura", async ({
    page,
    request,
  }) => {
    const { producto } = await createProducto(request, { entrada: 4 })

    await page.goto("/productos")
    await (await findRow(page, producto.nombre))
      .getByRole("button", { name: `Acciones de ${producto.nombre}` })
      .click()
    await page.getByRole("menuitem", { name: "Eliminar" }).click()
    // El stock que queda sale con un ajuste, no desaparece sin más
    await expect(page.getByText("Quedan 4 unidad")).toBeVisible()
    await page.getByRole("button", { name: "Eliminar" }).click()
    await expect(
      page.getByText("Se registró un ajuste de salida de 4 unidad"),
    ).toBeVisible()
    await expect(page.getByRole("row", { name: producto.nombre })).toHaveCount(
      0,
    )

    // No se ofrece para registrar movimientos
    await page.goto("/entradas")
    await page.getByRole("combobox", { name: "Producto" }).fill(producto.nombre)
    await expect(
      page.getByRole("option", { name: producto.nombre }),
    ).toHaveCount(0)

    await page.goto("/productos")
    await page.getByRole("button", { name: /^Eliminados/ }).click()
    await (await findRow(page, producto.nombre))
      .getByRole("button", { name: `Restaurar ${producto.nombre}` })
      .click()
    await expect(page.getByText("vuelve al catálogo con stock 0")).toBeVisible()
    await page.getByRole("button", { name: "Todos" }).click()
    await expect(await findRow(page, producto.nombre)).toContainText("0 unidad")
  })
})

test.describe("Categorías (superusuario)", () => {
  const random = () => Math.random().toString(36).substring(7)

  test("Crea una categoría y la usa en un producto nuevo", async ({ page }) => {
    const categoria = `Cat ${random()}`
    const producto = `Prod ${random()}`

    await page.goto("/productos")
    await page.getByRole("button", { name: "Categorías" }).click()
    await page.getByLabel("Nueva categoría").fill(categoria)
    await page.getByRole("button", { name: "Añadir", exact: true }).click()
    await expect(page.getByText("Categoría creada")).toBeVisible()
    await page.keyboard.press("Escape")

    await page.getByRole("button", { name: "Añadir producto" }).click()
    await page.getByLabel("Nombre").fill(producto)
    await page.getByRole("combobox").click()
    await page.getByRole("option", { name: categoria }).click()
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Producto creado")).toBeVisible()
    await page
      .getByRole("searchbox", { name: "Buscar producto" })
      .fill(producto)
    await expect(
      page.getByRole("row").filter({ hasText: producto }),
    ).toContainText(categoria)
  })

  test("Renombra una categoría", async ({ page, request }) => {
    const { categoria } = await createProducto(request)
    const nuevo = `Renombrada ${random()}`

    await page.goto("/productos")
    await page.getByRole("button", { name: "Categorías" }).click()
    await page
      .getByRole("button", { name: `Renombrar ${categoria.nombre}` })
      .click()
    await page.getByLabel(`Nuevo nombre de ${categoria.nombre}`).fill(nuevo)
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Categoría renombrada")).toBeVisible()
    await expect(
      page.getByRole("button", { name: `Renombrar ${nuevo}` }),
    ).toBeVisible()
  })

  test("Elimina una categoría sin productos", async ({ page }) => {
    const categoria = `Cat ${random()}`

    await page.goto("/productos")
    await page.getByRole("button", { name: "Categorías" }).click()
    await page.getByLabel("Nueva categoría").fill(categoria)
    await page.getByRole("button", { name: "Añadir", exact: true }).click()
    await page.getByRole("button", { name: `Eliminar ${categoria}` }).click()
    await page.getByRole("button", { name: "Eliminar", exact: true }).click()

    await expect(page.getByText("Categoría eliminada")).toBeVisible()
    await expect(
      page.getByRole("button", { name: `Eliminar ${categoria}` }),
    ).toHaveCount(0)
  })

  test("No elimina una categoría con productos (RN-08)", async ({
    page,
    request,
  }) => {
    const { categoria } = await createProducto(request)

    await page.goto("/productos")
    await page.getByRole("button", { name: "Categorías" }).click()
    await page
      .getByRole("button", { name: `Eliminar ${categoria.nombre}` })
      .click()
    await page.getByRole("button", { name: "Eliminar", exact: true }).click()

    await expect(
      page.getByText("No se puede eliminar: la categoría tiene productos"),
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: `Eliminar ${categoria.nombre}` }),
    ).toBeVisible()
  })
})

test.describe("Usuario sin permisos de administración", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("No ve las acciones de catálogo", async ({ page, request }) => {
    const { producto } = await createProducto(request)
    const email = randomEmail()
    const password = randomPassword()
    await createUser({ email, password })
    await logInUser(page, email, password)

    await page.goto("/productos")

    await expect(await findRow(page, producto.nombre)).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Añadir producto" }),
    ).toHaveCount(0)
    await expect(
      page.getByRole("button", { name: /^Acciones de / }),
    ).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Categorías" })).toHaveCount(
      0,
    )
  })
})
