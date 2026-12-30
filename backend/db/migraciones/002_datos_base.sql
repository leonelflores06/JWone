INSERT INTO roles (id, clave, nombre, nivel, descripcion) VALUES
 (1,'admin','Administrador',50,'Poder total sobre la congregación y su configuración'),
 (2,'anciano','Anciano',40,'Gestiona todo, sin cambiar roles ni la configuración de la app'),
 (3,'siervo','Siervo ministerial',30,'Gestiona apartados específicos'),
 (4,'auxiliar','Auxiliar',20,'Como un hermano, con permisos excepcionales'),
 (5,'hermano','Hermano',10,'Consulta y completa sus propios formularios');

INSERT INTO permisos (id, clave, nombre) VALUES
 (1,'asignaciones.sonido','Asignar sonido'),
 (2,'asignaciones.reunion','Asignar partes de la reunión'),
 (3,'asignaciones.acomodadores','Asignar acomodadores'),
 (4,'limpieza.gestionar','Gestionar la limpieza'),
 (5,'asignaciones.importar','Cargar asignaciones desde Excel'),
 (6,'reuniones.gestionar','Cambiar días, asambleas y reuniones'),
 (7,'materiales.gestionar','Cargar material para sonido'),
 (8,'informes.gestionar','Ver y agrupar los informes de todos'),
 (9,'territorios.gestionar','Resolver cambios y cargar territorios'),
 (10,'miembros.gestionar','Gestionar hermanos e invitaciones'),
 (11,'metricas.ver','Ver métricas'),
 (12,'puestos.configurar','Configurar puestos y datos de la congregación'),
 (13,'roles.asignar','Asignar roles y permisos'),
 (14,'auditoria.ver','Ver la auditoría'),
 (15,'salidas.gestionar','Organizar las salidas de predicación'),
 (16,'anuncios.gestionar','Publicar cartas y anuncios');

INSERT INTO roles_permisos (rol_id, permiso_id) SELECT 1, id FROM permisos;
INSERT INTO roles_permisos (rol_id, permiso_id) SELECT 2, id FROM permisos WHERE id NOT IN (12,13,14);
INSERT INTO roles_permisos (rol_id, permiso_id) SELECT 3, id FROM permisos WHERE id IN (1,3,4,7,9,15);

INSERT INTO areas (id, clave, nombre, orden) VALUES
 (1,'sonido','Sonido',2),(2,'reunion','Reunión',1),(3,'acomodadores','Acomodadores',3),(4,'limpieza','Limpieza',4);

INSERT INTO puestos_plantilla (area_id, seccion, nombre, tipo_reunion, cupo, orden) VALUES
 (1,'general','Sonido','ambas',2,1),
 (1,'general','Microfonistas','ambas',2,2),
 (1,'general','Plataforma','ambas',1,3),
 (2,'general','Presidente','ambas',1,1),
 (2,'general','Oración inicial','ambas',1,2),
 (2,'tesoros','Tesoros de la Biblia','entre_semana',1,10),
 (2,'tesoros','Busquemos perlas escondidas','entre_semana',1,11),
 (2,'tesoros','Lectura de la Biblia','entre_semana',1,12),
 (2,'maestros','Seamos mejores maestros 1','entre_semana',2,20),
 (2,'maestros','Seamos mejores maestros 2','entre_semana',2,21),
 (2,'maestros','Seamos mejores maestros 3','entre_semana',2,22),
 (2,'vida','Nuestra vida cristiana','entre_semana',1,30),
 (2,'vida','Estudio bíblico de la congregación','entre_semana',2,31),
 (2,'general','Discurso público','fin_de_semana',1,40),
 (2,'general','Estudio de La Atalaya','fin_de_semana',1,41),
 (2,'general','Lector de La Atalaya','fin_de_semana',1,42),
 (2,'general','Oración final','ambas',1,90),
 (3,'general','Acomodadores','ambas',2,1),
 (4,'general','Responsable de limpieza','ambas',1,1);

INSERT INTO correo_plantillas (clave, asunto, cuerpo, boton) VALUES
 ('verificar_correo','Confirmá tu cuenta','Hola {{nombre}}. Tocá el botón para confirmar tu correo y empezar a usar la app. El enlace vence en 24 horas.\n\nSi no creaste esta cuenta, ignorá este mensaje.','Confirmar mi cuenta'),
 ('cuenta_existente','Ya tenés una cuenta','Hola {{nombre}}. Alguien intentó crear una cuenta con este correo, pero ya existe una. Si fuiste vos, entrá con tu clave o recuperala.','Entrar'),
 ('restablecer_clave','Cambiar tu clave','Hola {{nombre}}. Tocá el botón para elegir una clave nueva. El enlace vence en 1 hora.\n\nSi no lo pediste, ignorá este mensaje: tu clave no cambia.','Elegir clave nueva'),
 ('clave_cambiada','Tu clave cambió','Hola {{nombre}}. La clave de tu cuenta se cambió y se cerraron las otras sesiones. Si no fuiste vos, recuperala ahora.','Recuperar mi clave'),
 ('invitacion','Te invitaron a la congregación {{congregacion}}','{{invita}} te invitó a unirte a la congregación {{congregacion}}. Tu código es {{codigo}}.','Unirme'),
 ('rol_cambiado','Tu rol cambió','Hola {{nombre}}. Ahora tu rol en {{congregacion}} es: {{rol}}.','Abrir la app'),
 ('recordatorio_informe','Falta tu informe de predicación','Hola {{nombre}}. Todavía no recibimos tu informe de {{mes}}. Lleva menos de un minuto y se entrega hasta el día 5.','Completar mi informe'),
 ('recordatorio_asignacion','Tenés una asignación el {{fecha}}','Hola {{nombre}}. El {{fecha}} a las {{hora}} tenés asignado: {{puesto}}.','Ver mis asignaciones');
