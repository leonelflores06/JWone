-- Ningún procedimiento abre transacción propia: la API los llama dentro de la suya.
DELIMITER $$

DROP PROCEDURE IF EXISTS sp_rotar_limpieza $$
CREATE PROCEDURE sp_rotar_limpieza(IN p_congregacion BIGINT UNSIGNED, IN p_desde DATE)
COMMENT 'Reparte los grupos semana a semana; saltea asambleas y respeta los turnos manuales'
BEGIN
  DECLARE v_fin INT DEFAULT 0;
  DECLARE v_semana, v_actual, v_ultimo, v_siguiente BIGINT UNSIGNED;
  DECLARE v_tipo VARCHAR(20);
  DECLARE v_manual, v_orden INT;
  DECLARE cur CURSOR FOR
    SELECT s.id, s.tipo, COALESCE(t.manual, 0), t.grupo_id
      FROM semanas s LEFT JOIN limpieza_turnos t ON t.semana_id = s.id
     WHERE s.congregacion_id = p_congregacion AND s.fecha_inicio >= p_desde
     ORDER BY s.fecha_inicio;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_fin = 1;

  SET v_ultimo = (SELECT t.grupo_id FROM limpieza_turnos t JOIN semanas s ON s.id = t.semana_id
                   WHERE s.congregacion_id = p_congregacion AND s.fecha_inicio < p_desde
                   ORDER BY s.fecha_inicio DESC LIMIT 1);
  OPEN cur;
  bucle: LOOP
    FETCH cur INTO v_semana, v_tipo, v_manual, v_actual;
    IF v_fin = 1 THEN LEAVE bucle; END IF;
    IF v_manual = 1 THEN
      SET v_ultimo = v_actual;
    ELSEIF v_tipo IN ('asamblea','sin_reunion') THEN
      DELETE FROM limpieza_turnos WHERE semana_id = v_semana;
    ELSE
      SET v_orden = (SELECT orden FROM grupos_limpieza WHERE id = v_ultimo);
      SET v_siguiente = COALESCE(
        (SELECT id FROM grupos_limpieza
          WHERE congregacion_id = p_congregacion AND activo = 1
            AND (orden > v_orden OR (orden = v_orden AND id > v_ultimo))
          ORDER BY orden, id LIMIT 1),
        (SELECT id FROM grupos_limpieza
          WHERE congregacion_id = p_congregacion AND activo = 1 ORDER BY orden, id LIMIT 1));
      IF v_siguiente IS NOT NULL THEN
        INSERT INTO limpieza_turnos (semana_id, grupo_id) VALUES (v_semana, v_siguiente)
          ON DUPLICATE KEY UPDATE grupo_id = VALUES(grupo_id);
        SET v_ultimo = v_siguiente;
      END IF;
    END IF;
  END LOOP;
  CLOSE cur;
END $$

DROP PROCEDURE IF EXISTS sp_generar_semanas $$
CREATE PROCEDURE sp_generar_semanas(IN p_congregacion BIGINT UNSIGNED, IN p_cantidad INT)
COMMENT 'Crea las semanas que falten con sus reuniones según los días configurados'
BEGIN
  DECLARE v_i INT DEFAULT 0;
  DECLARE v_lunes, v_desde DATE;
  SET v_lunes = fn_lunes(fn_hoy(p_congregacion));
  WHILE v_i < p_cantidad DO
    INSERT INTO semanas (congregacion_id, fecha_inicio)
      SELECT p_congregacion, v_lunes FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM semanas WHERE congregacion_id = p_congregacion AND fecha_inicio = v_lunes);
    INSERT INTO reuniones (congregacion_id, semana_id, tipo, fecha, hora, estado, motivo)
      SELECT p_congregacion, s.id, d.tipo, v_lunes + INTERVAL (d.dia_semana - 1) DAY, d.hora,
             IF(s.tipo IN ('asamblea','sin_reunion'), 'cancelada', 'programada'),
             CASE s.tipo WHEN 'asamblea' THEN 'Asamblea' WHEN 'sin_reunion' THEN 'Semana sin reuniones' END
        FROM semanas s JOIN congregacion_dias_reunion d ON d.congregacion_id = s.congregacion_id
       WHERE s.congregacion_id = p_congregacion AND s.fecha_inicio = v_lunes
         AND NOT EXISTS (SELECT 1 FROM reuniones r WHERE r.semana_id = s.id AND r.tipo = d.tipo);
    SET v_lunes = v_lunes + INTERVAL 7 DAY;
    SET v_i = v_i + 1;
  END WHILE;

  SET v_desde = (SELECT MIN(s.fecha_inicio) FROM semanas s LEFT JOIN limpieza_turnos t ON t.semana_id = s.id
                  WHERE s.congregacion_id = p_congregacion AND t.id IS NULL
                    AND s.tipo NOT IN ('asamblea','sin_reunion')
                    AND s.fecha_inicio >= fn_lunes(fn_hoy(p_congregacion)));
  IF v_desde IS NOT NULL THEN CALL sp_rotar_limpieza(p_congregacion, v_desde); END IF;
END $$

DROP PROCEDURE IF EXISTS sp_definir_semana $$
CREATE PROCEDURE sp_definir_semana(IN p_congregacion BIGINT UNSIGNED, IN p_semana BIGINT UNSIGNED,
  IN p_tipo VARCHAR(20), IN p_nota VARCHAR(255))
COMMENT 'Marca una semana como normal, visita, asamblea o sin reunión'
BEGIN
  DECLARE v_lunes DATE;
  SET v_lunes = (SELECT fecha_inicio FROM semanas WHERE id = p_semana AND congregacion_id = p_congregacion);
  IF v_lunes IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La semana no existe'; END IF;

  UPDATE semanas SET tipo = p_tipo, nota = p_nota WHERE id = p_semana;
  IF p_tipo IN ('asamblea','sin_reunion') THEN
    UPDATE reuniones SET estado = 'cancelada',
           motivo = IF(p_tipo = 'asamblea', 'Asamblea', 'Semana sin reuniones')
     WHERE semana_id = p_semana
       AND (estado = 'programada' OR motivo IN ('Asamblea','Semana sin reuniones'));
  ELSE
    UPDATE reuniones SET estado = 'programada', motivo = NULL
     WHERE semana_id = p_semana AND estado = 'cancelada' AND motivo IN ('Asamblea','Semana sin reuniones');
  END IF;
  IF v_lunes >= fn_lunes(fn_hoy(p_congregacion)) THEN CALL sp_rotar_limpieza(p_congregacion, v_lunes); END IF;
END $$

DROP PROCEDURE IF EXISTS sp_cambiar_dia_reunion $$
CREATE PROCEDURE sp_cambiar_dia_reunion(IN p_congregacion BIGINT UNSIGNED, IN p_tipo VARCHAR(20),
  IN p_dia TINYINT UNSIGNED, IN p_hora TIME)
COMMENT 'Cambia el día habitual y mueve las reuniones futuras que nadie ajustó a mano'
BEGIN
  UPDATE congregacion_dias_reunion SET dia_semana = p_dia, hora = p_hora
   WHERE congregacion_id = p_congregacion AND tipo = p_tipo;
  UPDATE reuniones r JOIN semanas s ON s.id = r.semana_id
     SET r.fecha = s.fecha_inicio + INTERVAL (p_dia - 1) DAY, r.hora = p_hora
   WHERE r.congregacion_id = p_congregacion AND r.tipo = p_tipo AND r.ajustada = 0
     AND r.fecha >= fn_hoy(p_congregacion);
END $$

DROP PROCEDURE IF EXISTS sp_crear_congregacion $$
CREATE PROCEDURE sp_crear_congregacion(IN p_usuario BIGINT UNSIGNED, IN p_nombre VARCHAR(120),
  IN p_ciudad VARCHAR(120), IN p_zona VARCHAR(60), IN p_desfase SMALLINT, IN p_unirse BOOLEAN, OUT p_id BIGINT UNSIGNED)
COMMENT 'Crea la congregación lista para usar; con p_unirse, quien la crea queda como administrador'
BEGIN
  INSERT INTO congregaciones (nombre, ciudad, zona_horaria, desfase_utc_min, creado_por)
    VALUES (p_nombre, p_ciudad, p_zona, p_desfase, p_usuario);
  SET p_id = LAST_INSERT_ID();
  IF p_unirse THEN
    INSERT INTO membresias (congregacion_id, usuario_id, rol_id) VALUES (p_id, p_usuario, 1);
    INSERT INTO personas (congregacion_id, membresia_id, nombre)
      SELECT p_id, LAST_INSERT_ID(), CONCAT(nombre, ' ', apellido) FROM usuarios WHERE id = p_usuario;
  END IF;
  INSERT INTO congregacion_dias_reunion (congregacion_id, tipo, dia_semana, hora)
    VALUES (p_id, 'entre_semana', 2, '19:30:00'), (p_id, 'fin_de_semana', 6, '18:00:00');
  INSERT INTO grupos_limpieza (congregacion_id, nombre, orden)
    VALUES (p_id, 'Grupo 1', 1), (p_id, 'Grupo 2', 2), (p_id, 'Grupo 3', 3);
  INSERT INTO grupos_predicacion (congregacion_id, nombre, orden)
    VALUES (p_id, 'Grupo 1', 1), (p_id, 'Grupo 2', 2), (p_id, 'Grupo 3', 3), (p_id, 'Grupo 4', 4), (p_id, 'Grupo 5', 5);
  INSERT INTO puestos (congregacion_id, area_id, seccion, nombre, tipo_reunion, cupo, orden)
    SELECT p_id, area_id, seccion, nombre, tipo_reunion, cupo, orden FROM puestos_plantilla ORDER BY id;
  CALL sp_generar_semanas(p_id, 12);
END $$

DROP PROCEDURE IF EXISTS sp_unirse_con_codigo $$
CREATE PROCEDURE sp_unirse_con_codigo(IN p_usuario BIGINT UNSIGNED, IN p_codigo CHAR(10), OUT p_id BIGINT UNSIGNED)
COMMENT 'Usa una invitación. Siempre entra con rol hermano'
BEGIN
  DECLARE v_inv, v_mem BIGINT UNSIGNED;
  DECLARE v_estado VARCHAR(10);
  DECLARE v_correo VARCHAR(190);
  DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

  SELECT i.id, i.congregacion_id, i.correo INTO v_inv, p_id, v_correo
    FROM invitaciones i JOIN usuarios u ON u.id = p_usuario
   WHERE i.codigo = p_codigo AND i.revocada_en IS NULL AND i.vence_en > UTC_TIMESTAMP()
     AND i.usos < i.max_usos AND (i.correo IS NULL OR i.correo = u.correo)
   FOR UPDATE;
  IF v_inv IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'El código no existe, venció o ya se usó';
  END IF;

  SELECT id, estado INTO v_mem, v_estado FROM membresias
   WHERE congregacion_id = p_id AND usuario_id = p_usuario FOR UPDATE;
  IF v_estado = 'activa' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Ya sos parte de esta congregación';
  ELSEIF v_mem IS NOT NULL AND v_correo IS NULL THEN
    -- Un código general no alcanza para volver después de una baja
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Para volver a unirte, pedile a un anciano una invitación a tu correo';
  ELSEIF v_mem IS NOT NULL THEN
    UPDATE membresias SET estado = 'activa', rol_id = 5, invitacion_id = v_inv WHERE id = v_mem;
    UPDATE personas SET activa = 1 WHERE membresia_id = v_mem;
  ELSE
    INSERT INTO membresias (congregacion_id, usuario_id, rol_id, invitacion_id) VALUES (p_id, p_usuario, 5, v_inv);
    INSERT INTO personas (congregacion_id, membresia_id, nombre)
      SELECT p_id, LAST_INSERT_ID(), CONCAT(nombre, ' ', apellido) FROM usuarios WHERE id = p_usuario;
  END IF;
  UPDATE invitaciones SET usos = usos + 1 WHERE id = v_inv;
END $$

DROP PROCEDURE IF EXISTS sp_vincular_persona $$
CREATE PROCEDURE sp_vincular_persona(IN p_congregacion BIGINT UNSIGNED,
  IN p_sin_cuenta BIGINT UNSIGNED, IN p_con_cuenta BIGINT UNSIGNED)
COMMENT 'Une un nombre cargado a mano o por Excel con el hermano que ya tiene cuenta'
BEGIN
  IF (SELECT COUNT(*) FROM personas WHERE congregacion_id = p_congregacion AND activa = 1
        AND ((id = p_sin_cuenta AND membresia_id IS NULL) OR (id = p_con_cuenta AND membresia_id IS NOT NULL))) <> 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Elegí un nombre sin cuenta y un hermano con cuenta';
  END IF;
  UPDATE asignaciones SET persona_id = p_con_cuenta WHERE persona_id = p_sin_cuenta;
  UPDATE importacion_filas SET persona_id = p_con_cuenta WHERE persona_id = p_sin_cuenta;
  UPDATE asignaciones_automaticas SET persona_id = p_con_cuenta WHERE persona_id = p_sin_cuenta;
  INSERT IGNORE INTO puestos_autorizados (congregacion_id, puesto_id, persona_id)
    SELECT congregacion_id, puesto_id, p_con_cuenta FROM puestos_autorizados WHERE persona_id = p_sin_cuenta;
  DELETE FROM puestos_autorizados WHERE persona_id = p_sin_cuenta;
  UPDATE salidas_predicacion SET conductor_id = p_con_cuenta WHERE conductor_id = p_sin_cuenta;
  UPDATE grupos_predicacion SET encargado_id = p_con_cuenta WHERE encargado_id = p_sin_cuenta;
  UPDATE grupos_predicacion SET auxiliar_id = p_con_cuenta WHERE auxiliar_id = p_sin_cuenta;
  UPDATE informes i LEFT JOIN informes ya ON ya.persona_id = p_con_cuenta AND ya.mes = i.mes
     SET i.persona_id = p_con_cuenta
   WHERE i.persona_id = p_sin_cuenta AND ya.id IS NULL;
  UPDATE personas con JOIN personas sin ON sin.id = p_sin_cuenta
     SET con.grupo_limpieza_id = COALESCE(con.grupo_limpieza_id, sin.grupo_limpieza_id),
         con.grupo_predicacion_id = COALESCE(con.grupo_predicacion_id, sin.grupo_predicacion_id),
         con.tipo_publicador = IF(con.tipo_publicador = 'publicador', sin.tipo_publicador, con.tipo_publicador)
   WHERE con.id = p_con_cuenta;
  UPDATE personas SET activa = 0 WHERE id = p_sin_cuenta;
END $$

DROP PROCEDURE IF EXISTS sp_aplicar_importacion $$
CREATE PROCEDURE sp_aplicar_importacion(IN p_congregacion BIGINT UNSIGNED, IN p_importacion BIGINT UNSIGNED)
COMMENT 'Aplica las filas válidas de la vista previa'
BEGIN
  DECLARE v_fin INT DEFAULT 0;
  DECLARE v_estado, v_tipo VARCHAR(20);
  DECLARE v_clave, v_nombre VARCHAR(160);
  DECLARE cur CURSOR FOR
    SELECT clave_persona, MIN(texto_persona) FROM importacion_filas
     WHERE importacion_id = p_importacion AND estado = 'persona_nueva' GROUP BY clave_persona;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_fin = 1;

  SELECT estado, tipo INTO v_estado, v_tipo FROM importaciones
   WHERE id = p_importacion AND congregacion_id = p_congregacion FOR UPDATE;
  IF v_estado IS NULL OR v_estado <> 'previa' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Esta carga ya se aplicó o no existe';
  END IF;

  SET v_fin = 0;
  OPEN cur;
  bucle: LOOP
    FETCH cur INTO v_clave, v_nombre;
    IF v_fin = 1 THEN LEAVE bucle; END IF;
    INSERT INTO personas (congregacion_id, nombre) VALUES (p_congregacion, v_nombre);
    UPDATE importacion_filas SET persona_id = LAST_INSERT_ID()
     WHERE importacion_id = p_importacion AND estado = 'persona_nueva' AND clave_persona = v_clave;
  END LOOP;
  CLOSE cur;

  IF v_tipo = 'personas' THEN
    UPDATE personas p JOIN importacion_filas f ON f.persona_id = p.id
       SET p.grupo_predicacion_id = f.grupo_id
     WHERE f.importacion_id = p_importacion AND f.estado <> 'error' AND f.grupo_id IS NOT NULL;
  ELSE
    INSERT INTO asignaciones (congregacion_id, reunion_id, puesto_id, lugar, persona_id, importacion_id)
      SELECT p_congregacion, reunion_id, puesto_id, lugar, persona_id, p_importacion
        FROM importacion_filas
       WHERE importacion_id = p_importacion AND estado <> 'error' AND puesto_id IS NOT NULL ORDER BY fila, id
      ON DUPLICATE KEY UPDATE persona_id = VALUES(persona_id), importacion_id = VALUES(importacion_id);
    INSERT INTO reunion_partes (reunion_id, puesto_id, titulo)
      SELECT reunion_id, puesto_id, MAX(detalle) FROM importacion_filas
       WHERE importacion_id = p_importacion AND estado <> 'error' AND puesto_id IS NOT NULL AND detalle IS NOT NULL
       GROUP BY reunion_id, puesto_id
      ON DUPLICATE KEY UPDATE titulo = VALUES(titulo);
    INSERT INTO limpieza_turnos (semana_id, grupo_id, manual)
      SELECT r.semana_id, MAX(f.grupo_id), 1 FROM importacion_filas f JOIN reuniones r ON r.id = f.reunion_id
       WHERE f.importacion_id = p_importacion AND f.estado <> 'error' AND f.grupo_id IS NOT NULL
       GROUP BY r.semana_id
      ON DUPLICATE KEY UPDATE grupo_id = VALUES(grupo_id), manual = 1;
  END IF;
  UPDATE importaciones SET estado = 'aplicada', aplicada_en = UTC_TIMESTAMP() WHERE id = p_importacion;
END $$

DROP PROCEDURE IF EXISTS sp_generar_todas $$
CREATE PROCEDURE sp_generar_todas()
COMMENT 'Mantiene 12 semanas por delante en cada congregación'
BEGIN
  DECLARE v_fin INT DEFAULT 0;
  DECLARE v_id BIGINT UNSIGNED;
  DECLARE cur CURSOR FOR SELECT id FROM congregaciones WHERE activa = 1;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_fin = 1;
  OPEN cur;
  bucle: LOOP
    FETCH cur INTO v_id;
    IF v_fin = 1 THEN LEAVE bucle; END IF;
    CALL sp_generar_semanas(v_id, 12);
  END LOOP;
  CLOSE cur;
END $$

DROP PROCEDURE IF EXISTS sp_recordatorios_informes $$
CREATE PROCEDURE sp_recordatorios_informes()
COMMENT 'Días 1, 3 y 5 desde las 9: avisa a quien no entregó el informe del mes anterior'
BEGIN
  DROP TEMPORARY TABLE IF EXISTS tmp_faltan;
  CREATE TEMPORARY TABLE tmp_faltan AS
    SELECT u.id AS usuario_id, u.nombre, u.correo, c.id AS congregacion_id,
           COALESCE(up.recibir_correos, 1) AS con_correo,
           CAST(DATE_FORMAT(fn_hoy(c.id) - INTERVAL 1 MONTH, '%Y-%m-01') AS DATE) AS mes,
           DAY(fn_hoy(c.id)) AS dia
      FROM congregaciones c
      JOIN membresias m ON m.congregacion_id = c.id AND m.estado = 'activa'
      JOIN usuarios u ON u.id = m.usuario_id AND u.estado = 'activo'
      JOIN personas p ON p.membresia_id = m.id AND p.activa = 1
      LEFT JOIN usuario_preferencias up ON up.usuario_id = u.id
     WHERE c.activa = 1 AND DAY(fn_hoy(c.id)) IN (1,3,5) AND HOUR(fn_ahora(c.id)) >= 9
       AND NOT EXISTS (SELECT 1 FROM informes i WHERE i.persona_id = p.id
             AND i.mes = CAST(DATE_FORMAT(fn_hoy(c.id) - INTERVAL 1 MONTH, '%Y-%m-01') AS DATE));
  INSERT INTO notificaciones (usuario_id, congregacion_id, titulo, cuerpo, enlace, clave_unica)
    SELECT usuario_id, congregacion_id, 'Falta tu informe',
           CONCAT('Completá tu informe de ', fn_nombre_mes(mes), '. Se entrega hasta el día 5.'), '/informes',
           CONCAT('informe:', congregacion_id, ':', usuario_id, ':', mes, ':', dia) FROM tmp_faltan
    ON DUPLICATE KEY UPDATE clave_unica = VALUES(clave_unica);
  INSERT INTO correos_cola (para, plantilla, datos, clave_unica)
    SELECT correo, 'recordatorio_informe',
           JSON_OBJECT('nombre', nombre, 'mes', fn_nombre_mes(mes), 'enlace', '/informes'),
           CONCAT('informe:', congregacion_id, ':', usuario_id, ':', mes, ':', dia) FROM tmp_faltan
     WHERE con_correo = 1
    ON DUPLICATE KEY UPDATE clave_unica = VALUES(clave_unica);
  DROP TEMPORARY TABLE tmp_faltan;
END $$

DROP PROCEDURE IF EXISTS sp_recordatorios_asignaciones $$
CREATE PROCEDURE sp_recordatorios_asignaciones()
COMMENT 'Avisa una vez por asignación cuando faltan dos días o menos'
BEGIN
  DROP TEMPORARY TABLE IF EXISTS tmp_asignados;
  CREATE TEMPORARY TABLE tmp_asignados AS
    SELECT u.id AS usuario_id, u.nombre, u.correo, r.congregacion_id,
           COALESCE(up.recibir_correos, 1) AS con_correo, pu.nombre AS puesto,
           DATE_FORMAT(r.fecha, '%d/%m') AS fecha, TIME_FORMAT(r.hora, '%H:%i') AS hora,
           CONCAT('asignacion:', a.id, ':', p.id, ':', r.fecha) AS clave
      FROM asignaciones a
      JOIN reuniones r ON r.id = a.reunion_id AND r.estado = 'programada'
      JOIN puestos pu ON pu.id = a.puesto_id
      JOIN personas p ON p.id = a.persona_id
      JOIN membresias m ON m.id = p.membresia_id AND m.estado = 'activa'
      JOIN usuarios u ON u.id = m.usuario_id AND u.estado = 'activo'
      LEFT JOIN usuario_preferencias up ON up.usuario_id = u.id
     WHERE HOUR(fn_ahora(r.congregacion_id)) >= 9
       AND r.fecha BETWEEN fn_hoy(r.congregacion_id) AND fn_hoy(r.congregacion_id) + INTERVAL 2 DAY;
  INSERT INTO notificaciones (usuario_id, congregacion_id, titulo, cuerpo, enlace, clave_unica)
    SELECT usuario_id, congregacion_id, CONCAT('Tenés una asignación el ', fecha),
           CONCAT(puesto, ', ', fecha, ' a las ', hora, '.'), '/asignaciones', clave FROM tmp_asignados
    ON DUPLICATE KEY UPDATE clave_unica = VALUES(clave_unica);
  INSERT INTO correos_cola (para, plantilla, datos, clave_unica)
    SELECT correo, 'recordatorio_asignacion',
           JSON_OBJECT('nombre', nombre, 'fecha', fecha, 'hora', hora, 'puesto', puesto, 'enlace', '/asignaciones'),
           clave FROM tmp_asignados WHERE con_correo = 1
    ON DUPLICATE KEY UPDATE clave_unica = VALUES(clave_unica);
  DROP TEMPORARY TABLE tmp_asignados;
END $$

DROP PROCEDURE IF EXISTS sp_calcular_metricas $$
CREATE PROCEDURE sp_calcular_metricas()
COMMENT 'Foto diaria por congregación. Para sumar una métrica, agregar un UNION'
BEGIN
  INSERT INTO metricas_diarias (fecha, congregacion_id, metrica, valor)
  SELECT fn_hoy(x.congregacion_id), x.congregacion_id, x.metrica, x.valor FROM (
    SELECT c.id AS congregacion_id, 'miembros_activos' AS metrica,
           (SELECT COUNT(*) FROM membresias WHERE congregacion_id = c.id AND estado = 'activa') AS valor FROM congregaciones c
    UNION ALL SELECT c.id, 'personas_sin_cuenta',
           (SELECT COUNT(*) FROM personas WHERE congregacion_id = c.id AND activa = 1 AND membresia_id IS NULL) FROM congregaciones c
    UNION ALL SELECT c.id, 'usuarios_ultimos_30_dias',
           (SELECT COUNT(*) FROM membresias m JOIN usuarios u ON u.id = m.usuario_id WHERE m.congregacion_id = c.id
              AND m.estado = 'activa' AND u.ultimo_acceso_en > UTC_TIMESTAMP() - INTERVAL 30 DAY) FROM congregaciones c
    UNION ALL SELECT c.id, 'informes_mes_anterior',
           (SELECT COUNT(*) FROM informes WHERE congregacion_id = c.id
              AND mes = CAST(DATE_FORMAT(fn_hoy(c.id) - INTERVAL 1 MONTH, '%Y-%m-01') AS DATE)) FROM congregaciones c
    UNION ALL SELECT c.id, 'asignaciones_futuras',
           (SELECT COUNT(*) FROM asignaciones a JOIN reuniones r ON r.id = a.reunion_id
             WHERE a.congregacion_id = c.id AND r.fecha >= fn_hoy(c.id)) FROM congregaciones c
    UNION ALL SELECT c.id, 'cambios_territorio_pendientes',
           (SELECT COUNT(*) FROM territorio_cambios WHERE congregacion_id = c.id AND estado = 'pendiente') FROM congregaciones c
  ) x
  ON DUPLICATE KEY UPDATE valor = VALUES(valor);
END $$

DROP PROCEDURE IF EXISTS sp_limpiar_vencidos $$
CREATE PROCEDURE sp_limpiar_vencidos()
COMMENT 'Borra lo que ya no sirve. Nunca toca auditoria'
BEGIN
  DELETE FROM usuario_tokens WHERE vence_en < UTC_TIMESTAMP() - INTERVAL 30 DAY;
  DELETE FROM sesiones WHERE vence_en < UTC_TIMESTAMP() - INTERVAL 30 DAY;
  DELETE FROM accesos WHERE creado_en < UTC_TIMESTAMP() - INTERVAL 1 YEAR;
  DELETE FROM correos_cola WHERE estado IN ('enviado','fallido') AND creado_en < UTC_TIMESTAMP() - INTERVAL 180 DAY;
  -- Sin proveedor de correo se acumulan: pasados dos días ya no sirven y pueden llevar enlaces de acceso.
  UPDATE correos_cola SET estado = 'fallido', datos = NULL, error = 'Venció sin enviarse'
   WHERE estado IN ('pendiente','enviando') AND creado_en < UTC_TIMESTAMP() - INTERVAL 2 DAY;
  DELETE FROM notificaciones WHERE creado_en < UTC_TIMESTAMP() - INTERVAL 180 DAY;
  UPDATE importaciones SET estado = 'descartada'
   WHERE estado = 'previa' AND creado_en < UTC_TIMESTAMP() - INTERVAL 7 DAY;
END $$

DELIMITER ;
