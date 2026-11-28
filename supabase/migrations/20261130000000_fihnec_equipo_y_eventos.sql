begin;

-- ===== Equipo de servicio: organización visitante elegida del catálogo =====

-- Solo expone identificador y nombre, a cuentas con alguna organización asignada.
create function public.fihnec_catalogo_organizaciones()
returns table (org_id uuid, nombre text)
language sql stable security definer set search_path = ''
as $$
    select org.org_id, org.nombre
    from public.fihnec_organizacion as org
    where org.activo and (
        public.fihnec_es_admin_global()
        or exists (select 1 from public.fihnec_sys_usuario_org as a
                   where a.usuario = (select auth.uid()) and a.activo))
    order by org.nombre;
$$;
revoke execute on function public.fihnec_catalogo_organizaciones() from public, anon;
grant execute on function public.fihnec_catalogo_organizaciones() to authenticated;

drop function public.fihnec_guardar_equipo(uuid, uuid, uuid, text, text[], smallint[]);

create function public.fihnec_guardar_equipo(
    p_org_id uuid,
    p_id_evento uuid,
    p_maestro uuid,
    p_chapter text,
    p_names text[],
    p_slots smallint[],
    p_org_visitante uuid default null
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

    if p_org_visitante is not null then
        select c.nombre into capitulo
        from public.fihnec_catalogo_organizaciones() as c where c.org_id = p_org_visitante;
        if capitulo is null or p_org_visitante = p_org_id then
            raise exception 'La organización visitante no está disponible' using errcode = '23514';
        end if;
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
        insert into public.fihnec_visita_servicio (org_id, id_evento, organizacion_visitante, org_visitante_id)
        values (p_org_id, p_id_evento, capitulo, p_org_visitante)
        on conflict (org_id, id_evento) do update
        set organizacion_visitante = excluded.organizacion_visitante,
            org_visitante_id = excluded.org_visitante_id;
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
revoke execute on function public.fihnec_guardar_equipo(uuid, uuid, uuid, text, text[], smallint[], uuid) from public, anon;
grant execute on function public.fihnec_guardar_equipo(uuid, uuid, uuid, text, text[], smallint[], uuid) to authenticated;

-- ===== Eventos especiales: participantes del programa =====

create table public.fihnec_evento_participante (
    org_id uuid not null,
    id_evento uuid not null,
    funcion text not null check (funcion in ('maestro_ceremonias', 'vision', 'primer_testimonio', 'segundo_testimonio')),
    tipo_evento text generated always as ('especial'::text) stored,
    miembro_id uuid,
    nombre text not null check (btrim(nombre) <> '' and length(nombre) <= 180),
    primary key (org_id, id_evento, funcion),
    foreign key (org_id, id_evento, tipo_evento) references public.fihnec_evento (org_id, id_evento, tipo),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org
);
alter table public.fihnec_evento_participante enable row level security;
revoke all on public.fihnec_evento_participante from public, anon, authenticated;
grant select, insert, delete on public.fihnec_evento_participante to authenticated;
create policy fihnec_gestionar_participante on public.fihnec_evento_participante to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'eventos'))
    with check (fihnec_private.tiene_permiso(org_id, 'eventos'));

-- Conserva lo que ya se había asignado en eventos especiales.
insert into public.fihnec_evento_participante (org_id, id_evento, funcion, miembro_id, nombre)
select e.org_id, e.id_evento, 'maestro_ceremonias', e.maestro_ceremonias_id, p.nombre
from public.fihnec_evento as e
join public.fihnec_persona as p on p.org_id = e.org_id and p.persona_id = e.maestro_ceremonias_id
where e.tipo = 'especial';
insert into public.fihnec_evento_participante (org_id, id_evento, funcion, nombre)
select f.org_id, f.id_evento, f.funcion, left(v.nombre, 180)
from public.fihnec_visita_funcion as f
join public.fihnec_visita_persona as v using (org_id, id_evento, numero_persona)
join public.fihnec_evento as e using (org_id, id_evento)
where e.tipo = 'especial';

create function public.fihnec_guardar_participantes(p_org_id uuid, p_id_evento uuid, p_filas jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
    perform 1 from public.fihnec_evento
    where (org_id, id_evento) = (p_org_id, p_id_evento) and tipo = 'especial' for update;
    if not found then
        raise exception 'Evento no disponible' using errcode = '42501';
    end if;
    delete from public.fihnec_evento_participante where (org_id, id_evento) = (p_org_id, p_id_evento);
    insert into public.fihnec_evento_participante (org_id, id_evento, funcion, miembro_id, nombre)
    select p_org_id, p_id_evento, f.funcion, f.miembro_id, btrim(f.nombre)
    from jsonb_to_recordset(p_filas) as f(funcion text, miembro_id uuid, nombre text);
end;
$$;
revoke execute on function public.fihnec_guardar_participantes(uuid, uuid, jsonb) from public, anon;
grant execute on function public.fihnec_guardar_participantes(uuid, uuid, jsonb) to authenticated;

-- ===== Eventos especiales: monto por persona y levantamiento =====

alter table public.fihnec_evento
    add column monto_persona numeric(12,2) check (monto_persona >= 0),
    add column fecha_limite date;
grant insert (monto_persona, fecha_limite), update (monto_persona, fecha_limite)
on public.fihnec_evento to authenticated;

alter table public.fihnec_evento_inscrito
    add column telefono text check (length(telefono) <= 35),
    add column entradas smallint not null default 1 check (entradas between 1 and 100),
    add column abono numeric(12,2) not null default 0 check (abono >= 0),
    add column forma_pago text check (forma_pago in ('sinpe', 'efectivo', 'otro')),
    add column comentarios text check (length(comentarios) <= 500);
grant update (telefono, entradas, abono, forma_pago, comentarios)
on public.fihnec_evento_inscrito to authenticated;

-- Los cupos se cuentan por entradas, no por filas.
create or replace function fihnec_private.validar_cupos_evento()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    capacidad integer;
    ocupados bigint;
    estado_evento text;
begin
    if tg_table_name = 'fihnec_evento' then
        if new.cupos is not distinct from old.cupos then return new; end if;
        capacidad := new.cupos;
        select coalesce(sum(i.entradas), 0) into ocupados from public.fihnec_evento_inscrito as i
        where (i.org_id, i.id_evento) = (new.org_id, new.id_evento);
    else
        select e.cupos, e.estado into strict capacidad, estado_evento
        from public.fihnec_evento as e
        where (e.org_id, e.id_evento) = (new.org_id, new.id_evento) and e.tipo = 'especial'
        for update;
        if tg_op = 'INSERT' then
            if estado_evento not in ('programado', 'abierto') then
                raise exception 'El evento no admite nuevas inscripciones' using errcode = '23514';
            end if;
        elsif new.entradas <= old.entradas then
            return new;
        end if;
        select coalesce(sum(i.entradas), 0) + new.entradas into ocupados from public.fihnec_evento_inscrito as i
        where (i.org_id, i.id_evento) = (new.org_id, new.id_evento) and i.inscrito_id <> new.inscrito_id;
    end if;
    if ocupados > capacidad then
        raise exception 'Las entradas superan los cupos del evento' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger fihnec_validar_cupo_entradas
    before update of entradas on public.fihnec_evento_inscrito
    for each row execute function fihnec_private.validar_cupos_evento();

-- Con monto definido, el estado de pago sale del abono.
create function fihnec_private.calcular_pago_inscrito()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    precio numeric(12,2);
begin
    select e.monto_persona into precio from public.fihnec_evento as e
    where (e.org_id, e.id_evento) = (new.org_id, new.id_evento);
    if precio is null then return new; end if;
    new.ind_pago := new.abono >= new.entradas * precio;
    new.fecha_pago := case when new.ind_pago then coalesce(new.fecha_pago, now()) end;
    return new;
end;
$$;
create trigger fihnec_calcular_pago before insert or update on public.fihnec_evento_inscrito
    for each row execute function fihnec_private.calcular_pago_inscrito();

create function fihnec_private.recalcular_pagos_evento()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if new.monto_persona is distinct from old.monto_persona and new.monto_persona is not null then
        -- Lo marcado como pagado antes de existir el monto se toma como pagado completo.
        update public.fihnec_evento_inscrito as i
        set abono = case when old.monto_persona is null and i.ind_pago and i.abono = 0
                         then i.entradas * new.monto_persona else i.abono end
        where (i.org_id, i.id_evento) = (new.org_id, new.id_evento);
    end if;
    return new;
end;
$$;
create trigger fihnec_recalcular_pagos after update of monto_persona on public.fihnec_evento
    for each row execute function fihnec_private.recalcular_pagos_evento();

revoke execute on function
    fihnec_private.calcular_pago_inscrito(),
    fihnec_private.recalcular_pagos_evento()
from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
