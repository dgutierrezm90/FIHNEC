import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { InputText } from 'primeng/inputtext';
import { Database, dateLabel, errorText, localDate, localDateTime, Organization, ReportMember, ScheduledVisit, toInstant, VisitDestination } from './data';
import { Sync } from './sync';

@Component({
  selector: 'fihnec-visits',
  imports: [FormsModule, ButtonDirective, DatePickerModule, InputText],
  styles: `
    .visit-calendar { display: grid; align-items: start; grid-template-columns: minmax(0, max-content) minmax(0, 1fr); gap: 1rem; }
    .visit-date { display: grid; place-items: center; position: relative; width: 100%; height: 100%; line-height: 1; white-space: nowrap; }
    .visit-dot { display: inline-block; flex: none; inline-size: .36em; block-size: .36em; border-radius: 1em; background: var(--good-ink); }
    .visit-dot.pending { inline-size: .65em; block-size: .24em; background: var(--ember); }
    .visit-date .visit-dot { position: absolute; left: 50%; bottom: .18em; transform: translateX(-50%); }
    .visit-legend { display: flex; flex-wrap: wrap; gap: .35rem .85rem; list-style: none; margin: .75rem 0 0; padding: 0; }
    .visit-legend li { display: inline-flex; align-items: center; gap: .35rem; }
    .status.pending { background: var(--ember-soft); color: var(--error-ink); }
    .visit-list { margin: 0; padding-left: 1.25rem; }
    @media (max-width: 800px) { .visit-calendar { grid-template-columns: minmax(0, 1fr); } }
  `,
  template: `
    <div class="page-heading"><div><h1>Visitas</h1><p class="muted">Agenda de coordinación de {{org().nombre}}.</p></div>
      @if (loaded()) {
        <button pButton type="button" [disabled]="busy() || editing() || !!confirming() || !sync.online() || !destinations().length" (click)="start()">Programar visita</button>
      }
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (!sync.online()) { <p class="alert">Conéctate a internet para consultar o programar visitas.</p> }
    @if (loading()) { <p class="alert" role="status">Cargando visitas…</p> }
    @else if (!loaded()) { <button pButton type="button" [disabled]="!sync.online()" (click)="load()">Reintentar</button> }
    @else {
      @if (!destinations().length) { <p class="alert">No hay otros capítulos ni avances disponibles.</p> }
      @if (editing()) {
        <form class="surface form-grid inline-form" (ngSubmit)="save()" #form="ngForm">
          @if (editingVisit(); as visit) {
            <div class="full"><h2 #editTitle tabindex="-1">Editar asistentes</h2><p>{{visit.capitulo}} · {{visitDate(visit)}}</p></div>
          } @else {
          <h2 class="full">Nueva visita</h2>
          <label>Capítulo o avance a visitar
            <select name="destination" [(ngModel)]="destination" required>
              <option value="">Selecciona el destino</option>
              @for (item of destinations(); track item.org_id) {
                <option [value]="item.org_id">{{item.nombre}} · {{item.tipo_id === 'avance' ? 'Avance' : 'Capítulo'}}</option>
              }
            </select>
          </label>
          <label>Fecha en el destino <input pInputText type="date" name="date" [(ngModel)]="plannedDay" required></label>
          <label>Hora en el destino <input pInputText type="time" name="time" [(ngModel)]="plannedTime" required></label>
          <label>Persona de contacto <input pInputText name="contactName" [(ngModel)]="contactName" maxlength="180" required></label>
          <label>Teléfono de contacto <input pInputText type="tel" name="contactPhone" [(ngModel)]="contactPhone" maxlength="35" required></label>
          }
          <div class="full"><h3>Asistentes ({{names.length}} de 10)</h3>
            <p class="muted">Puedes guardar la visita y completar después el mínimo de 2 asistentes.</p>
          </div>
          @for (name of names; track $index; let index = $index) {
            <label>Persona {{index + 1}} <input pInputText [name]="'person' + index" [(ngModel)]="names[index]" maxlength="180" required></label>
          }
          <div class="actions full">
            <button pButton type="button" severity="secondary" [disabled]="busy() || names.length >= 10" (click)="names.push('')">Agregar persona</button>
            <button pButton type="button" severity="secondary" [disabled]="busy() || !names.length" (click)="names.pop()">Quitar última persona</button>
          </div>
          <div class="actions full">
            <button pButton type="submit" [disabled]="form.invalid || busy() || !sync.online()">{{editingVisit() ? 'Guardar asistentes' : 'Guardar visita'}}</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editing.set(false)">Volver</button>
          </div>
        </form>
      }
      @if (confirming(); as visit) {
        <form class="surface form-grid inline-form" (ngSubmit)="saveConfirmedVisit(visit)" #confirmation="ngForm">
          <div class="full"><h2 #confirmationTitle tabindex="-1">{{visit.fecha_realizada ? 'Editar realización' : 'Confirmar visita realizada'}}</h2><p>{{visit.capitulo}}</p></div>
          <label>Fecha de realización <input pInputText type="date" name="actualDate" [(ngModel)]="actualDate" [attr.max]="todayAt(visit)" required></label>
          @if (!incoming()) {
            <label>Miembros que salieron
              <select name="actualMember" [ngModel]="''" (ngModelChange)="addMember($event)" [disabled]="actualMembers().length >= 10">
                <option value="">Agregar miembro</option>
                @for (member of availableMembers(); track member.miembro_id) { <option [value]="member.miembro_id">{{member.nombre}}</option> }
              </select>
            </label>
            <ul class="person-list full">
              @for (member of actualMembers(); track member.miembro_id) {
                <li class="person">{{member.nombre}}
                  <button pButton type="button" severity="secondary" [disabled]="busy()" [attr.aria-label]="'Quitar a ' + member.nombre" (click)="removeMember(member.miembro_id)">Quitar</button>
                </li>
              } @empty { <li class="muted">Agrega los miembros que asistieron para incluir sus salidas en los reportes.</li> }
            </ul>
          }
          <div class="actions full">
            <button pButton type="submit" [disabled]="confirmation.invalid || busy() || !sync.online()">Guardar realización</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="confirming.set(null)">Volver</button>
          </div>
        </form>
      }
      <div class="toolbar" role="group" aria-label="Dirección de las visitas">
        <button pButton type="button" [severity]="incoming() ? 'secondary' : undefined" [attr.aria-pressed]="!incoming()"
          [disabled]="busy() || editing() || !!confirming()" (click)="showIncoming(false)">Salientes</button>
        <button pButton type="button" [severity]="incoming() ? undefined : 'secondary'" [attr.aria-pressed]="incoming()"
          [disabled]="busy() || editing() || !!confirming()" (click)="showIncoming(true)">Recibidas</button>
        <button pButton type="button" severity="secondary" [disabled]="busy() || editing() || !!confirming() || !sync.online()" (click)="load()">Actualizar agenda</button>
      </div>
      <div class="visit-calendar">
        <section class="surface" aria-label="Calendario de visitas">
          <p-datepicker [ngModel]="selected()" (ngModelChange)="selected.set($event)" [inline]="true">
            <ng-template #date let-date>
              @let marker = dayMarker(date);
              <span class="visit-date" [attr.title]="marker === 'pending' ? 'Visita pendiente con menos de 2 asistentes' : marker === 'ready' ? 'Visita realizada o con lista completa' : null">
                {{date.day}}
                @if (marker) {
                  <span class="visit-dot" [class.pending]="marker === 'pending'" aria-hidden="true"></span>
                }
              </span>
            </ng-template>
          </p-datepicker>
          <ul class="visit-legend muted" aria-label="Marcas del calendario">
            <li><span class="visit-dot pending" aria-hidden="true"></span> Menos de 2 asistentes</li>
            <li><span class="visit-dot" aria-hidden="true"></span> Realizada o lista completa</li>
          </ul>
        </section>
        <section class="surface">
          <div class="toolbar"><h2>{{incoming() ? 'Visitas recibidas' : 'Visitas salientes'}}</h2>
            @if (selected()) { <button pButton type="button" severity="secondary" (click)="selected.set(null)">Ver todas</button> }
          </div>
          <ul class="person-list">
            @for (visit of visible(); track visit.visita_id) {
              <li class="person">
                <div><strong>{{visit.capitulo}}</strong><p>{{visitDate(visit)}}</p>
                  @if (visit.contacto_nombre) { <p class="muted">Contacto: {{visit.contacto_nombre}} · {{visit.contacto_telefono}}</p> }
                  @if (visit.fecha_realizada) {
                    <p><span class="status good">Realizada el {{completedDate(visit.fecha_realizada)}}</span></p>
                    @if (!incoming()) { <p class="muted">Miembros confirmados: {{visit.miembros_realizados?.length ?? 0}}</p> }
                  } @else { <p><span class="status" [class.pending]="visit.cantidad < 2" [class.good]="visit.cantidad >= 2">
                    {{visit.cantidad}} {{visit.cantidad === 1 ? 'asistente' : 'asistentes'}}@if (visit.cantidad < 2) { · Faltan asistentes }
                  </span></p> }
                  @if (visit.fecha_realizada && visit.personas?.length) { <p class="muted">Lista prevista</p> }
                  <ul class="visit-list">@for (name of visit.personas; track $index) { <li>{{name}}</li> }</ul>
                </div>
                <div class="actions">
                  @if (!incoming() || !visit.fecha_realizada) {
                    <button pButton type="button" severity="secondary" [disabled]="busy() || editing() || !!confirming() || !sync.online()"
                      (click)="startConfirmation(visit)">{{visit.fecha_realizada ? 'Editar realización' : 'Confirmar realizada'}}</button>
                  }
                  @if (!incoming() && !visit.fecha_realizada) {
                    <button pButton type="button" severity="secondary" [disabled]="busy() || editing() || !!confirming() || !sync.online()"
                      [attr.aria-label]="'Editar asistentes para ' + visit.capitulo + ' del ' + visitDate(visit)" (click)="editPeople(visit)">Editar asistentes</button>
                    <button pButton type="button" severity="secondary" [disabled]="busy() || editing() || !!confirming() || !sync.online()"
                      [attr.aria-label]="'Cancelar visita a ' + visit.capitulo + ' del ' + visitDate(visit)" (click)="cancel(visit)">Cancelar visita</button>
                  }
                </div>
              </li>
            } @empty { <li class="muted">{{selected() ? 'No hay visitas para el día elegido.' : 'Aún no hay visitas programadas.'}}</li> }
          </ul>
        </section>
      </div>
    }
  `
})
export class Visits implements OnInit {
  private readonly db = inject(Database);
  private readonly injector = inject(Injector);
  private readonly editTitle = viewChild<ElementRef<HTMLElement>>('editTitle');
  private readonly confirmationTitle = viewChild<ElementRef<HTMLElement>>('confirmationTitle');
  readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly destinations = signal<VisitDestination[]>([]);
  readonly visits = signal<ScheduledVisit[]>([]);
  readonly received = signal<ScheduledVisit[]>([]);
  readonly incoming = signal(false);
  private readonly agenda = computed(() => this.incoming() ? this.received() : this.visits());
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly editingVisit = signal<ScheduledVisit | null>(null);
  readonly confirming = signal<ScheduledVisit | null>(null);
  readonly members = signal<ReportMember[]>([]);
  readonly memberIds = signal<string[]>([]);
  readonly actualMembers = computed(() => this.members().filter(member => this.memberIds().includes(member.miembro_id)));
  readonly availableMembers = computed(() => this.members().filter(member => !this.memberIds().includes(member.miembro_id)));
  readonly error = signal('');
  readonly notice = signal('');
  readonly selected = signal<Date | null>(null);
  private readonly calendar = computed(() => {
    const days = new Map<string, ScheduledVisit[]>();
    for (const visit of this.agenda()) {
      const day = visit.fecha_realizada ?? localDateTime(visit.fecha_evento, visit.zona_horaria).slice(0, 10);
      const entries = days.get(day) ?? [];
      entries.push(visit);
      days.set(day, entries);
    }
    return days;
  });
  readonly visible = computed(() => {
    const day = this.selected();
    return day ? this.calendar().get(this.dayKey(day.getFullYear(), day.getMonth(), day.getDate())) ?? [] : this.agenda();
  });

  destination = '';
  plannedDay = '';
  plannedTime = '';
  contactName = '';
  contactPhone = '';
  actualDate = '';
  names: string[] = [];

  ngOnInit() { if (this.sync.online()) void this.load(); }

  visitDate(visit: ScheduledVisit) { return dateLabel(visit.fecha_evento, visit.zona_horaria); }
  todayAt(visit: ScheduledVisit) { return localDate(visit.zona_horaria); }
  completedDate(iso: string) { return new Date(iso + 'T00:00:00Z').toLocaleDateString('es-CR', { timeZone: 'UTC', dateStyle: 'medium' }); }

  dayMarker({ year, month, day }: { year: number; month: number; day: number }) {
    const visits = this.calendar().get(this.dayKey(year, month, day));
    return visits?.length ? (visits.some(visit => !visit.fecha_realizada && visit.cantidad < 2) ? 'pending' : 'ready') : '';
  }

  private dayKey(year: number, month: number, day: number) {
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const orgId = this.org().org_id;
      const [destinations, visits, received] = await Promise.all([
        this.db.visitDestinations(orgId), this.db.scheduledVisits(orgId, false), this.db.scheduledVisits(orgId, true)
      ]);
      this.destinations.set(destinations);
      this.visits.set(visits);
      this.received.set(received);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  showIncoming(incoming: boolean) {
    if (incoming !== this.incoming()) this.selected.set(null);
    this.incoming.set(incoming);
  }

  start() {
    const day = this.selected();
    this.incoming.set(false);
    this.destination = '';
    this.plannedDay = day ? this.dayKey(day.getFullYear(), day.getMonth(), day.getDate()) : '';
    this.plannedTime = '';
    this.contactName = this.contactPhone = '';
    this.names = [];
    this.editingVisit.set(null);
    this.editing.set(true);
  }

  editPeople(visit: ScheduledVisit) {
    this.names = [...(visit.personas ?? [])];
    this.editingVisit.set(visit);
    this.editing.set(true);
    afterNextRender(() => this.editTitle()?.nativeElement.focus(), { injector: this.injector });
  }

  async startConfirmation(visit: ScheduledVisit) {
    if (this.busy() || this.editing() || this.confirming()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      if (!this.incoming()) this.members.set(await this.db.reportMembers(this.org().org_id));
      this.memberIds.set(visit.miembros_realizados ?? []);
      const plannedDay = localDateTime(visit.fecha_evento, visit.zona_horaria).slice(0, 10);
      this.actualDate = visit.fecha_realizada ?? (plannedDay <= this.todayAt(visit) ? plannedDay : '');
      this.confirming.set(visit);
      afterNextRender(() => this.confirmationTitle()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }

  addMember(id: string) {
    if (id && this.memberIds().length < 10 && !this.memberIds().includes(id)) this.memberIds.update(ids => [...ids, id]);
  }

  removeMember(id: string) { this.memberIds.update(ids => ids.filter(member => member !== id)); }

  async saveConfirmedVisit(visit: ScheduledVisit) {
    if (this.busy()) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.actualDate) || this.actualDate > this.todayAt(visit)) {
      this.error.set('Indica una fecha de realización que no sea posterior a hoy.');
      return;
    }
    await this.change(async () => {
      await this.db.confirmVisit(this.org().org_id, visit, this.actualDate, this.incoming() ? null : this.memberIds());
      this.confirming.set(null);
      this.selected.set(null);
      this.notice.set('Visita realizada guardada para los reportes.');
    });
  }

  async save() {
    if (this.busy()) return;
    const names = this.names.map(name => name.trim());
    if (names.some(name => !name)) {
      this.error.set('Completa los nombres de los asistentes añadidos.');
      return;
    }
    const visit = this.editingVisit();
    if (visit) {
      await this.change(async () => {
        await this.db.updateVisitPeople(this.org().org_id, visit.visita_id, names, visit.personas ?? []);
        this.editing.set(false);
        this.notice.set('Lista de asistentes actualizada.');
      });
      return;
    }
    const destination = this.destinations().find(item => item.org_id === this.destination);
    const day = this.plannedDay;
    const time = this.plannedTime;
    const contact = { name: this.contactName.trim(), phone: this.contactPhone.trim() };
    if (!destination || !day || !time) {
      this.error.set('Completa el destino, la fecha y la hora.');
      return;
    }
    if (!contact.name || !/[0-9]/.test(contact.phone)) {
      this.error.set('Indica el nombre y teléfono de la persona de contacto.');
      return;
    }
    await this.change(async () => {
      const date = toInstant(day + 'T' + time, destination.zona_horaria);
      await this.db.scheduleVisit(this.org().org_id, destination.org_id, date, names, contact);
      const [year, month, dateOfMonth] = day.split('-').map(Number);
      this.selected.set(new Date(year, month - 1, dateOfMonth));
      this.editing.set(false);
      this.notice.set('Visita guardada en la agenda.');
    });
  }

  async cancel(visit: ScheduledVisit) {
    if (this.busy() || !window.confirm('¿Cancelar la visita a ' + visit.capitulo + ' del ' + this.visitDate(visit) + '?')) return;
    await this.change(async () => {
      await this.db.cancelVisit(this.org().org_id, visit.visita_id);
      this.visits.update(items => items.filter(item => item.visita_id !== visit.visita_id));
      this.notice.set('Visita cancelada.');
    });
  }

  private async change(action: () => Promise<void>) {
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      await action();
      await this.load();
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
