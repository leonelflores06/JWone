#!/bin/sh
# Arranque en un servidor: pone la base al día y abre la app.
# Si la migración falla no arranca, y el servidor deja andando la versión anterior.
set -e
node scripts/migrar.ts
# La clave de administración es solo para migrar: la app sigue sin ella, con el usuario limitado.
DB_CLAVE="$(node -e "import('./src/clave-app.ts').then((m) => process.stdout.write(m.claveApp() ?? ''))")"
export DB_CLAVE
exec env -u DB_ADMIN_CLAVE node --max-old-space-size=256 src/servidor.ts
