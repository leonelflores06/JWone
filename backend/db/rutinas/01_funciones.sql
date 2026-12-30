DELIMITER $$

DROP FUNCTION IF EXISTS fn_ahora $$
CREATE FUNCTION fn_ahora(p_congregacion BIGINT UNSIGNED) RETURNS DATETIME
READS SQL DATA
COMMENT 'Fecha y hora local de la congregación'
BEGIN
  RETURN UTC_TIMESTAMP() + INTERVAL
    COALESCE((SELECT desfase_utc_min FROM congregaciones WHERE id = p_congregacion), 0) MINUTE;
END $$

DROP FUNCTION IF EXISTS fn_hoy $$
CREATE FUNCTION fn_hoy(p_congregacion BIGINT UNSIGNED) RETURNS DATE
READS SQL DATA
RETURN DATE(fn_ahora(p_congregacion)) $$

DROP FUNCTION IF EXISTS fn_lunes $$
CREATE FUNCTION fn_lunes(p_fecha DATE) RETURNS DATE
DETERMINISTIC
RETURN p_fecha - INTERVAL WEEKDAY(p_fecha) DAY $$

DROP FUNCTION IF EXISTS fn_nombre_mes $$
CREATE FUNCTION fn_nombre_mes(p_fecha DATE) RETURNS VARCHAR(30)
DETERMINISTIC
RETURN CONCAT(ELT(MONTH(p_fecha),'enero','febrero','marzo','abril','mayo','junio','julio',
  'agosto','septiembre','octubre','noviembre','diciembre'), ' de ', YEAR(p_fecha)) $$

DELIMITER ;
