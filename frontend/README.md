# Frontend

Pantallas de la app: React, React Router y Vite, con CSS propio.

| Comando | Qué hace |
|---|---|
| `npm install` | Instala |
| `npm run dev` | Abre <http://localhost:5173> con recarga al guardar. Necesita el backend andando |
| `npm run tipos` | Revisa los tipos |
| `npm run build` | Deja la versión final en `dist/` |

## Cambiar el diseño

- **Colores, tamaños, redondeos y velocidad de las animaciones:** `src/estilo-variables.css`. Arriba está el tema claro y abajo solo lo que cambia en el oscuro y en el modo simple.
- **Animaciones:** todas juntas al final de `src/estilo.css`. No corren si el dispositivo pide menos movimiento, y en modo simple son mínimas.
- **Logo:** `public/logo.webp`.

## Carpetas

- `src/paginas/`: una pantalla por archivo.
- `src/ui.tsx`: botones, campos, diálogos y demás piezas.
- `src/tema.tsx` y `public/tema.js`: modo claro, oscuro o automático. El segundo corre antes de dibujar para que no parpadee.
- `src/api.ts`: pedidos al backend.

## Conexión con el backend

La web siempre pide a `/api` en su mismo dominio; la sesión depende de eso. Al desarrollar, Vite lo pasa a `http://127.0.0.1:3000` (se cambia con la variable `API_URL`). Publicada aparte, el hosting tiene que redirigir `/api/*` al backend y todo lo demás a `index.html`.
