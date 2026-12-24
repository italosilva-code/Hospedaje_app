# Hospedaje (Cloudflare Workers + D1)

App web para controlar la ocupación y los ingresos de las habitaciones de un hospedaje. La usan los padres del autor desde el celular, con datos reales. Es también proyecto de portafolio. Idioma de la interfaz y de los textos: español (Perú).

## Cómo está hecha
- `src/worker.js`: Worker de Cloudflare. Maneja solo las rutas `/api/...` (login, estado, días, pagos, estadísticas). Todo lo demás lo sirve Cloudflare como archivos estáticos.
- `src/repo-d1.js`: todas las consultas a la base D1 (SQLite). Si hay que tocar la base, es aquí.
- `src/comun.js`: lista y orden de habitaciones, validaciones de fechas y errores.
- `public/`: interfaz en HTML, CSS y JavaScript puro, sin librerías ni build. `public/_headers` tiene las cabeceras de seguridad. `public/calculadora.js` es la lógica de la calculadora del monto (sin `eval`).
- `wrangler.toml`: configuración. El binding de la base se llama `DB` (el código lo espera con ese nombre).
- `test/api.test.js`: 18 pruebas que arrancan `wrangler dev` en local con una base temporal. `test/calculadora.test.js`: 4 pruebas de la calculadora, sin servidor.

## Reglas de negocio (no romper)
- Dinero en céntimos (enteros). Fechas como texto `AAAA-MM-DD`, zona horaria America/Lima.
- Un pago cuenta en el mes en que se REGISTRA, no en el de los días que cubre.
- Una habitación no puede tener dos pagos vigentes el mismo día: lo garantiza el índice único parcial `un_dia_activo` en `pago_dias`.
- Eliminar un pago no lo borra: se marca `anulado_en` y sus días pasan a `activo = 0`.
- Nombre y DNI del inquilino son opcionales (`NULL` si no hay). El DNI es dato personal: nunca en logs ni en mensajes de error, y solo lo devuelve el detalle de un pago.
- Pagos y totales siempre del más reciente al más antiguo.
- Interfaz: habitaciones solo con su número, verde = libre hoy, rojo = ocupada hoy. Orden: 9, 10, 1/2, 3, 4, 5/6, 7, 8, 11, 12, 13. No agregar textos de más ni la palabra "Registrado" en la lista de ingresos.

## Cuidado: la base de producción tiene datos reales
- Las tablas se crean con `CREATE TABLE IF NOT EXISTS`. **Eso NO modifica tablas que ya existen.** Si un cambio necesita una columna o tabla nueva, hay que escribir una migración (`ALTER TABLE ...`) y ejecutarla contra la base real con `npx wrangler d1 execute hospedaje --remote --command "..."`. Avisar al usuario ANTES de ejecutarla y pedirle confirmación.
- Nunca borrar ni vaciar datos de producción. No usar `--remote` sin que el usuario lo apruebe.
- Antes de un cambio de esquema, sugerir un respaldo: `npx wrangler d1 export hospedaje --remote --output=respaldo.sql`.
- Cada `git push` a `main` despliega a la app real (Workers Builds). Preferir trabajar en una rama y avisar antes de unir a `main`.

## Variables y secretos
- `APP_PASSWORD` es un secreto de Cloudflare (`npx wrangler secret put APP_PASSWORD`). Nunca ponerla en el código ni en archivos del repositorio. Para pruebas locales va en `.dev.vars` (ignorado por git).
- `HOY_PRUEBA` y `PERMITIR_VACIAR` existen solo para las pruebas automáticas. NUNCA definirlas en producción.
- El `database_id` de `wrangler.toml` no es secreto.

## Comandos
- `npm run dev`: servidor local con una base de prueba separada (necesita `.dev.vars` con `APP_PASSWORD=...`).
- `npm test`: pruebas. La primera arrancada de `wrangler dev` puede tardar un par de minutos.
- `npx wrangler deploy`: publicar a mano (normalmente lo hace la conexión con GitHub).
- En la computadora del autor, si `npm` o `wrangler` fallan por certificados (antivirus), en PowerShell: `$env:NODE_OPTIONS="--use-system-ca"`.

## Cómo trabajar aquí
- Explicar los cambios en español sencillo; el autor está aprendiendo backend.
- Cambios pequeños y revisables. Correr `npm test` antes de dar algo por terminado.
- Si un error de la base se oculta tras un mensaje genérico, registrarlo con `console.error` para verlo con `npx wrangler tail`.
