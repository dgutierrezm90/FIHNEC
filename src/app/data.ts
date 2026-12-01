import { Injectable, signal } from '@angular/core';
import { createClient, Session } from '@supabase/supabase-js';
import { Temporal } from '@js-temporal/polyfill';
import { runtimeConfig } from './runtime-config';
import { isTransient, KEYS, keepRow, Match, overlay, queued, readValue, recall, remember, Row as LocalRow, withTimeout, writeValue } from './local';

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
  capitulo_visitante?: string | null;
}

export type VisitDestination = Pick<Organization, 'org_id' | 'nombre' | 'zona_horaria' | 'tipo_id'>;

export interface ScheduledVisit {
  visita_id: string;
  capitulo: string;
  fecha_evento: string;
  zona_horaria: string;
  cantidad: number;
  personas: string[] | null;
  contacto_nombre: string | null;
  contacto_telefono: string | null;
  fecha_realizada: string | null;
  miembros_realizados: string[] | null;
}

export interface ReportMember { miembro_id: string; nombre: string }

export interface Raffle {
  org_id: string;
  rifa_id: string;
  premio: string;
  precio_numero: number;
  fecha_sorteo: string;
  foto: string;
}

export interface RaffleTicket {
  numero: number;
  nombre: string;
  telefono: string;
  pagado: boolean;
  pagado_en: string | null;
  revision: number;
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
// Meses del periodo que ya llegaron (el actual incluido): son los que se pueden deber.
export const dueMonths = (start: number, today: string) => PERIOD_MONTHS.filter(month =>
  periodYear(start, month) + '-' + String(month).padStart(2, '0') <= today.slice(0, 7));
export const periodStart = (today: string) => Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) >= 10 ? 0 : 1);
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
    if (/failed to fetch|networkerror|load failed|abort|timeout/i.test(message)) return 'No hay conexión. Esto necesita internet; vuelve a intentar cuando tengas señal.';
    if (/duplicate key/i.test(message)) return 'Ya existe un registro con esos datos. Actualiza la pantalla e inténtalo de nuevo.';
    return message;
  }
  return 'No se pudo completar la operación.';
}

type Filters = Match;
const NOT_SAVED = 'Sin conexión: esta información no se descargó en este equipo. Con internet, usa "Preparar para usar sin conexión".';
// La misma llave que usa supabase-js; permite abrir sin conexión aunque el token haya vencido.
const SESSION_KEY = 'sb-' + new URL(runtimeConfig.supabaseUrl).hostname.split('.')[0] + '-auth-token';

function storedSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return saved?.user?.id && saved.refresh_token ? saved : null;
  } catch { return null; }
}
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
    auth: { flowType: 'pkce' },
    global: {
      // Sin red, el service worker responde 502/503/504 en lugar de fallar: se trata como falta de conexión.
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        if ([502, 503, 504].includes(response.status)) throw new TypeError('Failed to fetch');
        return response;
      }
    }
  });
  readonly session = signal<Session | null>(null);
  readonly recovery = signal(false);
  // Hay señal según el navegador, pero el servidor no responde.
  readonly unreachable = signal(false);
  private slowUntil = 0;
  readonly ready: Promise<void>;

  constructor() {
    this.client.auth.onAuthStateChange((event, session) => {
      this.session.set(session ?? (event === 'SIGNED_OUT' ? null : storedSession()));
      if (event === 'PASSWORD_RECOVERY') this.recovery.set(true);
      if (event === 'SIGNED_OUT') this.recovery.set(false);
    });
    const saved = storedSession();
    if (saved && !navigator.onLine) {
      this.session.set(saved);
      this.ready = Promise.resolve();
    } else {
      this.ready = withTimeout(this.client.auth.getSession(), 5000)
        .then(({ data }) => { this.session.set(data.session ?? storedSession()); },
          () => { this.session.set(storedSession()); });
    }
  }

  // Con conexión lee del servidor y guarda una copia; sin conexión usa la copia.
  // strict: falla en lugar de usar la copia (para preparar el equipo).
  async rows<T>(table: string, filters: Filters, order: string[], ascending = true, strict = false): Promise<T[]> {
    if (!(table in KEYS)) return this.fetchRows<T>(table, filters, order, ascending);
    const user = this.session()?.user.id;
    // Justo después de un fallo se usa la copia sin hacer esperar a cada consulta.
    let rows = !strict && user && this.waiting() ? await recall(user, table, filters, order, ascending).catch(() => undefined) : undefined;
    if (!rows) {
      try {
        if (!navigator.onLine) throw new Error('sin conexión');
        rows = await withTimeout(this.fetchRows<LocalRow>(table, filters, order, ascending), strict ? 60_000 : 6000);
        this.reached();
        if (user) await remember(user, table, filters, rows).catch(error => { if (strict) throw error; });
      } catch (error) {
        if (!isTransient(error)) throw error;
        this.missed();
        if (strict || !user) throw error;
        rows = await recall(user, table, filters, order, ascending);
        if (!rows) throw new Error(NOT_SAVED);
      }
    }
    const changes = user ? await queued(user).catch(() => []) : [];
    return overlay(table, rows, changes, filters, order, ascending) as T[];
  }

  waiting() { return Date.now() < this.slowUntil; }
  reached() { this.slowUntil = 0; this.unreachable.set(false); }
  missed() {
    if (!navigator.onLine) return;
    this.slowUntil = Date.now() + 30_000;
    this.unreachable.set(true);
  }

  private async fetchRows<T>(table: string, filters: Filters, order: string[], ascending: boolean): Promise<T[]> {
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

  async organizations(globalAccess?: boolean, strict = false): Promise<{ organization: Organization; access: Access }[]> {
    const user = this.session()?.user.id;
    if (!user) return [];
    const [access, organizations, global] = await Promise.all([
      this.rows<Access>('sys_usuario_org', { usuario: user, activo: true }, ['org_id'], true, strict),
      this.rows<Organization>('organizacion', {}, ['nombre', 'org_id'], true, strict),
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
    return this.remembered('admin_global', () => result<boolean>(this.client.rpc('fihnec_es_admin_global')));
  }

  private async remembered<T>(name: string, query: () => Promise<T>): Promise<T> {
    const key = this.session()?.user.id + '|' + name;
    if (this.waiting()) {
      const quick = await readValue<T>(key).catch(() => undefined);
      if (quick !== undefined) return quick;
    }
    try {
      if (!navigator.onLine) throw new Error('sin conexión');
      const value = await withTimeout(query(), 6000);
      this.reached();
      await writeValue(key, value).catch(() => undefined);
      return value;
    } catch (error) {
      if (!isTransient(error)) throw error;
      this.missed();
      const saved = await readValue<T>(key).catch(() => undefined);
      if (saved === undefined) throw new Error(NOT_SAVED);
      return saved;
    }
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

  people(orgId: string, strict = false) {
    return this.rows<Person>('persona', { org_id: orgId }, ['nombre', 'persona_id'], true, strict);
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
    return this.remembered('catalogo', () => result<{ org_id: string; nombre: string }[]>(this.client.rpc('fihnec_catalogo_organizaciones')));
  }

  visitDestinations(orgId: string) {
    return result<VisitDestination[]>(this.client.rpc('fihnec_destinos_visita', { p_org_id: orgId }));
  }

  scheduledVisits(orgId: string, incoming: boolean) {
    return result<ScheduledVisit[]>(this.client.rpc('fihnec_visitas_programadas', { p_org_id: orgId, p_recibidas: incoming }));
  }

  reportMembers(orgId: string) {
    return result<ReportMember[]>(this.client.rpc('fihnec_miembros_reportes', { p_org_id: orgId }));
  }

  confirmVisit(orgId: string, visit: ScheduledVisit, date: string, members: string[] | null) {
    return result(this.client.rpc('fihnec_confirmar_visita', {
      p_org_id: orgId, p_visita_id: visit.visita_id, p_fecha: date, p_miembros: members,
      p_fecha_anterior: visit.fecha_realizada ?? null, p_miembros_anteriores: visit.miembros_realizados ?? []
    }));
  }

  scheduleVisit(orgId: string, destination: string, date: string, people: string[], contact: { name: string; phone: string }) {
    return result(this.client.rpc('fihnec_programar_visita', {
      p_org_id: orgId, p_destino: destination, p_fecha: date, p_personas: people,
      p_contacto_nombre: contact.name, p_contacto_telefono: contact.phone
    }));
  }

  cancelVisit(orgId: string, visitId: string) {
    return result(this.client.rpc('fihnec_cancelar_visita', { p_org_id: orgId, p_visita_id: visitId }));
  }

  updateVisitPeople(orgId: string, visitId: string, people: string[], previous: string[]) {
    return result(this.client.rpc('fihnec_actualizar_personas_visita', {
      p_org_id: orgId, p_visita_id: visitId, p_personas: people, p_anteriores: previous
    }));
  }

  async cacheMeeting(meeting: EventRecord) {
    const user = this.session()?.user.id;
    if (user) await keepRow(user, 'evento', { ...meeting }).catch(() => undefined);
  }

  async createRaffle(raffle: Omit<Raffle, 'foto'>, file: File) {
    const storage = this.client.storage.from('fihnec-rifas');
    const photo = `${raffle.org_id}/${raffle.rifa_id}/premio.${this.imageExtension(file)}`;
    let uploaded = false;
    try {
      await result(storage.upload(photo, file, { contentType: file.type, upsert: true }));
      uploaded = true;
      return await this.insert<Raffle>('rifa', { ...raffle, foto: photo });
    } catch (error) {
      // Si el servidor guardó la rifa pero se perdió la respuesta, recupera el mismo borrador.
      const saved = await result<Raffle | null>(this.client.from('fihnec_rifa').select('*')
        .match({ org_id: raffle.org_id, rifa_id: raffle.rifa_id }).maybeSingle()).catch(() => null);
      if (saved) return saved;
      const code = (error as { code?: string } | null)?.code ?? '';
      if (uploaded && /^(22|23|42)[A-Z0-9]{3}$/.test(code)) await storage.remove([photo]).catch(() => undefined);
      throw error;
    }
  }

  rafflePhoto(path: string) { return this.signedImageUrl('fihnec-rifas', path); }
  posterUrl(path: string) { return this.signedImageUrl('fihnec-pancartas', path); }

  private async signedImageUrl(bucket: string, path: string): Promise<string> {
    const data = await result<{ signedUrl: string }>(this.client.storage.from(bucket).createSignedUrl(path, 3600));
    return data.signedUrl;
  }

  private imageExtension(file: File) {
    const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const extension = extensions[file.type];
    if (!extension || file.size > 10 * 1024 * 1024) throw new Error('Elige un archivo JPG, PNG o WebP de hasta 10 MB.');
    return extension;
  }

  async uploadPoster(event: EventRecord, file: File): Promise<string> {
    const extension = this.imageExtension(file);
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
