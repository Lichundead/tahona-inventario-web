import { useSuspenseQuery } from "@tanstack/react-query"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { Suspense } from "react"

import { type UserPublic, UsersService } from "@/client"
import AddUser from "@/components/Admin/AddUser"
import { columns, type UserTableData } from "@/components/Admin/columns"
import { DataTable } from "@/components/Common/DataTable"
import PendingUsers from "@/components/Pending/PendingUsers"
import { Badge } from "@/components/ui/badge"
import useAuth from "@/hooks/useAuth"

function getUsersQueryOptions() {
  return {
    queryFn: async () =>
      (await UsersService.readUsers({ query: { skip: 0, limit: 100 } })).data,
    queryKey: ["users"],
  }
}

export const Route = createFileRoute("/_layout/admin")({
  component: Admin,
  beforeLoad: async () => {
    const { data: user } = await UsersService.readUserMe()
    if (!user.is_superuser) {
      throw redirect({
        to: "/",
      })
    }
  },
  head: () => ({
    meta: [
      {
        title: "Usuarios - Tahona Inventario",
      },
    ],
  }),
})

function UsersTableContent() {
  const { user: currentUser } = useAuth()
  const { data: users } = useSuspenseQuery(getUsersQueryOptions())

  const tableData: UserTableData[] = users.data.map((user: UserPublic) => ({
    ...user,
    isCurrentUser: currentUser?.id === user.id,
  }))

  return <DataTable columns={columns} data={tableData} />
}

function UsersTable() {
  return (
    <Suspense fallback={<PendingUsers />}>
      <UsersTableContent />
    </Suspense>
  )
}

const roles = [
  {
    nombre: "Administrador",
    variante: "default",
    puede:
      "Gestiona productos, categorías y usuarios, registra ajustes y ve todos los informes.",
  },
  {
    nombre: "Usuario",
    variante: "secondary",
    puede: "Registra entradas y salidas y consulta el catálogo y los informes.",
  },
] as const

function Admin() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Usuarios</h1>
          <p className="text-muted-foreground">
            Quién puede entrar a la app y qué puede hacer
          </p>
        </div>
        <AddUser />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {roles.map((rol) => (
          <div
            key={rol.nombre}
            className="flex items-start gap-3 rounded-xl border bg-card px-4 py-4"
          >
            <Badge variant={rol.variante}>{rol.nombre}</Badge>
            <p className="text-sm text-muted-foreground">{rol.puede}</p>
          </div>
        ))}
      </div>
      <section
        aria-label="Lista de usuarios"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <UsersTable />
      </section>
    </div>
  )
}
