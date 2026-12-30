# Backend

Servidor de la app: Node, Express y MySQL. Todo responde bajo `/api`.

| Comando | Qué hace |
|---|---|
| `npm install` | Instala |
| `npm run dev` | Base, migraciones y servidor en <http://localhost:3000>, con recarga al guardar |
| `npm test` | Pruebas contra una base aparte (`jw_prueba`) |
| `npm run tipos` | Revisa los tipos |
| `npm run bd:migrar` | Aplica migraciones y rutinas |
| `npm run bd:demo` | Carga una congregación de ejemplo, con la app abierta |
| `npm start` | Solo el servidor. Si existe `../frontend/dist` (o `CARPETA_WEB`), también entrega la web |

La configuración está en `.env`, que se crea solo la primera vez a partir de `.env.example`. **No se sube a ningún lado:** tiene las claves.
Cuentas de ejemplo: `admin@demo.test`, `anciano@demo.test`, `siervo@demo.test` y `hermana@demo.test`. La clave es `DEMO_CLAVE` en `.env`.

## Ver la base con SQLyog

Con la app abierta, conexión nueva:

| Dato | Valor |
|---|---|
| Host | `127.0.0.1` |
| Puerto | `3307` |
| Usuario | `root` |
| Clave | `DB_ADMIN_CLAVE` del archivo `.env` |
| Base | `jw` |

Lo que cambies desde ahí también queda en la tabla `auditoria`, con el usuario de MySQL como origen.
Los cambios de estructura van en un archivo nuevo de `db/migraciones`, no a mano: así se repiten igual en el servidor.

## Correos y Google

Sin configurar nada, los correos no salen: se ven en <http://localhost:5173/correos-prueba>.

- **Correo:** completá `BREVO_CLAVE` (o `SMTP_*`) y `CORREO_DESDE` en `.env`. Los textos se editan en la tabla `correo_plantillas`.
- **Google:** creá un ID de cliente OAuth "Aplicación web" en <https://console.cloud.google.com>, con `http://localhost:5173` como origen autorizado, y pegalo en `GOOGLE_CLIENT_ID`. El botón aparece solo.

## Carpetas

- `src/rutas/`: una ruta por tema.
- `db/`: migraciones y rutinas SQL. [Cómo está armada la base](docs/base-de-datos.md).
- `scripts/`: base local, migraciones, ejemplo y pruebas.
- `test/`: pruebas.
- `var/`: base local y correos de prueba. No se sube ni se copia.
