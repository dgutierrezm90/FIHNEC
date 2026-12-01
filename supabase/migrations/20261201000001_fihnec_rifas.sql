begin;

create table public.fihnec_rifa (
    org_id uuid not null references public.fihnec_organizacion,
    rifa_id uuid not null default gen_random_uuid(),
    premio text not null check (premio ~ '[^[:space:]]' and char_length(premio) <= 180),
    precio_numero numeric(12,2) not null check (precio_numero between 0.01 and 9999999999.99),
    fecha_sorteo timestamptz not null check (isfinite(fecha_sorteo)),
    foto text not null check (foto in (
        org_id::text || '/' || rifa_id::text || '/premio.jpg',
        org_id::text || '/' || rifa_id::text || '/premio.png',
        org_id::text || '/' || rifa_id::text || '/premio.webp'
    )),
    primary key (org_id, rifa_id)
);

create index fihnec_rifa_fecha on public.fihnec_rifa (org_id, fecha_sorteo desc, rifa_id);

-- Un número sin fila está disponible. El número asignado conserva la identidad de la rifa.
create table public.fihnec_rifa_numero (
    org_id uuid not null,
    rifa_id uuid not null,
    numero smallint not null check (numero between 1 and 100),
    nombre text not null check (nombre ~ '[^[:space:]]' and char_length(nombre) <= 180),
    telefono text not null check (telefono ~ '[0-9]' and char_length(telefono) <= 35),
    pagado boolean not null default false,
    pagado_en timestamptz,
    revision bigint not null default 1,
    primary key (org_id, rifa_id, numero),
    foreign key (org_id, rifa_id) references public.fihnec_rifa,
    check (pagado = (pagado_en is not null))
);

create function fihnec_private.puede_gestionar_rifas(p_org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (select 1 from public.fihnec_organizacion where org_id = p_org_id and activo and tipo_id = 'capitulo')
        and fihnec_private.tiene_permiso(p_org_id, 'admin');
$$;

alter table public.fihnec_rifa enable row level security;
alter table public.fihnec_rifa_numero enable row level security;
revoke all on public.fihnec_rifa, public.fihnec_rifa_numero from public, anon, authenticated;
grant select on public.fihnec_rifa, public.fihnec_rifa_numero to authenticated;
grant insert (org_id, rifa_id, premio, precio_numero, fecha_sorteo, foto) on public.fihnec_rifa to authenticated;
grant insert (org_id, rifa_id, numero, nombre, telefono, pagado), update (nombre, telefono, pagado)
on public.fihnec_rifa_numero to authenticated;

create policy fihnec_gestionar_rifa on public.fihnec_rifa to authenticated
    using (fihnec_private.puede_gestionar_rifas(org_id)) with check (fihnec_private.puede_gestionar_rifas(org_id));
create policy fihnec_gestionar_numero on public.fihnec_rifa_numero to authenticated
    using (fihnec_private.puede_gestionar_rifas(org_id)) with check (fihnec_private.puede_gestionar_rifas(org_id));

create function fihnec_private.registrar_pago_rifa()
returns trigger language plpgsql set search_path = ''
as $$
begin
    if tg_op = 'UPDATE' then
        new.revision := old.revision + 1;
        if new.pagado = old.pagado then return new; end if;
    end if;
    new.pagado_en := case when new.pagado then clock_timestamp() end;
    return new;
end;
$$;

create trigger fihnec_pago_rifa before insert or update on public.fihnec_rifa_numero
for each row execute function fihnec_private.registrar_pago_rifa();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fihnec-rifas', 'fihnec-rifas', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

create function fihnec_private.puede_usar_foto_rifa(p_ruta text, p_cambiar boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
    organizacion uuid;
begin
    if p_ruta is null or p_ruta !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/premio\.(jpg|png|webp)$' then
        return false;
    end if;
    organizacion := split_part(p_ruta, '/', 1)::uuid;
    if not fihnec_private.puede_gestionar_rifas(organizacion) then return false; end if;
    if not p_cambiar then return true; end if;

    -- Evita borrar o cambiar una foto a la vez que se guarda la rifa que la usa.
    perform 1 from public.fihnec_organizacion where org_id = organizacion for no key update;
    return not exists (select 1 from public.fihnec_rifa
                       where (org_id, rifa_id) = (organizacion, split_part(p_ruta, '/', 2)::uuid));
end;
$$;

create policy fihnec_leer_foto_rifa on storage.objects for select to authenticated
    using (bucket_id = 'fihnec-rifas' and fihnec_private.puede_usar_foto_rifa(name, false));
create policy fihnec_subir_foto_rifa on storage.objects for insert to authenticated
    with check (bucket_id = 'fihnec-rifas' and fihnec_private.puede_usar_foto_rifa(name, true));
create policy fihnec_cambiar_foto_rifa on storage.objects for update to authenticated
    using (bucket_id = 'fihnec-rifas' and fihnec_private.puede_usar_foto_rifa(name, true))
    with check (bucket_id = 'fihnec-rifas' and fihnec_private.puede_usar_foto_rifa(name, true));
create policy fihnec_borrar_foto_sin_rifa on storage.objects for delete to authenticated
    using (bucket_id = 'fihnec-rifas' and fihnec_private.puede_usar_foto_rifa(name, true));

create function fihnec_private.validar_foto_rifa()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if not fihnec_private.puede_gestionar_rifas(new.org_id) then
        raise exception 'Tu cuenta no puede crear rifas en este capítulo.' using errcode = '42501';
    end if;
    perform 1 from public.fihnec_organizacion where org_id = new.org_id for no key update;
    if not exists (select 1 from storage.objects where bucket_id = 'fihnec-rifas' and name = new.foto) then
        raise exception 'No se encontró la foto del premio. Vuelve a cargarla.' using errcode = '23514';
    end if;
    return new;
end;
$$;

create trigger fihnec_foto_rifa before insert on public.fihnec_rifa
for each row execute function fihnec_private.validar_foto_rifa();

revoke execute on function fihnec_private.registrar_pago_rifa(), fihnec_private.validar_foto_rifa(),
    fihnec_private.puede_gestionar_rifas(uuid), fihnec_private.puede_usar_foto_rifa(text, boolean) from public, anon, authenticated;
grant execute on function fihnec_private.puede_gestionar_rifas(uuid),
    fihnec_private.puede_usar_foto_rifa(text, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
