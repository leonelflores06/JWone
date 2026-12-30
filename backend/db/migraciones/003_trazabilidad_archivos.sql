-- Todo lo que pasa con los archivos de la carpeta en la nube. Solo se agrega: nadie lo cambia ni lo borra.
CREATE TABLE archivos_movimientos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  reunion_id BIGINT UNSIGNED NOT NULL,
  archivo_id BIGINT UNSIGNED NULL COMMENT 'Vacío mientras la subida no termina',
  movimiento ENUM('subida_iniciada','subida','subida_fallida','descarga','borrado','borrado_fallido') NOT NULL,
  destino ENUM('nube','base') NOT NULL,
  ruta VARCHAR(255) NOT NULL COMMENT 'Dónde está en la nube',
  nombre VARCHAR(200) NOT NULL,
  mime VARCHAR(100) NOT NULL,
  tamano INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  usuario_id BIGINT UNSIGNED NOT NULL,
  ip VARCHAR(45) NULL,
  peticion CHAR(36) NULL COMMENT 'Une los pasos de una misma subida',
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_movimiento_cong (congregacion_id, id),
  KEY ix_movimiento_archivo (archivo_id),
  CONSTRAINT fk_movimiento_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id),
  CONSTRAINT fk_movimiento_reunion FOREIGN KEY (reunion_id) REFERENCES reuniones(id),
  CONSTRAINT fk_movimiento_archivo FOREIGN KEY (archivo_id) REFERENCES archivos(id),
  CONSTRAINT fk_movimiento_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB COMMENT='Trazabilidad de los archivos de sonido';

CREATE TRIGGER movimientos_sin_cambios BEFORE UPDATE ON archivos_movimientos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La trazabilidad no se modifica';
CREATE TRIGGER movimientos_sin_bajas BEFORE DELETE ON archivos_movimientos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La trazabilidad no se borra';
