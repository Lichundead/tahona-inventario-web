import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"

import { type CargaInicialResumen, ProductosService } from "@/client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingButton } from "@/components/ui/loading-button"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

// Carga del catálogo y su stock inicial desde la plantilla de Excel. Primero
// revisa el archivo sin guardar; si no hay errores, se confirma y se guarda todo
// o nada. Solo la ve el superusuario (la API responde 403 a los demás)
const CargaInicial = () => {
  const [archivo, setArchivo] = useState<File | null>(null)
  const [resumen, setResumen] = useState<CargaInicialResumen | null>(null)
  const [entrada, setEntrada] = useState(0) // cambiarla vacía el input de archivo
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  const subir = async (confirmar: boolean) =>
    (
      await ProductosService.cargarPlantilla({
        body: { archivo: archivo as File },
        query: { confirmar },
      })
    ).data

  const revisar = useMutation({
    mutationFn: () => subir(false),
    onSuccess: setResumen,
    onError: handleError.bind(showErrorToast),
  })

  const cargar = useMutation({
    mutationFn: () => subir(true),
    onSuccess: (r) => {
      if (!r.guardado) {
        setResumen(r)
        return
      }
      showSuccessToast(
        `Se cargaron ${r.productos} productos y ${r.lotes} lotes`,
      )
      setArchivo(null)
      setResumen(null)
      setEntrada((n) => n + 1)
      queryClient.invalidateQueries()
    },
    onError: handleError.bind(showErrorToast),
  })

  const errores = resumen?.errores ?? []

  return (
    <section
      aria-labelledby="titulo-carga"
      className="flex flex-col gap-4 rounded-xl border bg-card p-6"
    >
      <div className="grid gap-0.5">
        <h2 id="titulo-carga" className="text-base font-semibold">
          Carga inicial de productos
        </h2>
        <p className="text-sm text-muted-foreground">
          Llena la plantilla con los productos y el stock que hay hoy, y súbela.
          Borra las filas de ejemplo antes. Los productos que ya existen en la
          app se rechazan.
        </p>
      </div>

      <Button variant="outline" asChild className="w-fit">
        <a href="/assets/plantilla_carga_inicial.xlsx" download>
          <Download className="mr-2" />
          Descargar plantilla
        </a>
      </Button>

      <div className="grid gap-2">
        <Label htmlFor="archivo-carga">Plantilla llena (.xlsx)</Label>
        <Input
          key={entrada}
          id="archivo-carga"
          type="file"
          accept=".xlsx"
          // Si cambiara durante la revisión, el resumen sería de otro archivo
          disabled={revisar.isPending || cargar.isPending}
          onChange={(e) => {
            setArchivo(e.target.files?.[0] ?? null)
            setResumen(null)
          }}
        />
      </div>

      {resumen && errores.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>
            {errores.length === 1
              ? "Hay 1 error. No se guardó nada"
              : `Hay ${errores.length} errores. No se guardó nada`}
          </AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {errores.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {resumen && errores.length === 0 && (
        <Alert>
          <AlertTitle>El archivo está listo</AlertTitle>
          <AlertDescription>
            Se crearán {resumen.productos} productos,{" "}
            {resumen.categorias_nuevas} categorías nuevas y {resumen.lotes}{" "}
            entradas de stock inicial.
          </AlertDescription>
        </Alert>
      )}

      <div className="flex gap-2">
        <LoadingButton
          variant={resumen && errores.length === 0 ? "outline" : "default"}
          disabled={!archivo}
          loading={revisar.isPending}
          onClick={() => revisar.mutate()}
        >
          Revisar archivo
        </LoadingButton>
        {resumen && errores.length === 0 && (
          <LoadingButton
            loading={cargar.isPending}
            onClick={() => cargar.mutate()}
          >
            Cargar al inventario
          </LoadingButton>
        )}
      </div>
    </section>
  )
}

export default CargaInicial
