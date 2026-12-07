import { AxiosError } from "axios"

// Saca el texto del campo detail de un error de FastAPI. Si detail es una lista
// (errores de validación de Pydantic), toma el primero
export function extractErrorMessage(err: Error): string {
  if (err instanceof AxiosError) {
    const errDetail = (err.response?.data as any)?.detail
    if (Array.isArray(errDetail) && errDetail.length > 0) {
      return errDetail[0].msg
    }
    if (typeof errDetail === "string") {
      return errDetail
    }
    return err.message
  }
  return "Algo salió mal. Inténtalo de nuevo."
}

// Se usa como handleError.bind(showErrorToast) para mostrar el error de la API en
// un mensaje emergente
export const handleError = function (this: (msg: string) => void, err: Error) {
  const errorMessage = extractErrorMessage(err)
  this(errorMessage)
}

export const getInitials = (name: string): string => {
  return name
    .split(" ")
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase()
}
