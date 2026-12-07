-- ============================================================
--  Esquema inicial de la app base
-- ============================================================
--  Crea las tablas:
--    • perfiles   -> datos extra de cada usuario (nombre, teléfono)
--    • productos  -> catálogo de ejemplo que se muestra en el panel
--
--  Seguridad: todas las tablas tienen RLS (Row Level Security)
--  activado. Eso significa que nadie puede leer ni modificar datos
--  si no existe una regla (policy) que lo permita.
-- ============================================================


-- ------------------------------------------------------------
-- Esquema privado para funciones internas.
-- No se expone a la API, así nadie puede llamarlas desde el navegador.
-- ------------------------------------------------------------
create schema if not exists privado;

-- Actualiza la columna `actualizado_en` cada vez que se edita una fila.
create or replace function privado.marcar_actualizado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en = now();
  return new;
end;
$$;


-- ============================================================
--  PERFILES
-- ============================================================
create table public.perfiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  nombre         text check (char_length(nombre) <= 100),
  telefono       text check (char_length(telefono) <= 30),
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

comment on table public.perfiles is 'Datos extra de cada usuario. Se crea solo al registrarse.';

alter table public.perfiles enable row level security;

-- Cada usuario solo puede ver, crear y editar SU propio perfil.
create policy "Ver mi perfil"
  on public.perfiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Crear mi perfil"
  on public.perfiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Editar mi perfil"
  on public.perfiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Permisos de la API: los visitantes sin sesión (anon) no tienen acceso.
revoke all on public.perfiles from anon, authenticated;
grant select, insert, update on public.perfiles to authenticated;

create trigger perfiles_actualizado
  before update on public.perfiles
  for each row execute function privado.marcar_actualizado();


-- Cuando alguien se registra, le creamos su perfil automáticamente
-- con el nombre que escribió en el formulario de registro.
create or replace function privado.crear_perfil_nuevo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfiles (id, nombre)
  values (new.id, left(new.raw_user_meta_data ->> 'nombre', 100));
  return new;
end;
$$;

create trigger al_registrar_usuario
  after insert on auth.users
  for each row execute function privado.crear_perfil_nuevo_usuario();


-- ============================================================
--  PRODUCTOS (tabla de ejemplo)
-- ============================================================
--  Catálogo del negocio. Los usuarios con sesión pueden verlo.
--  Para agregar o editar productos usa el panel de Supabase
--  (Table Editor) o crea nuevas reglas si quieres hacerlo desde la app.
-- ============================================================
create table public.productos (
  id          bigint generated always as identity primary key,
  nombre      text not null check (char_length(nombre) between 1 and 200),
  descripcion text,
  categoria   text,
  precio      numeric(12, 2) not null default 0 check (precio >= 0),
  stock       integer not null default 0 check (stock >= 0),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);

comment on table public.productos is 'Catálogo de ejemplo que se muestra en el panel principal.';

create index productos_activo_creado_en_idx on public.productos (activo, creado_en desc);

alter table public.productos enable row level security;

-- Solo lectura para usuarios con sesión iniciada.
create policy "Usuarios con sesión ven los productos"
  on public.productos for select
  to authenticated
  using (true);

revoke all on public.productos from anon, authenticated;
grant select on public.productos to authenticated;
