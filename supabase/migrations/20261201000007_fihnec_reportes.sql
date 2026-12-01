begin;

alter table public.fihnec_visita_programada
    add column fecha_realizada date check (fecha_realizada between date '0001-01-01' and date '9999-12-31'),
    add unique (visita_id, org_origen);

create table fihnec_private.visita_miembro (
    visita_id uuid not null,
    org_origen uuid not null,
    miembro_id uuid not null,
    primary key (visita_id, miembro_id),
    foreign key (visita_id, org_origen) references public.fihnec_visita_programada (visita_id, org_origen),
    foreign key (org_origen, miembro_id) references public.fihnec_miembro_org (org_id, miembro_id)
);
alter table fihnec_private.visita_miembro enable row level security;
revoke all on fihnec_private.visita_miembro from public, anon, authenticated;

create index fihnec_visita_realizada_origen on public.fihnec_visita_programada (org_origen, fecha_realizada) where fecha_realizada is not null;
create index fihnec_visita_realizada_destino on public.fihnec_visita_programada (org_destino, fecha_realizada) where fecha_realizada is not null;

drop function public.fihnec_visitas_programadas(uuid, boolean);
create function public.fihnec_visitas_programadas(p_org_id uuid, p_recibidas boolean)
returns table (visita_id uuid, capitulo text, fecha_evento timestamptz, zona_horaria text,
               cantidad integer, personas text[], id_evento uuid, contacto_nombre text, contacto_telefono text,
               fecha_realizada date, miembros_realizados uuid[])
language sql stable security definer set search_path = ''
as $$
    select v.visita_id, otro.nombre, v.fecha_evento, destino.zona_horaria, cardinality(v.personas),
           v.personas, v.id_evento, v.contacto_nombre, v.contacto_telefono, v.fecha_realizada,
           case when not p_recibidas then array(select m.miembro_id from fihnec_private.visita_miembro m
                                               where m.visita_id = v.visita_id order by m.miembro_id) end
    from public.fihnec_visita_programada as v
    join public.fihnec_organizacion as destino on destino.org_id = v.org_destino
    join public.fihnec_organizacion as otro on otro.org_id = case when p_recibidas then v.org_origen else v.org_destino end
    where fihnec_private.puede_programar_visita(p_org_id)
      and ((p_recibidas and v.org_destino = p_org_id) or (not p_recibidas and v.org_origen = p_org_id))
    order by coalesce(v.fecha_realizada, (v.fecha_evento at time zone destino.zona_horaria)::date), v.fecha_evento, otro.nombre, v.visita_id;
$$;

create function public.fihnec_confirmar_visita(p_org_id uuid, p_visita_id uuid, p_fecha date, p_miembros uuid[],
    p_fecha_anterior date, p_miembros_anteriores uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
    visita public.fihnec_visita_programada;
    zona text;
    miembros_actuales uuid[];
    miembros_nuevos uuid[];
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'Tu cuenta no puede confirmar esta visita.' using errcode = '42501';
    end if;
    select * into visita from public.fihnec_visita_programada
    where visita_id = p_visita_id and p_org_id in (org_origen, org_destino) for update;
    if not found then
        raise exception 'La visita ya no está disponible.' using errcode = '23514';
    end if;
    select zona_horaria into strict zona from public.fihnec_organizacion where org_id = visita.org_destino;
    if p_fecha is null or p_fecha < date '0001-01-01' or p_fecha > (clock_timestamp() at time zone zona)::date then
        raise exception 'Indica una fecha de realización que no sea posterior a hoy.' using errcode = '23514';
    end if;

    if p_org_id = visita.org_destino then
        if p_miembros is not null or (visita.fecha_realizada is not null and visita.fecha_realizada <> p_fecha) then
            raise exception 'El origen registra los miembros y corrige la fecha de la visita.' using errcode = '23514';
        end if;
    else
        if p_miembros is null or cardinality(p_miembros) > 10 or exists (
            select 1 from unnest(p_miembros) as seleccionado(id)
            where not exists (select 1 from public.fihnec_miembro_org as m where (m.org_id, m.miembro_id) = (p_org_id, seleccionado.id))
        ) then
            raise exception 'Selecciona hasta 10 miembros de la organización de origen.' using errcode = '23514';
        end if;
        miembros_nuevos := array(select distinct id from unnest(p_miembros) as seleccionado(id) order by id);
        miembros_actuales := array(select miembro_id from fihnec_private.visita_miembro where visita_id = p_visita_id order by miembro_id);
        if visita.fecha_realizada is not distinct from p_fecha and miembros_actuales = miembros_nuevos then return; end if;
        if visita.fecha_realizada is distinct from p_fecha_anterior or miembros_actuales is distinct from p_miembros_anteriores then
            raise exception 'La confirmación cambió en otra sesión. Vuelve a la agenda y actualízala antes de editar.' using errcode = '23514';
        end if;
        delete from fihnec_private.visita_miembro where visita_id = p_visita_id;
        insert into fihnec_private.visita_miembro (visita_id, org_origen, miembro_id)
        select p_visita_id, p_org_id, id from unnest(miembros_nuevos) as seleccionado(id);
    end if;
    update public.fihnec_visita_programada set fecha_realizada = p_fecha where visita_id = p_visita_id;
end;
$$;

create or replace function public.fihnec_cancelar_visita(p_org_id uuid, p_visita_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'Tu cuenta no puede cancelar esta visita.' using errcode = '42501';
    end if;
    delete from public.fihnec_visita_programada where org_origen = p_org_id and visita_id = p_visita_id and fecha_realizada is null;
    if not found then
        raise exception 'La visita ya no está disponible o se confirmó como realizada.' using errcode = '23514';
    end if;
end;
$$;

create or replace function public.fihnec_actualizar_personas_visita(p_org_id uuid, p_visita_id uuid, p_personas text[], p_anteriores text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
    nombres text[];
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'Tu cuenta no puede editar esta visita.' using errcode = '42501';
    end if;
    nombres := fihnec_private.normalizar_personas_visita(p_personas);
    update public.fihnec_visita_programada set personas = nombres
    where org_origen = p_org_id and visita_id = p_visita_id and fecha_realizada is null
      and (personas = p_anteriores or personas = nombres);
    if not found then
        raise exception 'La visita cambió o ya se realizó. Vuelve a la agenda y actualízala.' using errcode = '23514';
    end if;
end;
$$;

create function public.fihnec_miembros_reportes(p_org_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object('miembro_id', m.miembro_id, 'nombre', p.nombre) order by p.nombre, m.miembro_id), '[]')
    from public.fihnec_miembro_org as m join public.fihnec_persona as p on (p.org_id, p.persona_id) = (m.org_id, m.miembro_id)
    where m.org_id = p_org_id and fihnec_private.puede_programar_visita(p_org_id);
$$;

create function public.fihnec_indicadores_reportes(p_org_id uuid, p_anio integer, p_mes integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
    inicio date;
    fin date;
    zona text;
    reporte jsonb;
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'Tu cuenta no puede consultar reportes de esta organización.' using errcode = '42501';
    end if;
    if p_anio is null or p_anio not between 1 and 9999 or (p_mes is not null and p_mes not between 1 and 12) then
        raise exception 'Selecciona un mes y un año válidos.' using errcode = '23514';
    end if;
    select zona_horaria into strict zona from public.fihnec_organizacion where org_id = p_org_id;
    inicio := make_date(p_anio, coalesce(p_mes, 1), 1);
    fin := inicio + case when p_mes is null then interval '1 year' else interval '1 month' end;

    with reuniones as (
        select min((e.fecha_evento at time zone zona)::date) as primera
        from public.fihnec_miembro_asistencia as a join public.fihnec_evento as e using (org_id, id_evento)
        where a.org_id = p_org_id and a.asiste and a.primera_vez and e.tipo = 'reunion' and e.estado in ('abierto', 'realizado')
          and e.fecha_evento < (fin::timestamp at time zone zona)
        group by a.persona_id
    ), especiales as (
        select min((e.fecha_evento at time zone zona)::date) as primera
        from public.fihnec_evento_inscrito as i join public.fihnec_evento as e using (org_id, id_evento)
        where i.org_id = p_org_id and i.ingreso_at is not null and i.primera_vez and e.tipo = 'especial' and e.estado in ('abierto', 'realizado')
          and e.fecha_evento < (fin::timestamp at time zone zona)
        group by i.miembro_id, case when i.miembro_id is null then i.inscrito_id end
    ), nuevos as (
        select extract(month from primera)::integer as mes, count(*) filter (where regular) as regulares,
               count(*) filter (where not regular) as especiales
        from (select primera, true as regular from reuniones union all select primera, false from especiales) as llegadas
        where primera >= inicio and primera < fin
        group by 1
    ), visitas as materialized (
        select visita_id, org_origen, org_destino, fecha_realizada from public.fihnec_visita_programada
        where p_org_id in (org_origen, org_destino) and fecha_realizada >= inicio and fecha_realizada < fin
    ), organizaciones as (
        select o.org_id as id, o.nombre, o.tipo_id as tipo,
               count(*) filter (where v.org_origen = p_org_id) as salientes,
               count(*) filter (where v.org_destino = p_org_id) as recibidas
        from visitas as v join public.fihnec_organizacion as o on o.org_id = case when v.org_origen = p_org_id then v.org_destino else v.org_origen end
        group by o.org_id
    ), salidas as (
        select m.miembro_id, p.nombre as miembro, destino.org_id as destino_id, destino.nombre as destino, destino.tipo_id as tipo,
               count(*) as cantidad
        from visitas as v join fihnec_private.visita_miembro as m using (visita_id, org_origen)
        join public.fihnec_persona as p on (p.org_id, p.persona_id) = (m.org_origen, m.miembro_id)
        join public.fihnec_organizacion as destino on destino.org_id = v.org_destino
        where v.org_origen = p_org_id
        group by m.miembro_id, p.nombre, destino.org_id
    ) select jsonb_build_object(
        'nuevos', coalesce((select jsonb_agg(to_jsonb(n) order by n.mes) from nuevos n), '[]'),
        'organizaciones', coalesce((select jsonb_agg(to_jsonb(o) order by o.nombre, o.id) from organizaciones o), '[]'),
        'salidas', coalesce((select jsonb_agg(to_jsonb(s) order by s.miembro, s.miembro_id, s.destino, s.destino_id) from salidas s), '[]')
    ) into reporte;
    return reporte;
end;
$$;

revoke execute on function public.fihnec_visitas_programadas(uuid, boolean), public.fihnec_miembros_reportes(uuid),
    public.fihnec_confirmar_visita(uuid, uuid, date, uuid[], date, uuid[]), public.fihnec_indicadores_reportes(uuid, integer, integer) from public, anon;
grant execute on function public.fihnec_visitas_programadas(uuid, boolean), public.fihnec_miembros_reportes(uuid),
    public.fihnec_confirmar_visita(uuid, uuid, date, uuid[], date, uuid[]), public.fihnec_indicadores_reportes(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
