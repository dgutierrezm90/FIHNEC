begin;

-- Asigna (o actualiza) una cuenta existente de Auth a una organización.
-- Solo el administrador global puede ejecutarla. Es idempotente.
create function public.fihnec_asignar_usuario(
    p_org_id uuid,
    p_correo text,
    p_nombre text,
    p_activo boolean,
    p_es_admin boolean,
    p_gestiona_membresia boolean,
    p_gestiona_eventos boolean
)
returns uuid language plpgsql security definer set search_path = ''
as $fn$
declare
    id_usuario uuid;
    correo_cuenta text;
    nombre_usuario text := nullif(btrim(p_nombre), '');
begin
    if not public.fihnec_es_admin_global() then
        raise exception 'Solo el administrador global puede gestionar usuarios' using errcode = '42501';
    end if;
    if not exists (select 1 from public.fihnec_organizacion as org where org.org_id = p_org_id) then
        raise exception 'La organización no existe' using errcode = '22023';
    end if;

    select u.id, u.email into id_usuario, correo_cuenta
    from auth.users as u
    where lower(u.email) = lower(btrim(p_correo))
    limit 1;
    if id_usuario is null then
        raise exception 'No existe una cuenta con ese correo' using errcode = '22023';
    end if;

    -- El nombre del perfil es común a todas las organizaciones: solo cambia si se indica.
    if nombre_usuario is null then
        select perfil.nombre into nombre_usuario
        from public.fihnec_sys_usuario as perfil where perfil.usuario = id_usuario;
    end if;
    if nombre_usuario is null then
        raise exception 'Indica el nombre de la persona' using errcode = '22023';
    end if;

    insert into public.fihnec_sys_usuario (usuario, nombre, correo)
    values (id_usuario, nombre_usuario, correo_cuenta)
    on conflict (usuario) do update set nombre = excluded.nombre, correo = excluded.correo;

    insert into public.fihnec_sys_usuario_org
        (usuario, org_id, activo, es_admin, gestiona_membresia, gestiona_eventos)
    values (id_usuario, p_org_id, p_activo, p_es_admin, p_gestiona_membresia, p_gestiona_eventos)
    on conflict (usuario, org_id) do update set
        activo = excluded.activo,
        es_admin = excluded.es_admin,
        gestiona_membresia = excluded.gestiona_membresia,
        gestiona_eventos = excluded.gestiona_eventos;

    return id_usuario;
end;
$fn$;

revoke execute on function public.fihnec_asignar_usuario(uuid, text, text, boolean, boolean, boolean, boolean)
    from public, anon;
grant execute on function public.fihnec_asignar_usuario(uuid, text, text, boolean, boolean, boolean, boolean)
    to authenticated;

commit;
