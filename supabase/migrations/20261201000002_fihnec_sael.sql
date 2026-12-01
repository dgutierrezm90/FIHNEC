begin;

create table public.fihnec_sael (
    org_id uuid not null references public.fihnec_organizacion,
    sael_id uuid not null default gen_random_uuid(),
    nivel smallint not null check (nivel between 1 and 4),
    fecha date not null check (fecha between date '0001-01-01' and date '9999-12-31'),
    lugar text not null check (lugar ~ '[^[:space:]]' and char_length(lugar) <= 180),
    cupos integer not null check (cupos > 0),
    inscritos integer not null default 0 check (inscritos between 0 and cupos),
    primary key (org_id, sael_id)
);

create index fihnec_sael_nivel_fecha on public.fihnec_sael (org_id, nivel, fecha desc, sael_id);

create table public.fihnec_sael_inscrito (
    org_id uuid not null,
    sael_id uuid not null,
    inscrito_id uuid not null default gen_random_uuid(),
    nombre text not null check (nombre ~ '[^[:space:]]' and char_length(nombre) <= 180),
    primary key (org_id, sael_id, inscrito_id),
    foreign key (org_id, sael_id) references public.fihnec_sael
);

create function fihnec_private.puede_gestionar_sael(p_org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (select 1 from public.fihnec_organizacion where org_id = p_org_id and activo and tipo_id = 'capitulo')
        and fihnec_private.tiene_permiso(p_org_id, 'admin');
$$;

alter table public.fihnec_sael enable row level security;
alter table public.fihnec_sael_inscrito enable row level security;
revoke all on public.fihnec_sael, public.fihnec_sael_inscrito from public, anon, authenticated;
grant select on public.fihnec_sael, public.fihnec_sael_inscrito to authenticated;
grant insert (org_id, sael_id, nivel, fecha, lugar, cupos) on public.fihnec_sael to authenticated;
grant insert (org_id, sael_id, inscrito_id, nombre), delete on public.fihnec_sael_inscrito to authenticated;

create policy fihnec_gestionar_sael on public.fihnec_sael to authenticated
    using (fihnec_private.puede_gestionar_sael(org_id)) with check (fihnec_private.puede_gestionar_sael(org_id));
create policy fihnec_gestionar_sael_inscrito on public.fihnec_sael_inscrito to authenticated
    using (fihnec_private.puede_gestionar_sael(org_id)) with check (fihnec_private.puede_gestionar_sael(org_id));

create function fihnec_private.actualizar_cupos_sael()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if tg_op = 'DELETE' then
        update public.fihnec_sael set inscritos = inscritos - 1
        where (org_id, sael_id) = (old.org_id, old.sael_id);
        return old;
    end if;

    -- El UPDATE bloquea la convocatoria y vuelve a verificar el cupo si otra sesión cambió el contador.
    update public.fihnec_sael set inscritos = inscritos + 1
    where (org_id, sael_id) = (new.org_id, new.sael_id) and inscritos < cupos;
    if not found then
        raise exception 'Esta convocatoria SAEL ya no tiene cupos disponibles.' using errcode = '23514',
            constraint = 'fihnec_sael_cupo_disponible';
    end if;
    return new;
end;
$$;

create trigger fihnec_actualizar_cupos_sael after insert or delete on public.fihnec_sael_inscrito
for each row execute function fihnec_private.actualizar_cupos_sael();

create function public.fihnec_lista_sael(p_org_id uuid, p_sael_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object('inscrito_id', inscrito_id, 'nombre', nombre)
                              order by nombre, inscrito_id), '[]'::jsonb)
    from public.fihnec_sael_inscrito
    where (org_id, sael_id) = (p_org_id, p_sael_id);
$$;

revoke execute on function fihnec_private.actualizar_cupos_sael(), fihnec_private.puede_gestionar_sael(uuid)
from public, anon, authenticated;
grant execute on function fihnec_private.puede_gestionar_sael(uuid) to authenticated;
revoke execute on function public.fihnec_lista_sael(uuid, uuid) from public, anon;
grant execute on function public.fihnec_lista_sael(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
