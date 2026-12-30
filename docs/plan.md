# Plan a futuro

## Qué falta para usarla de verdad

1. **Probarla con la congregación en local** y ajustar puestos, textos y permisos.
2. **Correo:** cuenta de Brevo o SMTP para confirmaciones y recordatorios.
3. **Google:** el ID de cliente (ver README).
4. **Hosting:** ver abajo.
5. **Respaldos** diarios de la base, y probar que se puedan restaurar.
6. **Privacidad:** se guardan nombres, contactos, informes y direcciones de territorios. Antes de abrirla, definir quién responde por los datos y cuánto se conservan.

## Publicarla

Una sola imagen (`Dockerfile`) compila el front y el back la entrega junto con `/api`, así todo queda en un dominio. Al arrancar aplica las migraciones; si fallan, no arranca. Sirve en Railway o en cualquier servidor con Docker, más una base MariaDB.

| Variable | Valor |
|---|---|
| `DB_HOST`, `DB_PUERTO`, `DB_NOMBRE` | Los de la base, por red privada |
| `DB_ADMIN_USUARIO`, `DB_ADMIN_CLAVE` | Solo para migrar. La app corre sin esa clave |
| `DB_USUARIO` | Usuario limitado de la app. Se crea solo; sin `DB_CLAVE`, su clave se deriva de la otra |
| `URL_WEB` | La dirección pública, con `https://` |
| `PROXIES_CONFIABLES` | Cuántos intermediarios hay delante. Mal puesto, los límites por IP no sirven |
| `CUOTA_ARCHIVOS_MB` | Menos que el disco de la base |
| `BREVO_CLAVE`, `CORREO_DESDE` | Para enviar correos. Sin eso nadie puede confirmar una cuenta nueva |
| `ADMINS_GENERALES` | Correos, separados por coma, de quienes administran todas las congregaciones. La cuenta tiene que existir y estar confirmada. Es la única forma de dar o sacar ese poder |
| `GOOGLE_CLIENT_ID` | Opcional |

**Publicada** en https://jwone-production.up.railway.app (Railway, región Virginia, rama `railway`: cada push se publica solo).

- App: `PROXIES_CONFIABLES=2`, comprobado mirando la IP en `accesos`. `PORT=3000`. `DB_HOST` y `DB_ADMIN_CLAVE` son referencias al servicio de la base.
- Base: `mariadb:13.1.2`, sin dirección pública. Arranca con `docker-entrypoint.sh mariadbd --event-scheduler=ON --performance-schema=OFF --skip-name-resolve --innodb-buffer-pool-size=48M --innodb-log-file-size=32M --innodb-log-buffer-size=4M --aria-pagecache-buffer-size=8M --key-buffer-size=2M --max-connections=40 --max-allowed-packet=64M --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci`.
- **No hay respaldos:** el plan gratis no los incluye.

La base necesita `event_scheduler=ON`. En Railway, plan gratis: US$5 de consumo por mes, 0,5 GB de disco, y SMTP bloqueado. Si se gasta el crédito, la app se detiene hasta el mes siguiente.

Por qué no otros, revisado en diciembre de 2026: Cloudflare y Neon obligan a reescribir la base; [PlanetScale](https://planetscale.com/docs/vitess/mysql-compatibility.md) no admite procedimientos ni eventos; Oracle pide tarjeta. DonWeb se paga en pesos y es el paso siguiente si queda chico.

## Aplicación para celular

La API ya acepta sesiones por token (`x-cliente: movil`). Dos caminos:

1. **Instalar la web** desde el navegador: ya tiene el manifiesto con nombre e ícono.
2. **App de tienda:** un proyecto aparte que usa la misma API. Las notificaciones al teléfono saldrían de la tabla `notificaciones`.

## Ideas anotadas

- Territorios: cargar los archivos, procesarlos y descargarlos (`territorios` ya admite un archivo por número).
- Asignación y devolución de territorios, con historial.
- Aviso al hermano asignado con botón "No puedo".
- Sugerir a quién asignar según cuánto hace que no le toca.
- Exportar el programa a PDF para imprimir o compartir.
