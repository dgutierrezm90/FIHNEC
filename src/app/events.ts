import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, dateLabel, errorText, EventRecord, localDate, localDateTime, Member, normalized, Organization,
  Person, Registration, STATE_LABEL, Team, toInstant } from './data';
import { ExportReport, Report } from './reports';
import { ServiceTeam, teamNotes } from './team';

@Component({
  selector: 'fihnec-events',
  imports: [FormsModule, ButtonDirective, InputText, ServiceTeam, ExportReport],
  template: `
    <div class="page-heading"><h1>Eventos especiales</h1>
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
          <div class="actions full"><button pButton type="submit" [disabled]="plan.invalid || busy()">Guardar evento</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="eventForm.set(false)">Cancelar</button></div>
        </form>
      }
      @if (event(); as selected) {
        <div class="event-strip">
          <div><h2>{{selected.motivo}}</h2><p>Evento n.º {{selected.numero_evento}} / {{date(selected.fecha_evento)}}</p></div>
          <span class="status" [class.good]="selected.estado === 'abierto'" [class.due]="full()">{{full() ? 'Completo' : states[selected.estado]}}</span>
        </div>
        <div class="stats">
          <span><strong>{{selected.cupos}}</strong> cupos</span><span><strong>{{registrations().length}}</strong> inscritos</span>
          <span><strong>{{paidCount()}}</strong> pagos</span><span><strong>{{arrivedCount()}}</strong> ingresaron</span>
        </div>
        <div class="tabs" aria-label="Vistas del evento">
          <button type="button" [attr.aria-pressed]="view() === 'detail'" (click)="view.set('detail')">Detalle</button>
          <button type="button" [attr.aria-pressed]="view() === 'list'" (click)="view.set('list')">Inscritos</button>
          <button type="button" [attr.aria-pressed]="view() === 'entry'" (click)="view.set('entry')">Ingreso</button>
        </div>
        <div class="event-grid">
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
                @if (view() === 'entry') {
                  <select aria-label="Filtrar por ingreso" [ngModel]="entryFilter()" (ngModelChange)="entryFilter.set($event)">
                    <option value="all">Todos</option><option value="waiting">Por ingresar</option><option value="arrived">Ingresaron</option>
                  </select>
                }
                <span class="spacer"></span>
                @if (view() === 'list' && mayRegister()) {
                  <button pButton type="button" [disabled]="busy()" (click)="enrolling.set(!enrolling())">Inscribir</button>
                }
                <fihnec-export [report]="report()" />
              </div>
              @if (enrolling() && view() === 'list' && mayRegister()) {
                <form class="surface form-grid inline-form" (ngSubmit)="enroll()" #form="ngForm">
                  <h2 class="full">Inscribir persona</h2>
                  <label>Vincular con un miembro
                    <select name="member" [(ngModel)]="attendeeId">
                      <option value="">Sin vincular</option>
                      @for (person of activePeople(); track person.persona_id) {
                        <option [value]="person.persona_id">{{person.nombre}}</option>
                      }
                    </select>
                  </label>
                  @if (!attendeeId) {
                    <label>Nombre <input pInputText name="guest" [(ngModel)]="attendeeName" required maxlength="180"></label>
                    <label class="check"><input type="checkbox" name="externalMember" [(ngModel)]="externalMember"> Miembro de otra organización</label>
                  }
                  <div class="actions">
                    <label class="check"><input type="checkbox" name="first" [(ngModel)]="first"> Primera vez</label>
                    <label class="check"><input type="checkbox" name="fee" [(ngModel)]="fee"> Entrada pagada</label>
                  </div>
                  <div class="actions full"><button pButton type="submit" [disabled]="form.invalid || busy()">Guardar inscripción</button>
                    <button pButton type="button" severity="secondary" (click)="enrolling.set(false)">Cancelar</button></div>
                </form>
              }
              @if (!visible().length) { <p class="alert">No hay inscritos que coincidan con esta selección.</p> }
              @else {
                <div class="table-wrap desktop-only"><table><thead><tr>
                  <th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col">Pago</th><th scope="col">Ingresó</th>
                </tr></thead><tbody>
                  @for (item of visible(); track item.inscrito_id) {
                    <tr><th scope="row">{{item.nombre}} @if (item.primera_vez) { <small class="muted">Primera vez</small> }</th>
                      <td>{{item.miembro ? 'Miembro' : 'Visitante'}}</td>
                      <td><button type="button" class="status status-button" [class.good]="item.ind_pago" [class.due]="!item.ind_pago"
                        [disabled]="busy() || selected.estado === 'cancelado'" (click)="setPaid(item)">{{item.ind_pago ? 'Pagado' : 'Pendiente'}}</button></td>
                      <td><label class="check"><input type="checkbox" [checked]="item.asiste" [disabled]="busy() || selected.estado !== 'abierto'"
                        [attr.aria-label]="'Ingresó: ' + item.nombre" #desk (change)="arrive(item,desk)">
                        @if (item.ingreso_at) { <small>{{date(item.ingreso_at)}}</small> }</label></td>
                    </tr>
                  }
                </tbody></table></div>
                <ul class="mobile-only mobile-rows">
                  @for (item of visible(); track item.inscrito_id) {
                    <li><strong>{{item.nombre}}</strong><p class="muted">{{item.miembro ? 'Miembro' : 'Visitante'}}
                      @if (item.primera_vez) { / Primera vez }</p>
                      <div class="actions">
                        <button type="button" class="status status-button" [class.good]="item.ind_pago" [class.due]="!item.ind_pago"
                          [disabled]="busy() || selected.estado === 'cancelado'" (click)="setPaid(item)">{{item.ind_pago ? 'Pagado' : 'Pendiente'}}</button>
                        <label class="check"><input type="checkbox" [checked]="item.asiste" [disabled]="busy() || selected.estado !== 'abierto'"
                          [attr.aria-label]="'Ingresó: ' + item.nombre" #mobile (change)="arrive(item,mobile)"> Ingresó</label>
                      </div>
                      @if (item.ingreso_at) { <p class="muted">{{date(item.ingreso_at)}}</p> }
                    </li>
                  }
                </ul>
              }
            }
          </div>
          <aside class="poster" aria-label="Anuncio del evento">
            @if (poster(); as image) { <img class="poster-image" [src]="image" [alt]="'Pancarta de ' + selected.motivo"> }
            @else { <img class="brand-logo" src="/fihnec-logo.png" alt="Emblema de FIHNEC" width="44" height="44"> }
            <h2>{{selected.motivo}}</h2><p>{{date(selected.fecha_evento)}}</p><p>{{org().nombre}}</p>
            @if (poster()) {
              <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="share()">Compartir pancarta</button>
              <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="downloadPoster()">Descargar</button>
            }
          </aside>
        </div>
        @for (item of [selected]; track item.id_evento) {
          <fihnec-team [event]="item" [people]="people()" [members]="members()" (changed)="team.set($event)" />
        }
      }
    }
  `
})
export class Events implements OnInit {
  private readonly db = inject(Database);
  readonly org = input.required<Organization>();
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly events = signal<EventRecord[]>([]);
  readonly event = signal<EventRecord | null>(null);
  readonly team = signal<Team | null>(null);
  readonly registrations = signal<Registration[]>([]);
  readonly people = signal<Person[]>([]);
  readonly members = signal<Member[]>([]);
  readonly poster = signal('');
  readonly search = signal('');
  readonly view = signal<'detail' | 'list' | 'entry'>('list');
  readonly entryFilter = signal<'all' | 'waiting' | 'arrived'>('all');
  readonly eventForm = signal(false);
  readonly enrolling = signal(false);
  readonly states = STATE_LABEL;
  readonly realized = computed(() => this.events().filter(event => event.estado === 'realizado').length);
  readonly full = computed(() => this.registrations().length >= (this.event()?.cupos ?? Infinity));
  readonly mayRegister = computed(() => !this.full() && ['programado','abierto'].includes(this.event()?.estado ?? ''));
  readonly paidCount = computed(() => this.registrations().filter(item => item.ind_pago).length);
  readonly arrivedCount = computed(() => this.registrations().filter(item => item.asiste).length);
  readonly activePeople = computed(() => {
    const ids = new Set(this.members().filter(member => member.activo).map(member => member.miembro_id));
    return this.people().filter(person => ids.has(person.persona_id));
  });
  readonly visible = computed(() => {
    const term = normalized(this.search());
    const filter = this.view() === 'entry' ? this.entryFilter() : 'all';
    return this.registrations().filter(item => normalized(item.nombre).includes(term) &&
      (filter === 'all' || (filter === 'arrived' ? item.asiste : !item.asiste)));
  });
  readonly report = computed<Report>(() => ({
    title: 'Eventos especiales',
    chapter: this.org().nombre,
    period: 'Evento n.º ' + (this.event()?.numero_evento ?? '') + ' / ' + (this.event()?.motivo ?? ''),
    notes: [
      'Fecha: ' + this.date(this.event()?.fecha_evento ?? null),
      ...teamNotes(this.team(), this.people()),
      `Cupos: ${this.event()?.cupos ?? 0}. Resultados filtrados: ${this.visible().length} inscripciones, ${this.visible().filter(item => item.ind_pago).length} pagos y ${this.visible().filter(item => item.asiste).length} ingresos.`
    ],
    columns: ['Nombre','Tipo','Primera vez','Pago','Ingresó','Hora de ingreso'],
    rows: this.visible().map(item => [item.nombre, item.miembro ? 'Miembro' : 'Visitante', item.primera_vez ? 'Sí' : 'No',
      item.ind_pago ? 'Pagado' : 'Pendiente', item.asiste ? 'Sí' : 'No', this.date(item.ingreso_at)])
  }));
  editingId = '';
  title = '';
  planned = '';
  capacity: number | null = null;
  attendeeId = '';
  attendeeName = '';
  externalMember = false;
  first = false;
  fee = false;

  ngOnInit() { void this.load(); }
  date(value: string | null) { return dateLabel(value, this.org().zona_horaria); }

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
    if (this.event()?.id_evento !== event.id_evento) this.team.set(null);
    this.event.set(event);
    this.enrolling.set(false);
    this.poster.set('');
    if (event.imagen_promo) {
      try { this.poster.set(await this.db.posterUrl(event.imagen_promo)); }
      catch (error) { this.error.set(errorText(error)); }
    }
  }

  editEvent(event?: EventRecord) {
    this.editingId = event?.id_evento ?? '';
    this.title = event?.motivo ?? '';
    this.capacity = event?.cupos ?? null;
    this.planned = event ? localDateTime(event.fecha_evento, this.org().zona_horaria) : localDate(this.org().zona_horaria) + 'T18:30';
    this.eventForm.set(true);
  }

  async saveEvent() {
    await this.perform(async () => {
      const motivo = this.title.trim();
      if (!motivo || !this.capacity || !Number.isInteger(this.capacity)) throw new Error('Ingresa el motivo y una cantidad válida de cupos.');
      const values = { motivo, cupos: this.capacity, fecha_evento: toInstant(this.planned, this.org().zona_horaria) };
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

  async enroll() {
    const event = this.event();
    if (!event || !this.mayRegister()) return;
    await this.perform(async () => {
      const member = this.activePeople().find(person => person.persona_id === this.attendeeId);
      const nombre = member?.nombre ?? this.attendeeName.trim();
      if (!nombre) throw new Error('Ingresa el nombre de la persona.');
      const saved = await this.db.insert<Registration>('evento_inscrito', {
        ...this.key(event), nombre, miembro_id: member?.persona_id ?? null, miembro: !!member || this.externalMember,
        primera_vez: this.first, ind_pago: this.fee, fecha_pago: this.fee ? new Date().toISOString() : null
      });
      this.registrations.update(list => [...list, saved].sort((a,b) => a.nombre.localeCompare(b.nombre,'es')));
      this.attendeeName = this.attendeeId = '';
      this.externalMember = this.first = this.fee = false;
      this.enrolling.set(false);
      this.notice.set('Inscripción guardada.');
    });
  }

  async setPaid(item: Registration) {
    if (item.ind_pago && !window.confirm('¿Marcar esta entrada como pendiente de pago?')) return;
    await this.saveRegistration(item, { ind_pago: !item.ind_pago, fecha_pago: item.ind_pago ? null : new Date().toISOString() });
  }

  async arrive(item: Registration, input: HTMLInputElement) {
    const checked = input.checked;
    input.checked = item.asiste;
    await this.saveRegistration(item, { ingreso_at: checked ? new Date().toISOString() : null });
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
