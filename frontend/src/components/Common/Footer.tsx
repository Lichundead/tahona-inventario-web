// deploy.yml la toma de la etiqueta de git al compilar (ver despliegue.md en el repo privado de documentación)
const version = import.meta.env.VITE_APP_VERSION || "dev"

export function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="border-t py-4 px-6">
      <p className="text-muted-foreground text-sm">
        Tahona Pastelería · Inventario de bodega · {currentYear} · versión{" "}
        {version}
      </p>
    </footer>
  )
}
