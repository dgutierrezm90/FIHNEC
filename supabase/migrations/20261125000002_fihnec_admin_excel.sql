begin;

create table fihnec_private.admin_global (
    usuario uuid primary key references auth.users(id) on delete cascade
);
alter table fihnec_private.admin_global enable row level security;
revoke all on fihnec_private.admin_global from public, anon, authenticated;

create function public.fihnec_es_admin_global()
returns boolean language sql stable security definer set search_path = ''
as $fn$
    select exists (
        select 1 from fihnec_private.admin_global as admin
        where admin.usuario = (select auth.uid())
    );
$fn$;
revoke execute on function public.fihnec_es_admin_global() from public, anon;
grant execute on function public.fihnec_es_admin_global() to authenticated;

create or replace function fihnec_private.tiene_permiso(organizacion uuid, permiso text)
returns boolean language sql stable security definer set search_path = ''
as $fn$
    select exists (
        select 1
        from public.fihnec_organizacion as org
        left join public.fihnec_sys_usuario_org as asignacion
            on asignacion.org_id = org.org_id and asignacion.usuario = (select auth.uid())
        where org.org_id = organizacion
          and (
              (public.fihnec_es_admin_global()
                 and (permiso = 'admin' or (org.activo and permiso in ('asistencia', 'membresia', 'eventos'))))
              or (
                  asignacion.activo and (org.activo or (permiso = 'admin' and asignacion.es_admin))
                  and case permiso
                      when 'asistencia' then true
                      when 'membresia' then asignacion.gestiona_membresia
                      when 'eventos' then asignacion.gestiona_eventos or asignacion.gestiona_membresia
                      when 'admin' then asignacion.es_admin
                      else false
                  end
              )
          )
    );
$fn$;

grant insert (nombre, tipo_id, pais, numero_evento_inicial)
on public.fihnec_organizacion to authenticated;
create policy fihnec_crear_organizacion on public.fihnec_organizacion for insert to authenticated
    with check ((select public.fihnec_es_admin_global()));
create policy fihnec_ver_catalogo_global on public.fihnec_organizacion for select to authenticated
    using ((select public.fihnec_es_admin_global()));

create function public.fihnec_importar_excel(p_org_id uuid, p_tipo text, p_filas jsonb)
returns integer language plpgsql security invoker set search_path = ''
as $fn$
declare
    fila jsonb;
    id_persona uuid;
    coincidencias uuid[];
    telefono text;
    nombre_persona text;
    fecha date;
    periodo integer;
    mes_pago integer;
    pago boolean;
    activo_miembro boolean;
    procesadas integer := 0;
    claves text[] := array[]::text[];
    clave text;
begin
    if not fihnec_private.tiene_permiso(p_org_id, 'membresia') then
        raise exception 'No tienes permiso para importar en esta organización' using errcode = '42501';
    end if;
    if p_tipo is null or p_tipo not in ('miembros', 'pagos')
       or jsonb_typeof(p_filas) is distinct from 'array' then
        raise exception 'Tipo o contenido de importación inválido' using errcode = '22023';
    end if;
    if jsonb_array_length(p_filas) not between 1 and 1000 then
        raise exception 'El archivo debe tener entre 1 y 1000 filas con datos' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_org_id::text, 6914));
    for fila in select value from jsonb_array_elements(p_filas)
    loop
        telefono := regexp_replace(coalesce(fila->>'celular', ''), '[^0-9]', '', 'g');
        if telefono like '506%' and length(telefono) = 11 then telefono := right(telefono, 8); end if;
        if length(telefono) not between 7 and 15 then
            raise exception 'Fila %: celular inválido', fila->>'fila' using errcode = '22023';
        end if;
        clave := case when p_tipo = 'miembros' then telefono else
            concat_ws('/', telefono, coalesce(fila->>'anio', ''), coalesce(fila->>'tipo', ''), coalesce(fila->>'mes', '')) end;
        if clave = any (claves) then
            raise exception 'Fila %: se repite la clave de esta fila en el archivo', fila->>'fila' using errcode = '22023';
        end if;
        claves := array_append(claves, clave);
        select array_agg(p.persona_id) into coincidencias
        from public.fihnec_persona as p
        cross join lateral (select regexp_replace(p.celular, '[^0-9]', '', 'g') as digitos) as tel
        where p.org_id = p_org_id
          and case when length(tel.digitos) = 11 and tel.digitos like '506%'
                   then right(tel.digitos, 8) else tel.digitos end = telefono;
        if coalesce(cardinality(coincidencias), 0) > 1 then
            raise exception 'Fila %: el celular coincide con más de una persona. Corrige el directorio primero.',
                fila->>'fila' using errcode = '22023';
        end if;
        id_persona := coincidencias[1];

        if p_tipo = 'miembros' then
            nombre_persona := nullif(btrim(fila->>'nombre'), '');
            fecha := (fila->>'fecha')::date;
            activo_miembro := (fila->>'activo')::boolean;
            if nombre_persona is null or length(nombre_persona) > 180 or fecha is null or activo_miembro is null then
                raise exception 'Fila %: revisa nombre, fecha de ingreso y estado', fila->>'fila' using errcode = '22023';
            end if;
            if id_persona is null then
                insert into public.fihnec_persona (org_id, nombre, celular)
                values (p_org_id, nombre_persona, telefono)
                returning persona_id into id_persona;
            else
                update public.fihnec_persona set nombre = nombre_persona
                where (org_id, persona_id) = (p_org_id, id_persona);
            end if;
            insert into public.fihnec_miembro_org (org_id, miembro_id, fecha_inicio, activo)
            values (p_org_id, id_persona, fecha, activo_miembro)
            on conflict (org_id, miembro_id) do update
            set fecha_inicio = excluded.fecha_inicio, activo = excluded.activo;
        else
            if not exists (select 1 from public.fihnec_miembro_org
                where (org_id, miembro_id) = (p_org_id, id_persona)) then
                raise exception 'Fila %: no hay un miembro con ese celular en esta organización',
                    fila->>'fila' using errcode = '22023';
            end if;
            periodo := (fila->>'anio')::integer;
            mes_pago := (fila->>'mes')::integer;
            pago := (fila->>'pagado')::boolean;
            fecha := (fila->>'fecha')::date;
            if periodo is null or periodo not between 1900 and 9999 or pago is null
               or pago <> (fecha is not null) then
                raise exception 'Fila %: revisa año, estado y fecha de pago', fila->>'fila' using errcode = '22023';
            end if;
            if fila->>'tipo' = 'nacional' and mes_pago is null then
                insert into public.fihnec_aporte_nacional (org_id, miembro_id, anio, ind_pago, fecha_pago)
                values (p_org_id, id_persona, periodo, pago, fecha)
                on conflict (org_id, miembro_id, anio) do update
                set ind_pago = excluded.ind_pago, fecha_pago = excluded.fecha_pago;
            elsif fila->>'tipo' = 'mensual' and mes_pago between 1 and 12 then
                insert into public.fihnec_membresia (org_id, miembro_id, anio, mes, ind_pago, fecha_pago)
                values (p_org_id, id_persona, periodo, mes_pago, pago, fecha)
                on conflict (org_id, miembro_id, anio, mes) do update
                set ind_pago = excluded.ind_pago, fecha_pago = excluded.fecha_pago;
            else
                raise exception 'Fila %: usa un mes de 1 a 12 para cuota mensual o deja el mes vacío para aporte nacional',
                    fila->>'fila' using errcode = '22023';
            end if;
        end if;
        procesadas := procesadas + 1;
    end loop;
    return procesadas;
end;
$fn$;
revoke execute on function public.fihnec_importar_excel(uuid, text, jsonb) from public, anon;
grant execute on function public.fihnec_importar_excel(uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';

commit;
