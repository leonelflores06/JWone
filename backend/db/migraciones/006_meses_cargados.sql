-- Alguien confirmó que las asignaciones de esa reunión están completas todo el mes. Recién con las dos se arma el sonido solo.
CREATE TABLE meses_cargados (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  congregacion_id BIGINT UNSIGNED NOT NULL,
  mes CHAR(7) NOT NULL COMMENT 'AAAA-MM',
  tipo ENUM('entre_semana','fin_de_semana') NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mes_cargado (congregacion_id, mes, tipo),
  CONSTRAINT fk_mes_cong FOREIGN KEY (congregacion_id) REFERENCES congregaciones(id)
) ENGINE=InnoDB;
