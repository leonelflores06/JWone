# Plan a futuro

## Qué falta para usarla de verdad

1. **Probarla con la congregación en local** y ajustar puestos, textos y permisos.
2. **Correo:** cuenta SMTP para confirmaciones y recordatorios. En producción es obligatorio.
3. **Google:** el ID de cliente (ver README).
4. **Hosting:** ver abajo.
5. **Respaldos** diarios de la base, y probar que se puedan restaurar.
6. **Privacidad:** se guardan nombres, contactos, informes y direcciones de territorios. Antes de abrirla, definir quién responde por los datos y cuánto se conservan.

## Hosting

Netlify sirve la web, pero la API queda siempre encendida (envía correos) y la base necesita procedimientos, triggers y eventos. Entonces:

| Parte | Dónde |
|---|---|
| Web | Netlify, con una regla que redirige `/api/*` a la API. Así todo queda en un dominio y la sesión funciona |
| API | Un servicio que mantenga Node encendido |
| Base | MySQL o MariaDB con eventos y rutinas, idealmente en la misma región que la API |

Sobre las bases, revisado en diciembre de 2026:

- **Neon no sirve:** es PostgreSQL. Habría que reescribir toda la parte SQL.
- **PlanetScale no sirve:** [no admite procedimientos, triggers ni eventos](https://planetscale.com/docs/vitess/mysql-compatibility.md).
- **Aiven para MySQL:** [permite encender los eventos](https://aiven.io/docs/products/mysql/reference), pero [ya no ofrece planes gratis nuevos](https://aiven.io/docs/products/mysql/concepts/mysql-free-tier).
- **Railway:** corre [MySQL con volumen propio](https://docs.railway.com/databases/mysql) y también puede alojar la API. Los respaldos hay que resolverlos aparte.

Antes de contratar, correr `npm run bd:migrar` contra una prueba del proveedor: crea todo o dice qué no permite. Suele hacer falta `log_bin_trust_function_creators=1` y `event_scheduler=ON`.

Más simple todavía: `npm run build` y `npm start` en un solo servicio, sin Netlify, porque la API también sirve la web.

Variables para producción: `NODE_ENV=production`, `URL_WEB` con `https`, `DB_SSL`, `PROXIES_CONFIABLES` según los intermediarios que haya, `SMTP_*`, y sin `CORREOS_PRUEBA`.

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
