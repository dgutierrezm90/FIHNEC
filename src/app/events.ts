import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, dateLabel, errorText, EventRecord, localDate, localDateTime, Member, money, normalized, Organization,
  Person, Registration, STATE_LABEL, toInstant } from './data';
import { ExportReport, Report } from './reports';
import { Participants } from './participants';
import { Sync } from './sync';
import { applyFilters, Filter, filterNotes, Filters, FilterValues } from './filters';

const PAYMENT_METHODS = { sinpe: 'SINPE', efectivo: 'Efectivo', otro: 'Otro' } as const;

function emptyRegistration() {
  return { memberId: '', name: '', phone: '', tickets: 1, paid: 0, method: '' as '' | keyof typeof PAYMENT_METHODS,
    comments: '', externalMember: false, first: false };
}

@Component({
  selector: 'fihnec-events',
  imports: [FormsModule, ButtonDirective, InputText, Participants, ExportReport, Filters],
  template: `
    <div class="page-heading"><div>
        @if (event()) { <p class="eyebrow">Eventos especiales</p> }
        <h1>{{event()?.motivo || 'Eventos especiales'}}</h1>
      </div>
      <button pButton type="button" [disabled]="loading() || busy()" (click)="editEvent()">Nuevo evento</button>
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (loading()) { <p class="alert" role="status">Cargando eventos…</p> }
    @else if (!loaded()) { <button pButton type="button" (click)="load()">Reintentar</button> }
    @else {
      @if (events().length) {
        <div class="toolbar">
          <label class="event-select">Seleccionar evento
            <select [ngModel]="event()?.id_evento || ''" (ngModelChange)="pick($event)" [disabled]="busy()">
              @for (item of events(); track item.id_evento) {
                <option [value]="item.id_evento">N.º {{item.numero_evento}} / {{item.motivo}} / {{date(item.fecha_evento)}}</option>
              }
            </select>
          </label>
          <span class="muted">{{realized()}} realizados</span>
        </div>
      } @else if (!eventForm()) {
        <p class="alert">Todavía no hay eventos especiales. Crea uno para programarlo y registrar inscritos.</p>
      }
      @if (eventForm()) {
        <form class="surface form-grid inline-form" (ngSubmit)="saveEvent()" #plan="ngForm">
          <h2 class="full">{{editingId ? 'Editar evento' : 'Programar evento'}}</h2>
          <label>Motivo o nombre <input pInputText name="title" [(ngModel)]="title" required maxlength="180"></label>
          <label>Fecha y hora <input pInputText type="datetime-local" name="date" [(ngModel)]="planned" required></label>
          <label>Cupos disponibles <input pInputText type="number" name="capacity" [(ngModel)]="capacity" min="1" step="1" required></label>
          <label>Monto por persona <input pInputText type="number" name="fee" [(ngModel)]="fee" min="0" step="0.01" required></label>
          <label>Fecha límite de inscripción <input pInputText type="date" name="deadline" [(ngModel)]="deadline"></label>
          <div class="actions full"><button pButton type="submit" [disabled]="plan.invalid || busy()">Guardar evento</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="eventForm.set(false)">Cancelar</button></div>
        </form>
      }
      @if (event(); as selected) {
        <div class="event-top">
          <section class="card" aria-label="Resumen del evento">
            <div class="subheading">
              <p><strong>Evento n.º {{selected.numero_evento}}</strong> · {{date(selected.fecha_evento)}}</p>
              <span class="status" [class.good]="selected.estado === 'abierto'" [class.due]="full()">{{full() ? 'Completo' : states[selected.estado]}}</span>
            </div>
            @if (selected.fecha_limite) { <p class="muted">Inscripción hasta el {{selected.fecha_limite}}</p> }
            <p class="quota"><strong>{{tickets()}}</strong> de {{selected.cupos}} cupos · {{(selected.cupos ?? 0) - tickets()}} disponibles</p>
            <progress [value]="tickets()" [max]="selected.cupos || 1" aria-label="Cupos ocupados"></progress>
            <p class="muted">{{registrations().length}} inscritos · {{paidCount()}} pagados · {{arrivedCount()}} ingresaron</p>
          </section>
          <aside class="poster" aria-label="Anuncio del evento">
            @if (poster(); as image) { <img class="poster-image" [src]="image" [alt]="'Pancarta de ' + selected.motivo"> }
            @else { <img class="brand-logo" src="/fihnec-logo.png" alt="Emblema de FIHNEC" width="44" height="44"> }
            <h2>{{selected.motivo}}</h2><p>{{date(selected.fecha_evento)}}</p><p>{{org().nombre}}</p>
            @if (poster()) {
              <div class="actions">
                <button pButton type="button" [disabled]="busy()" (click)="share()">Compartir pancarta</button>
                <button pButton type="button" [disabled]="busy()" (click)="downloadPoster()">Descargar</button>
              </div>
            }
          </aside>
        </div>
        @if (selected.monto_persona === null) {
          <p class="alert">Este evento no tiene monto por persona. Edítalo para calcular totales y saldos.</p>
        } @else {
          <p class="alert">Entrada: {{amount(selected.monto_persona)}}. Esperado: {{amount(expected())}}.
            Recaudado: {{amount(collected())}}. Saldo pendiente: {{amount(pending())}}.</p>
        }
        <div class="tabs" aria-label="Vistas del evento">
          <button type="button" [attr.aria-pressed]="view() === 'detail'" (click)="view.set('detail')">Detalle</button>
          <button type="button" [attr.aria-pressed]="view() === 'list'" (click)="view.set('list')">Levantamiento</button>
          <button type="button" [attr.aria-pressed]="view() === 'entry'" (click)="view.set('entry')">Ingreso</button>
        </div>
        <div>
          <div>
            @if (view() === 'detail') {
              <div class="actions">
                <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editEvent(selected)">Editar evento</button>
                @if (selected.estado === 'programado') {
                  <button pButton type="button" [disabled]="busy()" (click)="changeState('abierto')">Abrir evento</button>
                  <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="changeState('cancelado')">Cancelar evento</button>
                } @else if (selected.estado === 'abierto') {
                  <button pButton type="button" [disabled]="busy()" (click)="changeState('realizado')">Cerrar evento</button>
                }
              </div>
              <div class="surface inline-form">
                <label>Pancarta del evento
                  <input class="file-field" #file type="file" accept="image/png,image/jpeg,image/webp"
                    [disabled]="busy()" (change)="upload(file)">
                </label>
                <p class="muted">JPG, PNG o WebP, hasta 10 MB.</p>
              </div>
            } @else {
              <div class="toolbar">
                <input pInputText type="search" class="search" aria-label="Buscar inscrito" placeholder="Buscar inscrito"
                  [ngModel]="search()" (ngModelChange)="search.set($event)">
                <span class="spacer"></span>
                @if (view() === 'list' && mayRegister()) {
                  <button pButton type="button" [disabled]="busy()" (click)="openRegistration()">Inscribir</button>
                }
                <fihnec-export [report]="report()" />
              </div>
              <fihnec-filters [filters]="filters()" [(values)]="filterValues" [shown]="visible().length" [total]="registrations().length" />
              @if (editingRegistration() !== null && view() === 'list') {
                <form class="surface form-grid inline-form" (ngSubmit)="saveRegistrationForm()" #form="ngForm">
                  <h2 class="full">{{editingRegistration() ? 'Editar inscripción' : 'Inscribir persona'}}</h2>
                  <label>Vincular con un miembro
                    <select name="member" [ngModel]="draft.memberId" (ngModelChange)="selectMember($event)">
                      <option value="">Sin vincular</option>
                      @for (person of activePeople(); track person.persona_id) {
                        <option [value]="person.persona_id">{{person.nombre}}</option>
                      }
                    </select>
                  </label>
                  <label>Nombre <input pInputText name="guest" [(ngModel)]="draft.name" [readonly]="!!draft.memberId" required maxlength="180"></label>
                  <label>Teléfono <input pInputText type="tel" name="phone" [(ngModel)]="draft.phone" maxlength="35"></label>
                  <label>Cantidad de entradas <input pInputText type="number" name="tickets" [(ngModel)]="draft.tickets" min="1" max="100" step="1" required></label>
                  @if (selected.monto_persona !== null) {
                    <label>Total abonado <input pInputText type="number" name="paid" [(ngModel)]="draft.paid" min="0" step="0.01" required>
                      <span class="muted">Total a pagar: {{amount((draft.tickets || 0) * selected.monto_persona)}}</span>
                    </label>
                    <label>Forma de pago
                      <select name="method" [(ngModel)]="draft.method">
                        <option value="">Sin indicar</option><option value="sinpe">SINPE</option>
                        <option value="efectivo">Efectivo</option><option value="otro">Otro</option>
                      </select>
                    </label>
                  }
                  <label class="full">Comentarios <input pInputText name="comments" [(ngModel)]="draft.comments" maxlength="500"></label>
                  <div class="actions full">
                    @if (!draft.memberId) {
                      <label class="check"><input type="checkbox" name="externalMember" [(ngModel)]="draft.externalMember"> Miembro de otra organización</label>
                    }
                    <label class="check"><input type="checkbox" name="first" [(ngModel)]="draft.first"> Primera vez</label>
                  </div>
                  <div class="actions full"><button pButton type="submit" [disabled]="form.invalid || busy()">Guardar inscripción</button>
                    <button pButton type="button" severity="secondary" (click)="editingRegistration.set(null)">Cancelar</button></div>
                </form>
              }
              @if (!visible().length) { <p class="alert">No hay inscritos que coincidan con esta selección.</p> }
              @else {
                <ul class="mobile-rows admin-list">
                  @for (item of visible(); track item.inscrito_id) {
                    <li>
                      <div><strong>{{item.nombre}}</strong>
                        <p class="muted">{{item.entradas}} {{item.entradas === 1 ? 'entrada' : 'entradas'}}
                          / {{item.miembro ? 'Miembro' : 'Visitante'}}
                          @if (item.telefono) { / {{item.telefono}} }
                          @if (item.primera_vez) { / Primera vez }
                        </p>
                        @if (selected.monto_persona !== null) {
                          <p class="muted">Abonado {{amount(item.abono)}} de {{amount(total(item))}} / saldo {{amount(balance(item))}}
                            @if (item.forma_pago) { / {{methods[item.forma_pago]}} }
                          </p>
                        }
                        @if (item.comentarios) { <p class="muted">{{item.comentarios}}</p> }
                        @if (item.ingreso_at) { <p class="muted">Ingresó {{date(item.ingreso_at)}}</p> }
                      </div>
                      <div class="actions">
                        <span class="status" [class.good]="item.ind_pago" [class.due]="!item.ind_pago">{{paymentStatus(item)}}</span>
                        @if (selected.monto_persona !== null && balance(item) > 0 && selected.estado !== 'cancelado') {
                          <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="settle(item)">Saldar</button>
                        }
                        @if (view() === 'list') {
                          @if (selected.estado !== 'cancelado') {
                            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="openRegistration(item)">Editar</button>
                          }
                        } @else {
                          <label class="check"><input type="checkbox" #desk [checked]="item.asiste" [disabled]="busy() || selected.estado !== 'abierto'"
                            [attr.aria-label]="'Ingresó: ' + item.nombre" (change)="arrive(item,desk)"> Ingresó</label>
                        }
                      </div>
                    </li>
                  }
                </ul>
              }
            }
          </div>
        </div>
        @for (item of [selected]; track item.id_evento) {
          <fihnec-participants [event]="item" [people]="people()" [members]="members()" (changed)="program.set($event)" />
        }
      }
    }
  `
})
export class Events implements OnInit {
  private readonly db = inject(Database);
  private readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly events = signal<EventRecord[]>([]);
  readonly event = signal<EventRecord | null>(null);
  readonly program = signal<string[]>([]);
  readonly registrations = signal<Registration[]>([]);
  readonly people = signal<Person[]>([]);
  readonly members = signal<Member[]>([]);
  readonly poster = signal('');
  readonly search = signal('');
  readonly view = signal<'detail' | 'list' | 'entry'>('list');
  readonly filterValues = signal<FilterValues>({});
  readonly eventForm = signal(false);
  // null: formulario cerrado; '': nueva inscripción; otro valor: inscripción en edición.
  readonly editingRegistration = signal<string | null>(null);
  readonly states = STATE_LABEL;
  readonly methods = PAYMENT_METHODS;
  readonly amount = money;
  readonly realized = computed(() => this.events().filter(event => event.estado === 'realizado').length);
  readonly tickets = computed(() => this.registrations().reduce((sum, item) => sum + item.entradas, 0));
  readonly full = computed(() => this.tickets() >= (this.event()?.cupos ?? Infinity));
  readonly mayRegister = computed(() => !this.full() && ['programado','abierto'].includes(this.event()?.estado ?? ''));
  readonly expected = computed(() => this.tickets() * Number(this.event()?.monto_persona ?? 0));
  readonly collected = computed(() => this.registrations().reduce((sum, item) => sum + Number(item.abono), 0));
  // Un abono de más en una inscripción no compensa la deuda de otra.
  readonly pending = computed(() => this.registrations().reduce((sum, item) => sum + this.balance(item), 0));
  readonly paidCount = computed(() => this.registrations().filter(item => item.ind_pago).length);
  readonly arrivedCount = computed(() => this.registrations().filter(item => item.asiste).length);
  readonly activePeople = computed(() => {
    const ids = new Set(this.members().filter(member => member.activo).map(member => member.miembro_id));
    return this.people().filter(person => ids.has(person.persona_id));
  });
  readonly filters = computed<Filter<Registration>[]>(() => {
    const filters: Filter<Registration>[] = [
      { key: 'pago', label: 'Pago', options: [['Pagado','Pagado'], ['Abono parcial','Abono parcial'], ['Pendiente','Pendiente']],
        test: (item, value) => this.paymentStatus(item) === value },
      { key: 'quien', label: 'Quiénes', options: [['miembro','Miembros'], ['visitante','Visitantes'], ['primera','Primera vez']],
        test: (item, value) => value === 'primera' ? item.primera_vez : item.miembro === (value === 'miembro') },
      { key: 'forma', label: 'Forma de pago', options: [...Object.entries(PAYMENT_METHODS), ['sin','Sin indicar']],
        test: (item, value) => (item.forma_pago ?? 'sin') === value }
    ];
    if (this.view() !== 'entry') return filters;
    return [{ key: 'ingreso', label: 'Ingreso', options: [['falta','Por ingresar'], ['listo','Ingresaron']],
      test: (item, value) => item.asiste === (value === 'listo') }, ...filters];
  });
  readonly visible = computed(() => {
    const term = normalized(this.search());
    const found = this.registrations().filter(item => normalized(item.nombre).includes(term) || item.telefono?.includes(term));
    return applyFilters(found, this.filters(), this.filterValues());
  });
  readonly report = computed<Report>(() => ({
    title: 'Eventos especiales',
    chapter: this.org().nombre,
    period: 'Evento n.º ' + (this.event()?.numero_evento ?? '') + ' / ' + (this.event()?.motivo ?? ''),
    landscape: true,
    notes: [
      'Fecha: ' + this.date(this.event()?.fecha_evento ?? null),
      ...this.program(),
      ...filterNotes(this.filters(), this.filterValues()),
      `Cupos: ${this.event()?.cupos ?? 0}. Entradas: ${this.tickets()}.`,
      `Esperado: ${money(this.expected())}. Recaudado: ${money(this.collected())}. Saldo pendiente: ${money(this.pending())}.`
    ],
    columns: ['Nombre','Teléfono','Entradas','Total','Abonado','Saldo','Pago','Forma','Comentarios','Ingresó'],
    rows: this.visible().map(item => [item.nombre, item.telefono ?? '', item.entradas, money(this.total(item)),
      money(Number(item.abono)), money(this.balance(item)), this.paymentStatus(item),
      item.forma_pago ? PAYMENT_METHODS[item.forma_pago] : '', item.comentarios ?? '', item.asiste ? 'Sí' : 'No'])
  }));
  editingId = '';
  title = '';
  planned = '';
  deadline = '';
  capacity: number | null = null;
  fee: number | null = null;
  draft = emptyRegistration();

  ngOnInit() { void this.load(); }
  date(value: string | null) { return dateLabel(value, this.org().zona_horaria); }
  total(item: Registration) { return item.entradas * Number(this.event()?.monto_persona ?? 0); }
  balance(item: Registration) { return Math.max(this.total(item) - Number(item.abono), 0); }
  paymentStatus(item: Registration) { return item.ind_pago ? 'Pagado' : Number(item.abono) > 0 ? 'Abono parcial' : 'Pendiente'; }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const org = this.org().org_id;
      const [events, people, members] = await Promise.all([
        this.db.rows<EventRecord>('evento', { org_id: org, tipo: 'especial' }, ['fecha_evento','id_evento'], false),
        this.db.people(org), this.db.members(org)
      ]);
      this.events.set(events);
      this.people.set(people);
      this.members.set(members);
      const selected = events.find(event => event.estado === 'abierto') ??
        [...events].reverse().find(event => event.estado === 'programado') ?? events[0];
      if (selected) await this.loadEvent(selected);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  async pick(id: string) {
    const event = this.events().find(item => item.id_evento === id);
    if (!event) return;
    await this.perform(async () => { this.eventForm.set(false); await this.loadEvent(event); });
  }

  private async loadEvent(event: EventRecord) {
    const registrations = await this.db.rows<Registration>('evento_inscrito', this.key(event), ['nombre','inscrito_id']);
    this.registrations.set(registrations);
    if (this.event()?.id_evento !== event.id_evento) this.program.set([]);
    this.event.set(event);
    this.editingRegistration.set(null);
    this.poster.set('');
    if (event.imagen_promo && navigator.onLine) {
      try { this.poster.set(await this.db.posterUrl(event.imagen_promo)); }
      catch (error) { this.error.set(errorText(error)); }
    }
  }

  editEvent(event?: EventRecord) {
    this.editingId = event?.id_evento ?? '';
    this.title = event?.motivo ?? '';
    this.capacity = event?.cupos ?? null;
    this.fee = event?.monto_persona ?? null;
    this.deadline = event?.fecha_limite ?? '';
    this.planned = event ? localDateTime(event.fecha_evento, this.org().zona_horaria) : localDate(this.org().zona_horaria) + 'T18:30';
    this.eventForm.set(true);
  }

  async saveEvent() {
    const previous = this.events().find(item => item.id_evento === this.editingId);
    if (previous && previous.monto_persona !== null && previous.monto_persona !== this.fee &&
      !window.confirm('Cambiar el monto recalcula los saldos de los inscritos. Los abonos no cambian. ¿Continuar?')) return;
    await this.perform(async () => {
      const motivo = this.title.trim();
      if (!motivo || !this.capacity || !Number.isInteger(this.capacity)) throw new Error('Ingresa el motivo y una cantidad válida de cupos.');
      if (this.fee === null || this.fee < 0) throw new Error('Indica el monto por persona. Usa 0 si la entrada es gratuita.');
      const values = { motivo, cupos: this.capacity, monto_persona: this.fee, fecha_limite: this.deadline || null,
        fecha_evento: toInstant(this.planned, this.org().zona_horaria) };
      const org_id = this.org().org_id;
      const saved = this.editingId
        ? await this.db.update<EventRecord>('evento', values, { org_id, id_evento: this.editingId })
        : await this.db.insert<EventRecord>('evento', { ...values, org_id, tipo: 'especial' });
      this.store(saved);
      await this.loadEvent(saved);
      this.eventForm.set(false);
      this.view.set('detail');
      this.notice.set('Evento guardado.');
    });
  }

  async changeState(state: 'abierto' | 'realizado' | 'cancelado') {
    const event = this.event();
    if (!event) return;
    if (state !== 'abierto' && !window.confirm(state === 'realizado' ? '¿Cerrar este evento?' : '¿Cancelar este evento?')) return;
    await this.perform(async () => {
      const now = new Date().toISOString();
      const timing = state === 'abierto' ? { apertura: now } : state === 'realizado' ? { cierre: now } : {};
      const saved = await this.db.update<EventRecord>('evento', { estado: state, ...timing }, { ...this.key(event), estado: event.estado });
      this.store(saved);
      this.event.set(saved);
      this.notice.set('Estado actualizado.');
    });
  }

  openRegistration(item?: Registration) {
    this.draft = item ? {
      memberId: item.miembro_id ?? '', name: item.nombre, phone: item.telefono ?? '', tickets: item.entradas,
      paid: Number(item.abono), method: item.forma_pago ?? '', comments: item.comentarios ?? '',
      externalMember: item.miembro && !item.miembro_id, first: item.primera_vez
    } : emptyRegistration();
    this.editingRegistration.set(item?.inscrito_id ?? '');
  }

  selectMember(id: string) {
    const person = this.activePeople().find(item => item.persona_id === id);
    this.draft.memberId = id;
    this.draft.name = person?.nombre ?? '';
    this.draft.phone = person?.celular ?? '';
  }

  async saveRegistrationForm() {
    const event = this.event();
    const id = this.editingRegistration();
    if (!event || id === null) return;
    await this.perform(async () => {
      const draft = this.draft;
      const nombre = draft.name.trim();
      if (!nombre) throw new Error('Ingresa el nombre de la persona.');
      const others = this.registrations().filter(item => item.inscrito_id !== id).reduce((sum, item) => sum + item.entradas, 0);
      if (!Number.isInteger(draft.tickets) || draft.tickets < 1) throw new Error('Indica cuántas entradas lleva.');
      const previous = this.registrations().find(item => item.inscrito_id === id);
      if (draft.tickets > (previous?.entradas ?? 0) && others + draft.tickets > (event.cupos ?? Infinity)) {
        throw new Error('No hay suficientes cupos disponibles.');
      }
      const values = { nombre, miembro_id: draft.memberId || null, miembro: !!draft.memberId || draft.externalMember,
        primera_vez: draft.first, telefono: draft.phone.trim() || null, entradas: draft.tickets, abono: draft.paid ?? 0,
        forma_pago: draft.method || null, comentarios: draft.comments.trim() || null };
      const saved = id
        ? await this.db.update<Registration>('evento_inscrito', values, { ...this.key(event), inscrito_id: id })
        : await this.db.insert<Registration>('evento_inscrito', { ...this.key(event), ...values });
      this.registrations.update(list => [...list.filter(item => item.inscrito_id !== saved.inscrito_id), saved]
        .sort((a,b) => a.nombre.localeCompare(b.nombre,'es')));
      this.editingRegistration.set(null);
      this.notice.set('Inscripción guardada.');
    });
  }

  async settle(item: Registration) {
    if (!window.confirm('¿Registrar como pagado el saldo de ' + money(this.balance(item)) + ' de ' + item.nombre + '?')) return;
    await this.saveRegistration(item, { abono: this.total(item) });
  }

  async arrive(item: Registration, input: HTMLInputElement) {
    const event = this.event();
    const checked = input.checked;
    input.checked = item.asiste;
    if (!event) return;
    await this.perform(async () => {
      const saved = await this.sync.record({
        kind: 'ingreso', label: (checked ? 'Ingreso de ' : 'Anular ingreso de ') + item.nombre + ', evento n.º ' + event.numero_evento,
        key: { ...this.key(event), inscrito_id: item.inscrito_id }, before: item.ingreso_at,
        value: checked ? new Date().toISOString() : null
      });
      this.registrations.update(list => list.map(entry => entry.inscrito_id === item.inscrito_id ? { ...entry, ...saved } : entry));
    });
  }

  async upload(input: HTMLInputElement) {
    const event = this.event();
    const file = input.files?.[0];
    input.value = '';
    if (!event || !file) return;
    await this.perform(async () => {
      const path = await this.db.uploadPoster(event, file);
      this.poster.set(await this.db.posterUrl(path));
      const saved = { ...event, imagen_promo: path };
      this.store(saved);
      this.event.set(saved);
      this.notice.set('Pancarta actualizada.');
    });
  }

  async share() {
    const event = this.event();
    if (!event?.imagen_promo) return;
    await this.perform(async () => {
      const file = await this.posterFile(event);
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ title: event.motivo ?? 'FIHNEC', files: [file] }); }
        catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) this.saveFile(file); }
      } else { this.saveFile(file); }
    });
  }

  async downloadPoster() {
    const event = this.event();
    if (event?.imagen_promo) await this.perform(async () => this.saveFile(await this.posterFile(event)));
  }

  private async posterFile(event: EventRecord) {
    const url = await this.db.posterUrl(event.imagen_promo!);
    const response = await fetch(url);
    if (!response.ok) throw new Error('No se pudo descargar la pancarta.');
    const blob = await response.blob();
    return new File([blob], 'FIHNEC-evento-' + event.numero_evento + '.' + event.imagen_promo!.split('.').at(-1), { type: blob.type });
  }

  private saveFile(file: File) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  private key(event: EventRecord) { return { org_id: event.org_id, id_evento: event.id_evento }; }
  private store(event: EventRecord) {
    this.events.update(list => [event, ...list.filter(item => item.id_evento !== event.id_evento)]
      .sort((a,b) => Date.parse(b.fecha_evento) - Date.parse(a.fecha_evento)));
  }

  private async saveRegistration(item: Registration, values: Record<string, unknown>) {
    const event = this.event();
    if (!event) return;
    await this.perform(async () => {
      const saved = await this.db.update<Registration>('evento_inscrito', values,
        { ...this.key(event), inscrito_id: item.inscrito_id });
      this.registrations.update(list => list.map(entry => entry.inscrito_id === saved.inscrito_id ? saved : entry));
    });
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
