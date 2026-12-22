import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"

import {
  type Body_login_login_access_token as AccessToken,
  LoginService,
  type UserPublic,
  UsersService,
} from "@/client"

// Solo mira si hay un token guardado. Si caducó o el usuario ya no está activo,
// la primera petición falla con 401 y main.tsx lleva al login
const isLoggedIn = () => {
  return localStorage.getItem("access_token") !== null
}

// El perfil del usuario actual solo cambia al editarlo en Configuración/Admin o
// al cambiar de sesión (donde se limpia queryClient). 5 minutos de vigencia
// evitan repetir GET /users/me en cada cambio de página o foco de pestaña.
const USER_STALE_MS = 5 * 60 * 1000

const useAuth = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: user } = useQuery<UserPublic | null, Error>({
    queryKey: ["currentUser"],
    queryFn: async () => (await UsersService.readUserMe()).data,
    enabled: isLoggedIn(),
    staleTime: USER_STALE_MS,
  })

  const login = async (data: AccessToken) => {
    const response = await LoginService.loginAccessToken({
      body: data,
    })
    // Limpia cualquier caché previa por si otro usuario usó el mismo navegador
    queryClient.clear()
    // El token JWT se guarda en el navegador y main.tsx lo envía en cada petición
    localStorage.setItem("access_token", response.data.access_token)
  }

  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess: () => {
      navigate({ to: "/" })
    },
    // El error se muestra dentro del formulario de login, no en un aviso
  })

  const logout = async () => {
    // Que el servidor deje de aceptar el token, no solo borrarlo de aquí. Si
    // falla (sin red, o el token ya no valía) se cierra igual en este navegador
    try {
      await LoginService.logout()
    } catch {}
    localStorage.removeItem("access_token")
    queryClient.clear()
    navigate({ to: "/login" })
  }

  return {
    loginMutation,
    logout,
    user,
  }
}

export { isLoggedIn }
export default useAuth
