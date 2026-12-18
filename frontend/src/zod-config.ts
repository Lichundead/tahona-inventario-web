import { z } from "zod"

// Zod no prueba new Function: la CSP lo bloquea y el navegador lo registra
// como error en cada carga, aunque Zod lo capture. Valida igual sin eso.
// Va en su propio módulo, importado el primero en main.tsx: Zod hace la prueba
// al crear cada z.object, y las rutas los crean al importarse
z.config({ jitless: true })
