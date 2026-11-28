begin;

-- Cargos de la junta directiva. Se conservan los identificadores existentes para no perder nombramientos.
alter table public.fihnec_junta_directiva_tipo add column orden smallint;

insert into public.fihnec_junta_directiva_tipo (junta_id, descripcion, orden) values
    ('presidencia', 'Presidente', 1),
    ('vicepresidencia', 'Vice-Presidente', 2),
    ('secretaria', 'Secretario', 3),
    ('tesoreria', 'Tesorero', 4),
    ('fiscalia', 'Fiscal', 5),
    ('membresia', 'Vocal 1 - Membresía', 6),
    ('capacitacion', 'Vocal 2 - Capacitación', 7),
    ('delegado', 'Delegado de Capítulo', 8)
on conflict (junta_id) do update set descripcion = excluded.descripcion, orden = excluded.orden;

-- Precios vigentes por organización. Vacío significa que todavía no se ha definido.
alter table public.fihnec_organizacion
    add column precio_cena numeric(12,2) check (precio_cena >= 0),
    add column cuota_membresia numeric(12,2) check (cuota_membresia >= 0),
    add column aporte_nacional numeric(12,2) check (aporte_nacional >= 0);

grant update (precio_cena, cuota_membresia, aporte_nacional)
on public.fihnec_organizacion to authenticated;

notify pgrst, 'reload schema';

commit;
