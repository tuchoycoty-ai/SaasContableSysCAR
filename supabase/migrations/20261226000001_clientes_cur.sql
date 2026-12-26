-- Código Único de Revista (CUR) del monotributo: se usa para generar el VEP mensual y se renueva en cada recategorización (enero y julio).
alter table public.clients add column cur text check (cur is null or cur ~ '^[0-9]{11,12}$');
comment on column public.clients.cur is 'Código Único de Revista (monotributo): se renueva en cada recategorización o modificación de datos (enero y julio).';
