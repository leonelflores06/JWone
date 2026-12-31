# Base de datos

MySQL/MariaDB. Una tabla por concepto y todo cuelga de `congregaciones`, así que varias congregaciones conviven sin mezclarse.

```mermaid
erDiagram
  usuarios ||--o{ membresias : tiene
  congregaciones ||--o{ membresias : agrupa
  roles ||--o{ membresias : define
  membresias ||--o{ membresias_permisos : "permisos extra"
  membresias |o--o| personas : "es"
  congregaciones ||--o{ personas : lista
  congregaciones ||--o{ semanas : calendario
  semanas ||--o{ reuniones : contiene
  semanas ||--o| limpieza_turnos : limpia
  grupos_limpieza ||--o{ limpieza_turnos : rota
  areas ||--o{ puestos : agrupa
  reuniones ||--o{ asignaciones : cubre
  puestos ||--o{ asignaciones : puesto
  personas ||--o{ asignaciones : asignado
  puestos ||--o{ puestos_autorizados : habilita
  personas ||--o{ puestos_autorizados : "puede hacer"
  asignaciones ||--o| asignaciones_automaticas : "la puso la app"
  congregaciones ||--o{ meses_cargados : "mes completo"
  reuniones ||--o{ reunion_partes : programa
  reuniones ||--o{ reunion_materiales : sonido
  archivos ||--o{ archivos_movimientos : registra
  personas ||--o{ informes : entrega
  zonas ||--o{ territorios : agrupa
  territorios ||--o{ territorio_cambios : corrige
  territorios ||--o{ salidas_predicacion : trabaja
  importaciones ||--o{ importacion_filas : lee
  importaciones ||--o{ importacion_partes : "títulos, canciones y bajas"
```

## Ideas que conviene conocer

- **Persona y usuario son cosas distintas.** `personas` es quien figura en la lista; `usuarios` es quien tiene cuenta. Se puede asignar a alguien sin cuenta y enlazarlo después sin perder nada (`sp_vincular_persona`).
- **El calendario se arma solo.** Se generan 12 semanas por adelantado con los días de `congregacion_dias_reunion`. Lo que se corrigió a mano no se pisa.
- **Los puestos son datos.** Agregar uno o cambiar cuántos hermanos lleva se hace en la app.
- **El sonido se arma solo.** `puestos_autorizados` tiene una fila por hermano y tarea que puede hacer (sin fila, no puede): es una sola tabla para todas las congregaciones. Con `sonido_ajustes.automatico` prendido, `src/reparto.ts` completa el mes cuando `meses_cargados` tiene los dos días de reunión. `asignaciones_automaticas` distingue lo que puso la app de lo cargado a mano, que no se toca.
- **Los roles también.** `roles_permisos` dice qué puede cada rol; `membresias_permisos` guarda las excepciones.
- **Mapas y anuncios se guardan en la base**, en partes de 256 KB. El material de sonido va a un bucket privado (`src/deposito.ts`), en `material/<congregación>/<código al azar>`; la ruta de cada uno está en `archivos_movimientos`. Sin las variables `AWS_*` también va a la base.

## Trazabilidad

Cada alta, cambio o baja de las tablas de negocio lo registra un trigger en `auditoria`: quién, cuándo, desde dónde, qué había y qué quedó. El usuario de la app no puede modificar ese historial. Las claves y los códigos no se copian. Hoy el historial no se borra nunca: hay que decidir cuánto tiempo conservarlo. `accesos` guarda los inicios de sesión.

`archivos_movimientos` anota cada subida, descarga, borrado y fallo del material de sonido: quién, cuándo, qué archivo y de qué reunión. Tampoco se puede modificar. Una `subida_iniciada` sin `subida` ni `subida_fallida` de la misma `peticion` es una subida que se cortó.

Los triggers se generan solos al migrar. Una tabla nueva se agrega a la lista `AUDITADAS` de `scripts/migrar.ts`.

## Tareas automáticas (eventos)

| Evento | Cada | Qué hace |
|---|---|---|
| `ev_generar_semanas` | 6 h | Completa las próximas 12 semanas y la rotación de limpieza |
| `ev_recordatorios` | 1 h | Recordatorios de informe y de asignaciones |
| `ev_mantenimiento` | 12 h | Métricas del día y limpieza de datos vencidos |

Los eventos dejan los correos en `correos_cola` y la API los envía. Si el correo falla, se reintenta.
