# App de la congregación

Reuniones, asignaciones, informes, territorios, salidas y anuncios en un solo lugar.

| Carpeta | Qué es |
|---|---|
| [`frontend/`](frontend/README.md) | Las pantallas: React y Vite |
| [`backend/`](backend/README.md) | El servidor (`/api`), la base de datos y las pruebas: Node, Express y MySQL |
| [`docs/`](docs/plan.md) | Plan a futuro |

Son dos proyectos independientes: cada uno tiene sus dependencias, sus comandos y su README. Solo se hablan por `/api`.

## Arrancar

Hace falta Node 24 o más nuevo y XAMPP instalado (solo se usan sus programas de MySQL, no su base).

```powershell
npm run instalar
npm run dev
```

Abrí <http://localhost:5173>. La primera vez se crean `backend/.env` con claves al azar, la base y las tablas.
`Ctrl+C` cierra todo, incluida la base.
