import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation } from "@tanstack/react-query"
import {
  createFileRoute,
  Link as RouterLink,
  redirect,
} from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { useForm } from "react-hook-form"
import { LoginService } from "@/client"
import { AuthLayout } from "@/components/Common/AuthLayout"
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
import { isLoggedIn } from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { z } from "@/lib/zod"
import { handleError } from "@/utils"

const formSchema = z.object({
  email: z.email({ message: "Correo electrónico no válido" }),
})

export const Route = createFileRoute("/recover-password")({
  component: RecoverPassword,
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
        title: "Recuperar contraseña - Tahona Inventario",
      },
    ],
  }),
})

function RecoverPassword() {
  // Dentro del componente: a nivel de módulo, el divisor de rutas deja el esquema
  // (y con él Zod) en el chunk inicial
  type FormData = z.infer<typeof formSchema>
  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
    },
  })
  const { showErrorToast } = useCustomToast()

  const recoverPassword = async (data: FormData) => {
    await LoginService.recoverPassword({
      path: { email: data.email },
    })
  }

  const mutation = useMutation({
    mutationFn: recoverPassword,
    // El aviso de éxito va en el formulario. No dice si el correo tiene
    // cuenta: el backend responde igual en los dos casos
    onSuccess: () => form.reset(),
    onError: handleError.bind(showErrorToast),
  })

  const onSubmit = async (data: FormData) => {
    if (mutation.isPending) return
    mutation.mutate(data)
  }

  return (
    <AuthLayout>
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-5"
        >
          <RouterLink
            to="/login"
            className="inline-flex items-center gap-1.5 self-start text-sm font-medium underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Volver a iniciar sesión
          </RouterLink>

          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-semibold tracking-tight">
              Recupera tu contraseña
            </h1>
            <p className="text-muted-foreground">
              Escribe el correo de tu cuenta y te enviamos un enlace para elegir
              una nueva.
            </p>
          </div>

          {mutation.isSuccess && (
            <p
              role="status"
              className="rounded-lg bg-secondary px-4 py-3 text-sm"
            >
              Si ese correo tiene una cuenta, ya te llegó el enlace. Revisa
              también la carpeta de spam.
            </p>
          )}

          <FormField
            control={form.control}
            name="email"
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
            Enviar enlace
          </LoadingButton>
        </form>
      </Form>
    </AuthLayout>
  )
}
