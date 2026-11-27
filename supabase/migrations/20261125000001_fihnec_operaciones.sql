begin;

create or replace function public.fihnec_guardar_equipo(
    p_org_id uuid,
    p_id_evento uuid,
    p_maestro uuid,
    p_chapter text,
    p_names text[],
    p_slots smallint[]
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
    cantidad integer := coalesce(cardinality(p_names), 0);
    capitulo text := nullif(btrim(p_chapter), '');
begin
    perform 1 from public.fihnec_evento
    where (org_id, id_evento) = (p_org_id, p_id_evento) for update;
    if not found then
        raise exception 'Evento no disponible' using errcode = '42501';
    end if;

    if capitulo is not null and (
        cantidad not in (2, 3)
        or cardinality(p_slots) is distinct from 3
        or exists (select 1 from unnest(p_names) as n where nullif(btrim(n), '') is null)
        or exists (select 1 from unnest(p_slots) as s where s is null or s not between 1 and cantidad)
        or (select count(distinct s) from unnest(p_slots) as s) <> cantidad
    ) then
        raise exception 'Completa la delegación y asigna al menos una función a cada persona' using errcode = '23514';
    end if;

    delete from public.fihnec_visita_funcion where (org_id, id_evento) = (p_org_id, p_id_evento);
    delete from public.fihnec_visita_persona where (org_id, id_evento) = (p_org_id, p_id_evento);
    if capitulo is null then
        delete from public.fihnec_visita_servicio where (org_id, id_evento) = (p_org_id, p_id_evento);
    else
        insert into public.fihnec_visita_servicio (org_id, id_evento, organizacion_visitante)
        values (p_org_id, p_id_evento, capitulo)
        on conflict (org_id, id_evento) do update
        set organizacion_visitante = excluded.organizacion_visitante,
            org_visitante_id = case
                when public.fihnec_visita_servicio.organizacion_visitante = excluded.organizacion_visitante
                then public.fihnec_visita_servicio.org_visitante_id
            end;
        insert into public.fihnec_visita_persona (org_id, id_evento, numero_persona, nombre)
        select p_org_id, p_id_evento, posicion::smallint, btrim(nombre)
        from unnest(p_names) with ordinality as persona(nombre, posicion);
        insert into public.fihnec_visita_funcion (org_id, id_evento, funcion, numero_persona)
        select p_org_id, p_id_evento, funcion, posicion
        from unnest(array['vision', 'primer_testimonio', 'segundo_testimonio'], p_slots) as rol(funcion, posicion);
    end if;
    update public.fihnec_evento set maestro_ceremonias_id = p_maestro
    where (org_id, id_evento) = (p_org_id, p_id_evento);
end;
$$;

create or replace function public.fihnec_cerrar_reunion(p_org_id uuid, p_id_evento uuid)
returns public.fihnec_evento
language plpgsql security invoker set search_path = ''
as $$
declare
    reunion public.fihnec_evento;
begin
    select * into reunion from public.fihnec_evento
    where (org_id, id_evento) = (p_org_id, p_id_evento) and tipo = 'reunion' for update;
    if not found then
        raise exception 'Reunión no disponible' using errcode = '42501';
    end if;
    if reunion.estado = 'realizado' then return reunion; end if;
    if reunion.estado <> 'abierto' then
        raise exception 'Solo se puede cerrar una reunión abierta' using errcode = '23514';
    end if;

    insert into public.fihnec_miembro_asistencia (org_id, id_evento, persona_id)
    select p_org_id, p_id_evento, miembro.miembro_id
    from public.fihnec_miembro_org as miembro where miembro.org_id = p_org_id and miembro.activo
    on conflict (org_id, id_evento, persona_id) do nothing;

    update public.fihnec_evento set estado = 'realizado', cierre = greatest(clock_timestamp(), reunion.apertura)
    where (org_id, id_evento) = (p_org_id, p_id_evento)
    returning * into reunion;
    return reunion;
end;
$$;

revoke execute on function public.fihnec_guardar_equipo(uuid, uuid, uuid, text, text[], smallint[]) from public, anon;
revoke execute on function public.fihnec_cerrar_reunion(uuid, uuid) from public, anon;
grant execute on function public.fihnec_guardar_equipo(uuid, uuid, uuid, text, text[], smallint[]) to authenticated;
grant execute on function public.fihnec_cerrar_reunion(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';

commit;
