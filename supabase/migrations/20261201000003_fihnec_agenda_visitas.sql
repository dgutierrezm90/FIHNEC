begin;

-- La agenda de visitas también está disponible para capítulos inactivos.

create or replace function fihnec_private.puede_programar_visita(p_org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (select 1 from public.fihnec_organizacion where org_id = p_org_id and tipo_id = 'capitulo')
        and fihnec_private.tiene_permiso(p_org_id, 'admin');
$$;

create or replace function public.fihnec_destinos_visita(p_org_id uuid)
returns table (org_id uuid, nombre text, zona_horaria text)
language sql stable security definer set search_path = ''
as $$
    select org.org_id, org.nombre, org.zona_horaria
    from public.fihnec_organizacion as org
    where org.tipo_id = 'capitulo' and org.org_id <> p_org_id
      and fihnec_private.puede_programar_visita(p_org_id)
    order by org.nombre, org.org_id;
$$;

create or replace function public.fihnec_visitas_programadas(p_org_id uuid, p_recibidas boolean)
returns table (visita_id uuid, capitulo text, fecha_evento timestamptz, zona_horaria text,
               cantidad integer, personas text[], id_evento uuid)
language sql stable security definer set search_path = ''
as $$
    select v.visita_id, otro.nombre, v.fecha_evento, destino.zona_horaria, cardinality(v.personas),
           case when not p_recibidas then v.personas end, v.id_evento
    from public.fihnec_visita_programada as v
    join public.fihnec_organizacion as destino on destino.org_id = v.org_destino
    join public.fihnec_organizacion as otro on otro.org_id = case when p_recibidas then v.org_origen else v.org_destino end
    where (p_recibidas and v.org_destino = p_org_id and v.id_evento is null
             and fihnec_private.tiene_permiso(p_org_id, 'asistencia'))
       or (not p_recibidas and v.org_origen = p_org_id and fihnec_private.puede_programar_visita(p_org_id))
    order by v.fecha_evento, otro.nombre, v.visita_id;
$$;

create or replace function public.fihnec_programar_visita(p_org_id uuid, p_destino uuid, p_fecha timestamptz, p_personas text[])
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
    where org_id = p_destino and org_id <> p_org_id and tipo_id = 'capitulo' for no key update;
    if not found then
        raise exception 'Selecciona otro capítulo como destino.' using errcode = '23514';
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

notify pgrst, 'reload schema';
commit;
