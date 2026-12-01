begin;

-- Las visitas son una agenda de coordinación. Conserva las marcas y los vínculos históricos.
drop trigger if exists fihnec_cargar_visitas_al_abrir on public.fihnec_evento;
drop function if exists fihnec_private.cargar_visitas_programadas();
drop function if exists public.fihnec_abrir_reunion_con_visitas(uuid, timestamptz);

alter table public.fihnec_visita_programada
    drop constraint if exists fihnec_visita_programada_personas_check,
    add constraint fihnec_visita_programada_personas_check check (cardinality(personas) <= 10);

create or replace function fihnec_private.normalizar_personas_visita(p_personas text[])
returns text[] language plpgsql immutable set search_path = ''
as $$
declare
    nombres text[];
begin
    if p_personas is null or cardinality(p_personas) > 10
       or (cardinality(p_personas) > 0 and array_ndims(p_personas) is distinct from 1) then
        raise exception 'Registra hasta 10 personas.' using errcode = '23514';
    end if;
    select coalesce(array_agg(btrim(regexp_replace(nombre, '[[:space:]]+', ' ', 'g')) order by posicion), array[]::text[])
    into nombres from unnest(p_personas) with ordinality as persona(nombre, posicion);
    if exists (select 1 from unnest(nombres) as persona(nombre)
               where nombre is null or nombre = '' or char_length(nombre) > 180) then
        raise exception 'Completa un nombre válido para cada persona.' using errcode = '23514';
    end if;
    if exists (select 1 from unnest(nombres) as persona(nombre) group by lower(nombre) having count(*) > 1) then
        raise exception 'Hay nombres repetidos. Usa nombres completos para distinguir a las personas.' using errcode = '23514';
    end if;
    return nombres;
end;
$$;

create or replace function public.fihnec_visitas_programadas(p_org_id uuid, p_recibidas boolean)
returns table (visita_id uuid, capitulo text, fecha_evento timestamptz, zona_horaria text,
               cantidad integer, personas text[], id_evento uuid, contacto_nombre text, contacto_telefono text)
language sql stable security definer set search_path = ''
as $$
    select v.visita_id, otro.nombre, v.fecha_evento, destino.zona_horaria, cardinality(v.personas),
           v.personas, v.id_evento, v.contacto_nombre, v.contacto_telefono
    from public.fihnec_visita_programada as v
    join public.fihnec_organizacion as destino on destino.org_id = v.org_destino
    join public.fihnec_organizacion as otro on otro.org_id = case when p_recibidas then v.org_origen else v.org_destino end
    where fihnec_private.puede_programar_visita(p_org_id)
      and ((p_recibidas and v.org_destino = p_org_id) or (not p_recibidas and v.org_origen = p_org_id))
    order by v.fecha_evento, otro.nombre, v.visita_id;
$$;

create or replace function public.fihnec_programar_visita(p_org_id uuid, p_destino uuid, p_fecha timestamptz, p_personas text[],
                                               p_contacto_nombre text, p_contacto_telefono text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    nombres text[];
    nombre_contacto text := btrim(regexp_replace(p_contacto_nombre, '[[:space:]]+', ' ', 'g'));
    telefono_contacto text := btrim(p_contacto_telefono);
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'La organización de origen no está disponible para programar visitas.' using errcode = '42501';
    end if;
    if p_fecha is null or not isfinite(p_fecha) then
        raise exception 'Indica una fecha y hora válidas.' using errcode = '23514';
    end if;
    if nombre_contacto is null or nombre_contacto = '' or char_length(nombre_contacto) > 180
       or telefono_contacto is null or telefono_contacto !~ '[0-9]' or char_length(telefono_contacto) > 35 then
        raise exception 'Indica el nombre y teléfono de la persona de contacto.' using errcode = '23514';
    end if;
    nombres := fihnec_private.normalizar_personas_visita(p_personas);

    if not exists (select 1 from public.fihnec_organizacion where org_id = p_destino and org_id <> p_org_id) then
        raise exception 'Selecciona otro capítulo o avance como destino.' using errcode = '23514';
    end if;

    insert into public.fihnec_visita_programada (org_origen, org_destino, fecha_evento, personas, contacto_nombre, contacto_telefono)
    values (p_org_id, p_destino, p_fecha, nombres, nombre_contacto, telefono_contacto)
    on conflict (org_origen, org_destino, fecha_evento) do nothing;
    if found then return; end if;

    -- Un reintento de la misma visita conserva el registro existente.
    if not exists (select 1 from public.fihnec_visita_programada
                   where (org_origen, org_destino, fecha_evento) = (p_org_id, p_destino, p_fecha)
                     and personas = nombres and contacto_nombre = nombre_contacto and contacto_telefono = telefono_contacto) then
        raise exception 'Ya hay una visita al mismo destino para esa fecha y hora.' using errcode = '23505';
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
    where org_origen = p_org_id and visita_id = p_visita_id and (personas = p_anteriores or personas = nombres);
    if not found then
        raise exception 'La visita cambió o ya no está disponible. Actualiza la agenda para continuar.' using errcode = '23514';
    end if;
end;
$$;

create or replace function public.fihnec_cancelar_visita(p_org_id uuid, p_visita_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    if not fihnec_private.puede_programar_visita(p_org_id) then
        raise exception 'Tu cuenta no puede cancelar esta visita.' using errcode = '42501';
    end if;
    delete from public.fihnec_visita_programada where org_origen = p_org_id and visita_id = p_visita_id;
    if not found then
        raise exception 'La visita ya no está disponible.' using errcode = '23514';
    end if;
end;
$$;

revoke execute on function fihnec_private.normalizar_personas_visita(text[]) from public, anon, authenticated;
revoke execute on function public.fihnec_actualizar_personas_visita(uuid, uuid, text[], text[]) from public, anon;
grant execute on function public.fihnec_actualizar_personas_visita(uuid, uuid, text[], text[]) to authenticated;

notify pgrst, 'reload schema';
commit;
