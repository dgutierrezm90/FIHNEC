import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, Enrollment, errorText, localDate, Member, MemberProfile, membershipAge, MEMBER_STATES, money, MONTHS,
  normalized, Organization, Payment, PERIOD_MONTHS, periodYear, Person, result } from './data';
import { ExportReport, Report } from './reports';
import { ExcelImport } from './excel-import';
import { applyFilters, Filter, filterNotes, Filters, FilterValues } from './filters';

interface MemberRow { person: Person; member: Member; profile?: MemberProfile; age: ReturnType<typeof membershipAge> }

@Component({
  selector: 'fihnec-membership',
  imports: [FormsModule, ButtonDirective, InputText, ExportReport, ExcelImport, Filters],
  template: `
    <div class="page-heading"><h1>Membresía</h1>
      <div class="actions">
        <button pButton type="button" [disabled]="loading() || busy()" (click)="openMember()">Nuevo ingreso</button>
        <button pButton type="button" severity="secondary" [disabled]="loading() || busy()" (click)="importing.set(!importing()); joining.set(false)">Importar Excel</button>
      </div>
    </div>
    <div class="tabs" aria-label="Vistas de membresía">
      <button type="button" [attr.aria-pressed]="tab() === 'payments'" (click)="tab.set('payments')">Pagos</button>
      <button type="button" [attr.aria-pressed]="tab() === 'members'" (click)="tab.set('members')">Miembros</button>
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (importing()) {
      <fihnec-excel-import [org]="org()" (closed)="importing.set(false)" (imported)="load()" />
    }
    @if (joining()) {
      <form class="surface form-grid inline-form" (ngSubmit)="join()" #form="ngForm">
        <h2 class="full">{{editMemberId ? 'Editar ficha' : 'Incorporación a membresía'}}</h2>
        @if (!editMemberId) {
        <label>Ficha existente
          <select name="existing" [ngModel]="existing" (ngModelChange)="selectVisitor($event)">
            <option value="">Persona nueva</option>
            @for (person of visitors(); track person.persona_id) {
              <option [value]="person.persona_id">{{person.nombre}}{{person.celular ? ' / ' + person.celular : ''}}</option>
            }
          </select>
        </label>
        }
        <label>Fecha de ingreso <input pInputText type="date" name="start" [(ngModel)]="joinDate" required></label>
        <label>Nombre <input pInputText name="name" [(ngModel)]="newName" required maxlength="180"></label>
        <label>Celular (opcional) <input pInputText type="tel" name="mobile" [(ngModel)]="newPhone" maxlength="35"></label>
        <label>Tipo de estado
          <select name="memberState" [(ngModel)]="memberState">
            <option value="">Sin clasificar</option>
            @for (state of states; track state[0]) { <option [value]="state[0]">{{state[1]}}</option> }
          </select>
        </label>
        <label class="check"><input type="checkbox" name="memberActive" [(ngModel)]="memberActive"> Miembro activo</label>
        <label>Fecha de nacimiento <input pInputText type="date" name="birthday" [(ngModel)]="birthday"></label>
        <label>Cédula <input pInputText name="document" [(ngModel)]="document" maxlength="40"></label>
        <label>Correo <input pInputText name="mail" type="email" [(ngModel)]="mail" email maxlength="254"></label>
        <label>Padrino <input pInputText name="sponsor" [(ngModel)]="sponsor" maxlength="180"></label>
        <div class="actions full">
          <button pButton type="submit" [disabled]="form.invalid || busy()">{{editMemberId ? 'Guardar ficha' : 'Incorporar'}}</button>
          <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="joining.set(false)">Cancelar</button>
        </div>
      </form>
    }
    <div class="toolbar">
      <input pInputText type="search" class="search" aria-label="Buscar miembro" placeholder="Buscar miembro"
        [ngModel]="search()" (ngModelChange)="search.set($event)">
      @if (tab() === 'payments') {
        <label>Periodo que inicia en <input pInputText class="year" type="number" min="1900" max="9998" [ngModel]="year()"
          (change)="changeYear(yearInput.valueAsNumber)" #yearInput [disabled]="loading() || busy()"></label>
        <label>Mes <select [ngModel]="month()" (ngModelChange)="month.set($event)">
          @for (value of periodMonths; track value) { <option [ngValue]="value">{{months[value - 1]}}</option> }
        </select></label>
      }
      <span class="spacer"></span>
      @if (loaded() && !loading()) { <fihnec-export [report]="report()" /> }
    </div>
    @if (loaded() && !loading()) {
      <fihnec-filters [filters]="filters()" [(values)]="filterValues"
        [shown]="tab() === 'payments' ? payers().length : visible().length"
        [total]="tab() === 'payments' ? allPayers().length : rows().length" />
    }
    @if (loading()) { <p class="alert" role="status">Cargando membresía…</p> }
    @else if (!loaded()) { <button pButton type="button" (click)="load()">Reintentar</button> }
    @else if (tab() === 'members' && !visible().length) { <p class="alert">No hay miembros que coincidan con la búsqueda y los filtros.</p> }
    @else if (tab() === 'members') {
      <div class="table-wrap desktop-only"><table><thead><tr>
        <th scope="col">Nombre</th><th scope="col">Celular</th><th scope="col">Ingreso</th>
        <th scope="col">Días</th><th scope="col">Resumen</th><th scope="col">Estado</th><th scope="col">Tipo</th>
        <th scope="col">Nacimiento</th><th scope="col">Cédula</th><th scope="col">Correo</th><th scope="col">Padrino</th><th scope="col">Membresía</th><th scope="col">Acción</th>
      </tr></thead><tbody>
        @for (row of visible(); track row.member.miembro_id) {
          <tr><th scope="row">{{row.person.nombre}}</th><td>{{row.person.celular || '—'}}</td><td>{{row.member.fecha_inicio}}</td>
            <td>{{row.age.days}}</td><td>{{row.age.summary}}</td>
            <td><span class="status" [class.good]="row.member.activo">{{row.member.activo ? 'Activo' : 'Inactivo'}}</span></td>
            <td>{{stateLabel(row.member.tipo_estado)}}</td><td>{{row.profile?.fecha_nacimiento || '—'}}</td>
            <td>{{row.profile?.cedula || '—'}}</td><td>{{row.profile?.correo || '—'}}</td><td>{{row.profile?.padrino || '—'}}</td>
            <td><label class="check"><input type="checkbox" #desk [checked]="enrolled().has(row.member.miembro_id)" [disabled]="busy()"
              [attr.aria-label]="'En membresía: ' + row.person.nombre" (change)="setEnrollment(row.member.miembro_id, desk)"></label></td>
            <td><button pButton type="button" severity="secondary" [disabled]="busy()" (click)="openMember(row)">Editar</button></td>
          </tr>
        }
      </tbody></table></div>
      <ul class="mobile-only mobile-rows">
        @for (row of visible(); track row.member.miembro_id) {
          <li><strong>{{row.person.nombre}}</strong><p class="muted">Ingreso {{row.member.fecha_inicio}} / {{row.age.days}} días</p>
            <p class="muted">{{row.age.summary}} / {{stateLabel(row.member.tipo_estado)}}</p>
            <details><summary>Datos de la ficha</summary><dl class="service-grid">
              <div><dt>Celular</dt><dd>{{row.person.celular || '—'}}</dd></div>
              <div><dt>Nacimiento</dt><dd>{{row.profile?.fecha_nacimiento || '—'}}</dd></div>
              <div><dt>Cédula</dt><dd>{{row.profile?.cedula || '—'}}</dd></div>
              <div><dt>Correo</dt><dd>{{row.profile?.correo || '—'}}</dd></div>
              <div><dt>Padrino</dt><dd>{{row.profile?.padrino || '—'}}</dd></div>
            </dl></details>
            <div class="actions"><span class="status" [class.good]="row.member.activo">{{row.member.activo ? 'Activo' : 'Inactivo'}}</span>
              <label class="check"><input type="checkbox" #mobile [checked]="enrolled().has(row.member.miembro_id)" [disabled]="busy()"
                (change)="setEnrollment(row.member.miembro_id, mobile)"> En membresía</label>
              <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="openMember(row)">Editar</button></div></li>
        }
      </ul>
    } @else {
      <div class="event-strip"><div><h2 class="numbered small">Periodo de membresía <strong>{{periodLabel()}}</strong></h2>
        <p class="muted">{{enrolled().size}} en membresía. Cuota: {{amountLabel(org().cuota_membresia)}}. Aporte nacional: {{amountLabel(org().aporte_nacional)}}.</p>
        <p class="muted">El resumen cuenta a toda la membresía; la búsqueda y los filtros solo cambian la lista.</p></div></div>
      @if (org().cuota_membresia === null || org().aporte_nacional === null) {
        <p class="alert">Define la cuota y el aporte nacional en Configuración para calcular lo esperado y el saldo.</p>
      }
      <p class="muted mobile-only">Desliza la tabla para ver todos los meses.</p>
      <div class="table-wrap summary" tabindex="0" role="region" aria-label="Resumen por mes"><table><thead><tr><th scope="col">Concepto</th>
        <th class="center" scope="col">Total cuotas</th><th class="center" scope="col">Aporte nacional</th>
        @for (month of periodMonths; track month) { <th class="center" scope="col">{{months[month - 1]}}</th> }
      </tr></thead><tbody>
        @for (line of summary(); track line.label) {
          <tr><th scope="row">{{line.label}}</th>
            @for (value of line.values.slice(12); track $index) { <td class="center"><strong>{{value}}</strong></td> }
            @for (value of line.values.slice(0, 12); track $index) { <td class="center">{{value}}</td> }
          </tr>
        }
      </tbody></table></div>
      @if (!allPayers().length) { <p class="alert">No hay personas en membresía para mostrar. Márcalas en la pestaña Miembros.</p> }
      @else if (!payers().length) { <p class="alert">Nadie coincide con la búsqueda y los filtros.</p> }
      @if (editing(); as payment) {
        <form class="surface form-grid inline-form" (ngSubmit)="savePayment(payment)" #pay="ngForm">
          <h2 class="full">{{payment.name}} / {{payment.month ? months[payment.month - 1] + ' ' + payment.anio : 'Aporte nacional ' + periodLabel()}}</h2>
          <label class="check"><input type="checkbox" name="paid" [(ngModel)]="paid"> Pagado</label>
          @if (paid) { <label>Fecha de pago <input pInputText type="date" required name="paidDate" [(ngModel)]="payDate"></label> }
          <div class="actions full"><button pButton type="submit" [disabled]="pay.invalid || busy()">Guardar pago</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editing.set(null)">Cancelar</button></div>
        </form>
      }
      <p class="muted legend desktop-only">✓ Pagado / ○ Pendiente</p>
      <div class="table-wrap desktop-only"><table class="pay-table"><thead><tr>
        <th scope="col">Miembro</th>
        @for (month of periodMonths; track month) { <th class="center" scope="col">{{months[month - 1]}}</th> }
        <th scope="col">Aporte nacional</th>
      </tr></thead><tbody>
        @for (row of payers(); track row.member.miembro_id) {
          <tr><th scope="row">{{row.person.nombre}} @if (!enrolled().has(row.member.miembro_id)) { <small class="muted">Fuera de la lista</small> }</th>
            @for (month of periodMonths; track month) {
              @let payment = paymentFor(row.member.miembro_id,month);
              <td class="center"><button class="pay-cell" type="button" [class.paid]="payment?.ind_pago"
                [attr.aria-label]="row.person.nombre + ', ' + months[month - 1] + ', ' + status(payment)"
                [disabled]="busy()" (click)="edit(row.member.miembro_id,row.person.nombre,month)">{{payment?.ind_pago ? '✓' : '○'}}</button></td>
            }
            @let annual = paymentFor(row.member.miembro_id);
            <td><button class="status status-button" [class.good]="annual?.ind_pago" [class.due]="!annual?.ind_pago"
              type="button" [disabled]="busy()" (click)="edit(row.member.miembro_id,row.person.nombre)">{{status(annual)}}</button></td>
          </tr>
        }
      </tbody></table></div>
      <div class="mobile-only">
        <ul class="mobile-rows">
          @for (row of payers(); track row.member.miembro_id) {
            @let monthly = paymentFor(row.member.miembro_id,month());
            @let annual = paymentFor(row.member.miembro_id);
            <li><strong>{{row.person.nombre}}</strong>
              <div class="actions">
                <button class="status status-button" type="button" [class.good]="monthly?.ind_pago" [class.due]="!monthly?.ind_pago"
                  [disabled]="busy()" (click)="edit(row.member.miembro_id,row.person.nombre,month())">Cuota: {{status(monthly)}}</button>
                <button class="status status-button" type="button" [class.good]="annual?.ind_pago" [class.due]="!annual?.ind_pago"
                  [disabled]="busy()" (click)="edit(row.member.miembro_id,row.person.nombre)">Nacional: {{status(annual)}}</button>
              </div>
              <details class="annual"><summary>Detalle anual</summary>
                <dl class="service-grid roles">
                  @for (value of periodMonths; track value) {
                    <div><dt>{{months[value - 1]}}</dt><dd>{{status(paymentFor(row.member.miembro_id,value))}}</dd></div>
                  }
                </dl>
              </details>
            </li>
          }
        </ul>
      </div>
    }
  `
})
export class Membership implements OnInit {
  private readonly db = inject(Database);
  readonly org = input.required<Organization>();
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly joining = signal(false);
  readonly importing = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly search = signal('');
  readonly tab = signal<'payments' | 'members'>('payments');
  readonly year = signal(0);
  readonly month = signal(1);
  readonly months = MONTHS;
  readonly periodMonths = PERIOD_MONTHS;
  readonly enrollments = signal<Enrollment[]>([]);
  readonly people = signal<Person[]>([]);
  readonly members = signal<Member[]>([]);
  readonly profiles = signal<MemberProfile[]>([]);
  readonly states = MEMBER_STATES;
  readonly payments = signal<Payment[]>([]);
  readonly editing = signal<{ id: string; month?: number; anio: number; name: string } | null>(null);
  private readonly paymentIndex = computed(() => new Map(this.payments().map(p => [p.miembro_id + '/' + p.anio + '/' + (p.mes ?? 0), p])));
  readonly enrolled = computed(() => new Set(this.enrollments().filter(item => item.activo).map(item => item.miembro_id)));
  readonly periodLabel = computed(() => this.year() + '-' + (this.year() + 1));
  readonly filterValues = signal<FilterValues>({});
  // En pagos se muestra la lista de membresía y quien tenga pagos en el periodo.
  readonly allPayers = computed(() => {
    const paid = new Set(this.payments().filter(item => item.ind_pago).map(item => item.miembro_id));
    return this.rows().filter(row => this.enrolled().has(row.member.miembro_id) || paid.has(row.member.miembro_id));
  });
  readonly payers = computed(() => this.narrow(this.allPayers()));
  readonly filters = computed<Filter<MemberRow>[]>(() => {
    const sponsors = [...new Set(this.rows().flatMap(row => row.profile?.padrino?.trim() || []))]
      .sort((a, b) => a.localeCompare(b, 'es'));
    const common: Filter<MemberRow>[] = [
      { key: 'estado', label: 'Estado', options: [['activo','Activo'], ['inactivo','Inactivo']],
        test: (row, value) => row.member.activo === (value === 'activo') },
      { key: 'tipo', label: 'Tipo', options: [...MEMBER_STATES, ['sin','Sin clasificar']],
        test: (row, value) => (row.member.tipo_estado ?? 'sin') === value },
      // El prefijo evita que un nombre choque con la opción "sin padrino".
      { key: 'padrino', label: 'Padrino', options: [...sponsors.map(name => ['p:' + name, name] as const), ['sin','Sin padrino']],
        test: (row, value) => value === 'sin' ? !row.profile?.padrino?.trim() : 'p:' + row.profile?.padrino?.trim() === value }
    ];
    if (this.tab() === 'members') {
      return [{ key: 'membresia', label: 'Membresía', options: [['si','En membresía'], ['no','Fuera de membresía']],
        test: (row, value) => this.enrolled().has(row.member.miembro_id) === (value === 'si') }, ...common];
    }
    const month = this.month();
    const paidState = (row: MemberRow, number: number) => this.paymentFor(row.member.miembro_id, number)?.ind_pago ? 'pagado' : 'pendiente';
    const options = [['pendiente','Pendiente'], ['pagado','Pagado']] as const;
    return [
      { key: 'cuota', label: 'Cuota de ' + MONTHS[month - 1], options, test: (row, value) => paidState(row, month) === value },
      { key: 'nacional', label: 'Aporte nacional', options, test: (row, value) => paidState(row, 0) === value },
      ...common
    ];
  });
  readonly summary = computed(() => {
    const { cuota_membresia: fee, aporte_nacional: national } = this.org();
    const paid = this.payments().filter(item => item.ind_pago);
    // Un pago sin monto guardado se valora con el precio vigente.
    const sum = (items: Payment[], price: number | null) => items.reduce((total, item) => total + Number(item.monto ?? price ?? 0), 0);
    const collected = [...PERIOD_MONTHS.map(month => sum(paid.filter(item => item.mes === month), fee)),
      sum(paid.filter(item => item.mes), fee), sum(paid.filter(item => !item.mes), national)];
    const count = this.enrolled().size;
    const expected = [...PERIOD_MONTHS.map(() => fee === null ? null : fee * count),
      fee === null ? null : fee * count * 12, national === null ? null : national * count];
    const show = (value: number | null) => value === null ? '—' : money(value);
    return [
      { label: 'Recaudado', values: collected.map(show) },
      { label: 'Esperado', values: expected.map(show) },
      { label: 'Saldo', values: collected.map((value, i) => { const due = expected[i]; return show(due === null ? null : value - due); }) }
    ];
  });
  readonly visitors = computed(() => {
    const ids = new Set(this.members().map(member => member.miembro_id));
    return this.people().filter(person => !ids.has(person.persona_id));
  });
  readonly rows = computed<MemberRow[]>(() => {
    const members = new Map(this.members().map(member => [member.miembro_id, member]));
    const profiles = new Map(this.profiles().map(profile => [profile.miembro_id, profile]));
    const today = localDate(this.org().zona_horaria);
    return this.people().flatMap(person => {
      const member = members.get(person.persona_id);
      return member ? [{ person, member, profile: profiles.get(person.persona_id), age: membershipAge(member.fecha_inicio, today) }] : [];
    });
  });
  readonly visible = computed(() => this.narrow(this.rows()));
  readonly report = computed<Report>(() => ({
    title: this.tab() === 'payments' ? 'Membresía y pagos' : 'Directorio de membresía',
    chapter: this.org().nombre,
    period: this.tab() === 'payments' ? this.periodLabel() : 'Directorio',
    notes: [...filterNotes(this.filters(), this.filterValues()), ...(this.tab() === 'payments'
      ? ['Personas en la selección: ' + this.payers().length, 'En membresía: ' + this.enrolled().size,
        ...this.summary().map(line => line.label + ' del periodo: cuotas ' + line.values[12] + ', aporte nacional ' + line.values[13])]
      : ['Miembros en la selección: ' + this.visible().length])],
    landscape: true,
    columns: this.tab() === 'payments' ? ['Miembro', 'Estado', ...PERIOD_MONTHS.map(month => MONTHS[month - 1]), 'Aporte nacional'] : ['Miembro','Ingreso','Estado','Tipo','Padrino','Membresía','Días','Resumen'],
    rows: (this.tab() === 'payments' ? this.payers() : this.visible()).map(({ person, member, profile, age }) => [
      person.nombre,
      ...(this.tab() === 'payments'
        ? [member.activo ? 'Activo' : 'Inactivo', ...PERIOD_MONTHS.map(month => this.status(this.paymentFor(member.miembro_id, month))),
          this.status(this.paymentFor(member.miembro_id))]
        : [member.fecha_inicio, member.activo ? 'Activo' : 'Inactivo', this.stateLabel(member.tipo_estado), profile?.padrino ?? '',
          this.enrolled().has(member.miembro_id) ? 'Sí' : 'No', age.days, age.summary])
    ])
  }));
  existing = '';
  joinDate = '';
  newName = '';
  newPhone = '';
  editMemberId = '';
  private newMemberId = '';
  memberState = '';
  memberActive = true;
  birthday = '';
  document = '';
  mail = '';
  sponsor = '';
  paid = false;
  payDate = '';

  ngOnInit() {
    const today = localDate(this.org().zona_horaria);
    this.joinDate = today;
    const month = Number(today.slice(5, 7));
    this.year.set(Number(today.slice(0, 4)) - (month >= 10 ? 0 : 1));
    this.month.set(month);
    void this.load();
  }

  private narrow(rows: MemberRow[]) {
    const term = normalized(this.search());
    const found = rows.filter(({ person }) => normalized(person.nombre).includes(term) || person.celular?.includes(term));
    return applyFilters(found, this.filters(), this.filterValues());
  }

  paymentFor(id: string, month = 0) { return this.paymentIndex().get(id + '/' + this.yearOf(month) + '/' + month); }
  yearOf(month = 0) { return month ? periodYear(this.year(), month) : this.year(); }
  amountLabel(value: number | null) { return value === null ? 'sin definir' : money(value); }
  status(payment?: Payment) { return payment?.ind_pago ? 'Pagado' : 'Pendiente'; }
  stateLabel(code?: string | null) { return MEMBER_STATES.find(([id]) => id === code)?.[1] ?? 'Sin clasificar'; }

  async load() {
    this.loading.set(true);
    this.loaded.set(false);
    this.error.set('');
    try {
      const org_id = this.org().org_id;
      const start = this.year();
      const [people, members, profiles, first, second, annual, enrollments] = await Promise.all([
        this.db.people(org_id), this.db.members(org_id),
        this.db.rows<MemberProfile>('ficha_miembro', { org_id }, ['miembro_id']),
        this.db.rows<Payment>('membresia', { org_id, anio: start }, ['miembro_id','mes']),
        this.db.rows<Payment>('membresia', { org_id, anio: start + 1 }, ['miembro_id','mes']),
        this.db.rows<Payment>('aporte_nacional', { org_id, anio: start }, ['miembro_id']),
        this.db.rows<Enrollment>('membresia_inscripcion', { org_id }, ['miembro_id'])
      ]);
      this.people.set(people);
      this.members.set(members);
      this.profiles.set(profiles);
      this.payments.set([...first.filter(item => item.mes! >= 10), ...second.filter(item => item.mes! < 10), ...annual]);
      this.enrollments.set(enrollments);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  changeYear(year: number) {
    if (!Number.isInteger(year) || year < 1900 || year > 9998 || this.year() === year) return;
    this.year.set(year);
    this.editing.set(null);
    void this.load();
  }

  openMember(row?: { person: Person; member: Member; profile?: MemberProfile }) {
    this.importing.set(false);
    this.existing = '';
    this.editMemberId = row?.person.persona_id ?? '';
    this.newMemberId = crypto.randomUUID();
    this.newName = row?.person.nombre ?? '';
    this.newPhone = row?.person.celular ?? '';
    this.joinDate = row?.member.fecha_inicio ?? localDate(this.org().zona_horaria);
    this.memberState = row?.member.tipo_estado ?? '';
    this.memberActive = row?.member.activo ?? true;
    this.birthday = row?.profile?.fecha_nacimiento ?? '';
    this.document = row?.profile?.cedula ?? '';
    this.mail = row?.profile?.correo ?? '';
    this.sponsor = row?.profile?.padrino ?? '';
    this.joining.set(true);
  }

  selectVisitor(id: string) {
    const person = this.people().find(item => item.persona_id === id);
    this.existing = id;
    this.newName = person?.nombre ?? '';
    this.newPhone = person?.celular ?? '';
  }

  async join() {
    await this.perform(async () => {
      const nombre = this.newName.trim();
      const celular = this.newPhone.trim();
      if (!nombre) throw new Error('Completa el nombre.');
      if (celular && (!/^\+?[\d ().-]+$/.test(celular) || !/^\d{7,15}$/.test(celular.replace(/\D/g,'')))) {
        throw new Error('Revisa el celular. Puedes dejarlo vacío.');
      }
      const linkedId = this.editMemberId || this.existing;
      await result(this.db.client.rpc('fihnec_guardar_fichas', {
        p_org_id: this.org().org_id, p_filas: [{
          fila: 1, persona_id: linkedId || this.newMemberId, nuevo: !linkedId, nombre, celular: celular || null,
          fecha: this.joinDate, activo: this.memberActive, tipo_estado: this.memberState || null,
          fecha_nacimiento: this.birthday || null, cedula: this.document.trim() || null,
          correo: this.mail.trim() || null, padrino: this.sponsor.trim() || null
        }]
      }));
      this.joining.set(false);
      this.tab.set('members');
      this.notice.set(this.editMemberId ? 'Ficha actualizada.' : 'Miembro incorporado.');
      await this.load();
    });
  }

  edit(id: string, name: string, month?: number) {
    const previous = this.paymentFor(id, month);
    this.paid = previous?.ind_pago ?? false;
    this.payDate = previous?.fecha_pago ?? localDate(this.org().zona_horaria);
    this.editing.set({ id, month, anio: this.yearOf(month), name });
  }

  async setEnrollment(id: string, input: HTMLInputElement) {
    const activo = input.checked;
    input.checked = this.enrolled().has(id);
    await this.perform(async () => {
      const [saved] = await this.db.upsert<Enrollment>('membresia_inscripcion',
        { org_id: this.org().org_id, miembro_id: id, activo }, 'org_id,miembro_id');
      this.enrollments.update(list => [...list.filter(item => item.miembro_id !== id), saved]);
      this.notice.set(activo ? 'Agregado a la membresía.' : 'Retirado de la membresía. Sus pagos se conservan.');
    });
  }

  async savePayment(edit: { id: string; month?: number; anio: number }) {
    await this.perform(async () => {
      const { id, month, anio } = edit;
      const values = { org_id: this.org().org_id, miembro_id: id, anio, ind_pago: this.paid,
        fecha_pago: this.paid ? this.payDate : null };
      const [saved] = month
        ? await this.db.upsert<Payment>('membresia', { ...values, mes: month }, 'org_id,miembro_id,anio,mes')
        : await this.db.upsert<Payment>('aporte_nacional', values, 'org_id,miembro_id,anio');
      this.payments.update(list => [...list.filter(item => item.miembro_id !== id || item.mes !== month || item.anio !== anio), saved]);
      // El primer pago agrega a la persona a la lista.
      if (saved.ind_pago && !this.enrollments().some(item => item.miembro_id === id)) {
        this.enrollments.update(list => [...list, { miembro_id: id, activo: true }]);
      }
      this.editing.set(null);
      this.notice.set('Pago actualizado.');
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
