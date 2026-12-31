-- Lo que trae el Excel además de los nombres: títulos, minutos, lectura semanal y canciones.
CREATE TABLE importacion_partes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  importacion_id BIGINT UNSIGNED NOT NULL,
  reunion_id BIGINT UNSIGNED NOT NULL,
  puesto_id BIGINT UNSIGNED NULL COMMENT 'NULL = datos de la reunión: el título es la lectura o el tema',
  titulo VARCHAR(200) NULL,
  minutos TINYINT UNSIGNED NULL,
  canciones VARCHAR(60) NULL,
  quitar_desde TINYINT UNSIGNED NULL COMMENT 'Saca a los hermanos desde ese lugar. 1 = la parte ya no va',
  KEY ix_iparte_imp (importacion_id),
  CONSTRAINT fk_iparte_imp FOREIGN KEY (importacion_id) REFERENCES importaciones(id),
  CONSTRAINT fk_iparte_reunion FOREIGN KEY (reunion_id) REFERENCES reuniones(id),
  CONSTRAINT fk_iparte_puesto FOREIGN KEY (puesto_id) REFERENCES puestos(id)
) ENGINE=InnoDB;

-- "Seamos mejores maestros" y "Nuestra vida cristiana" cambian de cantidad según la semana.
INSERT INTO puestos_plantilla (area_id, seccion, nombre, tipo_reunion, cupo, orden) VALUES
 (2,'maestros','Seamos mejores maestros 4','entre_semana',2,23),
 (2,'maestros','Seamos mejores maestros 5','entre_semana',2,24),
 (2,'vida','Nuestra vida cristiana 2','entre_semana',1,30);

INSERT INTO puestos (congregacion_id, area_id, seccion, nombre, tipo_reunion, cupo, orden)
SELECT c.id, t.area_id, t.seccion, t.nombre, t.tipo_reunion, t.cupo, t.orden
  FROM congregaciones c JOIN puestos_plantilla t ON t.nombre IN ('Seamos mejores maestros 4', 'Seamos mejores maestros 5', 'Nuestra vida cristiana 2')
 WHERE EXISTS (SELECT 1 FROM puestos p WHERE p.congregacion_id = c.id AND p.activo = 1 AND p.nombre = IF(t.seccion = 'vida', 'Nuestra vida cristiana', 'Seamos mejores maestros 3'))
   AND NOT EXISTS (SELECT 1 FROM puestos p WHERE p.congregacion_id = c.id AND p.nombre = t.nombre);
