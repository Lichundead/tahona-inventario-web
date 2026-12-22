import { zodResolver } from "@hookform/resolvers/zod"
import {
  createFileRoute,
  Link as RouterLink,
  redirect,
} from "@tanstack/react-router"
import { useForm } from "react-hook-form"
import type { Body_login_login_access_token as AccessToken } from "@/client"
import { AuthLayout } from "@/components/Common/AuthLayout"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { LoadingButton } from "@/components/ui/loading-button"
import { PasswordInput } from "@/components/ui/password-input"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { z } from "@/lib/zod"
import { extractErrorMessage } from "@/utils"

const formSchema = z.object({
  username: z.email({ message: "Correo electrónico no válido" }),
  password: z
    .string()
    .min(1, { message: "Ingresa la contraseña" })
    .min(8, { message: "La contraseña debe tener al menos 8 caracteres" }),
}) satisfies z.ZodType<AccessToken>

export const Route = createFileRoute("/login")({
  component: Login,
  beforeLoad: async () => {
    if (isLoggedIn()) {
      throw redirect({
        to: "/",
      })
    }
  },
  head: () => ({
    meta: [
      {
        title: "Iniciar sesión - Tahona Inventario",
      },
    ],
  }),
})

function Login() {
  // Dentro del componente: a nivel de módulo, el divisor de rutas deja el esquema
  // (y con él Zod) en el chunk inicial
  type FormData = z.infer<typeof formSchema>
  const { loginMutation } = useAuth()
  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    criteriaMode: "all",
    defaultValues: {
      username: "",
      password: "",
    },
  })

  const onSubmit = (data: FormData) => {
    if (loginMutation.isPending) return
    loginMutation.mutate(data)
  }

  return (
    <AuthLayout>
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-5"
        >
          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-semibold tracking-tight">
              Inicia sesión
            </h1>
            <p className="text-muted-foreground">
              Con el correo y la contraseña que te dio la administración.
            </p>
          </div>

          {loginMutation.error && (
            // En oscuro destructive no llega a 4.5:1 como texto: va de relleno
            <Alert
              variant="destructive"
              className="border-transparent bg-destructive/10 dark:bg-destructive dark:text-destructive-foreground dark:*:data-[slot=alert-description]:text-destructive-foreground"
            >
              <AlertDescription>
                {extractErrorMessage(loginMutation.error)}
              </AlertDescription>
            </Alert>
          )}

          <FormField
            control={form.control}
            name="username"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Correo electrónico</FormLabel>
                <FormControl>
                  <Input
                    data-testid="email-input"
                    placeholder="tu@correo.com"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    required
                    className="h-11"
                    {...field}
                  />
                </FormControl>
                <FormMessage className="text-xs" />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-baseline justify-between gap-3">
                  <FormLabel>Contraseña</FormLabel>
                  <RouterLink
                    to="/recover-password"
                    className="text-sm font-medium underline-offset-4 hover:underline"
                  >
                    ¿Olvidaste tu contraseña?
                  </RouterLink>
                </div>
                <FormControl>
                  <PasswordInput
                    data-testid="password-input"
                    autoComplete="current-password"
                    required
                    className="h-11"
                    {...field}
                  />
                </FormControl>
                <FormMessage className="text-xs" />
              </FormItem>
            )}
          />

          <LoadingButton
            type="submit"
            size="lg"
            className="mt-1 h-11 w-full"
            loading={loginMutation.isPending}
          >
            Iniciar sesión
          </LoadingButton>

          <p className="text-center text-sm text-muted-foreground">
            ¿No tienes cuenta? Pídesela a la administración.
          </p>
        </form>
      </Form>
    </AuthLayout>
  )
}
