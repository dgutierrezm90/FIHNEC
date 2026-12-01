begin;

create table public.fihnec_visita_programada (
    visita_id uuid primary key default gen_random_uuid(),
    org_origen uuid not null references public.fihnec_organizacion,
    org_destino uuid not null references public.fihnec_organizacion,
    fecha_evento timestamptz not null check (isfinite(fecha_evento)),
    personas text[] not null check (cardinality(personas) between 1 and 10),
    id_evento uuid,
    tipo_evento text generated always as ('reunion'::text) stored,
    foreign key (org_destino, id_evento, tipo_evento) references public.fihnec_evento (org_id, id_evento, tipo),
    unique (org_origen, org_destino, fecha_evento),
    check (org_origen <> org_destino)
);
create index fihnec_visita_destino_fecha on public.fihnec_visita_programada (org_destino, fecha_evento);

alter table public.fihnec_visita_programada enable row level security;
revoke all on public.fihnec_visita_programada from public, anon, authenticated;

alter table public.fihnec_miembro_asistencia add column capitulo_visitante text;
revoke insert on public.fihnec_miembro_asistencia from authenticated;
grant insert (org_id, id_evento, persona_id, asiste, cena, primera_vez)
on public.fihnec_miembro_asistencia to authenticated;

create function fihnec_private.puede_programar_visita(p_org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (select 1 from public.fihnec_organizacion where org_id = p_org_id and activo and tipo_id = 'capitulo')
        and fihnec_private.tiene_permiso(p_org_id, 'admin');
$$;

create function public.fihnec_destinos_visita(p_org_id uuid)
returns table (org_id uuid, nombre text, zona_horaria text)
language sql stable security definer set search_path = ''
as $$
    select org.org_id, org.nombre, org.zona_horaria
    from public.fihnec_organizacion as org
    where org.activo and org.tipo_id = 'capitulo' and org.org_id <> p_org_id
      and fihnec_private.puede_programar_visita(p_org_id)
    order by org.nombre, org.org_id;
$$;

create function public.fihnec_visitas_programadas(p_org_id uuid, p_recibidas boolean)
returns table (visita_id uuid, capitulo text, fecha_evento timestamptz, zona_horaria text,
               cantidad integer, personas text[], id_evento uuid)
language sql stable security definer set search_path = ''
as $$
    select v.visita_id, otro.nombre, v.fecha_evento, destino.zona_horaria, cardinality(v.personas),
           case when not p_recibidas then v.personas end, v.id_evento
    from public.fihnec_visita_programada as v
    join public.fihnec_organizacion as destino on destino.org_id = v.org_destino
    join public.fihnec_organizacion as otro on otro.org_id = case when p_recibidas then v.org_origen else v.org_destino end
    where fihnec_private.tiene_permiso(p_org_id, 'asistencia') and (
        (p_recibidas and v.org_destino = p_org_id and v.id_evento is null)
        or (not p_recibidas and v.org_origen = p_org_id and fihnec_private.puede_programar_visita(p_org_id))
    )
    order by v.fecha_evento, otro.nombre, v.visita_id;
$$;

create function public.fihnec_programar_visita(p_org_id uuid, p_destino uuid, p_fecha timestamptz, p_personas text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
    nombres text[];
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'El capítulo de origen no está disponible para programar visitas.' using errcode = '42501';
    end if;
    if p_fecha is null or not isfinite(p_fecha) then
        raise exception 'Indica una fecha y hora válidas.' using errcode = '23514';
    end if;
    if p_personas is null or array_ndims(p_personas) is distinct from 1 or cardinality(p_personas) not between 1 and 10 then
        raise exception 'Registra entre 1 y 10 personas.' using errcode = '23514';
    end if;
    select array_agg(btrim(regexp_replace(nombre, '[[:space:]]+', ' ', 'g')) order by posicion) into nombres
    from unnest(p_personas) with ordinality as persona(nombre, posicion);
    if exists (select 1 from unnest(nombres) as persona(nombre)
               where nombre is null or nombre = '' or char_length(nombre) > 180) then
        raise exception 'Completa un nombre válido para cada persona.' using errcode = '23514';
    end if;
    if exists (select 1 from unnest(nombres) as persona(nombre) group by lower(nombre) having count(*) > 1) then
        raise exception 'Hay nombres repetidos. Usa nombres completos para distinguir a las personas.' using errcode = '23514';
    end if;

    -- Serializa la programación con la apertura en el capítulo anfitrión.
    perform 1 from public.fihnec_organizacion
    where org_id = p_destino and org_id <> p_org_id and activo and tipo_id = 'capitulo' for no key update;
    if not found then
        raise exception 'Selecciona otro capítulo activo como destino.' using errcode = '23514';
    end if;
    if exists (select 1 from public.fihnec_visita_programada
               where (org_origen, org_destino, fecha_evento) = (p_org_id, p_destino, p_fecha) and personas = nombres) then
        return;
    end if;
    if exists (select 1 from public.fihnec_evento
               where org_id = p_destino and tipo = 'reunion' and fecha_evento = p_fecha and estado in ('abierto', 'realizado')) then
        raise exception 'La reunión del capítulo destino ya se abrió.' using errcode = '23514';
    end if;
    insert into public.fihnec_visita_programada (org_origen, org_destino, fecha_evento, personas)
    values (p_org_id, p_destino, p_fecha, nombres);
exception when unique_violation then
    raise exception 'Ya hay una visita al mismo capítulo para esa fecha y hora.' using errcode = '23505';
end;
$$;

create function public.fihnec_cancelar_visita(p_org_id uuid, p_visita_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'Tu cuenta no puede cancelar esta visita.' using errcode = '42501';
    end if;
    delete from public.fihnec_visita_programada where org_origen = p_org_id and visita_id = p_visita_id and id_evento is null;
    if not found then
        raise exception 'La visita ya no está disponible o se cargó en Asistencia.' using errcode = '23514';
    end if;
end;
$$;

create function public.fihnec_abrir_reunion_con_visitas(p_org_id uuid, p_fecha timestamptz)
returns public.fihnec_evento
language plpgsql security definer set search_path = ''
as $$
declare
    reunion public.fihnec_evento;
begin
    if not fihnec_private.tiene_permiso(p_org_id, 'asistencia') then
        raise exception 'Tu cuenta no puede abrir reuniones en este capítulo.' using errcode = '42501';
    end if;

    perform 1 from public.fihnec_organizacion where org_id = p_org_id for no key update;
    select * into reunion from public.fihnec_evento
    where org_id = p_org_id and tipo = 'reunion' and estado = 'abierto';
    if found then
        if reunion.fecha_evento = p_fecha then return reunion; end if;
        raise exception 'Cierra la reunión vigente antes de abrir otra.' using errcode = '23514';
    end if;
    if exists (select 1 from public.fihnec_evento
               where org_id = p_org_id and tipo = 'reunion' and fecha_evento = p_fecha and estado = 'realizado') then
        raise exception 'La reunión para esta fecha y hora ya se cerró.' using errcode = '23514';
    end if;
    if not exists (select 1 from public.fihnec_visita_programada
                   where org_destino = p_org_id and fecha_evento = p_fecha and id_evento is null for share) then
        raise exception 'Ya no hay visitas pendientes para esta reunión. Actualiza las visitas recibidas.' using errcode = '23514';
    end if;

    begin
        select * into strict reunion from public.fihnec_evento
        where org_id = p_org_id and tipo = 'reunion' and fecha_evento = p_fecha and estado = 'programado' for no key update nowait;
    exception
        when no_data_found then reunion := null;
        when too_many_rows then
            raise exception 'Hay varias reuniones para esa hora. Selecciona la reunión en el Historial de Asistencia.' using errcode = '23514';
    end;

    if reunion.id_evento is null then
        insert into public.fihnec_evento (org_id, tipo, fecha_evento, estado, apertura)
        values (p_org_id, 'reunion', p_fecha, 'abierto', clock_timestamp()) returning * into reunion;
    else
        update public.fihnec_evento set estado = 'abierto', apertura = clock_timestamp()
        where (org_id, id_evento) = (p_org_id, reunion.id_evento) returning * into reunion;
    end if;
    return reunion;
exception when lock_not_available then
    raise exception 'Otro equipo está abriendo la reunión. Actualiza Asistencia y vuelve a intentar.' using errcode = '55P03';
end;
$$;

create function fihnec_private.cargar_visitas_programadas()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if tg_op = 'UPDATE' and old.estado = 'abierto' then return new; end if;

    -- El vínculo y las marcas se guardan en la misma transacción que la apertura.
    perform 1 from public.fihnec_organizacion where org_id = new.org_id for no key update nowait;
    with visitas as (
        update public.fihnec_visita_programada
        set id_evento = new.id_evento
        where org_destino = new.org_id and fecha_evento = new.fecha_evento and id_evento is null
        returning org_origen, personas
    ), lista as materialized (
        select gen_random_uuid() as persona_id, persona.nombre, origen.nombre as capitulo
        from visitas as v
        join public.fihnec_organizacion as origen on origen.org_id = v.org_origen
        cross join lateral unnest(v.personas) as persona(nombre)
    ), fichas as (
        insert into public.fihnec_persona (org_id, persona_id, nombre)
        select new.org_id, persona_id, nombre from lista
        returning persona_id
    )
    insert into public.fihnec_miembro_asistencia (org_id, id_evento, persona_id, capitulo_visitante)
    select new.org_id, new.id_evento, lista.persona_id, lista.capitulo
    from lista join fichas using (persona_id);

    return new;
exception when lock_not_available then
    raise exception 'Se están actualizando las visitas. Vuelve a intentar abrir la reunión.' using errcode = '55P03';
end;
$$;

create trigger fihnec_cargar_visitas_al_abrir
after insert or update of estado on public.fihnec_evento
for each row when (new.tipo = 'reunion' and new.estado = 'abierto')
execute function fihnec_private.cargar_visitas_programadas();

revoke execute on function fihnec_private.cargar_visitas_programadas() from public, anon, authenticated;
revoke execute on function fihnec_private.puede_programar_visita(uuid) from public, anon, authenticated;
revoke execute on function public.fihnec_destinos_visita(uuid), public.fihnec_visitas_programadas(uuid, boolean),
    public.fihnec_programar_visita(uuid, uuid, timestamptz, text[]), public.fihnec_cancelar_visita(uuid, uuid),
    public.fihnec_abrir_reunion_con_visitas(uuid, timestamptz) from public, anon;
grant execute on function public.fihnec_destinos_visita(uuid), public.fihnec_visitas_programadas(uuid, boolean),
    public.fihnec_programar_visita(uuid, uuid, timestamptz, text[]), public.fihnec_cancelar_visita(uuid, uuid),
    public.fihnec_abrir_reunion_con_visitas(uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
commit;
