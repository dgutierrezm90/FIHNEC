begin;

alter table public.fihnec_visita_programada
    add column contacto_nombre text,
    add column contacto_telefono text,
    add constraint fihnec_visita_contacto check (
        (contacto_nombre is null and contacto_telefono is null)
        or (contacto_nombre is not null and contacto_telefono is not null
            and contacto_nombre ~ '[^[:space:]]' and char_length(contacto_nombre) <= 180
            and contacto_telefono ~ '[0-9]' and char_length(contacto_telefono) <= 35)
    );

drop function public.fihnec_destinos_visita(uuid);
drop function public.fihnec_visitas_programadas(uuid, boolean);
drop function public.fihnec_programar_visita(uuid, uuid, timestamptz, text[]);

create or replace function fihnec_private.puede_programar_visita(p_org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (select 1 from public.fihnec_organizacion where org_id = p_org_id)
        and fihnec_private.tiene_permiso(p_org_id, 'admin');
$$;

create function public.fihnec_destinos_visita(p_org_id uuid)
returns table (org_id uuid, nombre text, zona_horaria text, tipo_id text)
language sql stable security definer set search_path = ''
as $$
    select org.org_id, org.nombre, org.zona_horaria, org.tipo_id
    from public.fihnec_organizacion as org
    where org.org_id <> p_org_id
      and fihnec_private.puede_programar_visita(p_org_id)
    order by org.nombre, org.org_id;
$$;

create function public.fihnec_visitas_programadas(p_org_id uuid, p_recibidas boolean)
returns table (visita_id uuid, capitulo text, fecha_evento timestamptz, zona_horaria text,
               cantidad integer, personas text[], id_evento uuid, contacto_nombre text, contacto_telefono text)
language sql stable security definer set search_path = ''
as $$
    select v.visita_id, otro.nombre, v.fecha_evento, destino.zona_horaria, cardinality(v.personas),
           case when not p_recibidas then v.personas end, v.id_evento, v.contacto_nombre, v.contacto_telefono
    from public.fihnec_visita_programada as v
    join public.fihnec_organizacion as destino on destino.org_id = v.org_destino
    join public.fihnec_organizacion as otro on otro.org_id = case when p_recibidas then v.org_origen else v.org_destino end
    where (p_recibidas and v.org_destino = p_org_id and v.id_evento is null
             and fihnec_private.tiene_permiso(p_org_id, 'asistencia'))
       or (not p_recibidas and v.org_origen = p_org_id and fihnec_private.puede_programar_visita(p_org_id))
    order by v.fecha_evento, otro.nombre, v.visita_id;
$$;

create function public.fihnec_programar_visita(p_org_id uuid, p_destino uuid, p_fecha timestamptz, p_personas text[],
                                               p_contacto_nombre text, p_contacto_telefono text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    nombres text[];
    nombre_contacto text := btrim(regexp_replace(p_contacto_nombre, '[[:space:]]+', ' ', 'g'));
    telefono_contacto text := btrim(p_contacto_telefono);
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'La organización de origen no está disponible para programar visitas.' using errcode = '42501';
    end if;
    if p_fecha is null or not isfinite(p_fecha) then
        raise exception 'Indica una fecha y hora válidas.' using errcode = '23514';
    end if;
    if nombre_contacto is null or nombre_contacto = '' or char_length(nombre_contacto) > 180
       or telefono_contacto is null or telefono_contacto !~ '[0-9]' or char_length(telefono_contacto) > 35 then
        raise exception 'Indica el nombre y teléfono de la persona de contacto.' using errcode = '23514';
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

    -- Serializa la programación con la apertura en el destino.
    perform 1 from public.fihnec_organizacion
    where org_id = p_destino and org_id <> p_org_id for no key update;
    if not found then
        raise exception 'Selecciona otro capítulo o avance como destino.' using errcode = '23514';
    end if;
    if exists (select 1 from public.fihnec_visita_programada
               where (org_origen, org_destino, fecha_evento) = (p_org_id, p_destino, p_fecha) and personas = nombres
                 and contacto_nombre = nombre_contacto and contacto_telefono = telefono_contacto) then
        return;
    end if;
    if exists (select 1 from public.fihnec_evento
               where org_id = p_destino and tipo = 'reunion' and fecha_evento = p_fecha and estado in ('abierto', 'realizado')) then
        raise exception 'La reunión en el destino ya se abrió.' using errcode = '23514';
    end if;
    insert into public.fihnec_visita_programada (org_origen, org_destino, fecha_evento, personas, contacto_nombre, contacto_telefono)
    values (p_org_id, p_destino, p_fecha, nombres, nombre_contacto, telefono_contacto);
exception when unique_violation then
    raise exception 'Ya hay una visita al mismo destino para esa fecha y hora.' using errcode = '23505';
end;
$$;

revoke execute on function public.fihnec_destinos_visita(uuid), public.fihnec_visitas_programadas(uuid, boolean),
    public.fihnec_programar_visita(uuid, uuid, timestamptz, text[], text, text) from public, anon;
grant execute on function public.fihnec_destinos_visita(uuid), public.fihnec_visitas_programadas(uuid, boolean),
    public.fihnec_programar_visita(uuid, uuid, timestamptz, text[], text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
