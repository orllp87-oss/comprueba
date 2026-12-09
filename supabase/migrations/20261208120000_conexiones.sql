-- ============================================================
--  Conexiones · Que las apps de Viviendo de IA se hablen entre sí
-- ============================================================
--  Módulo común a todas las apps (va igual en app-base). Tiene tres piezas:
--
--   1) LLAVES DE API      -> otra app (o n8n, Make, Zapier) puede leer y escribir
--                            datos de este negocio con una llave que crea el Dueño.
--   2) AVISOS (webhooks)  -> esta app avisa a otra dirección cada vez que pasa algo
--                            ("contacto.creado", "cita.agendada"...), con el mismo
--                            formato en todas las apps y firmado con un secreto.
--   3) ACTIVIDAD EXTERNA  -> lo que otras apps avisan a esta: se guarda junto al
--                            contacto, reconocido por su teléfono o su correo.
--
--  Formato de un aviso (igual en todas las apps):
--    { "id": "uuid", "tipo": "contacto.creado", "app": "tratto",
--      "negocio_id": "uuid", "creado_en": "2026-12-08T15:00:00Z",
--      "datos": { "contacto": { "nombre", "telefono", "email" }, ...lo propio del evento } }
--  Cabeceras: X-VIA-Evento, X-VIA-Id y X-VIA-Firma (sha256=HMAC del cuerpo con el secreto).
--
--  Cada app define, en su propia migración:
--    • privado.nombre_app()                 -> su nombre corto ("tratto", "agenda"...)
--    • privado.conexion_vincular_contacto() -> cómo encuentra o crea al contacto
--    • sus triggers, que llaman a privado.emitir_evento(negocio, tipo, datos)
--
--  Permiso: conexiones.gestionar (solo el Dueño).
-- ============================================================

-- Para enviar los avisos (pg_net) y reintentarlos cada minuto (pg_cron)
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

insert into public.permisos_rol (rol, permiso) values ('dueno', 'conexiones.gestionar')
on conflict do nothing;

-- Nombre corto de la app. Cada app lo reemplaza en su migración.
create or replace function privado.nombre_app()
returns text language sql immutable set search_path = ''
as $$ select 'app-base' $$;

-- Teléfono solo con dígitos, para comparar ("+593 99 123-4567" -> "593991234567").
create or replace function privado.telefono_normal(p_telefono text)
returns text language sql immutable set search_path = ''
as $$ select nullif(regexp_replace(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), '^00', ''), '') $$;


-- ============================================================
--  1) LLAVES DE API
-- ============================================================
--  La llave completa se muestra UNA sola vez, al crearla. Aquí se guarda solo
--  su huella (hash): ni la base de datos ni el equipo pueden volver a leerla.
create table public.llaves_api (
  id            bigint generated always as identity primary key,
  negocio_id    uuid not null references public.negocios (id) on delete cascade,
  nombre        text not null check (char_length(trim(nombre)) between 1 and 80),
  -- Primeros caracteres de la llave, para reconocerla en la lista
  prefijo       text not null,
  huella        text not null unique,
  -- Qué puede hacer: 'leer' y/o 'escribir'
  permisos      text[] not null default '{leer}' check (permisos <@ '{leer,escribir}'::text[] and cardinality(permisos) > 0),
  creado_por    uuid references auth.users (id) on delete set null,
  creado_en     timestamptz not null default now(),
  ultimo_uso_en timestamptz,
  revocada_en   timestamptz
);
create index llaves_api_negocio_idx on public.llaves_api (negocio_id);
create index llaves_api_creado_por_idx on public.llaves_api (creado_por) where creado_por is not null;

comment on table public.llaves_api is 'Llaves para que otras apps usen la API de este negocio. Se crean con crear_llave_api().';

alter table public.llaves_api enable row level security;

create policy "Ver las llaves de API de mi negocio" on public.llaves_api for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));

revoke all on public.llaves_api from anon, authenticated;
-- La huella no se expone: la app solo ve el nombre, el prefijo y las fechas.
grant select (id, negocio_id, nombre, prefijo, permisos, creado_en, ultimo_uso_en, revocada_en) on public.llaves_api to authenticated;

-- Crea una llave y la devuelve completa (única vez que se ve).
create or replace function privado.crear_llave_api(p_negocio uuid, p_nombre text, p_permisos text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_llave text := 'via_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id    bigint;
begin
  perform privado.exigir_permiso(p_negocio, 'conexiones.gestionar');
  if char_length(trim(coalesce(p_nombre, ''))) not between 1 and 80 then
    raise exception 'Escribe un nombre para la llave (por ejemplo, la app que la va a usar).';
  end if;
  if p_permisos is null or cardinality(p_permisos) = 0 or not (p_permisos <@ '{leer,escribir}'::text[]) then
    raise exception 'Elige qué puede hacer la llave: leer, escribir o las dos.';
  end if;
  insert into public.llaves_api (negocio_id, nombre, prefijo, huella, permisos, creado_por)
  values (p_negocio, trim(p_nombre), left(v_llave, 12), encode(sha256(convert_to(v_llave, 'utf8')), 'hex'), p_permisos, (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'llave', v_llave);
end;
$$;

-- Revoca una llave: deja de funcionar al instante.
create or replace function privado.revocar_llave_api(p_llave bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_negocio uuid;
begin
  select l.negocio_id into v_negocio from public.llaves_api l where l.id = p_llave;
  if not found then
    raise exception 'No encontramos esa llave.' using errcode = '42501';
  end if;
  perform privado.exigir_permiso(v_negocio, 'conexiones.gestionar');
  update public.llaves_api set revocada_en = coalesce(revocada_en, now()) where id = p_llave;
end;
$$;

-- El servidor comprueba una llave recibida. Devuelve null si no existe o está revocada.
create or replace function privado.conexion_validar_llave(p_llave text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_l public.llaves_api%rowtype;
begin
  if p_llave is null or p_llave !~ '^via_[0-9a-f]{64}$' then
    return null;
  end if;
  update public.llaves_api l set ultimo_uso_en = now()
   where l.huella = encode(sha256(convert_to(p_llave, 'utf8')), 'hex') and l.revocada_en is null
   returning * into v_l;
  if not found then
    return null;
  end if;
  return jsonb_build_object('llave_id', v_l.id, 'negocio_id', v_l.negocio_id, 'permisos', to_jsonb(v_l.permisos));
end;
$$;


-- ============================================================
--  2) AVISOS A OTRAS APPS (webhooks salientes)
-- ============================================================
create table public.webhooks_salientes (
  id             bigint generated always as identity primary key,
  negocio_id     uuid not null references public.negocios (id) on delete cascade,
  nombre         text not null check (char_length(trim(nombre)) between 1 and 80),
  -- Dirección que recibe los avisos. Debe ser segura (https); http solo en tu computador.
  url            text not null check (
                   char_length(url) <= 500
                   and (url ~ '^https://[^\s/]+' or url ~ '^http://(localhost|127\.0\.0\.1|host\.docker\.internal)(:[0-9]+)?(/|$)')
                 ),
  -- Con este secreto se firma cada aviso (cabecera X-VIA-Firma)
  secreto        text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  -- Llave de API de la app que recibe (si la pide). Viaja en la cabecera Authorization.
  llave_destino  text check (char_length(llave_destino) <= 200),
  -- Qué eventos se envían (vacío = todos)
  eventos        text[] not null default '{}',
  activo         boolean not null default true,
  creado_en      timestamptz not null default now(),
  ultimo_envio_en timestamptz,
  -- Resultado del último envío: código HTTP (0 = sin respuesta) y motivo si falló
  ultimo_estado  integer,
  ultimo_error   text check (char_length(ultimo_error) <= 300)
);
create index webhooks_salientes_negocio_idx on public.webhooks_salientes (negocio_id);

comment on table public.webhooks_salientes is 'Direcciones de otras apps a las que este negocio les avisa lo que pasa.';

alter table public.webhooks_salientes enable row level security;

create policy "Ver los avisos de mi negocio" on public.webhooks_salientes for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));
create policy "Crear avisos" on public.webhooks_salientes for insert to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));
create policy "Editar avisos" on public.webhooks_salientes for update to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')))
  with check (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));
create policy "Borrar avisos" on public.webhooks_salientes for delete to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));

revoke all on public.webhooks_salientes from anon, authenticated;
grant select, delete on public.webhooks_salientes to authenticated;
grant insert (negocio_id, nombre, url, llave_destino, eventos, activo) on public.webhooks_salientes to authenticated;
grant update (nombre, url, llave_destino, eventos, activo) on public.webhooks_salientes to authenticated;

-- Cada cosa que pasa y se avisa (se borra sola a los 30 días).
create table public.eventos_salientes (
  id         uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios (id) on delete cascade,
  tipo       text not null check (char_length(tipo) between 1 and 80),
  datos      jsonb not null default '{}'::jsonb,
  creado_en  timestamptz not null default now()
);
create index eventos_salientes_negocio_idx on public.eventos_salientes (negocio_id, creado_en desc);

alter table public.eventos_salientes enable row level security;
create policy "Ver los eventos de mi negocio" on public.eventos_salientes for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));
revoke all on public.eventos_salientes from anon, authenticated;
grant select on public.eventos_salientes to authenticated;

-- Cada envío de un evento a una dirección, con sus reintentos.
create table public.entregas_webhook (
  id                 bigint generated always as identity primary key,
  negocio_id         uuid not null references public.negocios (id) on delete cascade,
  evento_id          uuid not null references public.eventos_salientes (id) on delete cascade,
  webhook_id         bigint not null references public.webhooks_salientes (id) on delete cascade,
  estado             text not null default 'pendiente' check (estado in ('pendiente', 'enviando', 'entregado', 'fallo')),
  intentos           integer not null default 0,
  -- Id de la petición en pg_net (para leer la respuesta)
  peticion_id        bigint,
  enviado_en         timestamptz,
  proximo_intento_en timestamptz not null default now(),
  codigo             integer,
  error              text check (char_length(error) <= 300),
  creado_en          timestamptz not null default now()
);
create index entregas_webhook_negocio_idx on public.entregas_webhook (negocio_id, creado_en desc);
create index entregas_webhook_evento_idx on public.entregas_webhook (evento_id);
create index entregas_webhook_webhook_idx on public.entregas_webhook (webhook_id);
create index entregas_webhook_pendientes_idx on public.entregas_webhook (proximo_intento_en) where estado in ('pendiente', 'enviando');

alter table public.entregas_webhook enable row level security;
create policy "Ver las entregas de mi negocio" on public.entregas_webhook for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));
revoke all on public.entregas_webhook from anon, authenticated;
grant select on public.entregas_webhook to authenticated;

-- Envía (o reintenta) una entrega. La petición sale sola al terminar la transacción (pg_net).
create or replace function privado.enviar_entrega(p_entrega bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_e      public.entregas_webhook%rowtype;
  v_w      public.webhooks_salientes%rowtype;
  v_ev     public.eventos_salientes%rowtype;
  v_cuerpo jsonb;
  v_cabeceras jsonb;
  v_peticion bigint;
begin
  select * into v_e from public.entregas_webhook e where e.id = p_entrega for update;
  if not found or v_e.estado not in ('pendiente') then
    return;
  end if;
  select * into v_w from public.webhooks_salientes w where w.id = v_e.webhook_id;
  select * into v_ev from public.eventos_salientes x where x.id = v_e.evento_id;
  if v_w.id is null or v_ev.id is null or not v_w.activo then
    update public.entregas_webhook set estado = 'fallo', error = 'El aviso está desactivado.' where id = p_entrega;
    return;
  end if;

  v_cuerpo := jsonb_build_object(
    'id', v_ev.id, 'tipo', v_ev.tipo, 'app', privado.nombre_app(),
    'negocio_id', v_ev.negocio_id, 'creado_en', v_ev.creado_en, 'datos', v_ev.datos
  );
  -- La firma es el HMAC-SHA256 del cuerpo, tal como viaja, con el secreto del aviso
  v_cabeceras := jsonb_build_object(
    'Content-Type', 'application/json',
    'User-Agent', 'VIA-Conexiones/1.0',
    'X-VIA-Evento', v_ev.tipo,
    'X-VIA-Id', v_ev.id::text,
    'X-VIA-Firma', 'sha256=' || encode(extensions.hmac(convert_to(v_cuerpo::text, 'utf8'), convert_to(v_w.secreto, 'utf8'), 'sha256'), 'hex')
  );
  if nullif(trim(coalesce(v_w.llave_destino, '')), '') is not null then
    v_cabeceras := v_cabeceras || jsonb_build_object('Authorization', 'Bearer ' || trim(v_w.llave_destino));
  end if;

  select net.http_post(url := v_w.url, body := v_cuerpo, headers := v_cabeceras, timeout_milliseconds := 10000) into v_peticion;

  update public.entregas_webhook
     set estado = 'enviando', intentos = intentos + 1, peticion_id = v_peticion, enviado_en = now()
   where id = p_entrega;
end;
$$;

-- Registra un evento y lo envía a cada dirección que lo pidió.
-- Las apps lo llaman desde sus triggers:
--   perform privado.emitir_evento(new.negocio_id, 'cita.agendada', jsonb_build_object('contacto', ..., 'fecha', ...));
-- Nunca corta la operación que lo dispara: si algo falla al avisar, solo se anota.
create or replace function privado.emitir_evento(p_negocio uuid, p_tipo text, p_datos jsonb, p_solo_webhook bigint default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_evento uuid;
  v_entrega bigint;
  v_w record;
begin
  -- Sin nadie escuchando no se guarda nada
  if not exists (
    select 1 from public.webhooks_salientes w
    where w.negocio_id = p_negocio and w.activo
      and (p_solo_webhook is null or w.id = p_solo_webhook)
      and (p_solo_webhook is not null or cardinality(w.eventos) = 0 or p_tipo = any (w.eventos))
  ) then
    return null;
  end if;

  insert into public.eventos_salientes (negocio_id, tipo, datos)
  values (p_negocio, left(p_tipo, 80), coalesce(p_datos, '{}'::jsonb))
  returning id into v_evento;

  for v_w in
    select w.id from public.webhooks_salientes w
    where w.negocio_id = p_negocio and w.activo
      and (p_solo_webhook is null or w.id = p_solo_webhook)
      and (p_solo_webhook is not null or cardinality(w.eventos) = 0 or p_tipo = any (w.eventos))
  loop
    insert into public.entregas_webhook (negocio_id, evento_id, webhook_id)
    values (p_negocio, v_evento, v_w.id)
    returning id into v_entrega;
    perform privado.enviar_entrega(v_entrega);
  end loop;
  return v_evento;
exception when others then
  raise warning 'No se pudo avisar el evento %: %', p_tipo, sqlerrm;
  return null;
end;
$$;

-- Botón "Enviar prueba": manda un evento de ejemplo solo a esa dirección.
create or replace function privado.probar_webhook(p_webhook bigint)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_w public.webhooks_salientes%rowtype;
begin
  select * into v_w from public.webhooks_salientes w where w.id = p_webhook;
  if not found then
    raise exception 'No encontramos ese aviso.' using errcode = '42501';
  end if;
  perform privado.exigir_permiso(v_w.negocio_id, 'conexiones.gestionar');
  if not v_w.activo then
    raise exception 'Activa el aviso antes de probarlo.';
  end if;
  return privado.emitir_evento(
    v_w.negocio_id, 'prueba',
    jsonb_build_object('mensaje', 'Aviso de prueba', 'contacto', jsonb_build_object('nombre', 'Contacto de prueba', 'telefono', '+593900000000', 'email', 'prueba@ejemplo.test')),
    v_w.id
  );
end;
$$;

-- Cada minuto: lee las respuestas, marca lo entregado y reintenta lo que falló
-- (hasta 5 intentos: al minuto, a los 5, a los 30 minutos y a las 2 horas).
create or replace function privado.revisar_entregas()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_e     record;
  v_total integer := 0;
  v_bien  boolean;
  v_error text;
  v_espera interval;
begin
  for v_e in
    select e.id, e.webhook_id, e.intentos, e.enviado_en, r.id as respuesta, r.status_code, r.timed_out, r.error_msg
    from public.entregas_webhook e
    left join net._http_response r on r.id = e.peticion_id
    where e.estado = 'enviando'
    for update of e
  loop
    -- Todavía sin respuesta: se espera hasta 2 minutos
    if v_e.respuesta is null and v_e.enviado_en > now() - interval '2 minutes' then
      continue;
    end if;
    v_bien := v_e.status_code between 200 and 299;
    v_error := case
      when v_bien then null
      when v_e.respuesta is null then 'Sin respuesta.'
      when v_e.timed_out then 'La otra app tardó demasiado en responder.'
      when v_e.status_code is null then left(coalesce(v_e.error_msg, 'No se pudo conectar.'), 300)
      else 'La otra app respondió con el código ' || v_e.status_code || '.'
    end;

    if v_bien then
      update public.entregas_webhook set estado = 'entregado', codigo = v_e.status_code, error = null where id = v_e.id;
    elsif v_e.intentos >= 5 then
      update public.entregas_webhook set estado = 'fallo', codigo = coalesce(v_e.status_code, 0), error = v_error where id = v_e.id;
    else
      v_espera := (array['1 minute', '5 minutes', '30 minutes', '2 hours'])[v_e.intentos]::interval;
      update public.entregas_webhook
         set estado = 'pendiente', codigo = coalesce(v_e.status_code, 0), error = v_error, proximo_intento_en = now() + v_espera
       where id = v_e.id;
    end if;
    update public.webhooks_salientes
       set ultimo_envio_en = now(), ultimo_estado = coalesce(v_e.status_code, 0), ultimo_error = v_error
     where id = v_e.webhook_id;
    v_total := v_total + 1;
  end loop;

  -- Reintentos que ya tocan
  for v_e in
    select e.id from public.entregas_webhook e
    where e.estado = 'pendiente' and e.proximo_intento_en <= now()
    order by e.id limit 200
  loop
    perform privado.enviar_entrega(v_e.id);
  end loop;

  delete from public.eventos_salientes where creado_en < now() - interval '30 days';
  return v_total;
end;
$$;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'conexiones-entregas';
  perform cron.schedule('conexiones-entregas', '* * * * *', 'select privado.revisar_entregas()');
end;
$$;


-- ============================================================
--  3) ACTIVIDAD DE OTRAS APPS (avisos que llegan)
-- ============================================================
create table public.actividad_externa (
  id          bigint generated always as identity primary key,
  negocio_id  uuid not null references public.negocios (id) on delete cascade,
  -- App que avisó y el id de su evento (para no guardar dos veces el mismo)
  app         text not null check (char_length(app) between 1 and 40),
  evento_id   text not null check (char_length(evento_id) between 1 and 100),
  tipo        text not null check (char_length(tipo) between 1 and 80),
  -- A quién se refiere: el id del contacto en ESTA app (si se reconoció) y sus datos tal como llegaron
  contacto_id bigint,
  contacto    jsonb not null default '{}'::jsonb,
  -- Texto corto para mostrar ("Cita agendada: Corte de cabello, 12 dic 10:00")
  titulo      text not null check (char_length(titulo) between 1 and 200),
  detalle     text check (char_length(detalle) <= 1000),
  -- Cuándo ocurre lo avisado (por ejemplo, la fecha de la cita)
  fecha       timestamptz,
  datos       jsonb not null default '{}'::jsonb,
  recibido_en timestamptz not null default now(),
  unique (negocio_id, app, evento_id)
);
create index actividad_externa_contacto_idx on public.actividad_externa (contacto_id, recibido_en desc) where contacto_id is not null;
create index actividad_externa_negocio_idx on public.actividad_externa (negocio_id, recibido_en desc);

comment on table public.actividad_externa is 'Lo que otras apps avisaron a este negocio (citas, ventas...), unido al contacto por teléfono o correo.';

alter table public.actividad_externa enable row level security;
-- Regla base: quien gestiona las conexiones ve todo. Cada app agrega la suya
-- (por ejemplo: quien puede ver al contacto, ve su actividad).
create policy "Ver la actividad de otras apps" on public.actividad_externa for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar')));
revoke all on public.actividad_externa from anon, authenticated;
grant select on public.actividad_externa to authenticated;

-- Cómo reconoce esta app a un contacto que llega de otra (por teléfono o correo).
-- Devuelve su id, o null. Cada app la reemplaza en su migración.
create or replace function privado.conexion_vincular_contacto(p_negocio uuid, p_nombre text, p_telefono text, p_email text)
returns bigint language sql security definer set search_path = ''
as $$ select null::bigint $$;

-- Qué hace esta app cuando llega un aviso (por ejemplo, avisar al agente). Cada app la reemplaza.
create or replace function privado.conexion_al_recibir(p_actividad bigint)
returns void language sql security definer set search_path = ''
as $$ select $$;

-- El servidor guarda un aviso que llegó de otra app. Devuelve { nuevo, id, contacto_id }.
create or replace function privado.conexion_evento_entrante(p_negocio uuid, p_evento jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_datos    jsonb := coalesce(p_evento -> 'datos', '{}'::jsonb);
  v_c        jsonb := coalesce(v_datos -> 'contacto', '{}'::jsonb);
  v_tipo     text := nullif(trim(coalesce(p_evento ->> 'tipo', '')), '');
  v_id_ev    text := nullif(trim(coalesce(p_evento ->> 'id', '')), '');
  v_app      text := left(coalesce(nullif(trim(p_evento ->> 'app'), ''), 'otra app'), 40);
  v_titulo   text;
  v_fecha    timestamptz;
  v_contacto bigint;
  v_id       bigint;
begin
  if v_tipo is null or v_id_ev is null then
    raise exception 'Al aviso le falta el "id" o el "tipo".';
  end if;
  if jsonb_typeof(v_c) <> 'object' then
    v_c := '{}'::jsonb;
  end if;
  begin
    v_fecha := nullif(v_datos ->> 'fecha', '')::timestamptz;
  exception when others then
    v_fecha := null;
  end;
  v_titulo := left(coalesce(nullif(trim(v_datos ->> 'titulo'), ''), v_tipo), 200);

  -- El mismo aviso puede llegar dos veces (reintentos): se guarda una sola
  insert into public.actividad_externa (negocio_id, app, evento_id, tipo, contacto, titulo, detalle, fecha, datos)
  values (p_negocio, v_app, left(v_id_ev, 100), left(v_tipo, 80), v_c, v_titulo, left(nullif(trim(v_datos ->> 'detalle'), ''), 1000), v_fecha, v_datos)
  on conflict (negocio_id, app, evento_id) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('nuevo', false);
  end if;

  if nullif(trim(coalesce(v_c ->> 'telefono', '')), '') is not null or nullif(trim(coalesce(v_c ->> 'email', '')), '') is not null then
    v_contacto := privado.conexion_vincular_contacto(p_negocio, v_c ->> 'nombre', v_c ->> 'telefono', v_c ->> 'email');
    update public.actividad_externa set contacto_id = v_contacto where id = v_id;
  end if;
  perform privado.conexion_al_recibir(v_id);
  return jsonb_build_object('nuevo', true, 'id', v_id, 'contacto_id', v_contacto);
end;
$$;


-- ============================================================
--  ATAJOS PÚBLICOS Y PERMISOS DE EJECUCIÓN
-- ============================================================
create or replace function public.crear_llave_api(p_negocio uuid, p_nombre text, p_permisos text[])
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.crear_llave_api(p_negocio, p_nombre, p_permisos) $$;

create or replace function public.revocar_llave_api(p_llave bigint)
returns void language sql security invoker set search_path = ''
as $$ select privado.revocar_llave_api(p_llave) $$;

create or replace function public.probar_webhook(p_webhook bigint)
returns uuid language sql security invoker set search_path = ''
as $$ select privado.probar_webhook(p_webhook) $$;

-- Solo el servidor
create or replace function public.conexion_validar_llave(p_llave text)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.conexion_validar_llave(p_llave) $$;

create or replace function public.conexion_evento_entrante(p_negocio uuid, p_evento jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.conexion_evento_entrante(p_negocio, p_evento) $$;

create or replace function public.conexion_revisar_entregas()
returns integer language sql security invoker set search_path = ''
as $$ select privado.revisar_entregas() $$;

revoke execute on function
  privado.nombre_app(), privado.telefono_normal(text), privado.crear_llave_api(uuid, text, text[]), privado.revocar_llave_api(bigint),
  privado.conexion_validar_llave(text), privado.enviar_entrega(bigint), privado.emitir_evento(uuid, text, jsonb, bigint),
  privado.probar_webhook(bigint), privado.revisar_entregas(), privado.conexion_vincular_contacto(uuid, text, text, text),
  privado.conexion_al_recibir(bigint), privado.conexion_evento_entrante(uuid, jsonb)
from public, anon, authenticated;

grant execute on function
  privado.crear_llave_api(uuid, text, text[]), privado.revocar_llave_api(bigint), privado.probar_webhook(bigint)
to authenticated;

revoke execute on function
  public.crear_llave_api(uuid, text, text[]), public.revocar_llave_api(bigint), public.probar_webhook(bigint)
from public, anon;
grant execute on function
  public.crear_llave_api(uuid, text, text[]), public.revocar_llave_api(bigint), public.probar_webhook(bigint)
to authenticated;

revoke execute on function
  public.conexion_validar_llave(text), public.conexion_evento_entrante(uuid, jsonb), public.conexion_revisar_entregas()
from public, anon, authenticated;

-- El servidor (llave de servicio) usa las funciones del esquema privado
grant usage on schema privado to service_role;
grant execute on all functions in schema privado to service_role;
grant execute on function
  public.conexion_validar_llave(text), public.conexion_evento_entrante(uuid, jsonb), public.conexion_revisar_entregas()
to service_role;

grant select, insert, update, delete on
  public.llaves_api, public.webhooks_salientes, public.eventos_salientes, public.entregas_webhook, public.actividad_externa
to service_role;
