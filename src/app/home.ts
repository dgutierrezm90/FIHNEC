import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective } from 'primeng/button';
import { Access, AttendanceMark, Database, dateLabel, dueMonths, Enrollment, errorText, EventRecord, localDate, nextMeeting,
  Organization, Payment, periodStart, periodYear, Registration, toInstant } from './data';
import { Icon } from './icon';

interface Figure { value: string; label: string }

@Component({
  selector: 'fihnec-home',
  imports: [RouterLink, ButtonDirective, Icon],
  template: `
    <div class="page-heading"><div>
      <p class="eyebrow">{{greeting()}}</p>
      <h1>{{org().nombre}}</h1>
    </div></div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> <button pButton type="button" (click)="load()">Reintentar</button> }
    @if (loading()) { <p class="alert" role="status">Cargando el resumen…</p> }
    @else {
      @if (meetingsLoaded()) {
        <section class="hero">
          @if (meeting(); as item) {
            <p class="live">{{item.estado === 'abierto' ? 'Reunión abierta ahora' : 'Próxima reunión'}}</p>
            <h2>Reunión n.º {{item.numero_evento}}</h2>
            <p>{{date(item.fecha_evento)}}</p>
          } @else {
            <p class="live">Sin reunión abierta</p>
            <h2>Próxima reunión</h2>
            <p>{{date(suggested())}}</p>
          }
          <a pButton [routerLink]="link('asistencia')">{{meeting()?.estado === 'abierto' ? 'Tomar asistencia' : 'Ir a Asistencia'}}</a>
        </section>
      }
      @if (figures().length) {
        <div class="stats home-stats">
          @for (figure of figures(); track figure.label) { <span><strong>{{figure.value}}</strong> {{figure.label}}</span> }
        </div>
      }
      <h2 class="section-title">Accesos rápidos</h2>
      <ul class="shortcuts">
        @for (item of shortcuts(); track item.path) {
          <li><a class="card" [routerLink]="link(item.path)"><fihnec-icon [name]="item.path" />
            <span><strong>{{item.label}}</strong><small>{{item.detail}}</small></span></a></li>
        }
      </ul>
    }
  `
})
export class Home implements OnInit {
  private readonly db = inject(Database);
  readonly org = input.required<Organization>();
  readonly access = input.required<Access>();
  readonly loading = signal(true);
  readonly error = signal('');
  readonly meeting = signal<EventRecord | null>(null);
  readonly meetingsLoaded = signal(false);
  readonly special = signal<EventRecord | null>(null);
  readonly figures = signal<Figure[]>([]);
  readonly greeting = computed(() => {
    const data = this.db.session()?.user.user_metadata;
    const name = String(data?.['nombre'] ?? data?.['name'] ?? '').trim().split(/\s+/)[0];
    return name ? 'Hola, ' + name : 'Inicio';
  });
  readonly shortcuts = computed(() => {
    const access = this.access();
    return [
      { path: 'asistencia', label: 'Asistencia', detail: 'Marcar presentes y cenas', visible: true },
      { path: 'membresia', label: 'Membresía', detail: 'Cuotas y aporte nacional', visible: access.gestiona_membresia },
      { path: 'eventos', label: 'Eventos especiales', detail: this.special()?.motivo || 'Inscripción e ingreso',
        visible: access.gestiona_eventos || access.gestiona_membresia }
    ].filter(item => item.visible);
  });

  ngOnInit() { void this.load(); }
  date(value: string) { return dateLabel(value, this.org().zona_horaria); }
  suggested() { return toInstant(nextMeeting(this.org()), this.org().zona_horaria); }
  link(path: string) { return ['/org', this.org().org_id, path]; }

  // Cada bloque se carga aparte: si uno no está disponible (sin conexión), los demás se muestran.
  async load() {
    this.loading.set(true);
    this.error.set('');
    const access = this.access();
    const parts = await Promise.allSettled([
      this.meetingFigures(),
      access.gestiona_membresia ? this.membershipFigures() : Promise.resolve([]),
      access.gestiona_eventos || access.gestiona_membresia ? this.eventFigures() : Promise.resolve([])
    ]);
    this.figures.set(parts.flatMap(part => part.status === 'fulfilled' ? part.value : []));
    const failed = parts.find(part => part.status === 'rejected');
    // Sin señal ya lo avisa la barra de sincronización: no es un error.
    if (failed && navigator.onLine && !this.db.unreachable()) this.error.set('Parte del resumen no está disponible. ' + errorText(failed.reason));
    this.loading.set(false);
  }

  private async meetingFigures(): Promise<Figure[]> {
    const org_id = this.org().org_id;
    const events = await this.db.rows<EventRecord>('evento', { org_id, tipo: 'reunion' }, ['fecha_evento', 'id_evento'], false);
    const current = events.find(event => event.estado === 'abierto') ??
      [...events].reverse().find(event => event.estado === 'programado') ?? null;
    this.meeting.set(current);
    this.meetingsLoaded.set(true);
    if (current?.estado !== 'abierto') return [];
    const marks = await this.db.rows<AttendanceMark>('miembro_asistencia', { org_id, id_evento: current.id_evento }, ['persona_id']);
    return [
      { value: String(marks.filter(mark => mark.asiste).length), label: 'presentes' },
      { value: String(marks.filter(mark => mark.cena).length), label: 'cenas' }
    ];
  }

  private async membershipFigures(): Promise<Figure[]> {
    const org_id = this.org().org_id;
    const today = localDate(this.org().zona_horaria);
    const start = periodStart(today);
    const [enrollments, first, second] = await Promise.all([
      this.db.rows<Enrollment>('membresia_inscripcion', { org_id }, ['miembro_id']),
      this.db.rows<Payment>('membresia', { org_id, anio: start }, ['miembro_id', 'mes']),
      this.db.rows<Payment>('membresia', { org_id, anio: start + 1 }, ['miembro_id', 'mes'])
    ]);
    const paid = new Set([...first, ...second].filter(item => item.ind_pago).map(item => item.miembro_id + '/' + item.anio + '/' + item.mes));
    const members = enrollments.filter(item => item.activo);
    const upToDate = members.filter(({ miembro_id }) =>
      dueMonths(start, today).every(month => paid.has(miembro_id + '/' + periodYear(start, month) + '/' + month)));
    return members.length ? [{ value: upToDate.length + '/' + members.length, label: 'cuotas al día' }] : [];
  }

  private async eventFigures(): Promise<Figure[]> {
    const org_id = this.org().org_id;
    const events = await this.db.rows<EventRecord>('evento', { org_id, tipo: 'especial' }, ['fecha_evento', 'id_evento'], false);
    const next = events.find(event => event.estado === 'abierto') ??
      [...events].reverse().find(event => event.estado === 'programado') ?? null;
    this.special.set(next);
    if (!next) return [];
    const rows = await this.db.rows<Registration>('evento_inscrito', { org_id, id_evento: next.id_evento }, ['nombre', 'inscrito_id']);
    return [{ value: String(rows.reduce((sum, item) => sum + item.entradas, 0)), label: 'entradas del evento especial' }];
  }
}
