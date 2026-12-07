-- ============================================================
--  Trattovia (CRM omnicanal) · Roles y permisos
-- ============================================================
--  Esta app usa 2 roles:
--    • Dueño   (dueno)   -> ve y gestiona todo el negocio.
--    • Agente  (agente)  -> atiende SUS conversaciones y las que están sin asignar.
--
--  Permisos de la app (formato tema.accion):
--    conversaciones.ver    usar la bandeja: ver y responder las conversaciones propias
--                          y las que están sin asignar, sus contactos y sus oportunidades
--    conversaciones.todas  ver y gestionar TODAS las conversaciones, contactos y
--                          oportunidades, reasignar y ver los reportes de todo el equipo
--    respuestas.editar     crear, editar y borrar respuestas rápidas
--    canales.ver           ver los canales conectados y el estado de Zernio
--    reportes.ver          ver los reportes (cada quien ve los datos que le tocan)
--  Además se usan los permisos base: negocio.editar, equipo.ver, equipo.gestionar
--  y datos.exportar (solo el Dueño).
--
--  El nombre del rol que se ve en la app sale de src/config.ts -> roles.
--  El de abajo es solo el valor de respaldo.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Quitar el ejemplo de la plantilla (tabla productos)
-- ------------------------------------------------------------
drop table if exists public.productos;
delete from public.permisos_rol where permiso like 'productos.%';

-- ------------------------------------------------------------
-- 2) Rol Agente
-- ------------------------------------------------------------
insert into public.roles (clave, nombre, descripcion, orden) values
  ('agente', 'Agente', 'Atiende sus conversaciones y las que están sin asignar.', 2)
on conflict (clave) do nothing;

update public.roles
   set descripcion = 'Ve y gestiona todo: conversaciones, contactos, oportunidades, canales, reportes y el equipo.'
 where clave = 'dueno';

-- ------------------------------------------------------------
-- 3) Esta app no usa los roles Administrador ni Miembro de la plantilla.
--    Si alguien ya los tenía, pasa a ser Agente antes de borrarlos.
-- ------------------------------------------------------------
update public.miembros     set rol = 'agente' where rol in ('admin', 'miembro');
update public.invitaciones set rol = 'agente' where rol in ('admin', 'miembro');
delete from public.roles where clave in ('admin', 'miembro');

-- ------------------------------------------------------------
-- 4) Qué puede hacer cada rol
-- ------------------------------------------------------------
insert into public.permisos_rol (rol, permiso) values
  -- Dueño: todos los permisos de la app (los base ya los tiene)
  ('dueno',  'conversaciones.ver'),
  ('dueno',  'conversaciones.todas'),
  ('dueno',  'respuestas.editar'),
  ('dueno',  'canales.ver'),
  ('dueno',  'reportes.ver'),
  -- Agente: solo lo suyo. No exporta, no ve canales ni gestiona el equipo.
  ('agente', 'conversaciones.ver'),
  ('agente', 'reportes.ver')
on conflict do nothing;
