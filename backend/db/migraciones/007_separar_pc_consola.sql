-- "Sonido" era una sola tarea para dos hermanos: pasa a ser Consola, y se agrega PC para el segundo.
UPDATE puestos_plantilla SET nombre = 'Consola', cupo = 1, orden = 2 WHERE area_id = 1 AND nombre = 'Sonido';
UPDATE puestos_plantilla SET orden = 4 WHERE area_id = 1 AND nombre = 'Microfonistas';
INSERT INTO puestos_plantilla (area_id, seccion, nombre, tipo_reunion, cupo, orden) VALUES (1, 'general', 'PC', 'ambas', 1, 1);

-- Solo las congregaciones que todavía no tienen PC ni Consola.
CREATE TEMPORARY TABLE por_separar AS
  SELECT s.congregacion_id, MIN(s.id) AS sonido_id FROM puestos s
   WHERE s.area_id = 1 AND s.nombre = 'Sonido' AND s.activo = 1
     AND NOT EXISTS (SELECT 1 FROM puestos x WHERE x.congregacion_id = s.congregacion_id AND x.area_id = 1 AND x.nombre IN ('PC', 'Consola'))
   GROUP BY s.congregacion_id;
INSERT INTO puestos (congregacion_id, area_id, nombre, tipo_reunion, cupo, orden)
  SELECT s.congregacion_id, 1, 'PC', s.tipo_reunion, 1, 1 FROM por_separar x JOIN puestos s ON s.id = x.sonido_id;
-- El segundo hermano ya asignado queda en PC; el primero, en Consola.
UPDATE por_separar x
  JOIN puestos pc ON pc.congregacion_id = x.congregacion_id AND pc.area_id = 1 AND pc.nombre = 'PC'
  JOIN asignaciones a ON a.puesto_id = x.sonido_id AND a.lugar = 2
   SET a.puesto_id = pc.id, a.lugar = 1;
INSERT INTO puestos_autorizados (congregacion_id, puesto_id, persona_id)
  SELECT u.congregacion_id, pc.id, u.persona_id FROM por_separar x
    JOIN puestos pc ON pc.congregacion_id = x.congregacion_id AND pc.area_id = 1 AND pc.nombre = 'PC'
    JOIN puestos_autorizados u ON u.puesto_id = x.sonido_id;
-- Orden del cronograma: PC, Consola, Plataforma y micrófonos al final.
UPDATE por_separar x JOIN puestos p ON p.congregacion_id = x.congregacion_id AND p.area_id = 1 AND p.nombre <> 'PC'
   SET p.orden = IF(p.id = x.sonido_id, 2, p.orden + IF(p.nombre LIKE 'Micr%', 100, 2));
UPDATE por_separar x JOIN puestos p ON p.id = x.sonido_id SET p.nombre = 'Consola', p.cupo = 1;
