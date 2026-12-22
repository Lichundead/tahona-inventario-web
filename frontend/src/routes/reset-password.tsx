import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation } from "@tanstack/react-query"
import {
  createFileRoute,
  Link as RouterLink,
  redirect,
  useNavigate,
} from "@tanstack/react-router"
import { useForm } from "react-hook-form"
import { LoginService } from "@/client"
import { AuthLayout } from "@/components/Common/AuthLayout"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { LoadingButton } from "@/components/ui/loading-button"
import { PasswordInput } from "@/components/ui/password-input"
import { isLoggedIn } from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { z } from "@/lib/zod"
import { handleError } from "@/utils"

// Un solo campo: el botón Mostrar sirve para revisarla, en vez de escribirla dos
// veces
const formSchema = z.object({
  new_password: z
    .string()
    .min(1, { message: "Ingresa la contraseña" })
    .min(8, { message: "La contraseña debe tener al menos 8 caracteres" }),
})

export const Route = createFileRoute("/reset-password")({
  component: ResetPassword,
  // Sin Zod: lo que se usa al definir la ruta va al chunk inicial de toda la app
  validateSearch: (search: Record<string, unknown>): { token: string } => ({
    token: typeof search.token === "string" ? search.token : "",
  }),
  beforeLoad: async ({ search }) => {
    if (isLoggedIn()) {
      throw redirect({ to: "/" })
    }
    if (!search.token) {
      throw redirect({ to: "/login" })
    }
  },
  head: () => ({
    meta: [
      {
        title: "Restablecer contraseña - Tahona Inventario",
      },
    ],
  }),
})

function ResetPassword() {
  // Dentro del componente: a nivel de módulo, el divisor de rutas deja el esquema
  // (y con él Zod) en el chunk inicial
  type FormData = z.infer<typeof formSchema>
  const { token } = Route.useSearch()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const navigate = useNavigate()

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    criteriaMode: "all",
    defaultValues: {
      new_password: "",
    },
  })

  const mutation = useMutation({
    mutationFn: (data: { new_password: string; token: string }) =>
      LoginService.resetPassword({ body: data }),
    onSuccess: () => {
      showSuccessToast("Contraseña actualizada")
      form.reset()
      navigate({ to: "/login" })
    },
    onError: handleError.bind(showErrorToast),
  })

  const onSubmit = (data: FormData) => {
    mutation.mutate({ new_password: data.new_password, token })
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
              Elige una contraseña nueva
            </h1>
            <p className="text-muted-foreground">
              Al guardarla se cierran las sesiones abiertas con la anterior.
            </p>
          </div>

          <FormField
            control={form.control}
            name="new_password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Contraseña nueva</FormLabel>
                <FormControl>
                  <PasswordInput
                    data-testid="new-password-input"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    className="h-11"
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  Al menos 8 caracteres. Usa el ojo para revisarla antes de
                  guardar.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <LoadingButton
            type="submit"
            size="lg"
            className="mt-1 h-11 w-full"
            loading={mutation.isPending}
          >
            Guardar contraseña
          </LoadingButton>

          <p className="text-center text-sm text-muted-foreground">
            ¿La recordaste?{" "}
            <RouterLink
              to="/login"
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              Inicia sesión
            </RouterLink>
          </p>
        </form>
      </Form>
    </AuthLayout>
  )
}
