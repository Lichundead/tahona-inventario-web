import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { UsersService, type UserUpdateMe } from "@/client"
import { Button } from "@/components/ui/button"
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
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { cn } from "@/lib/utils"
import { z } from "@/lib/zod"
import { handleError } from "@/utils"

const formSchema = z.object({
  full_name: z.string().max(30).optional(),
  email: z.email({ message: "Correo electrónico no válido" }),
  current_password: z.string().optional(),
})

type FormData = z.infer<typeof formSchema>

const UserInformation = () => {
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const [editMode, setEditMode] = useState(false)
  const { user: currentUser } = useAuth()

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    criteriaMode: "all",
    defaultValues: {
      full_name: currentUser?.full_name ?? undefined,
      email: currentUser?.email,
      current_password: "",
    },
  })

  // Con el correo se recupera la cuenta: cambiarlo pide la contraseña actual
  const [nombre, correo] = form.watch(["full_name", "email"])
  const cambiaCorreo = correo !== currentUser?.email

  const toggleEditMode = () => {
    setEditMode(!editMode)
  }

  const mutation = useMutation({
    mutationFn: (data: UserUpdateMe) =>
      UsersService.updateUserMe({ body: data }),
    onSuccess: () => {
      showSuccessToast("Datos actualizados")
      form.resetField("current_password")
      toggleEditMode()
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries()
    },
  })

  const onSubmit = (data: FormData) => {
    const updateData: UserUpdateMe = {}

    // only include fields that have changed
    if (data.full_name !== currentUser?.full_name) {
      updateData.full_name = data.full_name
    }
    if (data.email !== currentUser?.email) {
      updateData.email = data.email
      updateData.current_password = data.current_password
    }

    mutation.mutate(updateData)
  }

  const onCancel = () => {
    form.reset()
    toggleEditMode()
  }

  return (
    <section
      aria-labelledby="titulo-perfil"
      className="flex flex-col gap-5 rounded-xl border bg-card p-6"
    >
      <div className="grid gap-0.5">
        <h2 id="titulo-perfil" className="text-base font-semibold">
          Mi perfil
        </h2>
        <p className="text-sm text-muted-foreground">
          Así te ven los demás en los movimientos que registras.
        </p>
      </div>
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          {editMode ? (
            <>
              <FormField
                control={form.control}
                name="full_name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nombre completo</FormLabel>
                    <FormControl>
                      <Input
                        type="text"
                        autoComplete="name"
                        {...field}
                        // Sin nombre el valor es undefined: "" mantiene el input controlado
                        value={field.value ?? ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Correo electrónico</FormLabel>
                    <FormControl>
                      <Input type="email" autoComplete="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          ) : (
            // Sin campos que editar no hay <label>: un <label for> sin control
            // asociado es un error de accesibilidad
            <dl className="flex flex-col gap-4">
              <div className="grid gap-2">
                <dt className="text-sm leading-none font-medium">
                  Nombre completo
                </dt>
                <dd
                  className={cn(
                    "py-2 truncate max-w-sm",
                    !nombre && "text-muted-foreground",
                  )}
                >
                  {nombre || "Sin nombre"}
                </dd>
              </div>
              <div className="grid gap-2">
                <dt className="text-sm leading-none font-medium">
                  Correo electrónico
                </dt>
                <dd className="py-2 truncate max-w-sm">{correo}</dd>
              </div>
            </dl>
          )}

          {editMode && cambiaCorreo && (
            <FormField
              control={form.control}
              name="current_password"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>Contraseña actual</FormLabel>
                  <FormControl>
                    <PasswordInput
                      required
                      placeholder="••••••••"
                      autoComplete="current-password"
                      aria-invalid={fieldState.invalid}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          <div className="flex gap-3">
            {editMode ? (
              <>
                <LoadingButton
                  type="submit"
                  loading={mutation.isPending}
                  disabled={!form.formState.isDirty}
                >
                  Guardar
                </LoadingButton>
                <Button
                  type="button"
                  variant="outline"
                  onClick={onCancel}
                  disabled={mutation.isPending}
                >
                  Cancelar
                </Button>
              </>
            ) : (
              <Button type="button" onClick={toggleEditMode}>
                Editar
              </Button>
            )}
          </div>
        </form>
      </Form>
    </section>
  )
}

export default UserInformation
