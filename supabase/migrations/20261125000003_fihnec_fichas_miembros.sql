begin;

alter table public.fihnec_persona alter column celular drop not null;

create table public.fihnec_tipo_estado (
    tipo_estado text primary key,
    descripcion text not null unique
);
alter table public.fihnec_tipo_estado enable row level security;
revoke all on public.fihnec_tipo_estado from public, anon, authenticated;
grant select on public.fihnec_tipo_estado to authenticated;
create policy fihnec_leer_tipo_estado on public.fihnec_tipo_estado for select to authenticated using (true);
insert into public.fihnec_tipo_estado values
    ('activo', 'ACTIVO'), ('activo_int', 'ACTIVO INT'), ('nuevo', 'NUEVO'),
    ('regulares', 'Regulares'), ('regulares_fre', 'Regulares fre'),
    ('no_asiste_r', 'No Asiste R'), ('fraternidad', 'FRATERNIDAD');

alter table public.fihnec_miembro_org add column tipo_estado text references public.fihnec_tipo_estado;
grant update (tipo_estado) on public.fihnec_miembro_org to authenticated;

create table public.fihnec_ficha_miembro (
    org_id uuid not null,
    miembro_id uuid not null,
    fecha_nacimiento date,
    cedula text,
    correo text,
    padrino text,
    primary key (org_id, miembro_id),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org,
    check (cedula is null or length(cedula) between 1 and 40),
    check (correo is null or length(correo) between 1 and 254),
    check (padrino is null or length(padrino) between 1 and 180)
);
alter table public.fihnec_ficha_miembro enable row level security;
revoke all on public.fihnec_ficha_miembro from public, anon, authenticated;
grant select, insert, update on public.fihnec_ficha_miembro to authenticated;
create policy fihnec_gestionar_ficha on public.fihnec_ficha_miembro to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'membresia'))
    with check (fihnec_private.tiene_permiso(org_id, 'membresia'));

create function public.fihnec_guardar_fichas(p_org_id uuid, p_filas jsonb)
returns integer language plpgsql security invoker set search_path = ''
as $fn$
declare
    fila jsonb;
    persona uuid;
    por_telefono uuid[];
    por_ingreso uuid[];
    nombre_persona text;
    telefono text;
    ingreso date;
    estado text;
    activo_miembro boolean;
    editando boolean;
    procesadas integer := 0;
    procesados uuid[] := array[]::uuid[];
begin
    if not fihnec_private.tiene_permiso(p_org_id, 'membresia') then
        raise exception 'No tienes permiso para gestionar miembros de esta organización' using errcode = '42501';
    end if;
    if jsonb_typeof(p_filas) is distinct from 'array' then
        raise exception 'Se esperaba una lista de fichas' using errcode = '22023';
    end if;
    if jsonb_array_length(p_filas) not between 1 and 1000 then
        raise exception 'El lote debe tener entre 1 y 1000 fichas' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_org_id::text, 6914));
    for fila in select value from jsonb_array_elements(p_filas)
    loop
        nombre_persona := nullif(btrim(fila->>'nombre'), '');
        telefono := nullif(regexp_replace(coalesce(fila->>'celular', ''), '[^0-9]', '', 'g'), '');
        if length(telefono) = 11 and telefono like '506%' then telefono := right(telefono, 8); end if;
        ingreso := (fila->>'fecha')::date;
        estado := nullif(fila->>'tipo_estado', '');
        activo_miembro := (fila->>'activo')::boolean;
        editando := nullif(fila->>'persona_id', '') is not null;
        if nombre_persona is null or length(nombre_persona) > 180 or ingreso is null
           or activo_miembro is null or (telefono is not null and length(telefono) not between 7 and 15) then
            raise exception 'Fila %: revisa nombre, ingreso, estado y celular', fila->>'fila' using errcode = '22023';
        end if;
        if estado is not null and not exists (select 1 from public.fihnec_tipo_estado t where t.tipo_estado = estado) then
            raise exception 'Fila %: el tipo de estado no existe en el catálogo', fila->>'fila' using errcode = '22023';
        end if;
        persona := null;
        if editando then
            select p.persona_id into persona from public.fihnec_persona p
            where (p.org_id, p.persona_id) = (p_org_id, (fila->>'persona_id')::uuid);
            if persona is null and not coalesce((fila->>'nuevo')::boolean, false) then
                raise exception 'La persona no existe en esta organización' using errcode = '22023';
            end if;
        elsif not coalesce((fila->>'nuevo')::boolean, false) then
            select array_agg(p.persona_id) into por_telefono from public.fihnec_persona p
            cross join lateral (select regexp_replace(p.celular, '[^0-9]', '', 'g') as digitos) tel
            where p.org_id = p_org_id and telefono = case when length(tel.digitos) = 11
                and tel.digitos like '506%' then right(tel.digitos, 8) else tel.digitos end;
            select array_agg(p.persona_id) into por_ingreso
            from public.fihnec_persona p join public.fihnec_miembro_org m
              on (m.org_id, m.miembro_id) = (p.org_id, p.persona_id)
            where p.org_id = p_org_id and m.fecha_inicio = ingreso
              and lower(regexp_replace(btrim(p.nombre), '\\s+', ' ', 'g')) =
                  lower(regexp_replace(nombre_persona, '\\s+', ' ', 'g'));
            if coalesce(cardinality(por_telefono), 0) > 1 or coalesce(cardinality(por_ingreso), 0) > 1
               or (por_telefono[1] is not null and por_ingreso[1] is not null and por_telefono[1] <> por_ingreso[1]) then
                raise exception 'Fila %: la identidad coincide con varias fichas. Revisa el directorio.',
                    fila->>'fila' using errcode = '22023';
            end if;
            persona := coalesce(por_telefono[1], por_ingreso[1]);
            if por_telefono[1] is not null and por_ingreso[1] is null and exists (
                select 1 from public.fihnec_persona p where (p.org_id,p.persona_id) = (p_org_id,persona)
                and lower(regexp_replace(btrim(p.nombre), '\\s+', ' ', 'g')) <>
                    lower(regexp_replace(nombre_persona, '\\s+', ' ', 'g'))
            ) then
                raise exception 'Fila %: el celular está registrado con otro nombre', fila->>'fila' using errcode = '22023';
            end if;
        end if;

        if persona is null then
            insert into public.fihnec_persona (org_id, persona_id, nombre, celular)
            values (p_org_id, coalesce(nullif(fila->>'persona_id', '')::uuid, gen_random_uuid()), nombre_persona, telefono)
            returning persona_id into persona;
        else
            update public.fihnec_persona p set nombre = nombre_persona,
                celular = case when editando then telefono else coalesce(telefono, p.celular) end
            where (org_id, persona_id) = (p_org_id, persona);
        end if;
        if persona = any (procesados) then
            raise exception 'Fila %: la ficha ya aparece en el lote', fila->>'fila' using errcode = '22023';
        end if;
        procesados := array_append(procesados, persona);
        insert into public.fihnec_miembro_org as m (org_id, miembro_id, fecha_inicio, activo, tipo_estado)
        values (p_org_id, persona, ingreso, activo_miembro, estado)
        on conflict (org_id, miembro_id) do update set fecha_inicio = excluded.fecha_inicio,
            activo = excluded.activo,
            tipo_estado = case when fila ? 'tipo_estado' then excluded.tipo_estado else m.tipo_estado end;

        if fila ?| array['fecha_nacimiento','cedula','correo','padrino'] then
            insert into public.fihnec_ficha_miembro as f
                (org_id, miembro_id, fecha_nacimiento, cedula, correo, padrino)
            values (p_org_id, persona, (fila->>'fecha_nacimiento')::date, nullif(btrim(fila->>'cedula'), ''),
                nullif(btrim(fila->>'correo'), ''), nullif(btrim(fila->>'padrino'), ''))
            on conflict (org_id, miembro_id) do update set
                fecha_nacimiento = case when fila ? 'fecha_nacimiento' then excluded.fecha_nacimiento else f.fecha_nacimiento end,
                cedula = case when fila ? 'cedula' then excluded.cedula else f.cedula end,
                correo = case when fila ? 'correo' then excluded.correo else f.correo end,
                padrino = case when fila ? 'padrino' then excluded.padrino else f.padrino end;
        end if;
        procesadas := procesadas + 1;
    end loop;
    return procesadas;
end;
$fn$;
revoke execute on function public.fihnec_guardar_fichas(uuid, jsonb) from public, anon;
grant execute on function public.fihnec_guardar_fichas(uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';

commit;
