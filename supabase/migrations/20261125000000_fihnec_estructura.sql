begin;

create schema fihnec_private;
revoke all on schema fihnec_private from public;
grant usage on schema fihnec_private to authenticated;

create table public.fihnec_tipo_org (
    tipo_id text primary key,
    descripcion text not null unique
);

create table public.fihnec_organizacion (
    org_id uuid primary key default gen_random_uuid(),
    nombre text not null check (btrim(nombre) <> ''),
    direccion text,
    pais text not null default 'Costa Rica',
    provincia text,
    canton text,
    distrito text,
    tipo_id text not null references public.fihnec_tipo_org,
    activo boolean not null default true,
    fecha_inicio date,
    dia_reunion smallint check (dia_reunion between 1 and 7),
    hora_reunion time,
    zona_horaria text not null default 'America/Costa_Rica',
    numero_evento_inicial bigint not null default 1 check (numero_evento_inicial > 0),
    check ((dia_reunion is null) = (hora_reunion is null))
);

create table public.fihnec_sys_usuario (
    usuario uuid primary key references auth.users(id) on delete cascade,
    nombre text not null check (btrim(nombre) <> ''),
    correo text not null
);

create table public.fihnec_sys_usuario_org (
    usuario uuid not null references public.fihnec_sys_usuario on delete cascade,
    org_id uuid not null references public.fihnec_organizacion,
    activo boolean not null default true,
    es_admin boolean not null default false,
    gestiona_membresia boolean not null default false,
    gestiona_eventos boolean not null default false,
    primary key (usuario, org_id)
);

create table public.fihnec_persona (
    org_id uuid not null references public.fihnec_organizacion,
    persona_id uuid not null default gen_random_uuid(),
    nombre text not null check (btrim(nombre) <> ''),
    celular text not null check (btrim(celular) <> ''),
    primary key (org_id, persona_id)
);

create table public.fihnec_miembro_org (
    org_id uuid not null,
    miembro_id uuid not null,
    fecha_inicio date not null default current_date,
    activo boolean not null default true,
    primary key (org_id, miembro_id),
    foreign key (org_id, miembro_id) references public.fihnec_persona
);

create table public.fihnec_junta_directiva_tipo (
    junta_id text primary key,
    descripcion text not null unique
);

create table public.fihnec_miembros_junta (
    org_id uuid not null,
    miembro_id uuid not null,
    junta_id text not null references public.fihnec_junta_directiva_tipo,
    anio_inicio smallint not null check (anio_inicio between 1900 and 9999),
    anio_fin smallint check (anio_fin between anio_inicio and 9999),
    primary key (org_id, miembro_id, junta_id, anio_inicio),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org
);

create table public.fihnec_evento (
    org_id uuid not null references public.fihnec_organizacion,
    id_evento uuid not null default gen_random_uuid(),
    numero_evento bigint not null check (numero_evento > 0),
    tipo text not null check (tipo in ('reunion', 'especial')),
    fecha_evento timestamptz not null,
    motivo text,
    estado text not null default 'programado'
        check (estado in ('programado', 'abierto', 'realizado', 'cancelado')),
    apertura timestamptz,
    cierre timestamptz,
    imagen_promo text,
    cupos integer check (cupos > 0),
    maestro_ceremonias_id uuid,
    primary key (org_id, id_evento),
    unique (org_id, numero_evento),
    unique (org_id, id_evento, tipo),
    foreign key (org_id, maestro_ceremonias_id)
        references public.fihnec_miembro_org (org_id, miembro_id),
    check (
        (tipo = 'reunion' and cupos is null and imagen_promo is null)
        or (tipo = 'especial' and cupos is not null and nullif(btrim(motivo), '') is not null)
    ),
    check (
        (estado = 'programado' and apertura is null and cierre is null)
        or (estado = 'abierto' and apertura is not null and cierre is null)
        or (estado = 'realizado' and apertura is not null and cierre >= apertura and cierre is not null)
        or (estado = 'cancelado' and cierre is null)
    ),
    check (imagen_promo is null or split_part(imagen_promo, '/', 1) = org_id::text)
);

create unique index fihnec_reunion_abierta_org
    on public.fihnec_evento (org_id) where tipo = 'reunion' and estado = 'abierto';
create index fihnec_evento_fecha on public.fihnec_evento (org_id, fecha_evento desc);

create table public.fihnec_miembro_asistencia (
    org_id uuid not null,
    id_evento uuid not null,
    tipo_evento text generated always as ('reunion'::text) stored,
    persona_id uuid not null,
    asiste boolean not null default false,
    cena boolean not null default false,
    primera_vez boolean not null default false,
    primary key (org_id, id_evento, persona_id),
    foreign key (org_id, id_evento, tipo_evento)
        references public.fihnec_evento (org_id, id_evento, tipo),
    foreign key (org_id, persona_id) references public.fihnec_persona,
    check (asiste or not (cena or primera_vez))
);

create table public.fihnec_visita_servicio (
    org_id uuid not null,
    id_evento uuid not null,
    organizacion_visitante text not null check (btrim(organizacion_visitante) <> ''),
    org_visitante_id uuid references public.fihnec_organizacion,
    primary key (org_id, id_evento),
    foreign key (org_id, id_evento) references public.fihnec_evento,
    check (org_visitante_id <> org_id)
);

create table public.fihnec_visita_persona (
    org_id uuid not null,
    id_evento uuid not null,
    numero_persona smallint not null check (numero_persona between 1 and 3),
    nombre text not null check (btrim(nombre) <> ''),
    primary key (org_id, id_evento, numero_persona),
    foreign key (org_id, id_evento) references public.fihnec_visita_servicio
);

create table public.fihnec_visita_funcion (
    org_id uuid not null,
    id_evento uuid not null,
    funcion text not null check (funcion in ('vision', 'primer_testimonio', 'segundo_testimonio')),
    numero_persona smallint not null,
    primary key (org_id, id_evento, funcion),
    foreign key (org_id, id_evento, numero_persona) references public.fihnec_visita_persona
);

create table public.fihnec_membresia (
    org_id uuid not null,
    miembro_id uuid not null,
    anio smallint not null check (anio between 1900 and 9999),
    mes smallint not null check (mes between 1 and 12),
    ind_pago boolean not null default false,
    fecha_pago date,
    primary key (org_id, miembro_id, anio, mes),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org,
    check (ind_pago = (fecha_pago is not null))
);

create table public.fihnec_aporte_nacional (
    org_id uuid not null,
    miembro_id uuid not null,
    anio smallint not null check (anio between 1900 and 9999),
    ind_pago boolean not null default false,
    fecha_pago date,
    primary key (org_id, miembro_id, anio),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org,
    check (ind_pago = (fecha_pago is not null))
);

create table public.fihnec_evento_inscrito (
    org_id uuid not null,
    id_evento uuid not null,
    inscrito_id uuid not null default gen_random_uuid(),
    tipo_evento text generated always as ('especial'::text) stored,
    nombre text not null check (btrim(nombre) <> ''),
    miembro_id uuid,
    miembro boolean not null default false,
    primera_vez boolean not null default false,
    ind_pago boolean not null default false,
    fecha_pago timestamptz,
    ingreso_at timestamptz,
    asiste boolean generated always as (ingreso_at is not null) stored,
    primary key (org_id, id_evento, inscrito_id),
    unique (org_id, id_evento, miembro_id),
    foreign key (org_id, id_evento, tipo_evento)
        references public.fihnec_evento (org_id, id_evento, tipo),
    foreign key (org_id, miembro_id) references public.fihnec_miembro_org,
    check (miembro_id is null or miembro),
    check (ind_pago = (fecha_pago is not null))
);

insert into public.fihnec_tipo_org values ('capitulo', 'Capítulo'), ('avance', 'Avance');
insert into public.fihnec_junta_directiva_tipo values
    ('presidencia', 'Presidencia'), ('vicepresidencia', 'Vicepresidencia'),
    ('tesoreria', 'Tesorería'), ('membresia', 'Membresía');

create table fihnec_private.secuencia_evento (
    org_id uuid primary key references public.fihnec_organizacion,
    ultimo_numero bigint not null
);

create function fihnec_private.asignar_numero_evento()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    insert into fihnec_private.secuencia_evento as secuencia (org_id, ultimo_numero)
    select org.org_id, org.numero_evento_inicial
    from public.fihnec_organizacion as org where org.org_id = new.org_id
    on conflict (org_id) do update set ultimo_numero = secuencia.ultimo_numero + 1
    returning ultimo_numero into new.numero_evento;
    return new;
end;
$$;

create trigger fihnec_asignar_numero_evento
    before insert on public.fihnec_evento
    for each row execute function fihnec_private.asignar_numero_evento();

create function fihnec_private.validar_cupos_evento()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    capacidad integer;
    inscritos bigint;
    estado_evento text;
begin
    if tg_table_name = 'fihnec_evento' then
        if new.cupos is not distinct from old.cupos then return new; end if;
        capacidad := new.cupos;
    else
        select evento.cupos, evento.estado into strict capacidad, estado_evento
        from public.fihnec_evento as evento
        where (evento.org_id, evento.id_evento) = (new.org_id, new.id_evento)
          and evento.tipo = 'especial'
        for update;
        if estado_evento not in ('programado', 'abierto') then
            raise exception 'El evento no admite nuevas inscripciones' using errcode = '23514';
        end if;
    end if;
    select count(*) into inscritos from public.fihnec_evento_inscrito as inscrito
    where (inscrito.org_id, inscrito.id_evento) = (new.org_id, new.id_evento);
    if tg_table_name = 'fihnec_evento_inscrito' then inscritos := inscritos + 1; end if;
    if inscritos > capacidad then
        raise exception 'Los inscritos superan los cupos del evento' using errcode = '23514';
    end if;
    return new;
end;
$$;

create trigger fihnec_validar_cupo_inscrito
    before insert on public.fihnec_evento_inscrito
    for each row execute function fihnec_private.validar_cupos_evento();
create trigger fihnec_validar_cupo_evento
    before update of cupos on public.fihnec_evento
    for each row execute function fihnec_private.validar_cupos_evento();

create function fihnec_private.tiene_permiso(organizacion uuid, permiso text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1
        from public.fihnec_sys_usuario_org as asignacion
        join public.fihnec_organizacion as org using (org_id)
        where asignacion.usuario = auth.uid() and asignacion.org_id = organizacion
          and asignacion.activo and (org.activo or (permiso = 'admin' and asignacion.es_admin))
          and case permiso
              when 'asistencia' then true
              when 'membresia' then asignacion.gestiona_membresia
              when 'eventos' then asignacion.gestiona_eventos or asignacion.gestiona_membresia
              when 'admin' then asignacion.es_admin
              else false
          end
    );
$$;

create function fihnec_private.puede_gestionar_evento(organizacion uuid, evento uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.fihnec_evento as e
        where (e.org_id, e.id_evento) = (organizacion, evento)
          and fihnec_private.tiene_permiso(organizacion, case e.tipo when 'reunion' then 'asistencia' else 'eventos' end)
    );
$$;

create function fihnec_private.puede_ver_perfil(perfil uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.fihnec_sys_usuario_org as asignacion
        where asignacion.usuario = perfil and fihnec_private.tiene_permiso(asignacion.org_id, 'admin')
    );
$$;

revoke execute on all functions in schema fihnec_private from public, anon, authenticated;
grant execute on function
    fihnec_private.tiene_permiso(uuid, text),
    fihnec_private.puede_gestionar_evento(uuid, uuid),
    fihnec_private.puede_ver_perfil(uuid)
to authenticated;

-- Grants explícitos y RLS para las tablas accesibles por PostgREST.
do $$
declare
    tabla text;
    predicado text;
begin
    for tabla, predicado in
        select * from (values
            ('fihnec_persona', 'fihnec_private.tiene_permiso(org_id, ''asistencia'')'),
            ('fihnec_visita_servicio', 'fihnec_private.puede_gestionar_evento(org_id, id_evento)'),
            ('fihnec_visita_persona', 'fihnec_private.puede_gestionar_evento(org_id, id_evento)'),
            ('fihnec_visita_funcion', 'fihnec_private.puede_gestionar_evento(org_id, id_evento)'),
            ('fihnec_membresia', 'fihnec_private.tiene_permiso(org_id, ''membresia'')'),
            ('fihnec_aporte_nacional', 'fihnec_private.tiene_permiso(org_id, ''membresia'')'),
            ('fihnec_miembros_junta', 'fihnec_private.tiene_permiso(org_id, ''admin'')'),
            ('fihnec_evento_inscrito', 'fihnec_private.tiene_permiso(org_id, ''eventos'')')
        ) as reglas(nombre, acceso)
    loop
        execute format('alter table public.%I enable row level security', tabla);
        execute format('revoke all on public.%I from public, anon, authenticated', tabla);
        execute format('grant select, insert, update, delete on public.%I to authenticated', tabla);
        execute format('create policy acceso_org on public.%I to authenticated using (%s) with check (%s)',
            tabla, predicado, predicado);
    end loop;
    for tabla in select unnest(array[
        'fihnec_tipo_org', 'fihnec_organizacion', 'fihnec_sys_usuario', 'fihnec_sys_usuario_org',
        'fihnec_junta_directiva_tipo', 'fihnec_miembro_org', 'fihnec_evento',
        'fihnec_miembro_asistencia'
    ])
    loop
        execute format('alter table public.%I enable row level security', tabla);
        execute format('revoke all on public.%I from public, anon, authenticated', tabla);
        execute format('grant select on public.%I to authenticated', tabla);
    end loop;
end;
$$;

create policy catalogo on public.fihnec_tipo_org for select to authenticated using (true);
create policy catalogo on public.fihnec_junta_directiva_tipo for select to authenticated using (true);

grant update (nombre, direccion, pais, provincia, canton, distrito, tipo_id, activo,
    fecha_inicio, dia_reunion, hora_reunion, zona_horaria, numero_evento_inicial)
on public.fihnec_organizacion to authenticated;
create policy ver_organizacion on public.fihnec_organizacion for select to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'asistencia') or fihnec_private.tiene_permiso(org_id, 'admin'));
create policy editar_organizacion on public.fihnec_organizacion for update to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'admin'))
    with check (fihnec_private.tiene_permiso(org_id, 'admin'));

create policy ver_perfil on public.fihnec_sys_usuario for select to authenticated
    using (usuario = (select auth.uid()) or fihnec_private.puede_ver_perfil(usuario));
create policy ver_asignacion on public.fihnec_sys_usuario_org for select to authenticated
    using (usuario = (select auth.uid()) or fihnec_private.tiene_permiso(org_id, 'admin'));
-- Alta de cuentas y asignaciones iniciales desde un backend autorizado o SQL Editor.

grant insert, update (fecha_inicio, activo) on public.fihnec_miembro_org to authenticated;
create policy ver_miembro on public.fihnec_miembro_org for select to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'asistencia'));
create policy incorporar_miembro on public.fihnec_miembro_org for insert to authenticated
    with check (fihnec_private.tiene_permiso(org_id, 'membresia'));
create policy editar_miembro on public.fihnec_miembro_org for update to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'membresia'))
    with check (fihnec_private.tiene_permiso(org_id, 'membresia'));

grant insert (org_id, id_evento, tipo, fecha_evento, motivo, estado, apertura, cierre,
              imagen_promo, cupos, maestro_ceremonias_id),
      update (fecha_evento, motivo, estado, apertura, cierre, imagen_promo, cupos, maestro_ceremonias_id)
on public.fihnec_evento to authenticated;
create policy gestionar_evento on public.fihnec_evento to authenticated
    using (fihnec_private.tiene_permiso(org_id, case tipo when 'reunion' then 'asistencia' else 'eventos' end))
    with check (fihnec_private.tiene_permiso(org_id, case tipo when 'reunion' then 'asistencia' else 'eventos' end));

grant insert, delete, update (asiste, cena, primera_vez)
on public.fihnec_miembro_asistencia to authenticated;
create policy consultar_asistencia on public.fihnec_miembro_asistencia for select to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'asistencia'));

create function fihnec_private.validar_reunion_abierta()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    estado_reunion text;
begin
    select evento.estado into estado_reunion
    from public.fihnec_evento as evento
    where (evento.org_id, evento.id_evento) = (coalesce(new.org_id, old.org_id),
                                              coalesce(new.id_evento, old.id_evento))
      and evento.tipo = 'reunion'
    for share;
    if estado_reunion is distinct from 'abierto' then
        raise exception 'La reunión debe estar abierta para cambiar la asistencia' using errcode = '23514';
    end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
end;
$$;
revoke execute on function fihnec_private.validar_reunion_abierta() from public, anon, authenticated;
create trigger fihnec_validar_reunion_abierta
    before insert or update or delete on public.fihnec_miembro_asistencia
    for each row execute function fihnec_private.validar_reunion_abierta();

create policy registrar_asistencia on public.fihnec_miembro_asistencia to authenticated
    using (fihnec_private.tiene_permiso(org_id, 'asistencia'))
    with check (fihnec_private.tiene_permiso(org_id, 'asistencia'));

revoke update on public.fihnec_evento_inscrito from authenticated;
grant update (nombre, miembro_id, miembro, primera_vez, ind_pago, fecha_pago, ingreso_at)
on public.fihnec_evento_inscrito to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fihnec-pancartas', 'fihnec-pancartas', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

create function fihnec_private.puede_usar_pancarta(ruta text, permiso text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select case
        when split_part(ruta, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
            and split_part(ruta, '/', 2) <> ''
        then fihnec_private.tiene_permiso(split_part(ruta, '/', 1)::uuid, permiso)
        else false
    end;
$$;
revoke execute on function fihnec_private.puede_usar_pancarta(text, text) from public, anon;
grant execute on function fihnec_private.puede_usar_pancarta(text, text) to authenticated;
create policy fihnec_leer_pancartas on storage.objects for select to authenticated
    using (bucket_id = 'fihnec-pancartas' and fihnec_private.puede_usar_pancarta(name, 'asistencia'));
create policy fihnec_subir_pancartas on storage.objects for insert to authenticated
    with check (bucket_id = 'fihnec-pancartas' and fihnec_private.puede_usar_pancarta(name, 'eventos'));
create policy fihnec_cambiar_pancartas on storage.objects for update to authenticated
    using (bucket_id = 'fihnec-pancartas' and fihnec_private.puede_usar_pancarta(name, 'eventos'))
    with check (bucket_id = 'fihnec-pancartas' and fihnec_private.puede_usar_pancarta(name, 'eventos'));
create policy fihnec_borrar_pancartas on storage.objects for delete to authenticated
    using (bucket_id = 'fihnec-pancartas' and fihnec_private.puede_usar_pancarta(name, 'eventos'));

commit;
