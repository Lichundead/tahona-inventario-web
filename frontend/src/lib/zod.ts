import { z } from "zod"

// Zod no prueba new Function: la CSP lo bloquea y el navegador lo registra
// como error en cada carga, aunque Zod lo capture. Valida igual sin eso.
// Importar z desde este módulo garantiza que jitless se active antes del primer
// z.object() sin arrastrar Zod a las páginas sin formularios (Dashboard/Informes).
z.config({ jitless: true })

export { z }
