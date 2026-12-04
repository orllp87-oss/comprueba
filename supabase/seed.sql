-- ============================================================
--  Datos de ejemplo — SOLO PARA PROBAR EN LOCAL
-- ============================================================
--  Se cargan solos con `npx supabase db reset`.
--
--  ⚠️ NO ejecutes este archivo en tu proyecto en la nube:
--     crea usuarios de prueba con una contraseña conocida.
--
--  Qué crea:
--   • "Negocio de ejemplo" con 3 personas, una por cada rol:
--       dueno@ejemplo.test    -> Dueño
--       admin@ejemplo.test    -> Administrador
--       miembro@ejemplo.test  -> Miembro
--     y una invitación pendiente para nuevo@ejemplo.test.
--   • "Otro negocio" con su dueño (otro@ejemplo.test), para comprobar
--     que cada negocio ve solo sus propios datos.
--
--  Contraseña de todos los usuarios de prueba: Demo-1234
-- ============================================================


-- Función temporal (solo existe mientras corre este archivo) que crea un
-- usuario de prueba ya confirmado, listo para iniciar sesión.
create function pg_temp.crear_usuario_demo(
  p_email    text,
  p_nombre   text,
  p_negocio  text default null,
  -- true = la cuenta "llegó por invitación": no crea un negocio propio
  p_invitado boolean default false
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, invited_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
    extensions.crypt('Demo-1234', extensions.gen_salt('bf')),
    now(), case when p_invitado then now() end,
    '{"provider": "email", "providers": ["email"]}',
    jsonb_strip_nulls(jsonb_build_object('nombre', p_nombre, 'nombre_negocio', p_negocio)),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  return v_id;
end;
$$;


do $$
declare
  v_dueno        uuid;
  v_admin        uuid;
  v_miembro      uuid;
  v_otro         uuid;
  v_negocio      uuid;
  v_otro_negocio uuid;
begin
  -- ----------------------------------------------------------
  -- Negocio de ejemplo (el trigger de registro lo crea con su Dueño)
  -- ----------------------------------------------------------
  v_dueno := pg_temp.crear_usuario_demo('dueno@ejemplo.test', 'Daniela Dueña', 'Negocio de ejemplo');
  select n.id into v_negocio from public.negocios n where n.creado_por = v_dueno;

  -- Administrador y Miembro: como si hubieran aceptado una invitación
  v_admin   := pg_temp.crear_usuario_demo('admin@ejemplo.test', 'Andrés Admin', null, true);
  v_miembro := pg_temp.crear_usuario_demo('miembro@ejemplo.test', 'María Miembro', null, true);

  insert into public.invitaciones (negocio_id, email, rol, estado, invitado_por, respondida_en) values
    (v_negocio, 'admin@ejemplo.test',   'admin',   'aceptada', v_dueno, now()),
    (v_negocio, 'miembro@ejemplo.test', 'miembro', 'aceptada', v_dueno, now());

  insert into public.miembros (negocio_id, usuario_id, rol, invitado_por) values
    (v_negocio, v_admin,   'admin',   v_dueno),
    (v_negocio, v_miembro, 'miembro', v_dueno);

  -- Una invitación pendiente para ver cómo se muestra en la pantalla Equipo
  insert into public.invitaciones (negocio_id, email, rol, invitado_por)
  values (v_negocio, 'nuevo@ejemplo.test', 'miembro', v_dueno);

  -- Productos del negocio de ejemplo
  insert into public.productos (negocio_id, nombre, descripcion, categoria, precio, stock, creado_en, activo) values
    (v_negocio, 'Plan Básico mensual',    'Acceso a las funciones esenciales durante un mes.',      'Suscripciones', 19.00, 120, now() - interval '20 days', true),
    (v_negocio, 'Plan Pro mensual',       'Todas las funciones y soporte prioritario.',             'Suscripciones', 49.00,  80, now() - interval '18 days', true),
    (v_negocio, 'Asesoría personalizada', 'Sesión de 1 hora con un especialista.',                  'Servicios',     75.00,  15, now() - interval '12 days', true),
    (v_negocio, 'Taller grupal en vivo',  'Taller práctico de 2 horas para hasta 20 personas.',     'Servicios',    120.00,   6, now() - interval '9 days',  true),
    (v_negocio, 'Kit de bienvenida',      'Guía, plantillas y recursos para empezar.',              'Productos',     29.90,  45, now() - interval '6 days',  true),
    (v_negocio, 'Camiseta de la marca',   'Camiseta de algodón con el logo del negocio.',           'Productos',     15.50,  60, now() - interval '4 days',  true),
    (v_negocio, 'Tarjeta de regalo',      'Saldo canjeable por cualquier producto o servicio.',    'Productos',     50.00, 200, now() - interval '2 days',  true),
    -- Inactivo: no aparece en el panel (sirve para ver el filtro)
    (v_negocio, 'Producto descontinuado', 'Ejemplo de producto inactivo: no aparece en el panel.', 'Productos',     10.00,   0, now() - interval '30 days', false);

  -- Notificaciones de ejemplo para la Dueña
  insert into public.notificaciones (usuario_id, negocio_id, titulo, mensaje, enlace, creado_en, leida) values
    (v_dueno, v_negocio, 'Andrés Admin se unió al equipo',  'Entró como Administrador.', '/equipo', now() - interval '2 days', true),
    (v_dueno, v_negocio, 'María Miembro se unió al equipo', 'Entró como Miembro.',       '/equipo', now() - interval '1 day',  false),
    (v_dueno, v_negocio, 'Stock bajo: Taller grupal en vivo', 'Quedan 6 cupos.',          '/',       now() - interval '3 hours', false);

  -- ----------------------------------------------------------
  -- Otro negocio (no debe ver nada del negocio de ejemplo)
  -- ----------------------------------------------------------
  v_otro := pg_temp.crear_usuario_demo('otro@ejemplo.test', 'Óscar Otro', 'Otro negocio');
  select n.id into v_otro_negocio from public.negocios n where n.creado_por = v_otro;

  insert into public.productos (negocio_id, nombre, descripcion, categoria, precio, stock) values
    (v_otro_negocio, 'Corte de cabello', 'Servicio de peluquería.',  'Servicios', 12.00, 30),
    (v_otro_negocio, 'Tinte completo',   'Incluye lavado y secado.', 'Servicios', 45.00, 10);
end;
$$;
