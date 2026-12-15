// Solo el número entra en el bundle; se sube a mano antes de cada versión (ver
// deployment.md)
import { version } from "../../../package.json"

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
