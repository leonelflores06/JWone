-- Esquema base. Compatible con MariaDB 10.4+ y MySQL 8.
-- Todas las fechas con hora se guardan en UTC. Los borrados son lógicos salvo donde se indica.

-- ============ Cuentas ============
CREATE TABLE usuarios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  apellido VARCHAR(80) NOT NULL,
  correo VARCHAR(190) NOT NULL,
  telefono VARCHAR(30) NULL,
  password_hash VARCHAR(255) NULL COMMENT 'NULL si solo entra con Google',
  correo_verificado_en DATETIME NULL,
  estado ENUM('activo','suspendido') NOT NULL DEFAULT 'activo',
  ultimo_acceso_en DATETIME NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_usuarios_correo (correo)
) ENGINE=InnoDB;

CREATE TABLE usuario_identidades (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  proveedor ENUM('google') NOT NULL,
  sujeto VARCHAR(190) NOT NULL COMMENT 'Identificador estable que entrega el proveedor',
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_identidad (proveedor, sujeto),
  UNIQUE KEY uq_identidad_usuario (usuario_id, proveedor),
  CONSTRAINT fk_identidad_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE usuario_preferencias (
  usuario_id BIGINT UNSIGNED PRIMARY KEY,
  modo_simple TINYINT(1) NOT NULL DEFAULT 0,
  tamano_texto ENUM('normal','grande','muy_grande') NOT NULL DEFAULT 'normal',
  recibir_correos TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Recordatorios; los correos de seguridad salen siempre',
  CONSTRAINT fk_pref_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE usuario_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('verificar_correo','restablecer_clave') NOT NULL,
  token_hash CHAR(64) NOT NULL,
  vence_en DATETIME NOT NULL,
  usado_en DATETIME NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_token (token_hash),
  KEY ix_token_usuario (usuario_id, tipo),
  CONSTRAINT fk_token_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE sesiones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  agente VARCHAR(255) NULL,
  ip VARCHAR(45) NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_uso_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  vence_en DATETIME NOT NULL,
  revocada_en DATETIME NULL,
  UNIQUE KEY uq_sesion (token_hash),
  KEY ix_sesion_usuario (usuario_id),
  KEY ix_sesion_vence (vence_en),
  CONSTRAINT fk_sesion_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE accesos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NULL,
  correo VARCHAR(190) NULL,
  metodo ENUM('clave','google','enlace') NOT NULL,
  resultado ENUM('ok','clave_incorrecta','sin_cuenta','sin_verificar','suspendido') NOT NULL,
  ip VARCHAR(45) NULL,
  agente VARCHAR(255) NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_acceso_usuario (usuario_id, creado_en),
  KEY ix_acceso_fecha (creado_en)
) ENGINE=InnoDB;

-- ============ Roles y permisos ============
CREATE TABLE roles (
  id TINYINT UNSIGNED PRIMARY KEY,
  clave VARCHAR(30) NOT NULL UNIQUE,
  nombre VARCHAR(60) NOT NULL,
  nivel TINYINT UNSIGNED NOT NULL COMMENT 'Mayor nivel = más autoridad',
  descripcion VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE permisos (
  id SMALLINT UNSIGNED PRIMARY KEY,
  clave VARCHAR(50) NOT NULL UNIQUE,
  nombre VARCHAR(120) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE roles_permisos (
  rol_id TINYINT UNSIGNED NOT NULL,
  permiso_id SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (rol_id, permiso_id),
  CONSTRAINT fk_rp_rol FOREIGN KEY (rol_id) REFERENCES roles(id),
  CONSTRAINT fk_rp_permiso FOREIGN KEY (permiso_id) REFERENCES permisos(id)
) ENGINE=InnoDB;

-- ============ Congregaciones ============
CREATE TABLE congregaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  ciudad VARCHAR(120) NULL,
  zona_horaria VARCHAR(60) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  desfase_utc_min SMALLINT NOT NULL DEFAULT -180 COMMENT 'Lo actualiza la API según zona_horaria',
  mapa_archivo_id BIGINT UNSIGNED NULL COMMENT 'Foto de los territorios de la pantalla principal',
  activa TINYINT(1) NOT NULL DEFAULT 1,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cong_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE archivos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  uso ENUM('mapa','territorio','material','anuncio') NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  mime VARCHAR(100) NOT NULL,
  tamano INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  subido_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_archivo_cong (congregacion_id, uso),
  CONSTRAINT fk_archivo_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_archivo_usuario FOREIGN KEY (subido_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE archivos_partes (
  archivo_id BIGINT UNSIGNED NOT NULL,
  numero SMALLINT UNSIGNED NOT NULL,
  datos MEDIUMBLOB NOT NULL COMMENT 'Trozos de 256 KB: funciona con cualquier max_allowed_packet',
  PRIMARY KEY (archivo_id, numero),
  CONSTRAINT fk_parte_archivo FOREIGN KEY (archivo_id) REFERENCES archivos(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE congregaciones
  ADD CONSTRAINT fk_cong_mapa FOREIGN KEY (mapa_archivo_id) REFERENCES archivos(id);

CREATE TABLE congregacion_dias_reunion (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('entre_semana','fin_de_semana') NOT NULL,
  dia_semana TINYINT UNSIGNED NOT NULL COMMENT '1 = lunes ... 7 = domingo',
  hora TIME NOT NULL,
  UNIQUE KEY uq_dia (congregacion_id, tipo),
  CONSTRAINT fk_dia_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

CREATE TABLE invitaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  codigo CHAR(10) NOT NULL,
  correo VARCHAR(190) NULL COMMENT 'Si tiene valor, solo sirve para ese correo',
  max_usos SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  usos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  vence_en DATETIME NOT NULL,
  revocada_en DATETIME NULL,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invitacion_codigo (codigo),
  KEY ix_invitacion_cong (congregacion_id),
  CONSTRAINT fk_inv_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_inv_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE membresias (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  usuario_id BIGINT UNSIGNED NOT NULL,
  rol_id TINYINT UNSIGNED NOT NULL,
  estado ENUM('activa','baja') NOT NULL DEFAULT 'activa',
  invitacion_id BIGINT UNSIGNED NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_membresia (congregacion_id, usuario_id),
  KEY ix_membresia_usuario (usuario_id),
  CONSTRAINT fk_mem_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_mem_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_mem_rol FOREIGN KEY (rol_id) REFERENCES roles(id),
  CONSTRAINT fk_mem_inv FOREIGN KEY (invitacion_id) REFERENCES invitaciones(id)
) ENGINE=InnoDB;

CREATE TABLE membresias_permisos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  membresia_id BIGINT UNSIGNED NOT NULL,
  permiso_id SMALLINT UNSIGNED NOT NULL,
  concedido_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mp (membresia_id, permiso_id),
  CONSTRAINT fk_mp_membresia FOREIGN KEY (membresia_id) REFERENCES membresias(id),
  CONSTRAINT fk_mp_permiso FOREIGN KEY (permiso_id) REFERENCES permisos(id),
  CONSTRAINT fk_mp_usuario FOREIGN KEY (concedido_por) REFERENCES usuarios(id)
) ENGINE=InnoDB COMMENT='Permisos excepcionales, además de los del rol';

-- ============ Personas ============
CREATE TABLE grupos_limpieza (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  orden SMALLINT UNSIGNED NOT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  KEY ix_grupo_cong (congregacion_id, orden),
  CONSTRAINT fk_grupo_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

CREATE TABLE grupos_predicacion (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  orden SMALLINT UNSIGNED NOT NULL,
  encargado_id BIGINT UNSIGNED NULL,
  auxiliar_id BIGINT UNSIGNED NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  KEY ix_gpred_cong (congregacion_id, orden),
  CONSTRAINT fk_gpred_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

CREATE TABLE personas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  membresia_id BIGINT UNSIGNED NULL COMMENT 'NULL = todavía no tiene cuenta',
  nombre VARCHAR(160) NOT NULL,
  tipo_publicador ENUM('publicador','precursor_auxiliar','precursor_regular') NOT NULL DEFAULT 'publicador',
  grupo_limpieza_id BIGINT UNSIGNED NULL,
  grupo_predicacion_id BIGINT UNSIGNED NULL,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_persona_membresia (membresia_id),
  KEY ix_persona_cong (congregacion_id, activa, nombre),
  CONSTRAINT fk_persona_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_persona_mem FOREIGN KEY (membresia_id) REFERENCES membresias(id),
  CONSTRAINT fk_persona_grupo FOREIGN KEY (grupo_limpieza_id) REFERENCES grupos_limpieza(id),
  CONSTRAINT fk_persona_gpred FOREIGN KEY (grupo_predicacion_id) REFERENCES grupos_predicacion(id)
) ENGINE=InnoDB COMMENT='Hermanos de la congregación, tengan cuenta o no';

ALTER TABLE grupos_predicacion
  ADD CONSTRAINT fk_gpred_encargado FOREIGN KEY (encargado_id) REFERENCES personas(id),
  ADD CONSTRAINT fk_gpred_auxiliar FOREIGN KEY (auxiliar_id) REFERENCES personas(id);

-- ============ Semanas y reuniones ============
CREATE TABLE semanas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  fecha_inicio DATE NOT NULL COMMENT 'Siempre lunes',
  tipo ENUM('normal','visita','asamblea','sin_reunion') NOT NULL DEFAULT 'normal',
  nota VARCHAR(255) NULL,
  UNIQUE KEY uq_semana (congregacion_id, fecha_inicio),
  CONSTRAINT fk_semana_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

CREATE TABLE reuniones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  semana_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('entre_semana','fin_de_semana') NOT NULL,
  fecha DATE NOT NULL,
  hora TIME NOT NULL,
  estado ENUM('programada','cancelada') NOT NULL DEFAULT 'programada',
  motivo VARCHAR(255) NULL,
  tema VARCHAR(200) NULL COMMENT 'Lectura semanal o tema del discurso público',
  canciones VARCHAR(60) NULL,
  ajustada TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = cambiada a mano; no la pisa el calendario automático',
  UNIQUE KEY uq_reunion (semana_id, tipo),
  KEY ix_reunion_fecha (congregacion_id, fecha),
  CONSTRAINT fk_reunion_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_reunion_semana FOREIGN KEY (semana_id) REFERENCES semanas(id)
) ENGINE=InnoDB;

-- ============ Asignaciones ============
CREATE TABLE areas (
  id TINYINT UNSIGNED PRIMARY KEY,
  clave VARCHAR(30) NOT NULL UNIQUE,
  nombre VARCHAR(60) NOT NULL,
  orden TINYINT UNSIGNED NOT NULL
) ENGINE=InnoDB;

CREATE TABLE puestos_plantilla (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  area_id TINYINT UNSIGNED NOT NULL,
  seccion ENUM('general','tesoros','maestros','vida') NOT NULL DEFAULT 'general',
  nombre VARCHAR(100) NOT NULL,
  tipo_reunion ENUM('entre_semana','fin_de_semana','ambas') NOT NULL,
  cupo TINYINT UNSIGNED NOT NULL DEFAULT 1,
  orden SMALLINT UNSIGNED NOT NULL,
  CONSTRAINT fk_plantilla_area FOREIGN KEY (area_id) REFERENCES areas(id)
) ENGINE=InnoDB COMMENT='Puestos con los que nace cada congregación';

CREATE TABLE puestos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  area_id TINYINT UNSIGNED NOT NULL,
  seccion ENUM('general','tesoros','maestros','vida') NOT NULL DEFAULT 'general' COMMENT 'Parte del programa de entre semana',
  nombre VARCHAR(100) NOT NULL,
  tipo_reunion ENUM('entre_semana','fin_de_semana','ambas') NOT NULL,
  cupo TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Cuántos hermanos se esperan; se pueden cargar más',
  orden SMALLINT UNSIGNED NOT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  KEY ix_puesto_cong (congregacion_id, area_id, orden),
  CONSTRAINT fk_puesto_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_puesto_area FOREIGN KEY (area_id) REFERENCES areas(id)
) ENGINE=InnoDB;

CREATE TABLE reunion_partes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reunion_id BIGINT UNSIGNED NOT NULL,
  puesto_id BIGINT UNSIGNED NOT NULL,
  titulo VARCHAR(200) NULL COMMENT 'Título de la parte en esa reunión',
  hora TIME NULL,
  minutos TINYINT UNSIGNED NULL,
  UNIQUE KEY uq_parte (reunion_id, puesto_id),
  CONSTRAINT fk_rparte_reunion FOREIGN KEY (reunion_id) REFERENCES reuniones(id),
  CONSTRAINT fk_rparte_puesto FOREIGN KEY (puesto_id) REFERENCES puestos(id)
) ENGINE=InnoDB;

CREATE TABLE importaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('asignaciones','personas') NOT NULL,
  archivo_nombre VARCHAR(200) NOT NULL,
  estado ENUM('previa','aplicada','descartada') NOT NULL DEFAULT 'previa',
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  aplicada_en DATETIME NULL,
  KEY ix_imp_cong (congregacion_id, creado_en),
  CONSTRAINT fk_imp_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_imp_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE importacion_filas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  importacion_id BIGINT UNSIGNED NOT NULL,
  fila INT UNSIGNED NOT NULL COMMENT 'Fila del Excel',
  texto_fecha VARCHAR(60) NULL,
  texto_puesto VARCHAR(160) NULL,
  texto_persona VARCHAR(160) NULL,
  clave_persona VARCHAR(160) NULL COMMENT 'Nombre sin acentos y con las palabras ordenadas',
  detalle VARCHAR(200) NULL,
  reunion_id BIGINT UNSIGNED NULL,
  puesto_id BIGINT UNSIGNED NULL,
  lugar TINYINT UNSIGNED NULL,
  grupo_id BIGINT UNSIGNED NULL COMMENT 'Grupo de limpieza o de predicación según la carga',
  persona_id BIGINT UNSIGNED NULL,
  estado ENUM('lista','revisar','persona_nueva','error') NOT NULL,
  mensaje VARCHAR(255) NULL,
  KEY ix_fila_imp (importacion_id, fila),
  CONSTRAINT fk_fila_imp FOREIGN KEY (importacion_id) REFERENCES importaciones(id),
  CONSTRAINT fk_fila_reunion FOREIGN KEY (reunion_id) REFERENCES reuniones(id),
  CONSTRAINT fk_fila_puesto FOREIGN KEY (puesto_id) REFERENCES puestos(id),
  CONSTRAINT fk_fila_persona FOREIGN KEY (persona_id) REFERENCES personas(id)
) ENGINE=InnoDB;

CREATE TABLE asignaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  reunion_id BIGINT UNSIGNED NOT NULL,
  puesto_id BIGINT UNSIGNED NOT NULL,
  lugar TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1 = titular, 2 = ayudante o segundo hermano, etc.',
  persona_id BIGINT UNSIGNED NOT NULL,
  importacion_id BIGINT UNSIGNED NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_asignacion (reunion_id, puesto_id, lugar),
  KEY ix_asig_persona (persona_id),
  KEY ix_asig_cong (congregacion_id),
  CONSTRAINT fk_asig_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_asig_reunion FOREIGN KEY (reunion_id) REFERENCES reuniones(id),
  CONSTRAINT fk_asig_puesto FOREIGN KEY (puesto_id) REFERENCES puestos(id),
  CONSTRAINT fk_asig_persona FOREIGN KEY (persona_id) REFERENCES personas(id),
  CONSTRAINT fk_asig_imp FOREIGN KEY (importacion_id) REFERENCES importaciones(id)
) ENGINE=InnoDB COMMENT='Admite borrado físico: queda registrado en auditoria';

CREATE TABLE limpieza_turnos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  semana_id BIGINT UNSIGNED NOT NULL,
  grupo_id BIGINT UNSIGNED NOT NULL,
  manual TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = elegido a mano; la rotación lo respeta',
  UNIQUE KEY uq_turno (semana_id),
  CONSTRAINT fk_turno_semana FOREIGN KEY (semana_id) REFERENCES semanas(id),
  CONSTRAINT fk_turno_grupo FOREIGN KEY (grupo_id) REFERENCES grupos_limpieza(id)
) ENGINE=InnoDB;

CREATE TABLE reunion_materiales (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reunion_id BIGINT UNSIGNED NOT NULL,
  titulo VARCHAR(160) NOT NULL,
  nota TEXT NULL,
  archivo_id BIGINT UNSIGNED NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_material_reunion (reunion_id),
  CONSTRAINT fk_material_reunion FOREIGN KEY (reunion_id) REFERENCES reuniones(id),
  CONSTRAINT fk_material_archivo FOREIGN KEY (archivo_id) REFERENCES archivos(id),
  CONSTRAINT fk_material_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB COMMENT='Archivos y anotaciones para los hermanos de sonido';

-- ============ Informes ============
CREATE TABLE informes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  persona_id BIGINT UNSIGNED NOT NULL,
  mes DATE NOT NULL COMMENT 'Primer día del mes informado',
  tipo ENUM('publicador','precursor_auxiliar','precursor_regular') NOT NULL,
  participo TINYINT(1) NOT NULL,
  horas SMALLINT UNSIGNED NULL COMMENT 'Solo precursores',
  cursos_biblicos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  comentarios VARCHAR(500) NULL,
  cargado_por BIGINT UNSIGNED NOT NULL,
  transcripto_en DATETIME NULL COMMENT 'Cuándo un anciano lo pasó a la otra plataforma',
  transcripto_por BIGINT UNSIGNED NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_informe (persona_id, mes),
  KEY ix_informe_mes (congregacion_id, mes, tipo),
  CONSTRAINT fk_informe_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_informe_persona FOREIGN KEY (persona_id) REFERENCES personas(id),
  CONSTRAINT fk_informe_cargado FOREIGN KEY (cargado_por) REFERENCES usuarios(id),
  CONSTRAINT fk_informe_transcripto FOREIGN KEY (transcripto_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

-- ============ Territorios ============
CREATE TABLE zonas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  UNIQUE KEY uq_zona (congregacion_id, nombre),
  CONSTRAINT fk_zona_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

CREATE TABLE territorios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  zona_id BIGINT UNSIGNED NULL,
  numero SMALLINT UNSIGNED NOT NULL,
  nombre VARCHAR(120) NULL,
  archivo_id BIGINT UNSIGNED NULL COMMENT 'Reservado para la ficha descargable de cada territorio',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_territorio (congregacion_id, numero),
  CONSTRAINT fk_terr_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_terr_zona FOREIGN KEY (zona_id) REFERENCES zonas(id),
  CONSTRAINT fk_terr_archivo FOREIGN KEY (archivo_id) REFERENCES archivos(id)
) ENGINE=InnoDB;

CREATE TABLE territorio_cambios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  territorio_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('agregar','corregir','quitar','otro') NOT NULL,
  direccion VARCHAR(200) NOT NULL,
  detalle VARCHAR(500) NULL,
  estado ENUM('pendiente','completado','descartado') NOT NULL DEFAULT 'pendiente',
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resuelto_por BIGINT UNSIGNED NULL,
  resuelto_en DATETIME NULL,
  KEY ix_cambio_estado (congregacion_id, estado, creado_en),
  CONSTRAINT fk_cambio_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_cambio_terr FOREIGN KEY (territorio_id) REFERENCES territorios(id),
  CONSTRAINT fk_cambio_autor FOREIGN KEY (creado_por) REFERENCES usuarios(id),
  CONSTRAINT fk_cambio_resuelto FOREIGN KEY (resuelto_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE salidas_predicacion (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  hora TIME NOT NULL,
  modalidad ENUM('casa_en_casa','carritos','zoom','cartas','otra') NOT NULL DEFAULT 'casa_en_casa',
  punto_encuentro VARCHAR(200) NOT NULL,
  conductor_id BIGINT UNSIGNED NULL,
  grupo_id BIGINT UNSIGNED NULL,
  territorio_id BIGINT UNSIGNED NULL,
  manzanas VARCHAR(60) NULL,
  nota VARCHAR(255) NULL,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_salida_fecha (congregacion_id, fecha, hora),
  CONSTRAINT fk_salida_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_salida_conductor FOREIGN KEY (conductor_id) REFERENCES personas(id),
  CONSTRAINT fk_salida_grupo FOREIGN KEY (grupo_id) REFERENCES grupos_predicacion(id),
  CONSTRAINT fk_salida_terr FOREIGN KEY (territorio_id) REFERENCES territorios(id),
  CONSTRAINT fk_salida_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

-- ============ Avisos y correos ============
CREATE TABLE anuncios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  tipo ENUM('anuncio','carta') NOT NULL DEFAULT 'anuncio',
  titulo VARCHAR(160) NOT NULL,
  cuerpo TEXT NULL,
  archivo_id BIGINT UNSIGNED NULL,
  visible_hasta DATE NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_anuncio_cong (congregacion_id, activo, creado_en),
  CONSTRAINT fk_anuncio_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_anuncio_archivo FOREIGN KEY (archivo_id) REFERENCES archivos(id),
  CONSTRAINT fk_anuncio_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE notificaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  congregacion_id BIGINT UNSIGNED NULL,
  titulo VARCHAR(120) NOT NULL,
  cuerpo VARCHAR(400) NOT NULL,
  enlace VARCHAR(200) NULL,
  clave_unica VARCHAR(120) NULL COMMENT 'Evita repetir el mismo aviso',
  leida_en DATETIME NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_notif_clave (clave_unica),
  KEY ix_notif_usuario (usuario_id, leida_en, creado_en),
  CONSTRAINT fk_notif_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_notif_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

CREATE TABLE correo_plantillas (
  clave VARCHAR(40) PRIMARY KEY,
  asunto VARCHAR(160) NOT NULL,
  cuerpo TEXT NOT NULL COMMENT 'Texto con {{variables}}; el diseño lo pone la API',
  boton VARCHAR(60) NULL
) ENGINE=InnoDB;

CREATE TABLE correos_cola (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  para VARCHAR(190) NOT NULL,
  plantilla VARCHAR(40) NOT NULL,
  datos TEXT NULL COMMENT 'JSON de variables; se vacía al enviar porque puede llevar enlaces de acceso',
  estado ENUM('pendiente','enviando','enviado','fallido') NOT NULL DEFAULT 'pendiente',
  intentos TINYINT UNSIGNED NOT NULL DEFAULT 0,
  proximo_intento_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  error VARCHAR(255) NULL,
  clave_unica VARCHAR(120) NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  enviado_en DATETIME NULL,
  UNIQUE KEY uq_correo_clave (clave_unica),
  KEY ix_correo_estado (estado, proximo_intento_en),
  CONSTRAINT fk_correo_plantilla FOREIGN KEY (plantilla) REFERENCES correo_plantillas(clave)
) ENGINE=InnoDB;

-- ============ Trazabilidad ============
-- Sin claves foráneas a propósito: el historial sobrevive a lo que describe.
CREATE TABLE auditoria (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  congregacion_id BIGINT UNSIGNED NULL,
  usuario_id BIGINT UNSIGNED NULL,
  origen VARCHAR(100) NOT NULL COMMENT 'app, o el usuario de base de datos si se tocó a mano',
  accion ENUM('alta','cambio','baja') NOT NULL,
  tabla VARCHAR(64) NOT NULL,
  registro_id BIGINT UNSIGNED NOT NULL,
  antes LONGTEXT NULL,
  despues LONGTEXT NULL,
  ip VARCHAR(45) NULL,
  peticion CHAR(36) NULL,
  KEY ix_aud_cong (congregacion_id, id),
  KEY ix_aud_registro (tabla, registro_id),
  KEY ix_aud_usuario (usuario_id, creado_en)
) ENGINE=InnoDB;

CREATE TABLE metricas_diarias (
  fecha DATE NOT NULL,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  metrica VARCHAR(50) NOT NULL,
  valor DECIMAL(14,2) NOT NULL,
  PRIMARY KEY (congregacion_id, metrica, fecha),
  CONSTRAINT fk_metrica_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;
