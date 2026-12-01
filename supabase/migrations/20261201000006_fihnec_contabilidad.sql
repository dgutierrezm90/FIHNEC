begin;

create table public.fihnec_caja (
    org_id uuid primary key references public.fihnec_organizacion,
    capital_inicial numeric(12,2) not null check (capital_inicial between 0 and 9999999999.99),
    fecha_apertura date not null check (fecha_apertura between date '0001-01-01' and date '9999-12-31'),
    zona_horaria text not null,
    abierto_por uuid not null default auth.uid(),
    abierto_en timestamptz not null default clock_timestamp()
);

create table public.fihnec_caja_movimiento (
    org_id uuid not null references public.fihnec_organizacion,
    movimiento_id uuid not null default gen_random_uuid(),
    fecha date,
    tipo text not null check (tipo in ('ingreso', 'gasto')),
    categoria text not null,
    concepto text not null check (concepto ~ '[^[:space:]]' and char_length(concepto) <= 300),
    monto numeric(12,2) not null check (monto between -9999999999.99 and 9999999999.99 and monto <> 0),
    sael_id uuid,
    rifa_id uuid,
    rifa_numero smallint,
    rifa_revision bigint,
    rifa_ocurrido_en timestamptz,
    registrado_por uuid default auth.uid(),
    registrado_en timestamptz not null default clock_timestamp(),
    anulado_por uuid,
    anulado_en timestamptz,
    primary key (org_id, movimiento_id),
    foreign key (org_id, sael_id) references public.fihnec_sael,
    foreign key (org_id, rifa_id, rifa_numero) references public.fihnec_rifa_numero,
    unique (org_id, rifa_id, rifa_numero, rifa_revision),
    check ((tipo = 'ingreso' and categoria in ('aportes', 'entradas_cena', 'ventas', 'rifas', 'otros')) or
           (tipo = 'gasto' and categoria in ('sael', 'cenas', 'financiamientos', 'compras', 'otros'))),
    check ((categoria = 'sael') = (sael_id is not null)),
    check ((categoria = 'rifas') = (rifa_id is not null)),
    check (num_nonnulls(rifa_id, rifa_numero, rifa_revision, rifa_ocurrido_en) in (0, 4)),
    check ((fecha is null) = (categoria = 'rifas')),
    check (monto > 0 or categoria = 'rifas'),
    check ((anulado_en is null and anulado_por is null) or
           (anulado_en is not null and anulado_por is not null and categoria <> 'rifas'))
);

create index fihnec_caja_movimiento_fecha on public.fihnec_caja_movimiento (org_id, fecha desc, registrado_en desc, movimiento_id);

create function fihnec_private.puede_gestionar_caja(p_org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (select 1 from public.fihnec_organizacion where org_id = p_org_id and activo and tipo_id = 'capitulo')
        and fihnec_private.tiene_permiso(p_org_id, 'admin');
$$;

alter table public.fihnec_caja enable row level security;
alter table public.fihnec_caja_movimiento enable row level security;
revoke all on public.fihnec_caja, public.fihnec_caja_movimiento from public, anon, authenticated;
grant select on public.fihnec_caja, public.fihnec_caja_movimiento to authenticated;
create policy fihnec_consultar_caja on public.fihnec_caja for select to authenticated
    using (fihnec_private.puede_gestionar_caja(org_id));
create policy fihnec_consultar_movimientos on public.fihnec_caja_movimiento for select to authenticated
    using (fihnec_private.puede_gestionar_caja(org_id) and exists (
        select 1 from public.fihnec_caja as c where c.org_id = fihnec_caja_movimiento.org_id
          and coalesce(fihnec_caja_movimiento.fecha, (fihnec_caja_movimiento.rifa_ocurrido_en at time zone c.zona_horaria)::date) >= c.fecha_apertura
    ));

create function public.fihnec_abrir_caja(p_org_id uuid, p_fecha date, p_capital numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    zona text;
begin
    if not fihnec_private.puede_gestionar_caja(p_org_id) then
        raise exception 'Tu cuenta no puede abrir la caja de este capítulo.' using errcode = '42501';
    end if;
    select zona_horaria into strict zona from public.fihnec_organizacion where org_id = p_org_id;
    if p_fecha is null or p_fecha < date '0001-01-01' or p_fecha > (clock_timestamp() at time zone zona)::date then
        raise exception 'Indica una fecha de apertura que no sea posterior a hoy.' using errcode = '23514';
    end if;
    if p_capital is null or p_capital not between 0 and 9999999999.99 or p_capital <> round(p_capital, 2) then
        raise exception 'Indica un capital inicial válido de hasta dos decimales.' using errcode = '23514';
    end if;
    insert into public.fihnec_caja (org_id, fecha_apertura, capital_inicial, zona_horaria)
    values (p_org_id, p_fecha, p_capital, zona) on conflict (org_id) do nothing;
    if not found then
        if exists (select 1 from public.fihnec_caja where org_id = p_org_id and fecha_apertura = p_fecha and capital_inicial = p_capital) then
            return;
        end if;
        raise exception 'El capítulo ya tiene una caja abierta.' using errcode = '23505';
    end if;
end;
$$;

create function fihnec_private.contabilizar_pago_rifa()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    rifa public.fihnec_rifa;
begin
    if tg_op = 'INSERT' then
        if not new.pagado then return new; end if;
    elsif old.pagado = new.pagado then
        return new;
    end if;

    select * into strict rifa from public.fihnec_rifa where (org_id, rifa_id) = (new.org_id, new.rifa_id);

    insert into public.fihnec_caja_movimiento
        (org_id, tipo, categoria, concepto, monto, rifa_id, rifa_numero, rifa_revision, rifa_ocurrido_en)
    values (new.org_id, 'ingreso', 'rifas',
            format('%s %s · número %s', case when new.pagado then 'Rifa' else 'Reversión de rifa' end, rifa.premio, new.numero),
            case when new.pagado then rifa.precio_numero else -rifa.precio_numero end, new.rifa_id, new.numero, new.revision,
            coalesce(new.pagado_en, clock_timestamp()))
    on conflict (org_id, rifa_id, rifa_numero, rifa_revision) do nothing;
    return new;
end;
$$;

create trigger fihnec_caja_pago_rifa after insert or update of pagado on public.fihnec_rifa_numero
for each row execute function fihnec_private.contabilizar_pago_rifa();

-- CREATE TRIGGER bloquea cambios en los números hasta completar la carga inicial en esta transacción.
insert into public.fihnec_caja_movimiento
    (org_id, tipo, categoria, concepto, monto, rifa_id, rifa_numero, rifa_revision, rifa_ocurrido_en, registrado_por)
select n.org_id, 'ingreso', 'rifas', format('Rifa %s · número %s', r.premio, n.numero),
       r.precio_numero, n.rifa_id, n.numero, n.revision, n.pagado_en, null
from public.fihnec_rifa_numero as n join public.fihnec_rifa as r using (org_id, rifa_id)
where n.pagado;

create function public.fihnec_registrar_movimiento_caja(p_org_id uuid, p_movimiento_id uuid, p_fecha date,
    p_tipo text, p_categoria text, p_concepto text, p_monto numeric, p_sael_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    caja public.fihnec_caja;
    concepto_limpio text := btrim(p_concepto);
begin
    if not fihnec_private.puede_gestionar_caja(p_org_id) then
        raise exception 'Tu cuenta no puede registrar movimientos en este capítulo.' using errcode = '42501';
    end if;
    select * into caja from public.fihnec_caja where org_id = p_org_id;
    if not found then
        raise exception 'Define el capital y la fecha de apertura para empezar.' using errcode = '23514';
    end if;
    if p_fecha is null or p_fecha < caja.fecha_apertura or p_fecha > (clock_timestamp() at time zone caja.zona_horaria)::date then
        raise exception 'La fecha debe estar entre la apertura de caja y hoy.' using errcode = '23514';
    end if;
    if p_monto is null or p_monto not between 0.01 and 9999999999.99 or p_monto <> round(p_monto, 2) then
        raise exception 'Indica un monto positivo de hasta dos decimales.' using errcode = '23514';
    end if;
    if concepto_limpio is null or concepto_limpio !~ '[^[:space:]]' or char_length(concepto_limpio) > 300 then
        raise exception 'Indica el concepto del movimiento.' using errcode = '23514';
    end if;
    if not coalesce((p_tipo = 'ingreso' and p_categoria in ('aportes', 'entradas_cena', 'ventas', 'otros')) or
                    (p_tipo = 'gasto' and p_categoria in ('sael', 'cenas', 'financiamientos', 'compras', 'otros')), false) then
        raise exception 'Selecciona una categoría válida para el movimiento.' using errcode = '23514';
    end if;
    if (p_categoria = 'sael') <> (p_sael_id is not null) or (p_sael_id is not null and not exists (
        select 1 from public.fihnec_sael where (org_id, sael_id) = (p_org_id, p_sael_id)
    )) then
        raise exception 'Selecciona una convocatoria SAEL de este capítulo.' using errcode = '23514';
    end if;

    insert into public.fihnec_caja_movimiento (org_id, movimiento_id, fecha, tipo, categoria, concepto, monto, sael_id)
    values (p_org_id, p_movimiento_id, p_fecha, p_tipo, p_categoria, concepto_limpio, p_monto, p_sael_id)
    on conflict (org_id, movimiento_id) do nothing;
    if not found and not exists (select 1 from public.fihnec_caja_movimiento where org_id = p_org_id
        and movimiento_id = p_movimiento_id and fecha = p_fecha and tipo = p_tipo and categoria = p_categoria
        and concepto = concepto_limpio and monto = p_monto and sael_id is not distinct from p_sael_id) then
        raise exception 'Ya se guardó el movimiento del primer intento con otros datos. Actualiza la lista.' using errcode = '23505';
    end if;
end;
$$;

create function public.fihnec_anular_movimiento_caja(p_org_id uuid, p_movimiento_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    if not fihnec_private.puede_gestionar_caja(p_org_id) then
        raise exception 'Tu cuenta no puede anular movimientos de este capítulo.' using errcode = '42501';
    end if;
    update public.fihnec_caja_movimiento set anulado_en = clock_timestamp(), anulado_por = auth.uid()
    where org_id = p_org_id and movimiento_id = p_movimiento_id and categoria <> 'rifas' and anulado_en is null;
    if not found and not exists (select 1 from public.fihnec_caja_movimiento
        where org_id = p_org_id and movimiento_id = p_movimiento_id and anulado_en is not null) then
        raise exception 'El movimiento no está disponible para anular.' using errcode = '23514';
    end if;
end;
$$;

create function public.fihnec_estado_caja(p_org_id uuid)
returns table (capital_inicial numeric, fecha_apertura date, zona_horaria text, ingresos numeric, gastos numeric,
               saldo numeric, cobros_rifas numeric, pagos_sael numeric, movimientos jsonb)
language sql stable security invoker set search_path = ''
as $$
    select c.capital_inicial, c.fecha_apertura, c.zona_horaria, t.ingresos, t.gastos,
           c.capital_inicial + t.ingresos - t.gastos, t.cobros_rifas, t.pagos_sael, t.movimientos
    from public.fihnec_caja as c
    cross join lateral (
        select coalesce(sum(linea.monto) filter (where linea.tipo = 'ingreso' and linea.anulado_en is null), 0) as ingresos,
               coalesce(sum(linea.monto) filter (where linea.tipo = 'gasto' and linea.anulado_en is null), 0) as gastos,
               coalesce(sum(linea.monto) filter (where linea.categoria = 'rifas' and linea.anulado_en is null), 0) as cobros_rifas,
               coalesce(sum(linea.monto) filter (where linea.categoria = 'sael' and linea.anulado_en is null), 0) as pagos_sael,
               coalesce(jsonb_agg(to_jsonb(linea) order by linea.fecha desc, linea.registrado_en desc, linea.movimiento_id), '[]') as movimientos
        from (
            select m.movimiento_id, coalesce(m.fecha, (m.rifa_ocurrido_en at time zone c.zona_horaria)::date) as fecha,
                   m.tipo, m.categoria, m.concepto, m.monto, m.sael_id, m.anulado_en, m.registrado_en
            from public.fihnec_caja_movimiento as m where m.org_id = c.org_id
        ) as linea
    ) as t where c.org_id = p_org_id;
$$;

revoke execute on function fihnec_private.puede_gestionar_caja(uuid), fihnec_private.contabilizar_pago_rifa()
from public, anon, authenticated;
grant execute on function fihnec_private.puede_gestionar_caja(uuid) to authenticated;
revoke execute on function public.fihnec_abrir_caja(uuid, date, numeric),
    public.fihnec_registrar_movimiento_caja(uuid, uuid, date, text, text, text, numeric, uuid),
    public.fihnec_anular_movimiento_caja(uuid, uuid), public.fihnec_estado_caja(uuid) from public, anon;
grant execute on function public.fihnec_abrir_caja(uuid, date, numeric),
    public.fihnec_registrar_movimiento_caja(uuid, uuid, date, text, text, text, numeric, uuid),
    public.fihnec_anular_movimiento_caja(uuid, uuid), public.fihnec_estado_caja(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
