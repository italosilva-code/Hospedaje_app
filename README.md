# 🏨 Hospedaje App — Control de ocupación e ingresos

Aplicación web para administrar un hospedaje familiar real en Pucallpa, Perú. Permite ver de un vistazo qué habitaciones están ocupadas hoy, registrar pagos por días (alquiler diario o mensual) y consultar los ingresos de cada mes.

La uso en producción con mi familia: mis padres la abren desde el celular para manejar el día a día del negocio.

https://hospedaje.italferzzz.workers.dev/

<img width="407" height="590" alt="image" src="https://github.com/user-attachments/assets/7a4158b9-8b8e-4557-85e4-9f189d8dafe4" />
<img width="383" height="551" alt="image" src="https://github.com/user-attachments/assets/cf968c26-869e-44fb-91ee-9ca36031d24d" />
<img width="417" height="598" alt="image" src="https://github.com/user-attachments/assets/d4500d03-15ba-439c-b485-acfb3f4c5fc8" />




---

## ✨ Funcionalidades

- **Habitaciones hoy:** tablero con las 13 habitaciones; verde = libre, rojo = ocupada, más un contador de ocupación (ej. `5/13`).
- **Registro de pagos:** al tocar una habitación se abre un calendario mensual para seleccionar los días y registrar el monto cobrado.
- **Ingresos del mes:** selector de mes y año, total mensual destacado y lista de pagos con habitación, monto y fecha de registro.
- **Corrección de errores:** eliminar un pago mal registrado (con confirmación) libera automáticamente sus días en el calendario y actualiza los totales.
- **Acceso protegido** con clave para que solo la familia pueda usarla.
- **Diseño mobile-first**, pensado para usuarios no técnicos.

## 🛠️ Tecnologías

| Capa | Tecnología |
|---|---|
| Frontend | HTML, CSS y JavaScript (vanilla) |
| Backend / API | Cloudflare Workers |
| Base de datos | Cloudflare D1 (SQLite serverless) |
| Despliegue | Wrangler CLI |

**¿Por qué Cloudflare Workers + D1?** La primera versión usaba Node.js + SQLite y luego probé Render + Neon (Postgres), pero en el plan gratuito el servidor se "dormía" y tardaba en abrir. Con Workers la app responde al instante, sin costo y sin servidor que mantener.

## 🧱 Arquitectura

```
Navegador (celular)
      │  fetch / JSON
      ▼
Cloudflare Worker  ── API REST (habitaciones, pagos, ingresos)
      │  SQL
      ▼
Cloudflare D1 (tablas de pagos y días ocupados)
```

## 🚀 Cómo ejecutarlo localmente

Requisitos: Node.js 18+ y una cuenta de Cloudflare.

```bash
git clone https://github.com/TU-USUARIO/hospedaje-app.git
cd hospedaje-app
npm install
npx wrangler login
npx wrangler d1 create hospedaje-db          # copia el database_id en wrangler.toml
npx wrangler d1 execute hospedaje-db --local --file=schema.sql
npx wrangler dev
```

Para desplegar:

```bash
npx wrangler d1 execute hospedaje-db --remote --file=schema.sql
npx wrangler secret put CLAVE_APP            # nunca guardes la clave en el código
npx wrangler deploy
```

## 📚 Lo que aprendí

- Diseñar una app a partir de las necesidades reales de usuarios no técnicos (mis padres).
- Pasar de prototipo a app con base de datos y API REST.
- Comparar opciones de hosting (Render, Neon, Cloudflare) y elegir según rendimiento y costo.
- Mantener la consistencia de datos: al borrar un pago se liberan sus días en la misma operación.

## 🗺️ Próximas mejoras

- [ ] Respaldos automáticos de la base de datos
- [ ] Reporte de ocupación mensual (% por habitación)
- [ ] Exportar ingresos a Excel/PDF

---

Hecho por **Italo Fernando Silva Reyes** — estudiante de Ingeniería de Sistemas (UTP).
