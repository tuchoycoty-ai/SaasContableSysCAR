-- Demostraciones para clientes interesados.
-- El holding genera un link por prospecto (con vencimiento). Al abrirlo se crea (una sola vez) un estudio de demostración propio
-- con datos de ejemplo inventados y un usuario administrador temporal, así ve el menú completo sin tocar datos reales.
-- Lo que pasa en la demo no sale de la demo: no se pueden invitar usuarios ni subir certificados de ARCA, y hay topes de cantidad.

alter table public.tenants add column es_demo boolean not null default false;
alter table public.tenants add column demo_vence timestamptz;

create table public.demo_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  prospecto text not null check (char_length(btrim(prospecto)) between 1 and 120),
  vence_en timestamptz not null,
  revocado boolean not null default false,
  tenant_id uuid references public.tenants (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  accesos int not null default 0,
  ultimo_acceso timestamptz,
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now()
);
alter table public.demo_links enable row level security;
revoke all on public.demo_links from anon, authenticated, public;
grant select on public.demo_links to authenticated;
grant update (revocado, vence_en) on public.demo_links to authenticated;
grant all on public.demo_links to service_role;
create policy demo_links_ver on public.demo_links for select to authenticated using (private.is_holding());
create policy demo_links_editar on public.demo_links for update to authenticated
  using (private.is_holding()) with check (private.is_holding());

-- Crear un link (solo holding). Devuelve el token que va en la dirección: /?demo=<token>
create or replace function public.crear_demo_link(p_prospecto text, p_dias int default 7) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  if not private.is_holding() then raise exception 'Solo el holding puede crear links de demo' using errcode = '42501'; end if;
  if p_prospecto is null or btrim(p_prospecto) = '' then raise exception 'Escribí el nombre del cliente interesado'; end if;
  if p_dias is null or p_dias < 1 or p_dias > 30 then raise exception 'Los días de la demo van de 1 a 30'; end if;
  insert into public.demo_links (prospecto, vence_en, creado_por)
    values (btrim(p_prospecto), now() + make_interval(days => p_dias), (select auth.uid()))
    returning token into v_token;
  return v_token;
end $$;
revoke execute on function public.crear_demo_link(text, int) from public, anon;
grant execute on function public.crear_demo_link(text, int) to authenticated;

-- ---------- Topes y bloqueos dentro de una demo ----------
create or replace function private.bloquear_en_demo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('syscar.sembrando', true), '') <> 'on'
     and exists (select 1 from public.tenants t where t.id = new.tenant_id and t.es_demo) then
    raise exception 'Esta función no está disponible en la demostración.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.bloquear_en_demo() from public, anon, authenticated;
create trigger demo_sin_miembros before insert on public.memberships for each row execute function private.bloquear_en_demo();
create trigger demo_sin_certificados before insert on public.arca_certificados for each row execute function private.bloquear_en_demo();

create or replace function private.limite_demo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_max int := tg_argv[0]::int;
begin
  if coalesce(current_setting('syscar.sembrando', true), '') = 'on' then return new; end if;
  if exists (select 1 from public.tenants t where t.id = new.tenant_id and t.es_demo) then
    execute format('select count(*) from %I.%I where tenant_id = $1', tg_table_schema, tg_table_name) into v_n using new.tenant_id;
    if v_n >= v_max then
      raise exception 'La demostración admite hasta % registros de este tipo.', v_max using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.limite_demo() from public, anon, authenticated;
create trigger demo_tope_clientes before insert on public.clients for each row execute function private.limite_demo(25);
create trigger demo_tope_importaciones before insert on public.import_batches for each row execute function private.limite_demo(40);
create trigger demo_tope_agenda before insert on public.agenda_items for each row execute function private.limite_demo(60);
create trigger demo_tope_veps before insert on public.veps_programados for each row execute function private.limite_demo(60);

-- ---------- Datos de ejemplo ----------
-- CUIT con dígito verificador correcto para datos inventados.
create or replace function private.cuit_demo(p_pref text, p_doc int) returns text
language plpgsql immutable set search_path = '' as $$
declare base text; pesos int[] := array[5,4,3,2,7,6,5,4,3,2]; s int; dv int; d int := p_doc; i int;
begin
  loop
    base := p_pref || lpad(d::text, 8, '0');
    s := 0;
    for i in 1..10 loop s := s + substr(base, i, 1)::int * pesos[i]; end loop;
    dv := 11 - (s % 11);
    if dv = 11 then dv := 0; end if;
    exit when dv <> 10;
    d := d + 1;
  end loop;
  return base || dv::text;
end $$;
revoke execute on function private.cuit_demo(text, int) from public, anon, authenticated;

create or replace function private.sembrar_demo(p_tenant uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c record; v_batch uuid; v_cli uuid; v_n int; v_sent text;
  v_hoy date := current_date;
  v_mes date := date_trunc('month', current_date)::date;
  cli_ids uuid[] := '{}';
  v_prev text := to_char(date_trunc('month', current_date) - interval '1 month', 'YYYY-MM');
  v_act text := to_char(current_date, 'YYYY-MM');
  v_anio text := to_char(current_date, 'YYYY');
begin
  perform set_config('syscar.sembrando', 'on', true);

  -- Clientes de ejemplo
  for c in select * from (values
    (1, '30', 71000001, 'La Espiga Panadería S.R.L. (demo)', 'responsable_inscripto', null::text),
    (2, '30', 71000002, 'Transportes del Sur S.A. (demo)', 'responsable_inscripto', null),
    (3, '20', 20111222, 'Carlos Méndez · Estudio jurídico (demo)', 'responsable_inscripto', null),
    (4, '27', 30222333, 'Laura Benítez · Diseño gráfico (demo)', 'monotributo', 'C'),
    (5, '20', 28444555, 'Martín Ríos · Electricista (demo)', 'monotributo', 'F'),
    (6, '30', 71000003, 'Fundación Horizonte (demo)', 'exento', null)
  ) as t(n, pref, doc, razon, regimen, cat) loop
    insert into public.clients (tenant_id, cuit, razon_social, regimen, categoria_monotributo, activo, notas)
      values (p_tenant, private.cuit_demo(c.pref, c.doc), c.razon, c.regimen, c.cat, true, 'Cliente de ejemplo de la demostración.')
      returning id into v_cli;
    cli_ids := cli_ids || v_cli;
  end loop;

  -- Comprobantes emitidos y recibidos (clientes 1 a 3), con desglose por alícuota
  for i in 1..3 loop
    v_cli := cli_ids[i];
    foreach v_sent in array array['emitido', 'recibido'] loop
      v_n := case when v_sent = 'emitido' then 9 + i * 2 else 6 + i end;
      insert into public.import_batches (tenant_id, client_id, tipo, archivo_nombre, archivo_hash, estado, filas_total, filas_importadas, filas_duplicadas, filas_rechazadas, filas_pendientes, creado_por, validado_por, validado_en)
        values (p_tenant, v_cli, case when v_sent = 'emitido' then 'comprobantes_emitidos' else 'comprobantes_recibidos' end,
                'Mis Comprobantes ' || case when v_sent = 'emitido' then 'Emitidos' else 'Recibidos' end || ' (demo).xlsx',
                md5(v_cli::text || v_sent) || md5(v_sent || v_cli::text), 'validado', v_n * 4, v_n * 4, 0, 0, 0, p_user, p_user, now())
        returning id into v_batch;
      insert into public.comprobantes (tenant_id, client_id, batch_id, sentido, fecha, tipo_cbte, punto_venta, numero, doc_contraparte, contraparte, moneda, tipo_cambio,
        neto_gravado, neto_no_gravado, exento, iva, otros_tributos, total, nota_credito, estado_dato, neto_0, neto_10_5, iva_10_5, neto_21, iva_21, neto_27, iva_27)
      select p_tenant, v_cli, v_batch, v_sent,
        (v_mes - make_interval(months => s.m))::date + ((s.k * 2) % 27),
        case when s.k = 7 then 3 when s.k % 3 = 0 then 6 else 1 end,
        case when v_sent = 'emitido' then 3 else 1 + (s.k % 5) end,
        case when v_sent = 'emitido' then s.m * 100 + s.k else s.m * 1000 + s.k * 7 end,
        private.cuit_demo('30', 60000000 + (s.k % 6)),
        (array['Distribuidora Norte S.A.', 'Ferretería Central S.R.L.', 'Servicios Integrales Cuyo S.A.', 'Mayorista Pampa S.R.L.', 'Logística Andina S.A.', 'Papelera del Litoral S.R.L.'])[1 + (s.k % 6)],
        'PES', 1,
        s.n, s.nng, 0, round(s.n * t.r / 100, 2), 0, s.n + round(s.n * t.r / 100, 2) + s.nng, (s.k = 7), 'confirmado',
        0,
        case when t.r = 10.5 then s.n else 0 end, case when t.r = 10.5 then round(s.n * t.r / 100, 2) else 0 end,
        case when t.r = 21 then s.n else 0 end, case when t.r = 21 then round(s.n * t.r / 100, 2) else 0 end,
        case when t.r = 27 then s.n else 0 end, case when t.r = 27 then round(s.n * t.r / 100, 2) else 0 end
      from (
        select m, k, ((abs(hashtext(v_cli::text || v_sent || m || '-' || k)) % 180000) + 15000)::numeric(14,2) as n,
               case when k % 5 = 0 then round((((abs(hashtext(v_cli::text || v_sent || m || '-' || k)) % 180000) + 15000) * 0.08)::numeric, 2) else 0 end as nng
        from generate_series(1, 4) m, generate_series(1, v_n) k
      ) s
      cross join lateral (select case when s.k % 9 = 0 then 27::numeric when s.k % 4 = 2 then 10.5::numeric else 21::numeric end as r) t;
    end loop;
  end loop;

  -- Pagos y VEP (clientes 1 a 5)
  for i in 1..5 loop
    v_cli := cli_ids[i];
    insert into public.import_batches (tenant_id, client_id, tipo, archivo_nombre, archivo_hash, estado, filas_total, filas_importadas, filas_duplicadas, filas_rechazadas, filas_pendientes, creado_por, validado_por, validado_en)
      values (p_tenant, v_cli, 'pagos', 'Pagos y VEP (demo).pdf', md5(v_cli::text || 'pagos') || md5('pagos' || v_cli::text), 'validado', 9, 9, 0, 0, 0, p_user, p_user, now())
      returning id into v_batch;
    for m in 1..3 loop
      if i in (1, 2) then
        -- Cargas sociales (F.931) e IVA; uno de los IVA se pagó tarde con intereses
        insert into public.pagos (tenant_id, client_id, batch_id, fecha, concepto, impuesto, medio, referencia, importe, estado_dato, tipo_pago, descripcion_reducida, concepto_arca, subconcepto_arca,
          periodo_arca, naturaleza, intereses, nro_transaccion, hora_pago, entidad_pago, banco, vence, es_consolidado)
        values (p_tenant, v_cli, v_batch, (v_mes - make_interval(months => m))::date + 10, 'VEP Seguridad Social ' || to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), 'Seguridad Social', 'VEP',
          '16' || lpad((abs(hashtext(v_cli::text || 'f931' || m)) % 100000000)::text, 8, '0'),
          (240000 + (abs(hashtext(v_cli::text || m)) % 90000))::numeric(14,2), 'confirmado', 'Empleadores - Aportes y Contribuciones (SICOSS)', 'SICOSS', '351 - CONTRIBUCIONES SEG. SOCIAL', '351 - CONTRIBUCIONES SEG. SOCIAL',
          to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), 'capital', 0, '22' || lpad((abs(hashtext(v_cli::text || 'tx' || m)) % 100000000)::text, 8, '0'), '10:' || lpad((10 + m)::text, 2, '0'),
          'Red Link', 'Banco de la Nación Argentina', (v_mes - make_interval(months => m))::date + 10, false);
        insert into public.pagos (tenant_id, client_id, batch_id, fecha, concepto, impuesto, medio, referencia, importe, estado_dato, tipo_pago, descripcion_reducida, concepto_arca, subconcepto_arca,
          periodo_arca, naturaleza, intereses, nro_transaccion, hora_pago, entidad_pago, banco, vence, es_consolidado)
        values (p_tenant, v_cli, v_batch, (v_mes - make_interval(months => m))::date + case when m = 2 then 23 else 17 end, 'VEP IVA ' || to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), 'IVA', 'VEP',
          '17' || lpad((abs(hashtext(v_cli::text || 'iva' || m)) % 100000000)::text, 8, '0'),
          (150000 + (abs(hashtext(v_cli::text || 'i' || m)) % 120000))::numeric(14,2), 'confirmado', 'IVA - Declaración jurada', 'IVA', '019 - IMPUESTO AL VALOR AGREGADO', '019 - IMPUESTO AL VALOR AGREGADO',
          to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), 'capital', 0, '22' || lpad((abs(hashtext(v_cli::text || 'txi' || m)) % 100000000)::text, 8, '0'), '11:' || lpad((20 + m)::text, 2, '0'),
          'Pago Mis Cuentas', 'Banco Galicia', (v_mes - make_interval(months => m))::date + 18, false);
        if m = 2 then
          insert into public.pagos (tenant_id, client_id, batch_id, fecha, concepto, impuesto, medio, referencia, importe, estado_dato, tipo_pago, descripcion_reducida, concepto_arca, subconcepto_arca,
            periodo_arca, naturaleza, intereses, nro_transaccion, hora_pago, entidad_pago, banco, vence, es_consolidado)
          values (p_tenant, v_cli, v_batch, (v_mes - make_interval(months => m))::date + 23, 'VEP IVA intereses', 'IVA', 'VEP', '18' || lpad((abs(hashtext(v_cli::text || 'int')) % 100000000)::text, 8, '0'),
            (4200 + i * 310)::numeric(14,2), 'confirmado', 'IVA - Declaración jurada', 'IVA', '019 - IMPUESTO AL VALOR AGREGADO', '094 - INTERESES PUNITORIOS',
            to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), 'intereses', (4200 + i * 310)::numeric(14,2), '22' || lpad((abs(hashtext(v_cli::text || 'txint')) % 100000000)::text, 8, '0'), '11:25',
            'Pago Mis Cuentas', 'Banco Galicia', (v_mes - make_interval(months => m))::date + 18, false);
        end if;
      elsif i = 3 then
        -- Anticipos de Ganancias (persona humana)
        insert into public.pagos (tenant_id, client_id, batch_id, fecha, concepto, impuesto, medio, referencia, importe, estado_dato, tipo_pago, descripcion_reducida, concepto_arca, subconcepto_arca,
          periodo_arca, cuota, naturaleza, intereses, nro_transaccion, hora_pago, entidad_pago, banco, vence, es_consolidado)
        values (p_tenant, v_cli, v_batch, (v_mes - make_interval(months => m))::date + 13, 'VEP Ganancias anticipo ' || (6 - m), 'Ganancias Personas Físicas', 'VEP',
          '19' || lpad((abs(hashtext(v_cli::text || 'gan' || m)) % 100000000)::text, 8, '0'), (98000 + m * 4500)::numeric(14,2), 'confirmado', 'Ganancias Personas Fisicas - Anticipo', 'GANANCIAS PERSONAS FISICAS',
          '191 - ANTICIPOS', '191 - ANTICIPOS', v_anio, (6 - m)::text, 'capital', 0, '23' || lpad((abs(hashtext(v_cli::text || 'txg' || m)) % 100000000)::text, 8, '0'), '09:' || lpad((30 + m)::text, 2, '0'),
          'Banelco', 'Banco Santander', (v_mes - make_interval(months => m))::date + 13, false);
      else
        -- Monotributo mensual
        insert into public.pagos (tenant_id, client_id, batch_id, fecha, concepto, impuesto, medio, referencia, importe, estado_dato, tipo_pago, descripcion_reducida, concepto_arca, subconcepto_arca,
          periodo_arca, naturaleza, intereses, nro_transaccion, hora_pago, entidad_pago, banco, vence, es_consolidado)
        values (p_tenant, v_cli, v_batch, (v_mes - make_interval(months => m))::date + 17, 'VEP Monotributo ' || to_char(v_mes - make_interval(months => m), 'YYYY-MM'), 'Monotributo', 'VEP',
          '20' || lpad((abs(hashtext(v_cli::text || 'mono' || m)) % 100000000)::text, 8, '0'), case when i = 4 then 52300 else 91800 end, 'confirmado', 'Monotributo - Pago Mensual - Pers Fis - Nacional', 'MONOTRIBUTO',
          '20 - MONOTRIBUTO', '20 - MONOTRIBUTO', to_char(v_mes - make_interval(months => m), 'YYYY-MM'), 'capital', 0, '24' || lpad((abs(hashtext(v_cli::text || 'txm' || m)) % 100000000)::text, 8, '0'), '12:0' || m,
          'Interbanking', 'Banco Macro', (v_mes - make_interval(months => m))::date + 19, false);
      end if;
    end loop;
  end loop;

  -- Declaraciones juradas presentadas (clientes 1 y 2)
  for i in 1..2 loop
    for m in 1..3 loop
      insert into public.presentaciones (tenant_id, client_id, formulario, version, nombre, impuesto, periodo, fecha, hora, nro_transaccion, nro_verificador, registros, presentada_por, creado_por)
        values (p_tenant, cli_ids[i], '2002', '1.00', 'IVA - Declaración jurada', 'IVA', to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), (v_mes - make_interval(months => m))::date + 15, '16:4' || m,
          '117' || lpad((abs(hashtext(cli_ids[i]::text || 'p2002' || m)) % 10000000)::text, 7, '0'), '1' || m, 1, 'estudio', p_user),
        (p_tenant, cli_ids[i], '931', '1.00', 'Declaración jurada de cargas sociales', 'Seguridad Social', to_char(v_mes - make_interval(months => m + 1), 'YYYY-MM'), (v_mes - make_interval(months => m))::date + 8, '15:1' || m,
          '116' || lpad((abs(hashtext(cli_ids[i]::text || 'p931' || m)) % 10000000)::text, 7, '0'), '2' || m, 14, 'estudio', p_user);
    end loop;
  end loop;

  -- Obligaciones (estado de cada vencimiento)
  insert into public.obligaciones_cliente (tenant_id, client_id, obligacion_codigo, periodo, estado, monto, vep_numero, vep_monto, vep_vence, presentada_en, pagada_en, creado_por)
  values
    (p_tenant, cli_ids[1], 'f931', v_prev, 'pagada', 262000, null, null, null, v_mes + 7, v_mes + 9, p_user),
    (p_tenant, cli_ids[1], 'iva_ddjj', v_prev, 'presentada', 171500, '1745' || '120931', 171500, v_hoy + 4, v_mes + 14, null, p_user),
    (p_tenant, cli_ids[2], 'f931', v_prev, 'presentada', 318000, '1745' || '120932', 318000, v_hoy + 2, v_mes + 8, null, p_user),
    (p_tenant, cli_ids[2], 'iva_ddjj', v_prev, 'pendiente', null, null, null, null, null, null, p_user),
    (p_tenant, cli_ids[3], 'iva_ddjj', v_prev, 'pagada', 88000, null, null, null, v_mes + 12, v_mes + 17, p_user),
    (p_tenant, cli_ids[4], 'monotributo_cuota', v_act, 'pendiente', 52300, null, null, null, null, null, p_user),
    (p_tenant, cli_ids[5], 'monotributo_cuota', v_act, 'pagada', 91800, null, null, null, null, v_mes + 3, p_user);

  -- VEP programados (agenda de VEP)
  insert into public.veps_programados (tenant_id, client_id, tipo, grupo, tipo_pago, anio, mes, cuota, importe, vence, estado, creado_por)
  values
    (p_tenant, cli_ids[3], 'ganancias_anticipo', 'Ganancias', 'Ganancias Personas Fisicas - Anticipo', v_anio::int, null, 6, 125000, v_hoy + 6, 'listo', p_user),
    (p_tenant, cli_ids[4], 'monotributo', 'Monotributo', 'Monotributo - Pago Mensual - Pers Fis - Nacional', extract(year from v_hoy)::int, extract(month from v_hoy)::int, null, 52300, v_hoy + 8, 'listo', p_user),
    (p_tenant, cli_ids[5], 'monotributo', 'Monotributo', 'Monotributo - Pago Mensual - Pers Fis - Nacional', extract(year from v_hoy)::int, extract(month from (v_hoy + interval '1 month'))::int, null, null, v_hoy + 38, 'pendiente', p_user);

  -- Agenda de trabajo
  insert into public.agenda_items (tenant_id, client_id, tipo, titulo, detalle, fecha_limite, prioridad, estado, origen, creado_por)
  values
    (p_tenant, cli_ids[1], 'vencimiento', 'Pagar VEP de IVA', 'VEP generado desde ARCA. Falta elegir el medio de pago.', v_hoy + 4, 'alta', 'pendiente', 'manual', p_user),
    (p_tenant, cli_ids[2], 'control', 'Controlar F.931 antes de presentar', 'Revisar altas y bajas del mes.', v_hoy + 2, 'media', 'pendiente', 'manual', p_user),
    (p_tenant, cli_ids[4], 'recategorizacion', 'Evaluar recategorización de monotributo', 'Revisar ingresos de los últimos 12 meses contra el tope de la categoría.', v_hoy + 20, 'media', 'pendiente', 'manual', p_user),
    (p_tenant, cli_ids[6], 'recordatorio', 'Pedir balance anual a la Fundación', null, v_hoy + 30, 'baja', 'pendiente', 'manual', p_user);
end $$;
revoke execute on function private.sembrar_demo(uuid, uuid) from public, anon, authenticated;

-- ---------- Alta, acceso y limpieza (solo la Edge Function con service_role y el holding) ----------
-- Estado de un link para la Edge Function.
create or replace function public.demo_estado(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.demo_links;
begin
  select * into v from public.demo_links where token = p_token;
  if not found then return jsonb_build_object('estado', 'invalido'); end if;
  if v.revocado then return jsonb_build_object('estado', 'revocado'); end if;
  if v.vence_en <= now() then return jsonb_build_object('estado', 'vencido'); end if;
  return jsonb_build_object('estado', 'ok', 'link_id', v.id, 'prospecto', v.prospecto, 'user_id', v.user_id, 'tenant_id', v.tenant_id);
end $$;

-- Crea el estudio de demostración (con datos de ejemplo) para un link, una sola vez.
create or replace function public.demo_sembrar(p_link uuid, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.demo_links; v_tenant uuid; v_admin uuid; v_contador uuid;
begin
  select * into v from public.demo_links where id = p_link for update;
  if not found or v.revocado or v.vence_en <= now() then raise exception 'Link de demo no válido'; end if;
  if v.tenant_id is not null then return v.tenant_id; end if;
  perform set_config('syscar.sembrando', 'on', true);
  insert into public.tenants (nombre, es_demo, demo_vence) values ('Demo · ' || v.prospecto, true, v.vence_en) returning id into v_tenant;
  insert into public.roles (tenant_id, nombre, es_admin) values (v_tenant, 'Administrador', true) returning id into v_admin;
  insert into public.roles (tenant_id, nombre, es_admin) values (v_tenant, 'Contador', false) returning id into v_contador;
  insert into public.roles (tenant_id, nombre, es_admin) values (v_tenant, 'Asistente', false);
  insert into public.role_permissions (role_id, permission_code)
    values (v_contador, 'clientes.editar'), (v_contador, 'importaciones.gestionar'), (v_contador, 'tareas.gestionar'), (v_contador, 'obligaciones.gestionar');
  insert into public.memberships (tenant_id, user_id, role_id) values (v_tenant, p_user, v_admin);
  perform private.sembrar_demo(v_tenant, p_user);
  update public.demo_links set tenant_id = v_tenant, user_id = p_user where id = p_link;
  return v_tenant;
end $$;

create or replace function public.demo_registrar_acceso(p_link uuid) returns void
language sql security definer set search_path = '' as $$
  update public.demo_links set accesos = accesos + 1, ultimo_acceso = now() where id = p_link
$$;

-- Borra una demo completa: datos, estudio y usuario temporal. Nunca toca cuentas que pertenezcan a otros estudios o al holding.
create or replace function private.purgar_demo(p_link uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.demo_links;
begin
  select * into v from public.demo_links where id = p_link for update;
  if not found then return; end if;
  if v.tenant_id is not null and exists (select 1 from public.tenants where id = v.tenant_id and es_demo) then
    perform set_config('syscar.sembrando', 'on', true);
    delete from public.task_run_events where tenant_id = v.tenant_id;
    delete from public.task_runs where tenant_id = v.tenant_id;
    delete from public.task_definitions where tenant_id = v.tenant_id;
    delete from public.comprobantes where tenant_id = v.tenant_id;
    delete from public.pagos where tenant_id = v.tenant_id;
    delete from public.presentaciones where tenant_id = v.tenant_id;
    delete from public.import_batches where tenant_id = v.tenant_id;
    delete from public.agenda_items where tenant_id = v.tenant_id;
    delete from public.audit_log where tenant_id = v.tenant_id;
    delete from public.tenants where id = v.tenant_id and es_demo;
  end if;
  if v.user_id is not null
     and not exists (select 1 from public.memberships where user_id = v.user_id)
     and not exists (select 1 from public.platform_admins where user_id = v.user_id)
     and exists (select 1 from auth.users u where u.id = v.user_id and u.email like 'demo-%@demo.syscar.invalid') then
    delete from auth.users where id = v.user_id;
  end if;
  delete from public.demo_links where id = p_link;
end $$;
revoke execute on function private.purgar_demo(uuid) from public, anon, authenticated;

-- El holding borra una demo puntual (botón «Eliminar»).
create or replace function public.demo_eliminar(p_link uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_holding() then raise exception 'Solo el holding puede eliminar demos' using errcode = '42501'; end if;
  perform private.purgar_demo(p_link);
end $$;

-- Limpieza automática: demos vencidas hace más de 2 días (la llama la Edge Function en cada acceso) o a pedido del holding.
create or replace function public.demo_limpiar_vencidas() returns int
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n int := 0;
begin
  if (select auth.uid()) is not null and not private.is_holding() then
    raise exception 'Solo el holding puede limpiar demos' using errcode = '42501';
  end if;
  for v_id in select id from public.demo_links where vence_en < now() - interval '2 days' or (revocado and ultimo_acceso < now() - interval '2 days') loop
    perform private.purgar_demo(v_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function public.demo_estado(text), public.demo_sembrar(uuid, uuid), public.demo_registrar_acceso(uuid) from public, anon, authenticated;
grant execute on function public.demo_estado(text), public.demo_sembrar(uuid, uuid), public.demo_registrar_acceso(uuid) to service_role;
revoke execute on function public.demo_eliminar(uuid), public.demo_limpiar_vencidas() from public, anon;
grant execute on function public.demo_eliminar(uuid), public.demo_limpiar_vencidas() to authenticated, service_role;
