import { expect, test } from "@playwright/test"
import { firstSuperuser, firstSuperuserPassword } from "./config.ts"
import { createUser } from "./utils/privateApi.ts"
import { randomEmail, randomPassword } from "./utils/random"
import { logInUser, logOutUser } from "./utils/user"

// Mi cuenta muestra todo a la vez, sin pestañas
test("Profile, password and appearance are visible", async ({ page }) => {
  await page.goto("/settings")
  for (const seccion of ["Mi perfil", "Contraseña", "Apariencia"]) {
    await expect(page.getByRole("heading", { name: seccion })).toBeVisible()
  }
})

test.describe("Edit user profile", () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  let email: string
  let password: string

  test.beforeAll(async () => {
    email = randomEmail()
    password = randomPassword()
    await createUser({ email, password })
  })

  test.beforeEach(async ({ page }) => {
    await logInUser(page, email, password)
    await page.goto("/settings")
  })

  test("Edit user name with a valid name", async ({ page }) => {
    const updatedName = "Test User 2"

    await page.getByRole("button", { name: "Editar" }).click()
    await page.getByLabel("Nombre completo").fill(updatedName)
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Datos actualizados")).toBeVisible()
    await expect(
      page.locator("form").getByText(updatedName, { exact: true }),
    ).toBeVisible()
  })

  test("Edit user email with an invalid email shows error", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Editar" }).click()
    const correo = page.getByLabel("Correo electrónico")
    await correo.fill("")
    // blur y no un clic en body: el centro de la página puede caer en el campo
    await correo.blur()

    await expect(page.getByText("Correo electrónico no válido")).toBeVisible()
  })
})

test.describe("Edit user email", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("Edit user email with a valid email", async ({ page }) => {
    const email = randomEmail()
    const password = randomPassword()
    const updatedEmail = randomEmail()

    await createUser({ email, password })
    await logInUser(page, email, password)
    await page.goto("/settings")

    await page.getByRole("button", { name: "Editar" }).click()
    await page.getByLabel("Correo electrónico").fill(updatedEmail)
    // Cambiar el correo pide la contraseña; el formulario de contraseña de la
    // misma página tiene otro campo con la misma etiqueta
    await page
      .getByRole("region", { name: "Mi perfil" })
      .getByLabel("Contraseña actual")
      .fill(password)
    await page.getByRole("button", { name: "Guardar" }).click()

    await expect(page.getByText("Datos actualizados")).toBeVisible()
    await expect(
      page.locator("form").getByText(updatedEmail, { exact: true }),
    ).toBeVisible()
  })
})

test.describe("Cancel edit actions", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("Cancel edit action restores original name", async ({ page }) => {
    const email = randomEmail()
    const password = randomPassword()
    const user = await createUser({ email, password })

    await logInUser(page, email, password)
    await page.goto("/settings")
    await page.getByRole("button", { name: "Editar" }).click()
    await page.getByLabel("Nombre completo").fill("Test User")
    await page.getByRole("button", { name: "Cancelar" }).first().click()

    await expect(
      page.locator("form").getByText(user.full_name as string, { exact: true }),
    ).toBeVisible()
  })

  test("Cancel edit action restores original email", async ({ page }) => {
    const email = randomEmail()
    const password = randomPassword()
    await createUser({ email, password })

    await logInUser(page, email, password)
    await page.goto("/settings")
    await page.getByRole("button", { name: "Editar" }).click()
    await page.getByLabel("Correo electrónico").fill(randomEmail())
    await page.getByRole("button", { name: "Cancelar" }).first().click()

    await expect(
      page.locator("form").getByText(email, { exact: true }),
    ).toBeVisible()
  })
})

test.describe("Change password", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("Update password successfully", async ({ page }) => {
    const email = randomEmail()
    const password = randomPassword()
    const newPassword = randomPassword()

    await createUser({ email, password })
    await logInUser(page, email, password)

    await page.goto("/settings")
    await page.getByTestId("current-password-input").fill(password)
    await page.getByTestId("new-password-input").fill(newPassword)
    await page.getByTestId("confirm-password-input").fill(newPassword)
    await page.getByRole("button", { name: "Actualizar contraseña" }).click()

    await expect(page.getByText("Contraseña actualizada")).toBeVisible()
    // Cambiar la contraseña cierra la sesión: el token anterior ya no vale
    await expect(page).toHaveURL("/login")
    await logInUser(page, email, newPassword)
  })
})

test.describe("Change password validation", () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  let email: string
  let password: string

  test.beforeAll(async () => {
    email = randomEmail()
    password = randomPassword()
    await createUser({ email, password })
  })

  test.beforeEach(async ({ page }) => {
    await logInUser(page, email, password)
    await page.goto("/settings")
  })

  test("Update password with weak passwords", async ({ page }) => {
    const weakPassword = "weak"

    await page.getByTestId("current-password-input").fill(password)
    await page.getByTestId("new-password-input").fill(weakPassword)
    await page.getByTestId("confirm-password-input").fill(weakPassword)
    await page.getByRole("button", { name: "Actualizar contraseña" }).click()

    await expect(
      page.getByText("La contraseña debe tener al menos 8 caracteres"),
    ).toBeVisible()
  })

  test("New password and confirmation password do not match", async ({
    page,
  }) => {
    await page.getByTestId("current-password-input").fill(password)
    await page.getByTestId("new-password-input").fill(randomPassword())
    await page.getByTestId("confirm-password-input").fill(randomPassword())
    await page.getByRole("button", { name: "Actualizar contraseña" }).click()

    await expect(page.getByText("Las contraseñas no coinciden")).toBeVisible()
  })

  test("Current password and new password are the same", async ({ page }) => {
    await page.getByTestId("current-password-input").fill(password)
    await page.getByTestId("new-password-input").fill(password)
    await page.getByTestId("confirm-password-input").fill(password)
    await page.getByRole("button", { name: "Actualizar contraseña" }).click()

    await expect(
      page.getByText("La nueva contraseña no puede ser igual a la actual"),
    ).toBeVisible()
  })
})

// El tema se elige en Mi cuenta, con un radio por opción
test("User can switch between theme modes", async ({ page }) => {
  await page.goto("/settings")

  await page.getByRole("radio", { name: "Oscuro" }).check()
  await expect(page.locator("html")).toHaveClass(/dark/)
  // Los controles nativos (el calendario de las fechas) también cambian
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark")

  await page.getByRole("radio", { name: "Claro" }).check()
  await expect(page.locator("html")).toHaveClass(/light/)
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light")
})

test("El tema se aplica antes de que cargue la app", async ({ page }) => {
  // Sin el bundle solo queda lo que pone el <head>
  await page.route(/\/src\/main\.tsx|\/assets\/index-.*\.js/, (r) => r.abort())
  const html = page.locator("html")

  await page.goto("/login")
  await expect(html).toHaveClass("dark")

  await page.evaluate(() => localStorage.setItem("vite-ui-theme", "light"))
  await page.reload()
  await expect(html).toHaveClass("light")

  await page.evaluate(() => localStorage.setItem("vite-ui-theme", "system"))
  await page.emulateMedia({ colorScheme: "dark" })
  await page.reload()
  await expect(html).toHaveClass("dark")
})

test("Selected mode is preserved across sessions", async ({ page }) => {
  await page.goto("/settings")

  await page.getByRole("radio", { name: "Oscuro" }).check()
  let isDarkMode = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  )
  expect(isDarkMode).toBe(true)

  await logOutUser(page)
  await logInUser(page, firstSuperuser, firstSuperuserPassword)

  isDarkMode = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  )
  expect(isDarkMode).toBe(true)
})
