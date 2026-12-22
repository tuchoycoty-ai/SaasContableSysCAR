-- Datos de la constancia de inscripción en el maestro de clientes.
alter table public.clients
  add column domicilio text check (domicilio is null or char_length(domicilio) <= 200),
  add column localidad text check (localidad is null or char_length(localidad) <= 100),
  add column provincia text check (provincia is null or char_length(provincia) <= 60),
  add column codigo_postal text check (codigo_postal is null or codigo_postal ~ '^[A-Za-z0-9 ]{3,10}$'),
  add column actividad_codigo text check (actividad_codigo is null or actividad_codigo ~ '^[0-9]{1,8}$'),
  add column actividad_principal text check (actividad_principal is null or char_length(actividad_principal) <= 200);
