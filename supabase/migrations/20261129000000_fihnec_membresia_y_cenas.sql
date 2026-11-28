begin;

-- Lista de membresía: solo puede inscribirse quien ya es miembro de la organización.
create table public.fihnec_membresia_inscripcion (
    org_id uuid not null,
    miembro_id uuid not null,
    activo boolean not null default true,
    fecha_alta date not null default current_date,
    primary key (org_id, miembro_id),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org
);
alter table public.fihnec_membresia_inscripcion enable row level security;
revoke all on public.fihnec_membresia_inscripcion from public, anon, authenticated;
grant select, insert, update on public.fihnec_membresia_inscripcion to authenticated;
create policy fihnec_gestionar_inscripcion on public.fihnec_membresia_inscripcion to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'membresia'))
    with check (fihnec_private.tiene_permiso(org_id, 'membresia'));

-- Quien ya tiene pagos registrados queda en la lista.
insert into public.fihnec_membresia_inscripcion (org_id, miembro_id)
select org_id, miembro_id from public.fihnec_membresia where ind_pago
union
select org_id, miembro_id from public.fihnec_aporte_nacional where ind_pago;

-- Cada pago conserva el monto vigente al momento de registrarlo.
alter table public.fihnec_membresia add column monto numeric(12,2) check (monto >= 0);
alter table public.fihnec_aporte_nacional add column monto numeric(12,2) check (monto >= 0);

create function fihnec_private.fijar_monto_pago()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    vigente numeric(12,2);
    anterior numeric(12,2);
begin
    if not new.ind_pago then
        new.monto := null;
        return new;
    end if;
    select case tg_table_name when 'fihnec_membresia' then org.cuota_membresia else org.aporte_nacional end
    into vigente
    from public.fihnec_organizacion as org where org.org_id = new.org_id;
    if tg_op = 'UPDATE' then
        if old.ind_pago then anterior := old.monto; end if;
    end if;
    new.monto := coalesce(anterior, vigente);
    return new;
end;
$$;

-- Registrar un pago (también al importar Excel) agrega a la persona a la lista.
create function fihnec_private.inscribir_al_pagar()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if new.ind_pago then
        insert into public.fihnec_membresia_inscripcion (org_id, miembro_id)
        values (new.org_id, new.miembro_id)
        on conflict (org_id, miembro_id) do nothing;
    end if;
    return new;
end;
$$;

create trigger fihnec_fijar_monto before insert or update on public.fihnec_membresia
    for each row execute function fihnec_private.fijar_monto_pago();
create trigger fihnec_fijar_monto before insert or update on public.fihnec_aporte_nacional
    for each row execute function fihnec_private.fijar_monto_pago();
create trigger fihnec_inscribir after insert or update on public.fihnec_membresia
    for each row execute function fihnec_private.inscribir_al_pagar();
create trigger fihnec_inscribir after insert or update on public.fihnec_aporte_nacional
    for each row execute function fihnec_private.inscribir_al_pagar();

-- Cada reunión conserva el precio de la cena vigente al abrirse.
alter table public.fihnec_evento add column precio_cena numeric(12,2) check (precio_cena >= 0);

create function fihnec_private.fijar_precio_cena()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if new.tipo = 'reunion' and new.estado in ('abierto', 'realizado') and new.precio_cena is null then
        select org.precio_cena into new.precio_cena
        from public.fihnec_organizacion as org where org.org_id = new.org_id;
    end if;
    return new;
end;
$$;

create trigger fihnec_fijar_precio_cena before insert or update on public.fihnec_evento
    for each row execute function fihnec_private.fijar_precio_cena();

revoke execute on function
    fihnec_private.fijar_monto_pago(),
    fihnec_private.inscribir_al_pagar(),
    fihnec_private.fijar_precio_cena()
from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
