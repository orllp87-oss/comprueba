-- ============================================================
--  Datos de ejemplo — SOLO PARA PROBAR EN LOCAL
-- ============================================================
--  Se cargan solos con `npx supabase db reset`.
--
--  ⚠️ NO ejecutes este archivo en tu proyecto en la nube:
--     crea usuarios de prueba con una contraseña conocida.
--
--  Qué crea:
--   • "Negocio de ejemplo" con 3 personas:
--       dueno@ejemplo.test    -> Dueño
--       agente1@ejemplo.test  -> Agente
--       agente2@ejemplo.test  -> Agente
--     y una invitación pendiente para nuevo@ejemplo.test.
--   • 3 canales de demostración (WhatsApp, Instagram y Facebook), 20 contactos,
--     25 conversaciones con 200 mensajes, 10 oportunidades y 6 respuestas rápidas.
--   • "Otro negocio" con su dueño (otro@ejemplo.test), para comprobar
--     que cada negocio ve solo sus propios datos.
--
--  Contraseña de todos los usuarios de prueba: Demo-1234
--
--  Los canales son de DEMOSTRACIÓN: no usan Zernio. Al responder en ellos el
--  mensaje se marca como enviado y el "cliente" contesta solo (modo demo).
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
  v_agente1      uuid;
  v_agente2      uuid;
  v_otro         uuid;
  v_negocio      uuid;
  v_otro_negocio uuid;

  v_plataformas  text[] := array['whatsapp', 'instagram', 'facebook'];
  v_nombres_canal text[] := array['WhatsApp (demo)', 'Instagram (demo)', 'Facebook (demo)'];
  v_canales      bigint[] := array[0, 0, 0];
  v_nombres      text[] := array[
    'Camila Torres', 'Mateo Rivas', 'Valentina Cruz', 'Sebastián Mora', 'Lucía Paredes',
    'Diego Salazar', 'Renata Vega', 'Tomás Aguirre', 'Isabella Ponce', 'Nicolás Herrera',
    'Emilia Castro', 'Joaquín Mendoza', 'Martina Rojas', 'Benjamín Luna', 'Antonella Ríos',
    'Gabriel Pineda', 'Julieta Navarro', 'Santiago Cordero', 'Paula Espinoza', 'Andrés Villacís'
  ];
  v_entrantes    text[] := array[
    'Hola, buenas tardes. Vi su publicación y me interesa.',
    '¿Me pueden dar el precio, por favor?',
    '¿Tienen disponibilidad para esta semana?',
    'Perfecto, ¿y qué formas de pago aceptan?',
    '¿Hacen envíos a domicilio?',
    'Gracias. ¿Me envían más detalles?',
    'Listo, me interesa. ¿Cómo hago el pedido?',
    '¿Tienen algún descuento si llevo dos?',
    'Quedo atento a su respuesta.',
    'Muchas gracias por la información.'
  ];
  v_salientes    text[] := array[
    '¡Hola! Gracias por escribirnos. Con gusto te ayudo.',
    'Claro, el precio es de $49 e incluye el envío.',
    'Sí, tenemos disponibilidad el jueves y el viernes.',
    'Aceptamos transferencia, tarjeta y efectivo.',
    'Sí, hacemos envíos a todo el país en 24 a 48 horas.',
    'Te comparto los detalles en un momento.',
    'Para hacer el pedido solo necesito tu nombre y dirección.',
    'Si llevas dos te damos el 10% de descuento.',
    'Quedo pendiente. ¡Que tengas un buen día!',
    'Con gusto. Cualquier duda me escribes.'
  ];

  v_contactos    bigint[] := '{}';
  v_contacto     bigint;
  v_conv         bigint;
  v_agente       uuid;
  v_plat         text;
  v_num_plat     integer;
  v_patron       text;
  v_base         timestamptz;
  v_fecha        timestamptz;
  v_es_entrante  boolean;
  v_adjuntos     jsonb;
  v_texto        text;
  v_estado       text;
  v_error        text;
  v_cerrada      boolean;
  v_convs        bigint[] := '{}';
  i              integer;
  j              integer;
begin
  -- ----------------------------------------------------------
  -- Negocio de ejemplo (el trigger de registro lo crea con su Dueña)
  -- ----------------------------------------------------------
  v_dueno := pg_temp.crear_usuario_demo('dueno@ejemplo.test', 'Daniela Dueña', 'Negocio de ejemplo');
  select n.id into v_negocio from public.negocios n where n.creado_por = v_dueno;
  update public.perfiles set telefono = '+593 99 000 0001' where id = v_dueno;

  -- Dos agentes: como si hubieran aceptado una invitación
  v_agente1 := pg_temp.crear_usuario_demo('agente1@ejemplo.test', 'Andrés Agente', null, true);
  v_agente2 := pg_temp.crear_usuario_demo('agente2@ejemplo.test', 'Sofía Agente', null, true);

  insert into public.invitaciones (negocio_id, email, rol, estado, invitado_por, respondida_en) values
    (v_negocio, 'agente1@ejemplo.test', 'agente', 'aceptada', v_dueno, now()),
    (v_negocio, 'agente2@ejemplo.test', 'agente', 'aceptada', v_dueno, now());

  insert into public.miembros (negocio_id, usuario_id, rol, invitado_por) values
    (v_negocio, v_agente1, 'agente', v_dueno),
    (v_negocio, v_agente2, 'agente', v_dueno);

  -- Una invitación pendiente para ver cómo se muestra en la pantalla Equipo
  insert into public.invitaciones (negocio_id, email, rol, invitado_por)
  values (v_negocio, 'nuevo@ejemplo.test', 'agente', v_dueno);

  -- ----------------------------------------------------------
  -- 3 canales de demostración (uno por plataforma)
  -- ----------------------------------------------------------
  for i in 1..3 loop
    insert into public.canales (negocio_id, zernio_account_id, plataforma, nombre, es_demo)
    values (
      v_negocio, 'demo-' || v_plataformas[i] || '-' || v_negocio, v_plataformas[i],
      v_nombres_canal[i], true
    )
    returning id into v_contacto;
    v_canales[i] := v_contacto;
  end loop;

  -- ----------------------------------------------------------
  -- 20 contactos
  -- ----------------------------------------------------------
  for i in 1..20 loop
    insert into public.contactos (negocio_id, nombre, telefono, email, notas, creado_en)
    values (
      v_negocio, v_nombres[i],
      case when i % 3 = 1 then '+593 9' || lpad((90000000 + i)::text, 8, '0') end,
      case when i % 4 = 0 then lower(split_part(v_nombres[i], ' ', 1)) || i || '@correo.test' end,
      case when i % 5 = 0 then 'Cliente frecuente. Prefiere que le escriban por la tarde.' end,
      now() - (i * interval '7 hours') - interval '1 hour'
    )
    returning id into v_contacto;
    v_contactos := v_contactos || v_contacto;
  end loop;

  -- ----------------------------------------------------------
  -- 25 conversaciones con 200 mensajes
  --   • 5 sin asignar (4 mensajes del cliente cada una)
  --   • 20 asignadas (9 mensajes cada una, de ida y vuelta)
  -- ----------------------------------------------------------
  for i in 1..25 loop
    v_num_plat := ((i - 1) % 3) + 1;
    v_plat := v_plataformas[v_num_plat];
    v_contacto := v_contactos[((i - 1) % 20) + 1];
    v_agente := case i % 5
      when 0 then null          -- sin asignar
      when 3 then v_agente2
      when 4 then v_dueno
      else v_agente1
    end;
    v_cerrada := (i % 6 = 0) and v_agente is not null;
    -- La 1, 2 y 3 son de las últimas 24 horas (ventana de WhatsApp abierta)
    v_base := now() - (i * interval '7 hours');

    insert into public.contacto_identidades (negocio_id, contacto_id, plataforma, id_en_plataforma, usuario)
    values (
      v_negocio, v_contacto, v_plat,
      case when v_plat = 'whatsapp' then '5939' || lpad(i::text, 8, '0') else 'demo-usuario-' || i end,
      case when v_plat = 'instagram' then '@' || lower(split_part(v_nombres[((i - 1) % 20) + 1], ' ', 1)) || i end
    );

    insert into public.conversaciones (negocio_id, canal_id, plataforma, zernio_conversation_id, contacto_id, agente_id, creado_en)
    values (v_negocio, v_canales[v_num_plat], v_plat, 'demo-conv-seed-' || i, v_contacto, v_agente, v_base)
    returning id into v_conv;
    v_convs := v_convs || v_conv;

    -- E = mensaje del cliente, S = respuesta del negocio
    v_patron := case
      when v_agente is null then 'EEEE'
      when i % 3 = 1 then 'ESESESESE'   -- termina con un mensaje del cliente (queda sin leer)
      else 'ESESSESES'
    end;

    for j in 1..char_length(v_patron) loop
      v_es_entrante := substr(v_patron, j, 1) = 'E';
      v_fecha := v_base + (j * interval '6 minutes');
      v_adjuntos := '[]'::jsonb;
      v_texto := case when v_es_entrante then v_entrantes[((i + j) % 10) + 1] else v_salientes[((i + j) % 10) + 1] end;
      v_estado := case when v_es_entrante then 'entregado' when j >= char_length(v_patron) - 1 then 'entregado' else 'leido' end;
      v_error := null;

      -- Algunos mensajes del cliente llevan adjuntos, un sticker o una reacción
      if v_es_entrante and j = 3 and i % 4 = 0 then
        v_adjuntos := '[{"tipo": "image", "url": "/demo/foto-producto.svg", "mime": "image/svg+xml"}]';
        v_texto := null;
      elsif v_es_entrante and j = 3 and i % 7 = 0 then
        v_adjuntos := '[{"tipo": "file", "url": "/demo/catalogo.pdf", "mime": "application/pdf", "nombre": "catalogo.pdf"}]';
        v_texto := 'Les envío el catálogo que me pasaron';
      elsif v_es_entrante and j = 3 and i = 2 then
        v_adjuntos := '[{"tipo": "sticker", "url": "/demo/sticker.svg", "mime": "image/svg+xml"}]';
        v_texto := null;
      elsif v_es_entrante and j = 3 and i = 3 then
        v_adjuntos := '[{"tipo": "reaction", "emoji": "👍"}]';
        v_texto := null;
      end if;

      -- Un envío fallido de ejemplo (conversación 2, último mensaje)
      if not v_es_entrante and i = 2 and j = char_length(v_patron) then
        v_estado := 'fallo';
        v_error := 'Ejemplo de envío fallido: la plataforma no pudo entregar el mensaje.';
      end if;

      insert into public.mensajes (negocio_id, conversacion_id, zernio_message_id, direccion, texto, adjuntos, estado, autor_id, error, creado_en)
      values (
        v_negocio, v_conv, 'demo-msg-seed-' || i || '-' || j,
        case when v_es_entrante then 'entrante' else 'saliente' end,
        v_texto, v_adjuntos, v_estado,
        case when v_es_entrante then null else v_agente end,
        v_error, v_fecha
      );
    end loop;

    -- Resumen de la conversación para la bandeja
    update public.conversaciones c
       set ultimo_mensaje_en  = u.fecha,
           ultimo_texto       = privado.vista_previa(u.texto, u.adjuntos),
           ultimo_entrante_en = (select max(m.creado_en) from public.mensajes m where m.conversacion_id = c.id and m.direccion = 'entrante'),
           no_leidos          = case when v_cerrada then 0 when v_agente is null then 4 when u.direccion = 'entrante' then 1 else 0 end,
           estado             = case when v_cerrada then 'cerrada' else 'abierta' end,
           cerrada_en         = case when v_cerrada then u.fecha + interval '1 hour' end
      from (
        select m.creado_en as fecha, m.texto, m.adjuntos, m.direccion
        from public.mensajes m where m.conversacion_id = v_conv
        order by m.creado_en desc limit 1
      ) u
     where c.id = v_conv;
  end loop;

  -- ----------------------------------------------------------
  -- 10 oportunidades en todas las etapas
  -- ----------------------------------------------------------
  insert into public.oportunidades
    (negocio_id, contacto_id, conversacion_id, titulo, etapa, monto_estimado, monto_final, motivo_perdida, agente_id, proxima_accion, fecha_proxima_accion, creado_en)
  select v_negocio, c.contacto_id, c.id, o.titulo, o.etapa, o.estimado, o.final, o.motivo,
         coalesce(c.agente_id, v_dueno), o.accion, current_date + o.dias, now() - (o.n * interval '9 hours')
  from (values
    (1,  'Pedido de 20 unidades',           'nueva',      980.00,  null,    null,                                   'Enviar la cotización por WhatsApp',     1),
    (2,  'Plan mensual para su tienda',     'nueva',      350.00,  null,    null,                                   'Llamar para entender qué necesita',     2),
    (3,  'Asesoría personalizada',          'nueva',      150.00,  null,    null,                                   'Proponer dos horarios',                 1),
    (4,  'Renovación anual',                'contactado', 1200.00, null,    null,                                   'Enviar el contrato para firma',         3),
    (6,  'Compra para regalo corporativo',  'contactado', 640.00,  null,    null,                                   'Confirmar cantidades y colores',        2),
    (7,  'Paquete de 3 talleres',           'propuesta',  450.00,  null,    null,                                   'Dar seguimiento a la propuesta',        4),
    (8,  'Servicio de instalación',         'propuesta',  820.00,  null,    null,                                   'Resolver dudas del presupuesto',        5),
    (9,  'Pedido mayorista',                'ganada',     2100.00, 1950.00, null,                                   'Coordinar la entrega',                  2),
    (11, 'Plan Pro por 6 meses',            'ganada',     294.00,  294.00,  null,                                   'Enviar la factura',                     1),
    (12, 'Cotización de 50 unidades',       'perdida',    2400.00, null,    'Eligió a otro proveedor por el precio', 'Volver a escribir en 3 meses',         90)
  ) as o (n, titulo, etapa, estimado, final, motivo, accion, dias)
  join public.conversaciones c on c.id = v_convs[o.n];

  -- ----------------------------------------------------------
  -- 6 respuestas rápidas (con las variables {nombre} y {agente})
  -- ----------------------------------------------------------
  insert into public.respuestas_rapidas (negocio_id, titulo, texto) values
    (v_negocio, 'Saludo',            '¡Hola {nombre}! Soy {agente}. Gracias por escribirnos, ¿en qué te puedo ayudar?'),
    (v_negocio, 'Precios',           'Claro, {nombre}. Te comparto nuestra lista de precios actualizada en un momento.'),
    (v_negocio, 'Formas de pago',    'Aceptamos transferencia, tarjeta de crédito o débito y efectivo contra entrega.'),
    (v_negocio, 'Envíos',            'Hacemos envíos a todo el país. Llegan en 24 a 48 horas después de confirmar el pago.'),
    (v_negocio, 'Horario',           'Atendemos de lunes a viernes de 9:00 a 18:00 y los sábados de 9:00 a 13:00.'),
    (v_negocio, 'Despedida',         '¡Gracias por escribirnos, {nombre}! Cualquier otra duda, aquí estamos. Saludos, {agente}.');

  -- Notificaciones de ejemplo para la Dueña
  insert into public.notificaciones (usuario_id, negocio_id, titulo, mensaje, enlace, creado_en, leida) values
    (v_dueno, v_negocio, 'Andrés Agente se unió al equipo', 'Entró como Agente.', '/equipo', now() - interval '2 days', true),
    (v_dueno, v_negocio, 'Sofía Agente se unió al equipo',  'Entró como Agente.', '/equipo', now() - interval '1 day',  true);

  -- ----------------------------------------------------------
  -- Otro negocio (no debe ver nada del negocio de ejemplo)
  -- ----------------------------------------------------------
  v_otro := pg_temp.crear_usuario_demo('otro@ejemplo.test', 'Óscar Otro', 'Otro negocio');
  select n.id into v_otro_negocio from public.negocios n where n.creado_por = v_otro;

  insert into public.canales (negocio_id, zernio_account_id, plataforma, nombre, es_demo)
  values (v_otro_negocio, 'demo-whatsapp-' || v_otro_negocio, 'whatsapp', 'WhatsApp (demo)', true)
  returning id into v_num_plat;

  insert into public.contactos (negocio_id, nombre, telefono) values (v_otro_negocio, 'Cliente del otro negocio', '+593 99 111 2222')
  returning id into v_contacto;
  insert into public.contacto_identidades (negocio_id, contacto_id, plataforma, id_en_plataforma)
  values (v_otro_negocio, v_contacto, 'whatsapp', '593991112222');
  insert into public.conversaciones (negocio_id, canal_id, plataforma, zernio_conversation_id, contacto_id, ultimo_mensaje_en, ultimo_entrante_en, ultimo_texto, no_leidos)
  values (v_otro_negocio, v_num_plat, 'whatsapp', 'demo-conv-otro-1', v_contacto, now() - interval '2 hours', now() - interval '2 hours', 'Hola, ¿a qué hora abren?', 1)
  returning id into v_conv;
  insert into public.mensajes (negocio_id, conversacion_id, zernio_message_id, direccion, texto, creado_en)
  values (v_otro_negocio, v_conv, 'demo-msg-otro-1', 'entrante', 'Hola, ¿a qué hora abren?', now() - interval '2 hours');
end;
$$;
