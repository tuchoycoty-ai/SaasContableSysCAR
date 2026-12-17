-- Ajustes de la purga de demos: se permite borrar los miembros de un estudio de demostración
-- (mientras se purga) y se vacía la auditoría de ese estudio.
create or replace function private.keep_one_admin_memberships() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('syscar.sembrando', true), '') = 'on'
     and exists (select 1 from public.tenants where id = old.tenant_id and es_demo) then
    return null;
  end if;
  if exists (select 1 from public.tenants where id = old.tenant_id)
     and exists (select 1 from public.roles r where r.tenant_id = old.tenant_id and r.id = old.role_id and r.es_admin)
     and not exists (select 1 from public.memberships m
                     join public.roles r on r.tenant_id = m.tenant_id and r.id = m.role_id
                     where m.tenant_id = old.tenant_id and r.es_admin) then
    raise exception 'El estudio no puede quedar sin administrador' using errcode = 'P0001';
  end if;
  return null;
end $$;

create or replace function private.purgar_demo(p_link uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.demo_links;
begin
  select * into v from public.demo_links where id = p_link for update;
  if not found then return; end if;
  if v.tenant_id is not null and exists (select 1 from public.tenants where id = v.tenant_id and es_demo) then
    perform set_config('syscar.sembrando', 'on', true);
    delete from public.task_runs where tenant_id = v.tenant_id;
    delete from public.task_definitions where tenant_id = v.tenant_id;
    delete from public.comprobantes where tenant_id = v.tenant_id;
    delete from public.pagos where tenant_id = v.tenant_id;
    delete from public.presentaciones where tenant_id = v.tenant_id;
    delete from public.import_batches where tenant_id = v.tenant_id;
    delete from public.agenda_items where tenant_id = v.tenant_id;
    delete from public.memberships where tenant_id = v.tenant_id;
    delete from public.audit_log where tenant_id = v.tenant_id;
    delete from public.tenants where id = v.tenant_id and es_demo;
    delete from public.audit_log where tenant_id = v.tenant_id;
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
