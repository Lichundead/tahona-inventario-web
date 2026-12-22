// Pone el tema antes del primer pintado: ThemeProvider llega con el bundle y
// hasta entonces la página se veía clara. Va en un archivo porque la CSP bloquea
// los scripts inline. El navegador lo guarda un año: si cambia, renómbralo (-v2)
const tema = localStorage.getItem("vite-ui-theme") || "dark"
const oscuro = matchMedia("(prefers-color-scheme: dark)").matches
document.documentElement.classList.add(
  tema === "system" ? (oscuro ? "dark" : "light") : tema,
)
