-- ============================================================
--  Multiusuario: negocios, equipo, roles, permisos,
--  invitaciones y notificaciones
-- ============================================================
--  Cómo funciona (resumen):
--
--   • Cada persona que se registra crea su NEGOCIO y queda como Dueño.
--   • MIEMBROS = las personas de un negocio. Cada una tiene un ROL
--     y puede estar activa o desactivada.
--   • Los PERMISOS de cada rol están en la tabla `permisos_rol`.
--     Cada app agrega sus propios roles y permisos en su migración
--     (ver CLAUDE.md -> "Multiusuario, roles y permisos").
--   • TODA tabla con datos del negocio lleva `negocio_id`, y sus reglas
--     RLS usan privado.negocios_con_permiso('permiso').
--     Así cada negocio ve solo sus datos, y la base de datos (no la
--     pantalla) decide quién puede ver o cambiar cada cosa.
--   • INVITACIONES: se crean con la función del servidor
--     `invitar-miembro`, que además envía el correo.
--   • NOTIFICACIONES: alimentan la campana de la app.
--
--  Reglas del equipo (se validan aquí, en la base de datos):
--   • Nadie puede cambiar su propio rol ni desactivarse a sí mismo.
--   • Solo un Dueño puede nombrar, cambiar o desactivar a otro Dueño.
--   • El negocio siempre conserva al menos un Dueño activo.
-- ============================================================


-- ============================================================
--  1) ROLES Y PERMISOS
-- ============================================================
create table public.roles (
  clave       text primary key check (clave ~ '^[a-z][a-z0-9_]*$'),
  nombre      text not null check (char_length(nombre) between 1 and 60),
  descripcion text check (char_length(descripcion) <= 300),
  -- Orden en las listas: primero los roles con más poder.
  orden       integer not null default 100
);

comment on table public.roles is
  'Roles dentro de un negocio. El rol "dueno" es obligatorio: no lo borres ni le cambies la clave.';

create table public.permisos_rol (
  rol     text not null references public.roles (clave) on update cascade on delete cascade,
  -- Formato "tema.accion", por ejemplo: productos.ver, productos.editar
  permiso text not null check (permiso ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  primary key (rol, permiso)
);

comment on table public.permisos_rol is
  'Qué puede hacer cada rol. Las reglas RLS y la pantalla leen de aquí.';

alter table public.roles enable row level security;
alter table public.permisos_rol enable row level security;

-- Cualquier usuario con sesión puede leer la lista de roles y permisos
-- (la pantalla Equipo la usa para mostrar las opciones).
create policy "Usuarios con sesión ven los roles"
  on public.roles for select to authenticated using (true);

create policy "Usuarios con sesión ven los permisos"
  on public.permisos_rol for select to authenticated using (true);

revoke all on public.roles, public.permisos_rol from anon, authenticated;
grant select on public.roles, public.permisos_rol to authenticated;

-- Roles base de app-base. Cada app puede agregar más (ver CLAUDE.md).
insert into public.roles (clave, nombre, descripcion, orden) values
  ('dueno',   'Dueño',         'Control total del negocio, incluido su equipo y otros dueños.', 1),
  ('admin',   'Administrador', 'Gestiona el equipo y los datos del negocio.',                   2),
  ('miembro', 'Miembro',       'Consulta la información del negocio.',                          3);

-- Permisos base:
--   negocio.editar    -> cambiar el nombre del negocio
--   equipo.ver        -> ver quién forma parte del equipo
--   equipo.gestionar  -> invitar, cambiar roles y desactivar personas
--   productos.ver     -> ver los productos
--   productos.editar  -> crear, editar y borrar productos
--   datos.exportar    -> descargar listados en Excel o PDF
insert into public.permisos_rol (rol, permiso) values
  ('dueno',   'negocio.editar'),
  ('dueno',   'equipo.ver'),
  ('dueno',   'equipo.gestionar'),
  ('dueno',   'productos.ver'),
  ('dueno',   'productos.editar'),
  ('dueno',   'datos.exportar'),
  ('admin',   'equipo.ver'),
  ('admin',   'equipo.gestionar'),
  ('admin',   'productos.ver'),
  ('admin',   'productos.editar'),
  ('admin',   'datos.exportar'),
  ('miembro', 'equipo.ver'),
  ('miembro', 'productos.ver');


-- ============================================================
--  2) NEGOCIOS Y MIEMBROS
-- ============================================================
create table public.negocios (
  id             uuid primary key default gen_random_uuid(),
  nombre         text not null check (char_length(trim(nombre)) between 1 and 120),
  creado_por     uuid references auth.users (id) on delete set null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

comment on table public.negocios is 'Cada negocio tiene su propio equipo y sus propios datos.';

create table public.miembros (
  id             bigint generated always as identity primary key,
  negocio_id     uuid not null references public.negocios (id) on delete cascade,
  usuario_id     uuid not null references auth.users (id) on delete cascade,
  rol            text not null references public.roles (clave) on update cascade,
  -- Una persona desactivada no ve nada del negocio, pero su historial se conserva.
  activo         boolean not null default true,
  invitado_por   uuid references auth.users (id) on delete set null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (negocio_id, usuario_id)
);

comment on table public.miembros is 'Personas de cada negocio, con su rol. Se cambia solo con las funciones de equipo.';

create index miembros_usuario_activo_idx on public.miembros (usuario_id) where activo;
-- Índices para que borrar un usuario no tenga que recorrer tablas enteras.
create index negocios_creado_por_idx on public.negocios (creado_por);
create index miembros_invitado_por_idx on public.miembros (invitado_por);

create trigger negocios_actualizado
  before update on public.negocios
  for each row execute function privado.marcar_actualizado();

create trigger miembros_actualizado
  before update on public.miembros
  for each row execute function privado.marcar_actualizado();


-- ============================================================
--  3) FUNCIONES PARA VALIDAR EL ROL (esquema privado)
-- ============================================================
--  Se usan en las reglas RLS de TODAS las tablas del negocio.
--  Son "security definer" para poder leer `miembros` sin chocar con
--  sus propias reglas RLS, y viven en el esquema `privado`, que no
--  se expone en la API.
-- ------------------------------------------------------------

-- Negocios donde el usuario actual es miembro activo.
create or replace function privado.negocios_del_usuario()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.negocio_id
  from public.miembros m
  where m.usuario_id = (select auth.uid())
    and m.activo
$$;

-- Negocios donde el usuario actual tiene un permiso.
-- Uso en RLS:  negocio_id in (select privado.negocios_con_permiso('productos.ver'))
create or replace function privado.negocios_con_permiso(p_permiso text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.negocio_id
  from public.miembros m
  join public.permisos_rol p on p.rol = m.rol
  where m.usuario_id = (select auth.uid())
    and m.activo
    and p.permiso = p_permiso
$$;

-- Rol del usuario actual en un negocio (null si no es miembro activo).
create or replace function privado.rol_en(p_negocio uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.rol
  from public.miembros m
  where m.negocio_id = p_negocio
    and m.usuario_id = (select auth.uid())
    and m.activo
$$;

-- ¿El usuario actual es miembro activo del negocio?
create or replace function privado.es_miembro(p_negocio uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.miembros m
    where m.negocio_id = p_negocio
      and m.usuario_id = (select auth.uid())
      and m.activo
  )
$$;

-- ¿El usuario actual tiene este permiso en el negocio?
create or replace function privado.tiene_permiso(p_negocio uuid, p_permiso text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.miembros m
    join public.permisos_rol p on p.rol = m.rol
    where m.negocio_id = p_negocio
      and m.usuario_id = (select auth.uid())
      and m.activo
      and p.permiso = p_permiso
  )
$$;

-- Corta la operación con un error claro si falta el permiso.
-- Úsala al inicio de tus funciones:  perform privado.exigir_permiso(p_negocio, 'equipo.gestionar');
create or replace function privado.exigir_permiso(p_negocio uuid, p_permiso text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not privado.tiene_permiso(p_negocio, p_permiso) then
    raise exception 'No tienes permiso para hacer esto.' using errcode = '42501';
  end if;
end;
$$;

-- Corta la operación si el negocio se quedaría sin ningún Dueño activo.
create or replace function privado.exigir_otro_dueno(p_negocio uuid, p_excepto uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.miembros m
    where m.negocio_id = p_negocio
      and m.rol = 'dueno'
      and m.activo
      and m.usuario_id <> p_excepto
  ) then
    raise exception 'El negocio debe conservar al menos un Dueño activo.';
  end if;
end;
$$;

-- Nombre para mostrar de un usuario (su nombre o, si no tiene, su correo).
create or replace function privado.nombre_usuario(p_usuario uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(trim(p.nombre), ''), u.email::text, 'Alguien')
  from auth.users u
  left join public.perfiles p on p.id = u.id
  where u.id = p_usuario
$$;


-- ============================================================
--  4) REGLAS RLS DE NEGOCIOS Y MIEMBROS
-- ============================================================
alter table public.negocios enable row level security;

create policy "Ver mis negocios"
  on public.negocios for select
  to authenticated
  using (id in (select privado.negocios_del_usuario()));

create policy "Editar el nombre de mi negocio"
  on public.negocios for update
  to authenticated
  using (id in (select privado.negocios_con_permiso('negocio.editar')))
  with check (id in (select privado.negocios_con_permiso('negocio.editar')));

revoke all on public.negocios from anon, authenticated;
grant select on public.negocios to authenticated;
-- Desde la app solo se puede cambiar el nombre (los negocios se crean con crear_negocio()).
grant update (nombre) on public.negocios to authenticated;

alter table public.miembros enable row level security;

-- Cada persona ve sus propias membresías, y quien tiene equipo.ver ve a su equipo.
-- Para agregar, cambiar o desactivar personas se usan las funciones de equipo (más abajo).
create policy "Ver mi membresía y mi equipo"
  on public.miembros for select
  to authenticated
  using (
    usuario_id = (select auth.uid())
    or negocio_id in (select privado.negocios_con_permiso('equipo.ver'))
  );

revoke all on public.miembros from anon, authenticated;
grant select on public.miembros to authenticated;


-- ============================================================
--  5) INVITACIONES
-- ============================================================
create table public.invitaciones (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios (id) on delete cascade,
  email         text not null check (
                  email = lower(trim(email))
                  and char_length(email) <= 254
                  and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
                ),
  rol           text not null references public.roles (clave) on update cascade,
  estado        text not null default 'pendiente'
                  check (estado in ('pendiente', 'aceptada', 'rechazada', 'cancelada')),
  invitado_por  uuid references auth.users (id) on delete set null,
  creado_en     timestamptz not null default now(),
  expira_en     timestamptz not null default now() + interval '7 days',
  respondida_en timestamptz
);

comment on table public.invitaciones is 'Invitaciones por correo para unirse a un negocio.';

-- Solo una invitación pendiente por correo y negocio.
create unique index invitaciones_pendiente_unica
  on public.invitaciones (negocio_id, email) where estado = 'pendiente';
create index invitaciones_email_pendiente_idx
  on public.invitaciones (email) where estado = 'pendiente';
create index invitaciones_invitado_por_idx on public.invitaciones (invitado_por);

alter table public.invitaciones enable row level security;

create policy "Quien gestiona el equipo ve sus invitaciones"
  on public.invitaciones for select
  to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('equipo.gestionar')));

revoke all on public.invitaciones from anon, authenticated;
grant select on public.invitaciones to authenticated;


-- ============================================================
--  6) NOTIFICACIONES (campana de la app)
-- ============================================================
create table public.notificaciones (
  id         bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  negocio_id uuid references public.negocios (id) on delete cascade,
  titulo     text not null check (char_length(titulo) between 1 and 200),
  mensaje    text check (char_length(mensaje) <= 1000),
  -- Solo rutas internas de la app (ej: /equipo), nunca enlaces externos.
  enlace     text check (enlace ~ '^/([^/].*)?$'),
  leida      boolean not null default false,
  creado_en  timestamptz not null default now()
);

comment on table public.notificaciones is
  'Avisos para cada usuario. Se crean con privado.notificar() o privado.notificar_con_permiso().';

create index notificaciones_usuario_idx on public.notificaciones (usuario_id, creado_en desc);
create index notificaciones_negocio_idx on public.notificaciones (negocio_id);

alter table public.notificaciones enable row level security;

create policy "Ver mis notificaciones"
  on public.notificaciones for select
  to authenticated
  using (usuario_id = (select auth.uid()));

create policy "Marcar mis notificaciones como leídas"
  on public.notificaciones for update
  to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

create policy "Borrar mis notificaciones"
  on public.notificaciones for delete
  to authenticated
  using (usuario_id = (select auth.uid()));

revoke all on public.notificaciones from anon, authenticated;
grant select, delete on public.notificaciones to authenticated;
-- Desde la app solo se puede cambiar "leida".
grant update (leida) on public.notificaciones to authenticated;

-- Avisos en vivo: la campana se entera al instante de las nuevas notificaciones.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notificaciones;
  end if;
end;
$$;

-- Crea una notificación para un usuario.
-- Úsala desde tus funciones o triggers:
--   perform privado.notificar(usuario_id, negocio_id, 'Título', 'Mensaje', '/ruta');
create or replace function privado.notificar(
  p_usuario uuid,
  p_negocio uuid,
  p_titulo  text,
  p_mensaje text default null,
  p_enlace  text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificaciones (usuario_id, negocio_id, titulo, mensaje, enlace)
  values (p_usuario, p_negocio, left(p_titulo, 200), left(p_mensaje, 1000), p_enlace)
$$;

-- Notifica a todas las personas activas del negocio que tengan un permiso.
-- Ejemplo: avisar a quienes gestionan el equipo.
--   perform privado.notificar_con_permiso(negocio_id, 'equipo.gestionar', 'Título', 'Mensaje', '/equipo');
create or replace function privado.notificar_con_permiso(
  p_negocio uuid,
  p_permiso text,
  p_titulo  text,
  p_mensaje text default null,
  p_enlace  text default null,
  p_excepto uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  insert into public.notificaciones (usuario_id, negocio_id, titulo, mensaje, enlace)
  select distinct m.usuario_id, p_negocio, left(p_titulo, 200), left(p_mensaje, 1000), p_enlace
  from public.miembros m
  join public.permisos_rol p on p.rol = m.rol
  where m.negocio_id = p_negocio
    and m.activo
    and p.permiso = p_permiso
    and m.usuario_id is distinct from p_excepto;
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;


-- ============================================================
--  7) PRODUCTOS: ahora pertenecen a un negocio
-- ============================================================
alter table public.productos
  add column negocio_id uuid references public.negocios (id) on delete cascade;

-- Si la app ya tenía usuarios y productos (antes de esta migración):
--   • cada usuario existente recibe su propio negocio como Dueño;
--   • los productos existentes pasan al negocio del primer usuario.
-- En una instalación nueva no hay usuarios ni productos y esto no hace nada.
do $$
declare
  v_usuario record;
  v_negocio uuid;
begin
  for v_usuario in
    select u.id, coalesce(nullif(trim(p.nombre), ''), split_part(u.email, '@', 1)) as nombre
    from auth.users u
    left join public.perfiles p on p.id = u.id
    order by u.created_at
  loop
    insert into public.negocios (nombre, creado_por)
    values (left('Negocio de ' || v_usuario.nombre, 120), v_usuario.id)
    returning id into v_negocio;

    insert into public.miembros (negocio_id, usuario_id, rol)
    values (v_negocio, v_usuario.id, 'dueno');
  end loop;

  select n.id into v_negocio
  from public.negocios n
  join auth.users u on u.id = n.creado_por
  order by u.created_at
  limit 1;

  if v_negocio is not null then
    update public.productos set negocio_id = v_negocio where negocio_id is null;
  else
    -- Sin usuarios no hay a quién asignarlos: eran solo datos de ejemplo.
    delete from public.productos where negocio_id is null;
  end if;
end;
$$;

alter table public.productos alter column negocio_id set not null;

drop index if exists public.productos_activo_creado_en_idx;
create index productos_negocio_activo_idx on public.productos (negocio_id, activo, creado_en desc);

-- Reglas nuevas: cada negocio ve y edita solo sus productos, según el permiso.
drop policy if exists "Usuarios con sesión ven los productos" on public.productos;

create policy "Ver productos de mi negocio"
  on public.productos for select
  to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('productos.ver')));

create policy "Crear productos en mi negocio"
  on public.productos for insert
  to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('productos.editar')));

create policy "Editar productos de mi negocio"
  on public.productos for update
  to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('productos.editar')))
  with check (negocio_id in (select privado.negocios_con_permiso('productos.editar')));

create policy "Borrar productos de mi negocio"
  on public.productos for delete
  to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('productos.editar')));

revoke all on public.productos from anon, authenticated;
grant select, insert, update, delete on public.productos to authenticated;


-- ============================================================
--  8) REGISTRO: quien se registra crea su negocio como Dueño
-- ============================================================
drop trigger if exists al_registrar_usuario on auth.users;
drop function if exists privado.crear_perfil_nuevo_usuario();

create or replace function privado.al_registrar_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_negocio    uuid;
  v_invitacion text := new.raw_user_meta_data ->> 'invitacion';
begin
  -- 1) Perfil con el nombre que escribió en el registro
  insert into public.perfiles (id, nombre)
  values (new.id, left(nullif(trim(new.raw_user_meta_data ->> 'nombre'), ''), 100));

  -- 2) Si la cuenta la creó una invitación, NO crea un negocio propio: la persona
  --    entra al negocio que la invitó al abrir el enlace del correo (/bienvenida).
  --    La función invitar-miembro envía el id de la invitación en los datos del
  --    usuario; aquí se comprueba que sea una invitación pendiente para ESE correo.
  --    (Esto solo evita crear el negocio propio: para entrar al negocio que invita
  --    hace falta abrir el enlace del correo, que confirma que el correo es suyo.)
  if new.invited_at is not null
     or (
       v_invitacion ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and exists (
         select 1 from public.invitaciones i
         where i.id = v_invitacion::uuid
           and i.email = lower(new.email)
           and i.estado = 'pendiente'
       )
     ) then
    return new;
  end if;

  -- 3) Registro normal: crea su negocio y lo deja como Dueño
  insert into public.negocios (nombre, creado_por)
  values (
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'nombre_negocio'), ''), 'Mi negocio'), 120),
    new.id
  )
  returning id into v_negocio;

  insert into public.miembros (negocio_id, usuario_id, rol)
  values (v_negocio, new.id, 'dueno');

  return new;
end;
$$;

create trigger al_registrar_usuario
  after insert on auth.users
  for each row execute function privado.al_registrar_usuario();


-- ============================================================
--  9) FUNCIONES DE EQUIPO (las llama la app)
-- ============================================================
--  La lógica vive en el esquema privado (security definer) y valida
--  permisos y reglas. Más abajo, en la sección 10, cada una tiene un
--  "atajo" en public para que la app la pueda llamar con supabase.rpc().
-- ------------------------------------------------------------

-- Lista del equipo con nombre y correo (el correo vive en auth.users).
create or replace function privado.listar_equipo(p_negocio uuid)
returns table (
  miembro_id bigint,
  usuario_id uuid,
  nombre     text,
  email      text,
  rol        text,
  rol_nombre text,
  activo     boolean,
  es_yo      boolean,
  creado_en  timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform privado.exigir_permiso(p_negocio, 'equipo.ver');

  return query
    select m.id, m.usuario_id, nullif(trim(p.nombre), ''), u.email::text, m.rol, r.nombre,
           m.activo, m.usuario_id = (select auth.uid()), m.creado_en
    from public.miembros m
    join auth.users u on u.id = m.usuario_id
    join public.roles r on r.clave = m.rol
    left join public.perfiles p on p.id = m.usuario_id
    where m.negocio_id = p_negocio
    order by m.activo desc, r.orden, coalesce(nullif(trim(p.nombre), ''), u.email::text);
end;
$$;

-- Crea una invitación. La función del servidor `invitar-miembro` la llama
-- y, si `enviar_correo` es true, envía el correo de Supabase Auth.
-- Si la persona ya tiene una cuenta confirmada, se le avisa en la campana.
create or replace function privado.invitar_miembro(p_negocio uuid, p_email text, p_rol text)
returns table (invitacion_id uuid, enviar_correo boolean, negocio_nombre text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_email          text := lower(trim(coalesce(p_email, '')));
  v_yo             uuid := (select auth.uid());
  v_usuario        uuid;
  v_confirmado     boolean;
  v_invitacion     uuid;
  v_negocio_nombre text;
  v_rol_nombre     text;
begin
  perform privado.exigir_permiso(p_negocio, 'equipo.gestionar');

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'Ese correo no es válido.';
  end if;

  select r.nombre into v_rol_nombre from public.roles r where r.clave = p_rol;
  if v_rol_nombre is null then
    raise exception 'Ese rol no existe.';
  end if;

  if p_rol = 'dueno' and privado.rol_en(p_negocio) is distinct from 'dueno' then
    raise exception 'Solo un Dueño puede invitar a otro Dueño.' using errcode = '42501';
  end if;

  select u.id, u.email_confirmed_at is not null
    into v_usuario, v_confirmado
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_usuario is not null and exists (
    select 1 from public.miembros m where m.negocio_id = p_negocio and m.usuario_id = v_usuario
  ) then
    raise exception 'Esa persona ya es parte del equipo. Si está desactivada, reactívala desde la lista.';
  end if;

  -- Las invitaciones vencidas se cancelan para poder invitar de nuevo.
  update public.invitaciones i
     set estado = 'cancelada', respondida_en = now()
   where i.negocio_id = p_negocio and i.email = v_email
     and i.estado = 'pendiente' and i.expira_en < now();

  if exists (
    select 1 from public.invitaciones i
    where i.negocio_id = p_negocio and i.email = v_email and i.estado = 'pendiente'
  ) then
    raise exception 'Ya hay una invitación pendiente para ese correo.';
  end if;

  insert into public.invitaciones (negocio_id, email, rol, invitado_por)
  values (p_negocio, v_email, p_rol, v_yo)
  returning id into v_invitacion;

  select n.nombre into v_negocio_nombre from public.negocios n where n.id = p_negocio;

  if v_usuario is not null and v_confirmado then
    perform privado.notificar(
      v_usuario, p_negocio,
      'Te invitaron a ' || v_negocio_nombre,
      privado.nombre_usuario(v_yo) || ' te invitó a unirte como ' || v_rol_nombre
        || '. Acepta la invitación en tu panel.',
      '/'
    );
  end if;

  return query select v_invitacion, not coalesce(v_confirmado, false), v_negocio_nombre;
end;
$$;

-- Acepta una invitación dirigida al correo del usuario actual.
-- Devuelve el id del negocio al que entró.
create or replace function privado.aceptar_invitacion(p_invitacion uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo         uuid := (select auth.uid());
  v_email      text;
  v_confirmado boolean;
  v_inv        public.invitaciones%rowtype;
  v_rol_nombre text;
begin
  select lower(u.email), u.email_confirmed_at is not null
    into v_email, v_confirmado
  from auth.users u
  where u.id = v_yo;

  -- Solo quien demostró que el correo es suyo puede aceptar.
  if not coalesce(v_confirmado, false) then
    raise exception 'Primero confirma tu correo para aceptar invitaciones.' using errcode = '42501';
  end if;

  select * into v_inv
  from public.invitaciones i
  where i.id = p_invitacion and i.email = v_email
  for update;

  if not found or v_inv.estado <> 'pendiente' then
    raise exception 'Esta invitación ya no está disponible.';
  end if;

  if v_inv.expira_en < now() then
    raise exception 'Esta invitación venció. Pide que te inviten de nuevo.';
  end if;

  insert into public.miembros (negocio_id, usuario_id, rol, invitado_por)
  values (v_inv.negocio_id, v_yo, v_inv.rol, v_inv.invitado_por)
  on conflict (negocio_id, usuario_id)
    do update set rol = excluded.rol, activo = true, invitado_por = excluded.invitado_por;

  update public.invitaciones
     set estado = 'aceptada', respondida_en = now()
   where id = v_inv.id;

  select r.nombre into v_rol_nombre from public.roles r where r.clave = v_inv.rol;

  perform privado.notificar_con_permiso(
    v_inv.negocio_id, 'equipo.gestionar',
    privado.nombre_usuario(v_yo) || ' se unió al equipo',
    'Entró como ' || v_rol_nombre || '.',
    '/equipo',
    v_yo
  );

  return v_inv.negocio_id;
end;
$$;

-- Acepta todas las invitaciones pendientes del usuario actual.
-- La usa la pantalla de bienvenida (cuando llega desde el correo de invitación).
create or replace function privado.aceptar_invitaciones_pendientes()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_inv   record;
  v_total integer := 0;
begin
  for v_inv in
    select i.id
    from public.invitaciones i
    join auth.users u on lower(u.email) = i.email
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and i.estado = 'pendiente'
      and i.expira_en >= now()
  loop
    perform privado.aceptar_invitacion(v_inv.id);
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;

-- Rechaza una invitación dirigida al correo del usuario actual.
create or replace function privado.rechazar_invitacion(p_invitacion uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo  uuid := (select auth.uid());
  v_inv public.invitaciones%rowtype;
begin
  select i.* into v_inv
  from public.invitaciones i
  join auth.users u on lower(u.email) = i.email
  where i.id = p_invitacion
    and u.id = v_yo
    and u.email_confirmed_at is not null
    and i.estado = 'pendiente'
  for update of i;

  if not found then
    raise exception 'Esta invitación ya no está disponible.';
  end if;

  update public.invitaciones
     set estado = 'rechazada', respondida_en = now()
   where id = v_inv.id;

  if v_inv.invitado_por is not null then
    perform privado.notificar(
      v_inv.invitado_por, v_inv.negocio_id,
      privado.nombre_usuario(v_yo) || ' rechazó la invitación',
      null,
      '/equipo'
    );
  end if;
end;
$$;

-- Invitaciones pendientes del usuario actual (con el nombre del negocio).
create or replace function privado.mis_invitaciones()
returns table (
  id                  uuid,
  negocio_id          uuid,
  negocio_nombre      text,
  rol_nombre          text,
  invitado_por_nombre text,
  creado_en           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
    select i.id, i.negocio_id, n.nombre, r.nombre, privado.nombre_usuario(i.invitado_por), i.creado_en
    from public.invitaciones i
    join public.negocios n on n.id = i.negocio_id
    join public.roles r on r.clave = i.rol
    join auth.users u on lower(u.email) = i.email
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and i.estado = 'pendiente'
      and i.expira_en >= now()
    order by i.creado_en desc;
end;
$$;

-- Cancela una invitación pendiente (quien gestiona el equipo).
create or replace function privado.cancelar_invitacion(p_invitacion uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_negocio uuid;
begin
  select i.negocio_id into v_negocio
  from public.invitaciones i
  where i.id = p_invitacion and i.estado = 'pendiente';

  if v_negocio is null then
    raise exception 'Esta invitación ya no está pendiente.';
  end if;

  perform privado.exigir_permiso(v_negocio, 'equipo.gestionar');

  update public.invitaciones
     set estado = 'cancelada', respondida_en = now()
   where id = p_invitacion;
end;
$$;

-- Cambia el rol de una persona del equipo.
create or replace function privado.cambiar_rol_miembro(p_miembro bigint, p_rol text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo             uuid := (select auth.uid());
  v_m              public.miembros%rowtype;
  v_rol_nombre     text;
  v_negocio_nombre text;
begin
  select * into v_m from public.miembros m where m.id = p_miembro for update;
  if not found then
    raise exception 'Esa persona no está en el equipo.';
  end if;

  perform privado.exigir_permiso(v_m.negocio_id, 'equipo.gestionar');

  if v_m.usuario_id = v_yo then
    raise exception 'No puedes cambiar tu propio rol.';
  end if;

  select r.nombre into v_rol_nombre from public.roles r where r.clave = p_rol;
  if v_rol_nombre is null then
    raise exception 'Ese rol no existe.';
  end if;

  if (v_m.rol = 'dueno' or p_rol = 'dueno')
     and privado.rol_en(v_m.negocio_id) is distinct from 'dueno' then
    raise exception 'Solo un Dueño puede nombrar o cambiar a otro Dueño.' using errcode = '42501';
  end if;

  if v_m.rol = p_rol then
    return;
  end if;

  if v_m.rol = 'dueno' and v_m.activo then
    perform privado.exigir_otro_dueno(v_m.negocio_id, v_m.usuario_id);
  end if;

  update public.miembros set rol = p_rol where id = p_miembro;

  select n.nombre into v_negocio_nombre from public.negocios n where n.id = v_m.negocio_id;
  perform privado.notificar(
    v_m.usuario_id, v_m.negocio_id,
    'Tu rol cambió',
    'Ahora eres ' || v_rol_nombre || ' en ' || v_negocio_nombre || '.',
    '/'
  );
end;
$$;

-- Activa o desactiva a una persona del equipo.
create or replace function privado.cambiar_estado_miembro(p_miembro bigint, p_activo boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo             uuid := (select auth.uid());
  v_m              public.miembros%rowtype;
  v_negocio_nombre text;
begin
  select * into v_m from public.miembros m where m.id = p_miembro for update;
  if not found then
    raise exception 'Esa persona no está en el equipo.';
  end if;

  perform privado.exigir_permiso(v_m.negocio_id, 'equipo.gestionar');

  if v_m.usuario_id = v_yo then
    raise exception 'No puedes desactivarte a ti mismo.';
  end if;

  if v_m.rol = 'dueno' and privado.rol_en(v_m.negocio_id) is distinct from 'dueno' then
    raise exception 'Solo un Dueño puede activar o desactivar a otro Dueño.' using errcode = '42501';
  end if;

  if v_m.activo = p_activo then
    return;
  end if;

  if not p_activo and v_m.rol = 'dueno' then
    perform privado.exigir_otro_dueno(v_m.negocio_id, v_m.usuario_id);
  end if;

  update public.miembros set activo = p_activo where id = p_miembro;

  select n.nombre into v_negocio_nombre from public.negocios n where n.id = v_m.negocio_id;
  perform privado.notificar(
    v_m.usuario_id, v_m.negocio_id,
    case when p_activo then 'Te reactivaron en ' || v_negocio_nombre
         else 'Tu acceso a ' || v_negocio_nombre || ' fue desactivado' end,
    null,
    '/'
  );
end;
$$;

-- Crea un negocio nuevo con el usuario actual como Dueño.
-- (Por ejemplo, para alguien que entró por invitación y ahora quiere el suyo.)
create or replace function privado.crear_negocio(p_nombre text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_yo      uuid := (select auth.uid());
  v_nombre  text := trim(coalesce(p_nombre, ''));
  v_negocio uuid;
begin
  if v_yo is null then
    raise exception 'Inicia sesión para crear un negocio.' using errcode = '42501';
  end if;

  if char_length(v_nombre) not between 1 and 120 then
    raise exception 'Escribe un nombre de negocio de 1 a 120 caracteres.';
  end if;

  insert into public.negocios (nombre, creado_por)
  values (v_nombre, v_yo)
  returning id into v_negocio;

  insert into public.miembros (negocio_id, usuario_id, rol)
  values (v_negocio, v_yo, 'dueno');

  return v_negocio;
end;
$$;


-- ============================================================
--  10) ATAJOS PÚBLICOS PARA LA APP (supabase.rpc)
-- ============================================================
--  Son "security invoker": no tienen poderes especiales, solo llaman
--  a la función privada correspondiente, que valida los permisos.
-- ------------------------------------------------------------

-- Negocios del usuario actual con su rol y permisos (lo usa la app al iniciar).
create or replace function public.mis_negocios()
returns table (id uuid, nombre text, rol text, rol_nombre text, permisos text[])
language sql
stable
security invoker
set search_path = ''
as $$
  select n.id, n.nombre, m.rol, r.nombre,
         array(select p.permiso from public.permisos_rol p where p.rol = m.rol order by p.permiso)
  from public.miembros m
  join public.negocios n on n.id = m.negocio_id
  join public.roles r on r.clave = m.rol
  where m.usuario_id = (select auth.uid())
    and m.activo
  order by n.nombre
$$;

create or replace function public.listar_equipo(p_negocio uuid)
returns table (
  miembro_id bigint, usuario_id uuid, nombre text, email text, rol text,
  rol_nombre text, activo boolean, es_yo boolean, creado_en timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from privado.listar_equipo(p_negocio) $$;

create or replace function public.invitar_miembro(p_negocio uuid, p_email text, p_rol text)
returns table (invitacion_id uuid, enviar_correo boolean, negocio_nombre text)
language sql volatile security invoker set search_path = ''
as $$ select * from privado.invitar_miembro(p_negocio, p_email, p_rol) $$;

create or replace function public.aceptar_invitacion(p_invitacion uuid)
returns uuid
language sql volatile security invoker set search_path = ''
as $$ select privado.aceptar_invitacion(p_invitacion) $$;

create or replace function public.aceptar_invitaciones_pendientes()
returns integer
language sql volatile security invoker set search_path = ''
as $$ select privado.aceptar_invitaciones_pendientes() $$;

create or replace function public.rechazar_invitacion(p_invitacion uuid)
returns void
language sql volatile security invoker set search_path = ''
as $$ select privado.rechazar_invitacion(p_invitacion) $$;

create or replace function public.mis_invitaciones()
returns table (
  id uuid, negocio_id uuid, negocio_nombre text, rol_nombre text,
  invitado_por_nombre text, creado_en timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from privado.mis_invitaciones() $$;

create or replace function public.cancelar_invitacion(p_invitacion uuid)
returns void
language sql volatile security invoker set search_path = ''
as $$ select privado.cancelar_invitacion(p_invitacion) $$;

create or replace function public.cambiar_rol_miembro(p_miembro bigint, p_rol text)
returns void
language sql volatile security invoker set search_path = ''
as $$ select privado.cambiar_rol_miembro(p_miembro, p_rol) $$;

create or replace function public.cambiar_estado_miembro(p_miembro bigint, p_activo boolean)
returns void
language sql volatile security invoker set search_path = ''
as $$ select privado.cambiar_estado_miembro(p_miembro, p_activo) $$;

create or replace function public.crear_negocio(p_nombre text)
returns uuid
language sql volatile security invoker set search_path = ''
as $$ select privado.crear_negocio(p_nombre) $$;


-- ============================================================
--  11) PERMISOS DE EJECUCIÓN
-- ============================================================
--  Por defecto Postgres deja que cualquiera ejecute funciones.
--  Aquí lo cerramos y abrimos solo lo necesario para usuarios con sesión.
-- ------------------------------------------------------------
revoke execute on all functions in schema privado from public, anon, authenticated;
grant usage on schema privado to authenticated;

-- Las reglas RLS y los atajos públicos necesitan poder llamarlas:
grant execute on function
  privado.negocios_del_usuario(),
  privado.negocios_con_permiso(text),
  privado.rol_en(uuid),
  privado.es_miembro(uuid),
  privado.tiene_permiso(uuid, text),
  privado.listar_equipo(uuid),
  privado.invitar_miembro(uuid, text, text),
  privado.aceptar_invitacion(uuid),
  privado.aceptar_invitaciones_pendientes(),
  privado.rechazar_invitacion(uuid),
  privado.mis_invitaciones(),
  privado.cancelar_invitacion(uuid),
  privado.cambiar_rol_miembro(bigint, text),
  privado.cambiar_estado_miembro(bigint, boolean),
  privado.crear_negocio(text)
to authenticated;

-- notificar(), notificar_con_permiso(), exigir_*() y nombre_usuario() quedan
-- solo para uso interno de otras funciones y triggers.

revoke execute on function
  public.mis_negocios(),
  public.listar_equipo(uuid),
  public.invitar_miembro(uuid, text, text),
  public.aceptar_invitacion(uuid),
  public.aceptar_invitaciones_pendientes(),
  public.rechazar_invitacion(uuid),
  public.mis_invitaciones(),
  public.cancelar_invitacion(uuid),
  public.cambiar_rol_miembro(bigint, text),
  public.cambiar_estado_miembro(bigint, boolean),
  public.crear_negocio(text)
from public, anon;

grant execute on function
  public.mis_negocios(),
  public.listar_equipo(uuid),
  public.invitar_miembro(uuid, text, text),
  public.aceptar_invitacion(uuid),
  public.aceptar_invitaciones_pendientes(),
  public.rechazar_invitacion(uuid),
  public.mis_invitaciones(),
  public.cancelar_invitacion(uuid),
  public.cambiar_rol_miembro(bigint, text),
  public.cambiar_estado_miembro(bigint, boolean),
  public.crear_negocio(text)
to authenticated;
