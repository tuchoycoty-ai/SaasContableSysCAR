-- Avisos automáticos de renovación del CUR (monotributo): cur_actualizado, sello al cambiar el CUR, generación diaria (pg_cron) y a pedido de la app.
alter table public.clients add column cur_actualizado date;
update public.clients set cur_actualizado = current_date where cur is not null;

create or replace function private.clients_cur_sello() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cur is distinct from (case when tg_op = 'UPDATE' then old.cur else null end) then
    new.cur_actualizado := case when new.cur is null then null else current_date end;
    if new.cur is not null then
      -- Al cargar un CUR nuevo se resuelve solo el aviso de renovación.
      update public.agenda_items set estado = 'hecho'
        where tenant_id = new.tenant_id and client_id = new.id and tipo = 'recategorizacion'
          and titulo like 'Renovar el CUR%' and estado = 'pendiente';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.clients_cur_sello() from public, anon, authenticated;
create trigger clients_cur_sello before insert or update on public.clients
  for each row execute function private.clients_cur_sello();

-- Desde 15 días antes del 1.º de enero / julio y hasta que se cargue el CUR nuevo (un aviso por cliente y semestre).
create or replace function private.avisos_cur(p_hoy date default current_date, p_tenant uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_ini_actual date := case when extract(month from p_hoy) >= 7 then make_date(extract(year from p_hoy)::int, 7, 1) else make_date(extract(year from p_hoy)::int, 1, 1) end;
  v_ini_prox date := case when extract(month from p_hoy) >= 7 then make_date(extract(year from p_hoy)::int + 1, 1, 1) else make_date(extract(year from p_hoy)::int, 7, 1) end;
  v_ini date;
  v_limite date;
  c record; v_n int := 0; v_titulo text; v_detalle text;
begin
  v_ini := case when p_hoy >= v_ini_prox - 15 then v_ini_prox else v_ini_actual end;
  v_limite := v_ini + 19; -- ARCA suele cerrar la recategorización cerca del día 20
  for c in
    select cl.id, cl.tenant_id, cl.razon_social, cl.cur, cl.cur_actualizado
    from public.clients cl join public.tenants t on t.id = cl.tenant_id
    where cl.regimen = 'monotributo' and cl.activo and t.estado = 'activo' and not t.es_demo
      and (p_tenant is null or cl.tenant_id = p_tenant)
      and (cl.cur is null or cl.cur_actualizado is null or cl.cur_actualizado < v_ini)
  loop
    if c.cur is null then
      v_titulo := 'Renovar el CUR de monotributo: falta cargarlo';
      v_detalle := 'Este cliente no tiene el Código Único de Revista cargado. Subí su Credencial de Pago (F.1520) en Clientes → Abrir.';
    else
      v_titulo := 'Renovar el CUR de monotributo';
      v_detalle := 'El CUR cambia con cada recategorización (enero y julio). Después de recategorizar, bajá la credencial nueva de ARCA y subila en Clientes → Abrir. ARCA suele cerrar la recategorización cerca del día 20: confirmá la fecha de este período.';
    end if;
    if not exists (select 1 from public.agenda_items a where a.tenant_id = c.tenant_id and a.client_id = c.id and a.tipo = 'recategorizacion'
                   and a.titulo like 'Renovar el CUR%' and a.creado_en::date >= v_ini - 15) then
      insert into public.agenda_items (tenant_id, client_id, tipo, titulo, detalle, fecha_limite, prioridad, estado, origen)
        values (c.tenant_id, c.id, 'recategorizacion', v_titulo, v_detalle, greatest(v_limite, p_hoy), 'alta', 'pendiente', 'manual');
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke execute on function private.avisos_cur(date, uuid) from public, anon, authenticated;

create or replace function public.generar_avisos_cur(p_tenant uuid) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_tenant_admin(p_tenant) or private.has_permission(p_tenant, 'obligaciones.gestionar')) then
    return 0;
  end if;
  return private.avisos_cur(current_date, p_tenant);
end $$;
revoke execute on function public.generar_avisos_cur(uuid) from public, anon;
grant execute on function public.generar_avisos_cur(uuid) to authenticated;

-- Todos los días a las 08:00 (hora de Argentina) se generan los avisos de todos los estudios.
select cron.schedule('avisos-cur-diario', '0 11 * * *', $$select private.avisos_cur()$$);
