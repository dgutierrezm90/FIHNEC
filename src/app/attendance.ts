import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { AttendanceMark, Database, dateLabel, errorText, EventRecord, Member, money, nextMeeting, normalized,
  MEMBER_STATES, Organization, Person, result, STATE_LABEL, Team, toInstant } from './data';
import { ExportReport, Report } from './reports';
import { ServiceTeam, teamNotes } from './team';
import { Sync } from './sync';
import { applyFilters, Filter, filterNotes, Filters, FilterValues } from './filters';

interface AttendanceRow { person: Person; member?: Member; mark: AttendanceMark }

const emptyMark = { asiste: false, cena: false, primera_vez: false };
const markFields = [['asiste','Asiste'], ['cena','Cena'], ['primera_vez','Primera vez']] as const;

@Component({
  selector: 'fihnec-attendance',
  imports: [FormsModule, ButtonDirective, InputText, ServiceTeam, ExportReport, Filters],
  template: `
    <div class="page-heading"><h1>Asistencia</h1>
      <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="toggleHistory()">{{history() ? 'Reunión vigente' : 'Historial'}}</button>
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (loading()) { <p class="alert" role="status">Cargando reuniones y miembros…</p> }
    @else if (!loaded()) { <button pButton type="button" (click)="load()">Reintentar</button> }
    @else {
      @if (history()) {
        <section class="surface history">
          <h2>Historial de reuniones</h2>
          <p class="muted">{{realized()}} reuniones registradas como realizadas.</p>
          <ul class="history-list">
            @for (item of events(); track item.id_evento) {
              <li><button class="history-link" type="button" [disabled]="busy()" (click)="select(item); history.set(false)">
                <strong>Evento n.º {{item.numero_evento}}</strong>
                <span>{{date(item.fecha_evento)}}</span><span class="status">{{states[item.estado]}}</span>
              </button></li>
            } @empty { <li class="muted">Todavía no hay reuniones registradas.</li> }
          </ul>
          <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="select(current()); history.set(false)">Volver a la vigente</button>
        </section>
      }
      @if (event(); as meeting) {
        <div class="event-strip">
          <div><h2 class="numbered">Reunión n.º <strong>{{meeting.numero_evento}}</strong></h2>
            <p>{{date(meeting.fecha_evento)}}</p>
            @if (meeting.apertura) { <p class="muted">Apertura {{date(meeting.apertura)}}</p> }
          </div><span class="status" [class.good]="meeting.estado === 'abierto'">{{states[meeting.estado]}}</span>
        </div>
        <div class="stats"><span><strong>{{totals().asiste}}</strong> presentes</span>
          <span><strong>{{totals().cena}}</strong> cenas</span><span><strong>{{totals().primera_vez}}</strong> primera vez</span></div>
        <p class="alert">{{dinnerSummary()}}</p>
        <div class="toolbar">
          <input pInputText type="search" class="search" aria-label="Buscar por nombre o celular"
            placeholder="Buscar por nombre o celular" [ngModel]="search()" (ngModelChange)="search.set($event)">
          <span class="spacer"></span>
          @if (meeting.estado === 'abierto') {
            <button pButton type="button" [disabled]="busy()" (click)="visitor.set(!visitor())">Registrar visitante</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="closeConfirm.set(!closeConfirm())">Cerrar reunión</button>
          } @else if (meeting.estado === 'programado') {
            <button pButton type="button" [disabled]="busy()" (click)="open()">Abrir reunión</button>
          }
          <fihnec-export [report]="report()" />
        </div>
        <fihnec-filters [filters]="filters" [(values)]="filterValues" [shown]="visible().length" [total]="rows().length" />
        @if (closeConfirm() && meeting.estado === 'abierto') {
          <div class="alert actions"><span>Al cerrar, la asistencia queda disponible para consulta.</span>
            <button pButton type="button" [disabled]="busy()" (click)="close()">Confirmar cierre</button>
            <button pButton type="button" severity="secondary" (click)="closeConfirm.set(false)">Volver</button>
          </div>
        }
        @if (visitor() && meeting.estado === 'abierto') {
          <form class="surface form-grid inline-form" (ngSubmit)="registerVisitor()" #form="ngForm">
            <h2 class="full">Registrar visitante</h2>
            <label class="full">Buscar en el registro
              <select name="person" [(ngModel)]="existing">
                <option value="">Visitante nuevo</option>
                @for (person of visitors(); track person.persona_id) { <option [value]="person.persona_id">{{person.nombre}} / {{person.celular}}</option> }
              </select>
            </label>
            @if (!existing) {
              <label>Nombre <input pInputText name="name" [(ngModel)]="visitorName" required maxlength="180"></label>
              <label>Celular (opcional) <input pInputText name="tel" type="tel" [(ngModel)]="visitorPhone" maxlength="35"></label>
            }
            <label class="check"><input type="checkbox" name="dinner" [(ngModel)]="visitorDinner"> Cena</label>
            <div class="actions full"><button pButton type="submit" [disabled]="form.invalid || busy()">Guardar asistencia</button>
              <button pButton type="button" severity="secondary" (click)="visitor.set(false)">Cancelar</button></div>
          </form>
        }
        @if (visible().length) {
          <div class="table-wrap desktop-only">
            <table><thead><tr><th scope="col">Nombre</th><th scope="col">Celular</th>
              @for (column of columns; track column[0]) { <th scope="col" class="center">{{column[1]}}</th> }
            </tr></thead><tbody>
              @for (row of visible(); track row.person.persona_id) {
                <tr><th scope="row">{{row.person.nombre}}</th><td>{{row.person.celular}}</td>
                  @for (column of columns; track column[0]) {
                    <td class="center"><label class="check center">
                      <input type="checkbox" #desk [checked]="row.mark[column[0]]" [disabled]="busy() || meeting.estado !== 'abierto'"
                        [attr.aria-label]="column[1] + ': ' + row.person.nombre" (change)="mark(row.person, column[0], desk)">
                    </label></td>
                  }
                </tr>
              }
            </tbody></table>
          </div>
          <ul class="mobile-only mobile-rows">
            @for (row of visible(); track row.person.persona_id) {
              <li><strong>{{row.person.nombre}}</strong><p class="muted">{{row.person.celular}}</p>
                <div class="actions">
                  @for (column of columns; track column[0]) {
                    <label class="check"><input type="checkbox" #mobile [checked]="row.mark[column[0]]"
                      [disabled]="busy() || meeting.estado !== 'abierto'" [attr.aria-label]="column[1] + ': ' + row.person.nombre"
                      (change)="mark(row.person, column[0], mobile)">{{column[1]}}</label>
                  }
                </div>
              </li>
            }
          </ul>
        } @else { <p class="alert">No hay personas que coincidan con la búsqueda y los filtros.</p> }
        @for (item of [meeting]; track item.id_evento) {
          <fihnec-team [event]="item" [people]="people()" [members]="members()" (changed)="team.set($event)" />
        }
      } @else {
        <section class="event-strip"><div><h2>Próxima reunión</h2><p class="muted">Selecciona la fecha y la hora para abrir la asistencia.</p></div></section>
        <form class="surface form-grid inline-form" (ngSubmit)="open()" #next="ngForm">
          <label>Fecha y hora de reunión <input pInputText type="datetime-local" name="time" [(ngModel)]="planned" required></label>
          <div class="actions"><button pButton type="submit" [disabled]="busy() || next.invalid">Abrir reunión</button></div>
        </form>
      }
    }
  `
})
export class Attendance implements OnInit {
  private readonly db = inject(Database);
  private readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly people = signal<Person[]>([]);
  readonly members = signal<Member[]>([]);
  readonly events = signal<EventRecord[]>([]);
  readonly event = signal<EventRecord | null>(null);
  readonly marks = signal<AttendanceMark[]>([]);
  readonly team = signal<Team | null>(null);
  readonly search = signal('');
  readonly history = signal(false);
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly visitor = signal(false);
  readonly closeConfirm = signal(false);
  readonly columns = markFields;
  readonly states = STATE_LABEL;
  readonly realized = computed(() => this.events().filter(event => event.estado === 'realizado').length);
  readonly current = computed(() => this.events().find(event => event.estado === 'abierto') ??
    [...this.events()].reverse().find(event => event.estado === 'programado') ?? null);
  readonly visitors = computed(() => {
    const members = new Set(this.members().map(member => member.miembro_id));
    return this.people().filter(person => !members.has(person.persona_id));
  });
  readonly filterValues = signal<FilterValues>({});
  readonly filters: Filter<AttendanceRow>[] = [
    { key: 'marca', label: 'Marca', options: [['asiste','Presentes'], ['falta','Sin marcar'], ['cena','Cenan'], ['primera_vez','Primera vez']],
      test: ({ mark }, value) => value === 'falta' ? !mark.asiste : mark[value as keyof typeof emptyMark] },
    { key: 'quien', label: 'Quiénes', options: [['miembro','Miembros'], ['visitante','Visitantes']],
      test: ({ member }, value) => !!member === (value === 'miembro') },
    { key: 'tipo', label: 'Tipo', options: [...MEMBER_STATES, ['sin','Sin clasificar']],
      test: ({ member }, value) => !!member && (member.tipo_estado ?? 'sin') === value }
  ];
  readonly rows = computed<AttendanceRow[]>(() => {
    const marks = new Map(this.marks().map(mark => [mark.persona_id, mark]));
    const members = new Map(this.members().map(member => [member.miembro_id, member]));
    const upcoming = this.event()?.estado !== 'realizado';
    return this.people().filter(person => marks.has(person.persona_id) || (upcoming && members.get(person.persona_id)?.activo))
      .map(person => ({ person, member: members.get(person.persona_id),
        mark: marks.get(person.persona_id) ?? { persona_id: person.persona_id, ...emptyMark } }));
  });
  readonly visible = computed(() => {
    const term = normalized(this.search());
    const found = this.rows().filter(({ person }) => normalized(person.nombre).includes(term) || person.celular?.includes(term));
    return applyFilters(found, this.filters, this.filterValues());
  });
  readonly totals = computed(() => this.marks().reduce((total, mark) => ({
    asiste: total.asiste + Number(mark.asiste), cena: total.cena + Number(mark.cena),
    primera_vez: total.primera_vez + Number(mark.primera_vez)
  }), { asiste: 0, cena: 0, primera_vez: 0 }));
  readonly dinnerSummary = computed(() => {
    const price = this.event()?.precio_cena ?? this.org().precio_cena;
    const dinners = this.totals().cena;
    return price === null
      ? 'Define el precio de la cena en Configuración para calcular el pago de alimentos.'
      : 'Alimentos a pagar: ' + money(dinners * price) + ' (' + dinners + (dinners === 1 ? ' cena a ' : ' cenas a ') + money(price) + ').';
  });
  readonly report = computed<Report>(() => ({
    title: 'Asistencia',
    chapter: this.org().nombre,
    period: 'Evento n.º ' + (this.event()?.numero_evento ?? '') + ' / ' + this.date(this.event()?.fecha_evento ?? null),
    notes: [
      'Apertura: ' + this.date(this.event()?.apertura ?? null),
      ...teamNotes(this.team(), this.people()),
      this.dinnerSummary(),
      ...filterNotes(this.filters, this.filterValues()),
      `Resultados filtrados: ${this.visible().filter(row => row.mark.asiste).length} presentes, ${this.visible().filter(row => row.mark.cena).length} cenas y ${this.visible().filter(row => row.mark.primera_vez).length} primeras visitas.`
    ],
    columns: ['Nombre', 'Asiste', 'Cena', 'Primera vez'],
    rows: this.visible().map(({ person, mark }) => [person.nombre, ...markFields.map(([key]) => mark[key] ? 'Sí' : 'No')])
  }));
  planned = '';
  existing = '';
  visitorName = '';
  visitorPhone = '';
  visitorDinner = false;

  ngOnInit() { this.planned = nextMeeting(this.org()); void this.load(); }
  date(value: string | null) { return dateLabel(value, this.org().zona_horaria); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const org = this.org().org_id;
      const [people, members, events] = await Promise.all([
        this.db.people(org), this.db.members(org),
        this.db.rows<EventRecord>('evento', { org_id: org, tipo: 'reunion' }, ['fecha_evento','id_evento'], false)
      ]);
      this.people.set(people);
      this.members.set(members);
      this.events.set(events);
      await this.select(this.current());
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  async select(event: EventRecord | null) {
    if (this.busy()) return;
    await this.perform(async () => {
      const marks = event ? await this.db.rows<AttendanceMark>('miembro_asistencia', this.key(event), ['persona_id']) : [];
      this.marks.set(marks);
      if (this.event()?.id_evento !== event?.id_evento) this.team.set(null);
      this.event.set(event);
      this.visitor.set(false);
      this.closeConfirm.set(false);
    });
  }

  async toggleHistory() {
    if (this.history()) await this.select(this.current());
    this.history.update(value => !value);
  }

  async open() {
    await this.perform(async () => {
      const previous = this.event();
      const values = { estado: 'abierto', apertura: new Date().toISOString() };
      const event = previous?.estado === 'programado'
        ? await this.db.update<EventRecord>('evento', values, { ...this.key(previous), estado: 'programado' })
        : await this.db.insert<EventRecord>('evento', { ...values, org_id: this.org().org_id, tipo: 'reunion',
          fecha_evento: toInstant(this.planned, this.org().zona_horaria) });
      this.events.update(list => [event, ...list.filter(item => item.id_evento !== event.id_evento)]);
      this.event.set(event);
      this.notice.set('Reunión abierta.');
    });
  }

  async close() {
    const event = this.event();
    if (!event) return;
    await this.perform(async () => {
      const key = this.key(event);
      await this.sync.flush();
      if (this.sync.queue().some(change => change.kind !== 'persona' && change.key.id_evento === key.id_evento)) {
        throw new Error('Hay cambios de esta reunión sin enviar o por revisar. Resuélvelos antes de cerrarla.');
      }
      const response = await result<EventRecord | EventRecord[]>(this.db.client.rpc('fihnec_cerrar_reunion',
        { p_org_id: key.org_id, p_id_evento: key.id_evento }));
      const updated = Array.isArray(response) ? response[0] : response;
      if (!updated || updated.estado !== 'realizado') throw new Error('No se pudo confirmar el cierre de la reunión.');
      this.event.set(updated);
      this.events.update(list => list.map(item => item.id_evento === updated.id_evento ? updated : item));
      this.closeConfirm.set(false);
      this.visitor.set(false);
      this.marks.set(await this.db.rows<AttendanceMark>('miembro_asistencia', key, ['persona_id']));
      this.notice.set('Reunión cerrada.');
    });
  }

  async mark(person: Person, column: keyof typeof emptyMark, input: HTMLInputElement) {
    const event = this.event();
    if (event?.estado !== 'abierto' || this.busy()) return;
    const previous = this.marks().find(mark => mark.persona_id === person.persona_id);
    const checked = input.checked;
    const mark = { ...(previous ?? emptyMark), persona_id: person.persona_id, [column]: checked };
    if (column !== 'asiste' && checked) mark.asiste = true;
    if (column === 'asiste' && !checked) { mark.cena = false; mark.primera_vez = false; }
    input.checked = previous?.[column] ?? false;
    await this.perform(() => this.saveMark(event, mark, previous));
  }

  async registerVisitor() {
    const event = this.event();
    if (event?.estado !== 'abierto') return;
    await this.perform(async () => {
      const org_id = this.org().org_id;
      let person = this.people().find(item => item.persona_id === this.existing);
      const isNew = !person;
      if (!person) {
        const nombre = this.visitorName.trim();
        const celular = this.visitorPhone.trim() || null;
        if (!nombre) throw new Error('Completa el nombre.');
        const row = { org_id, persona_id: crypto.randomUUID(), nombre, celular };
        person = await this.sync.record({ kind: 'persona', label: 'Nuevo visitante ' + nombre, row }) as unknown as Person;
        this.people.update(people => [...people, person!]);
        this.existing = person.persona_id;
      }
      const previous = this.marks().find(mark => mark.persona_id === person!.persona_id);
      // Una ficha recién creada no tiene visitas anteriores.
      const visits = !isNew && !previous ? await this.db.rows<AttendanceMark>('miembro_asistencia',
        { org_id, persona_id: person.persona_id, asiste: true }, ['id_evento']) : [];
      await this.saveMark(event, { persona_id: person.persona_id, asiste: true, cena: this.visitorDinner,
        primera_vez: previous?.primera_vez ?? !visits.length }, previous);
      this.existing = this.visitorName = this.visitorPhone = '';
      this.visitorDinner = false;
      this.visitor.set(false);
      this.notice.set('Visita registrada.');
    });
  }

  private key(event: EventRecord) { return { org_id: event.org_id, id_evento: event.id_evento }; }

  private async saveMark(event: EventRecord, mark: AttendanceMark, previous?: AttendanceMark) {
    const { persona_id } = mark;
    const only = ({ asiste, cena, primera_vez }: AttendanceMark) => ({ asiste, cena, primera_vez });
    const name = this.people().find(person => person.persona_id === persona_id)?.nombre ?? 'persona';
    const saved = await this.sync.record({
      kind: 'asistencia', label: 'Asistencia de ' + name + ', reunión n.º ' + event.numero_evento,
      key: { ...this.key(event), persona_id }, before: previous ? only(previous) : null, values: only(mark)
    }) as unknown as AttendanceMark;
    this.marks.update(items => [...items.filter(item => item.persona_id !== persona_id), saved]);
  }

  private async perform(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try { await action(); }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
