-- Quién puede hacer cada tarea. Que exista la fila es "autorizado": sin fila no puede.
CREATE TABLE puestos_autorizados (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  puesto_id BIGINT UNSIGNED NOT NULL,
  persona_id BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_autorizado (puesto_id, persona_id),
  KEY ix_autorizado_cong (congregacion_id),
  CONSTRAINT fk_autorizado_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_autorizado_puesto FOREIGN KEY (puesto_id) REFERENCES puestos(id),
  CONSTRAINT fk_autorizado_persona FOREIGN KEY (persona_id) REFERENCES personas(id)
) ENGINE=InnoDB;

CREATE TABLE sonido_ajustes (
  congregacion_id BIGINT UNSIGNED PRIMARY KEY,
  automatico TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = arma el mes solo cuando están cargadas las dos reuniones',
  CONSTRAINT fk_sonido_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;

-- Las que puso la app. Si después alguien cambia al hermano, persona_id deja de coincidir: cuenta como puesta a mano y se respeta.
CREATE TABLE asignaciones_automaticas (
  asignacion_id BIGINT UNSIGNED PRIMARY KEY,
  persona_id BIGINT UNSIGNED NOT NULL,
  CONSTRAINT fk_automatica_asig FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id) ON DELETE CASCADE,
  CONSTRAINT fk_automatica_persona FOREIGN KEY (persona_id) REFERENCES personas(id)
) ENGINE=InnoDB;

INSERT INTO permisos (id, clave, nombre) VALUES (17, 'sonido.gestionar', 'Autorizar hermanos para el sonido');
INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (1, 17), (2, 17);
