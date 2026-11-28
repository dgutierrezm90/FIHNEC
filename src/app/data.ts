import { Injectable, signal } from '@angular/core';
import { createClient, Session } from '@supabase/supabase-js';
import { Temporal } from '@js-temporal/polyfill';
import { runtimeConfig } from './runtime-config';

export interface Organization {
  org_id: string;
  nombre: string;
  tipo_id: 'capitulo' | 'avance';
  activo: boolean;
  direccion: string | null;
  pais: string;
  provincia: string | null;
  canton: string | null;
  distrito: string | null;
  fecha_inicio: string | null;
  dia_reunion: number | null;
  hora_reunion: string | null;
  zona_horaria: string;
  numero_evento_inicial: number;
  precio_cena: number | null;
  cuota_membresia: number | null;
  aporte_nacional: number | null;
}

export interface Access {
  usuario: string;
  org_id: string;
  activo: boolean;
  es_admin: boolean;
  gestiona_membresia: boolean;
  gestiona_eventos: boolean;
}

export interface UserAssignment {
  orgId: string;
  email: string;
  name: string;
  active: boolean;
  isAdmin: boolean;
  manageMembers: boolean;
  manageEvents: boolean;
}

export interface Person {
  persona_id: string;
  nombre: string;
  celular: string | null;
}

export interface Member {
  miembro_id: string;
  fecha_inicio: string;
  activo: boolean;
  tipo_estado: string | null;
}

export interface MemberProfile {
  miembro_id: string;
  fecha_nacimiento: string | null;
  cedula: string | null;
  correo: string | null;
  padrino: string | null;
}

export const MEMBER_STATES = [
  ['activo','ACTIVO'], ['activo_int','ACTIVO INT'], ['nuevo','NUEVO'],
  ['regulares','Regulares'], ['regulares_fre','Regulares fre'], ['no_asiste_r','No Asiste R'],
  ['fraternidad','FRATERNIDAD']
] as const;

export function membershipAge(start: string, today: string) {
  const date = Temporal.PlainDate.from(start);
  const end = Temporal.PlainDate.from(today);
  const elapsed = date.until(end, { largestUnit: 'years' });
  if (elapsed.sign <= 0) return { days: 0, summary: '0 días' };
  const parts = [[elapsed.years,'año'],[elapsed.months,'mes'],[elapsed.days,'día']] as const;
  return {
    days: date.until(end, { largestUnit: 'days' }).days,
    summary: parts.flatMap(([count, unit]) => count
      ? [count + ' ' + unit + (count === 1 ? '' : unit === 'mes' ? 'es' : 's')] : []).join(', ')
  };
}

export type EventState = 'programado' | 'abierto' | 'realizado' | 'cancelado';
export interface EventRecord {
  id_evento: string;
  org_id: string;
  numero_evento: number;
  tipo: 'reunion' | 'especial';
  fecha_evento: string;
  motivo: string | null;
  estado: EventState;
  apertura: string | null;
  cierre: string | null;
  cupos: number | null;
  imagen_promo: string | null;
  maestro_ceremonias_id: string | null;
  precio_cena: number | null;
  monto_persona: number | null;
  fecha_limite: string | null;
}

export interface AttendanceMark {
  persona_id: string;
  asiste: boolean;
  cena: boolean;
  primera_vez: boolean;
}

export interface Payment {
  miembro_id: string;
  anio: number;
  mes?: number;
  ind_pago: boolean;
  fecha_pago: string | null;
  monto?: number | null;
}

export interface Enrollment {
  miembro_id: string;
  activo: boolean;
}

export interface Registration {
  inscrito_id: string;
  nombre: string;
  miembro_id: string | null;
  miembro: boolean;
  primera_vez: boolean;
  ind_pago: boolean;
  fecha_pago: string | null;
  ingreso_at: string | null;
  asiste: boolean;
  telefono: string | null;
  entradas: number;
  abono: number;
  forma_pago: 'sinpe' | 'efectivo' | 'otro' | null;
  comentarios: string | null;
}

export const ROLES = [
  ['vision', 'Visión'], ['primer_testimonio', 'Primer testimonio'], ['segundo_testimonio', 'Segundo testimonio']
] as const;
export type ServiceRole = typeof ROLES[number][0];
export interface Team {
  chapter: string;
  chapterId: string | null;
  host: string;
  people: { numero_persona: number; nombre: string }[];
  roles: { funcion: ServiceRole; numero_persona: number }[];
}

export const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
export const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const STATE_LABEL: Record<EventState, string> = {
  programado: 'Programado', abierto: 'Abierto', realizado: 'Realizado', cancelado: 'Cancelado'
};

// El año de membresía va de octubre a septiembre.
export const PERIOD_MONTHS = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export const periodYear = (start: number, month: number) => month >= 10 ? start : start + 1;
export const money = (value: number) => new Intl.NumberFormat('es-CR', { maximumFractionDigits: 2 }).format(value);

export function localDate(zone: string): string {
  return Temporal.Now.plainDateISO(zone).toString();
}

export function toInstant(dateTime: string, zone: string): string {
  return Temporal.PlainDateTime.from(dateTime).toZonedDateTime(zone, { disambiguation: 'reject' }).toInstant().toString();
}

export function localDateTime(instant: string, zone: string): string {
  return Temporal.Instant.from(instant).toZonedDateTimeISO(zone).toPlainDateTime().toString({ smallestUnit: 'minute' });
}

export function nextMeeting(org: Organization): string {
  const today = Temporal.Now.plainDateISO(org.zona_horaria);
  const date = today.add({ days: ((org.dia_reunion ?? today.dayOfWeek) - today.dayOfWeek + 7) % 7 });
  return date.toPlainDateTime(org.hora_reunion ?? '19:00').toString({ smallestUnit: 'minute' });
}

export function dateLabel(value: string | null, zone: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('es-CR', {
    dateStyle: 'long', timeStyle: 'short', timeZone: zone
  }).format(new Date(value));
}

export function normalized(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es').trim();
}

export function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    const message = error.message;
    if (/invalid login credentials/i.test(message)) return 'Revisa tu correo y contraseña.';
    if (/row-level security|permission denied/i.test(message)) return 'Tu cuenta no tiene permiso para realizar esta operación.';
    if (/failed to fetch|networkerror/i.test(message)) return 'No se pudo conectar con Supabase. Revisa tu conexión y vuelve a intentar.';
    if (/duplicate key/i.test(message)) return 'Ya existe un registro con esos datos. Actualiza la pantalla e inténtalo de nuevo.';
    return message;
  }
  return 'No se pudo completar la operación.';
}

type Filters = Record<string, string | number | boolean>;
type Row = Record<string, unknown>;
type Result = PromiseLike<{ data: unknown; error: unknown }>;

export async function result<T>(query: Result): Promise<T> {
  const { data, error } = await query;
  if (error) throw error;
  return data as T;
}

@Injectable({ providedIn: 'root' })
export class Database {
  readonly client = createClient(runtimeConfig.supabaseUrl, runtimeConfig.supabaseKey, {
    auth: { flowType: 'pkce' }
  });
  readonly session = signal<Session | null>(null);
  readonly recovery = signal(false);
  readonly ready: Promise<void>;

  constructor() {
    this.client.auth.onAuthStateChange((event, session) => {
      this.session.set(session);
      if (event === 'PASSWORD_RECOVERY') this.recovery.set(true);
      if (event === 'SIGNED_OUT') this.recovery.set(false);
    });
    this.ready = this.client.auth.getSession().then(({ data }) => { this.session.set(data.session); });
  }

  async rows<T>(table: string, filters: Filters, order: string[], ascending = true): Promise<T[]> {
    const rows: T[] = [];
    const size = 500;
    for (let offset = 0; ; offset += size) {
      let query = this.client.from('fihnec_' + table).select('*').match(filters);
      for (const key of order) query = query.order(key, { ascending });
      const page = await result<T[]>(query.range(offset, offset + size - 1));
      rows.push(...page);
      if (page.length < size) return rows;
    }
  }

  async organizations(globalAccess?: boolean): Promise<{ organization: Organization; access: Access }[]> {
    const user = this.session()?.user.id;
    if (!user) return [];
    const [access, organizations, global] = await Promise.all([
      this.rows<Access>('sys_usuario_org', { usuario: user, activo: true }, ['org_id']),
      this.rows<Organization>('organizacion', {}, ['nombre', 'org_id']),
      globalAccess ?? this.isGlobalAdmin()
    ]);
    return organizations.flatMap(organization => {
      const assigned = global ? {
        usuario: user, org_id: organization.org_id, activo: true, es_admin: true,
        gestiona_membresia: true, gestiona_eventos: true
      } : access.find(item => item.org_id === organization.org_id);
      return assigned ? [{ organization, access: assigned }] : [];
    });
  }

  isGlobalAdmin() {
    return result<boolean>(this.client.rpc('fihnec_es_admin_global'));
  }

  assignUser(user: UserAssignment) {
    return result<string>(this.client.rpc('fihnec_asignar_usuario', {
      p_org_id: user.orgId, p_correo: user.email, p_nombre: user.name, p_activo: user.active,
      p_es_admin: user.isAdmin, p_gestiona_membresia: user.manageMembers, p_gestiona_eventos: user.manageEvents
    }));
  }

  async createUser(user: UserAssignment): Promise<{ created: boolean }> {
    const { data, error } = await this.client.functions.invoke<{ created: boolean }>('fihnec-crear-usuario', { body: user });
    if (error) {
      // La función devuelve el motivo en el cuerpo de la respuesta de error.
      const detail = await (error.context as Response | undefined)?.json?.().catch(() => null);
      throw new Error(detail?.message ?? 'No se pudo contactar la función de creación de usuarios.');
    }
    return data!;
  }

  people(orgId: string) {
    return this.rows<Person>('persona', { org_id: orgId }, ['nombre', 'persona_id']);
  }

  members(orgId: string) {
    return this.rows<Member>('miembro_org', { org_id: orgId }, ['miembro_id']);
  }

  async insert<T>(table: string, values: Row): Promise<T> {
    return result<T>(this.client.from('fihnec_' + table).insert(values).select().single());
  }

  async update<T>(table: string, values: Row, key: Filters): Promise<T> {
    return result<T>(this.client.from('fihnec_' + table).update(values).match(key).select().single());
  }

  async upsert<T>(table: string, values: Row | Row[], onConflict: string): Promise<T[]> {
    return result<T[]>(this.client.from('fihnec_' + table).upsert(values, { onConflict }).select());
  }

  async team(event: EventRecord): Promise<Team> {
    const key = { org_id: event.org_id, id_evento: event.id_evento };
    const [visits, people, roles] = await Promise.all([
      this.rows<{ organizacion_visitante: string; org_visitante_id: string | null }>('visita_servicio', key, ['id_evento']),
      this.rows<Team['people'][number]>('visita_persona', key, ['numero_persona']),
      this.rows<Team['roles'][number]>('visita_funcion', key, ['funcion'])
    ]);
    return { chapter: visits[0]?.organizacion_visitante ?? '', chapterId: visits[0]?.org_visitante_id ?? null, host: event.maestro_ceremonias_id ?? '', people, roles };
  }

  organizationCatalog() {
    return result<{ org_id: string; nombre: string }[]>(this.client.rpc('fihnec_catalogo_organizaciones'));
  }

  async posterUrl(path: string): Promise<string> {
    const data = await result<{ signedUrl: string }>(this.client.storage.from('fihnec-pancartas').createSignedUrl(path, 3600));
    return data.signedUrl;
  }

  async uploadPoster(event: EventRecord, file: File): Promise<string> {
    const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const extension = extensions[file.type];
    if (!extension || file.size > 10 * 1024 * 1024) throw new Error('Elige un archivo JPG, PNG o WebP de hasta 10 MB.');
    const storage = this.client.storage.from('fihnec-pancartas');
    const path = `${event.org_id}/${event.id_evento}/${crypto.randomUUID()}.${extension}`;
    await result(storage.upload(path, file, { contentType: file.type }));
    try {
      await this.update('evento', { imagen_promo: path }, { org_id: event.org_id, id_evento: event.id_evento });
    } catch (error) {
      await storage.remove([path]).catch(() => undefined);
      throw error;
    }
    return path;
  }
}
