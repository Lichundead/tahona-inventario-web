import { expect, type Page, test } from "@playwright/test"
import { firstSuperuser, firstSuperuserPassword } from "./config.ts"
import { createUser } from "./utils/privateApi.ts"
import { randomEmail, randomPassword } from "./utils/random.ts"

test.use({ storageState: { cookies: [], origins: [] } })

const fillForm = async (page: Page, email: string, password: string) => {
  await page.getByTestId("email-input").fill(email)
  await page.getByTestId("password-input").fill(password)
}

const verifyInput = async (page: Page, testId: string) => {
  const input = page.getByTestId(testId)
  await expect(input).toBeVisible()
  await expect(input).toHaveText("")
  await expect(input).toBeEditable()
}

test("Inputs are visible, empty and editable", async ({ page }) => {
  await page.goto("/login")

  await verifyInput(page, "email-input")
  await verifyInput(page, "password-input")
})

test("Log In button is visible", async ({ page }) => {
  await page.goto("/login")

  await expect(
    page.getByRole("button", { name: "Iniciar sesión" }),
  ).toBeVisible()
})

test("Forgot Password link is visible", async ({ page }) => {
  await page.goto("/login")

  await expect(
    page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }),
  ).toBeVisible()
})

test("Log in with valid email and password ", async ({ page }) => {
  await page.goto("/login")

  await fillForm(page, firstSuperuser, firstSuperuserPassword)
  await page.getByRole("button", { name: "Iniciar sesión" }).click()

  await page.waitForURL("/")

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
})

test("Log in with invalid email", async ({ page }) => {
  await page.goto("/login")

  await fillForm(page, "invalidemail", firstSuperuserPassword)
  await page.getByRole("button", { name: "Iniciar sesión" }).click()

  await expect(page.getByText("Correo electrónico no válido")).toBeVisible()
})

test("Log in with invalid password", async ({ page }) => {
  const password = randomPassword()

  await page.goto("/login")
  await fillForm(page, firstSuperuser, password)
  await page.getByRole("button", { name: "Iniciar sesión" }).click()

  await expect(page.getByText("Correo o contraseña incorrectos")).toBeVisible()
})

test("Successful log out", async ({ page }) => {
  await page.goto("/login")

  // Un usuario propio: cerrar sesión invalida sus tokens en el servidor, y el
  // del superusuario lo comparten los demás tests (auth.setup.ts)
  const email = randomEmail()
  const password = randomPassword()
  await createUser({ email, password })
  await fillForm(page, email, password)
  await page.getByRole("button", { name: "Iniciar sesión" }).click()

  await page.waitForURL("/")

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()

  await page.getByRole("button", { name: "Cerrar sesión" }).click()
  await page.waitForURL("/login")
})

test("Logged-out user cannot access protected routes", async ({ page }) => {
  await page.goto("/login")

  // Un usuario propio: cerrar sesión invalida sus tokens en el servidor, y el
  // del superusuario lo comparten los demás tests (auth.setup.ts)
  const email = randomEmail()
  const password = randomPassword()
  await createUser({ email, password })
  await fillForm(page, email, password)
  await page.getByRole("button", { name: "Iniciar sesión" }).click()

  await page.waitForURL("/")

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()

  await page.getByRole("button", { name: "Cerrar sesión" }).click()
  await page.waitForURL("/login")

  await page.goto("/settings")
  await page.waitForURL("/login")
})

test("Redirects to /login when token is wrong", async ({ page }) => {
  await page.goto("/settings")
  await page.evaluate(() => {
    localStorage.setItem("access_token", "invalid_token")
  })
  await page.goto("/settings")
  await page.waitForURL("/login")
  await expect(page).toHaveURL("/login")
})
