import { expect, test } from "@playwright/test"
import { waitForEmailHtml } from "./utils/mailpit"
import { createUser } from "./utils/privateApi"
import { randomEmail, randomPassword } from "./utils/random"
import { logInUser } from "./utils/user"

test.use({ storageState: { cookies: [], origins: [] } })

const resetPath = "/reset-password?token="

test("Password Recovery title is visible", async ({ page }) => {
  await page.goto("/recover-password")

  await expect(
    page.getByRole("heading", { name: "Recupera tu contraseña" }),
  ).toBeVisible()
})

test("Input is visible, empty and editable", async ({ page }) => {
  await page.goto("/recover-password")

  await expect(page.getByTestId("email-input")).toBeVisible()
  await expect(page.getByTestId("email-input")).toHaveText("")
  await expect(page.getByTestId("email-input")).toBeEditable()
})

test("Send link button is visible", async ({ page }) => {
  await page.goto("/recover-password")

  await expect(
    page.getByRole("button", { name: "Enviar enlace" }),
  ).toBeVisible()
})

test("User can reset password successfully using the link", async ({
  page,
  request,
}) => {
  const email = randomEmail()
  const password = randomPassword()
  const newPassword = randomPassword()

  await createUser({ email, password })

  await page.goto("/recover-password")
  await page.getByTestId("email-input").fill(email)

  await page.getByRole("button", { name: "Enviar enlace" }).click()

  const emailHtml = await waitForEmailHtml({
    request,
    query: `to:${email}`,
  })

  expect(emailHtml).toContain(resetPath)
  const resetUrl = emailHtml.match(/\/reset-password\?token=[^"]+/)?.[0]
  expect(resetUrl).toBeDefined()

  // Set the new password (a single field, with Mostrar to check it)
  await page.goto(resetUrl!)

  await page.getByTestId("new-password-input").fill(newPassword)
  await page.getByRole("button", { name: "Guardar contraseña" }).click()
  await expect(page.getByText("Contraseña actualizada")).toBeVisible()

  // Check if the user is able to login with the new password
  await logInUser(page, email, newPassword)
})

test("Expired or invalid reset link", async ({ page }) => {
  const password = randomPassword()
  const invalidUrl = "/reset-password?token=invalidtoken"

  await page.goto(invalidUrl)

  await page.getByTestId("new-password-input").fill(password)
  await page.getByRole("button", { name: "Guardar contraseña" }).click()

  await expect(
    page.getByText("El enlace no es válido o ya venció"),
  ).toBeVisible()
})

test("Weak new password validation", async ({ page, request }) => {
  const email = randomEmail()
  const password = randomPassword()
  const weakPassword = "123"

  await createUser({ email, password })

  await page.goto("/recover-password")
  await page.getByTestId("email-input").fill(email)
  await page.getByRole("button", { name: "Enviar enlace" }).click()

  const emailHtml = await waitForEmailHtml({
    request,
    query: `to:${email}`,
  })

  expect(emailHtml).toContain(resetPath)
  const resetUrl = emailHtml.match(/\/reset-password\?token=[^"]+/)?.[0]
  expect(resetUrl).toBeDefined()

  // Set a weak new password
  await page.goto(resetUrl!)
  await page.getByTestId("new-password-input").fill(weakPassword)
  await page.getByRole("button", { name: "Guardar contraseña" }).click()

  await expect(
    page.getByText("La contraseña debe tener al menos 8 caracteres"),
  ).toBeVisible()
})
