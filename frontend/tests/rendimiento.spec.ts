import { gzipSync } from "node:zlib"
import { expect, test } from "@playwright/test"

// Suma todos los .js y no solo index-*.js: repartir el mismo código en más
// ficheros no hace que el dashboard cargue menos
test("El dashboard descarga menos de 225 KiB de JavaScript (gzip)", async ({
  page,
}) => {
  const scripts = new Map<string, Promise<Buffer>>()
  page.on("response", (r) => {
    if (new URL(r.url()).pathname.endsWith(".js")) {
      scripts.set(r.url(), r.body())
    }
  })
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  await page.waitForLoadState("networkidle")

  // En local las pruebas usan Vite sin compilar; el CI usa el frontend compilado
  test.skip(
    (await page.locator('script[src^="/assets/index-"]').count()) === 0,
    "Frontend sin compilar",
  )

  const cuerpos = await Promise.all(scripts.values())
  const kib = cuerpos.reduce((s, b) => s + gzipSync(b).length, 0) / 1024
  console.log(`JS del dashboard: ${kib.toFixed(1)} KiB en ${scripts.size}`)
  expect(kib).toBeLessThan(225)
})
