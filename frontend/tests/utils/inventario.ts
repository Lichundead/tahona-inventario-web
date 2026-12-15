import type { APIRequestContext, Page } from "@playwright/test"
import { firstSuperuser, firstSuperuserPassword } from "../config.ts"

const api = `${process.env.VITE_API_URL}/api/v1`
const random = () => Math.random().toString(36).substring(7)

async function call(
  request: APIRequestContext,
  path: string,
  data: object,
  token?: string,
  method: "post" | "patch" = "post",
) {
  const r = token
    ? await request[method](`${api}${path}`, {
        data,
        headers: { Authorization: `Bearer ${token}` },
      })
    : await request.post(`${api}${path}`, { form: data as never })
  if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`)
  return r.json()
}

async function superuserToken(request: APIRequestContext): Promise<string> {
  const { access_token } = await call(request, "/login/access-token", {
    username: firstSuperuser,
    password: firstSuperuserPassword,
  })
  return access_token
}

// Creates a categoria and a producto through the API, as the first superuser
export async function createProducto(
  request: APIRequestContext,
  {
    stock_minimo = 0,
    entrada = 0,
    precio_unitario = 0,
    nombre = `Producto ${random()}`,
  } = {},
) {
  const token = await superuserToken(request)
  const categoria = await call(
    request,
    "/categorias/",
    { nombre: `Categoria ${random()}` },
    token,
  )
  const producto = await call(
    request,
    "/productos/",
    {
      nombre,
      stock_minimo,
      precio_unitario,
      alerta_caducidad: false,
      categoria_id: categoria.id,
    },
    token,
  )
  if (entrada > 0) {
    await registrarEntrada(request, producto.id, entrada, token)
  }
  return { producto, categoria }
}

// Registra una entrada sin caducidad, como el primer superusuario
export async function registrarEntrada(
  request: APIRequestContext,
  producto_id: string,
  cantidad: number,
  token?: string,
) {
  await call(
    request,
    "/transacciones/",
    { producto_id, tipo: "entrada", cantidad },
    token ?? (await superuserToken(request)),
  )
}

// Suma precio × stock de todo el catálogo, como el indicador del dashboard
export async function valorInventario(request: APIRequestContext) {
  const token = await superuserToken(request)
  const r = await request.get(`${api}/productos/?limit=1000`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const { data } = await r.json()
  return data.reduce(
    (s: number, p: { precio_unitario: number; stock: number }) =>
      s + p.precio_unitario * p.stock,
    0,
  )
}

// Same as createProducto, but its entradas ask for the batch expiry date
export async function createProductoConCaducidad(request: APIRequestContext) {
  const { producto: creado, categoria } = await createProducto(request)
  const token = await superuserToken(request)
  const producto = await call(
    request,
    `/productos/${creado.id}`,
    { alerta_caducidad: true },
    token,
    "patch",
  )
  return { producto, categoria, token }
}

// Creates a producto with a batch that expires in `dias` days (tomorrow by
// default; negative means already expired), so the API opens a caducidad alerta
export async function createProductoPorVencer(
  request: APIRequestContext,
  dias = 1,
) {
  const { producto, categoria, token } =
    await createProductoConCaducidad(request)
  const vence = new Date(Date.now() + dias * 86_400_000)
    .toISOString()
    .slice(0, 10)
  await call(
    request,
    "/transacciones/",
    {
      producto_id: producto.id,
      tipo: "entrada",
      cantidad: 3,
      fecha_vencimiento: vence,
    },
    token,
  )
  return { producto, categoria }
}

// DataTable shows 10 rows per page and test data accumulates, so page until the row shows up
export async function findRow(page: Page, text: string) {
  const row = page.getByRole("row").filter({ hasText: text })
  const next = page.getByRole("button", { name: "Ir a la página siguiente" })
  await page.getByRole("row").nth(1).waitFor()
  while ((await row.count()) === 0 && (await next.isVisible())) {
    if (!(await next.isEnabled())) break
    await next.click()
  }
  return row
}
