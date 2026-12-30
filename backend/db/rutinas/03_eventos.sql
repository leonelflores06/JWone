-- Requieren event_scheduler = ON. Los correos se encolan acá y los envía la API.
DELIMITER $$

DROP EVENT IF EXISTS ev_generar_semanas $$
CREATE EVENT ev_generar_semanas ON SCHEDULE EVERY 6 HOUR DO
BEGIN SET @app_origen = 'evento'; CALL sp_generar_todas(); END $$

DROP EVENT IF EXISTS ev_recordatorios $$
CREATE EVENT ev_recordatorios ON SCHEDULE EVERY 1 HOUR DO
BEGIN
  SET @app_origen = 'evento';
  CALL sp_recordatorios_informes();
  CALL sp_recordatorios_asignaciones();
END $$

DROP EVENT IF EXISTS ev_mantenimiento $$
CREATE EVENT ev_mantenimiento ON SCHEDULE EVERY 12 HOUR DO
BEGIN
  SET @app_origen = 'evento';
  CALL sp_calcular_metricas();
  CALL sp_limpiar_vencidos();
END $$

DELIMITER ;
