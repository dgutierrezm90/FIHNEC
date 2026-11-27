import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Temporal } from '@js-temporal/polyfill';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Access, Database, DAYS, errorText, localDate, Member, Organization, Person } from './data';

interface Office { miembro_id: string; junta_id: string; anio_inicio: number; anio_fin: number | null }
interface Role { junta_id: string; descripcion: string }
interface Profile { usuario: string; nombre: string; correo: string }

@Component({
  selector: 'fihnec-settings',
  imports: [FormsModule, ButtonDirective, InputText],
  template: `
    <div class="page-heading"><h1>Configuración</h1></div>
    <div class="tabs" aria-label="Configuración de la organización">
      @for (tab of tabs; track tab) { <button type="button" [attr.aria-pressed]="section() === tab" (click)="section.set(tab)">{{tab}}</button> }
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (section() === 'Organización' && draft) {
      <form class="surface form-grid" (ngSubmit)="saveOrganization()" #form="ngForm">
        <h2 class="full">{{org().nombre}}</h2>
        <label>Nombre <input pInputText name="name" [(ngModel)]="draft.nombre" required></label>
        <label>Tipo <select name="type" [(ngModel)]="draft.tipo_id"><option value="capitulo">Capítulo</option><option value="avance">Avance</option></select></label>
        <label>País <input pInputText name="country" [(ngModel)]="draft.pais" required></label>
        <label>Provincia <input pInputText name="region" [(ngModel)]="draft.provincia"></label>
        <label>Cantón <input pInputText name="county" [(ngModel)]="draft.canton"></label>
        <label>Distrito <input pInputText name="district" [(ngModel)]="draft.distrito"></label>
        <label class="full">Dirección <input pInputText name="address" [(ngModel)]="draft.direccion"></label>
        <label>Fecha de inicio <input pInputText type="date" name="start" [(ngModel)]="draft.fecha_inicio"></label>
        @if (age(); as age) { <p class="muted">Tiempo activo: {{age}}</p> }
        <label>Día de reunión
          <select name="day" [(ngModel)]="draft.dia_reunion">
            <option [ngValue]="null">Sin programar</option>
            @for (day of days; track day; let i = $index) { <option [ngValue]="i + 1">{{day}}</option> }
          </select>
        </label>
        <label>Hora de reunión <input pInputText type="time" name="hour" [(ngModel)]="draft.hora_reunion"></label>
        <label>Zona horaria <input pInputText name="zone" [(ngModel)]="draft.zona_horaria" required></label>
        <label>Número inicial de evento <input pInputText type="number" min="1" step="1" name="initial" [(ngModel)]="draft.numero_evento_inicial" required>
          <span class="muted">Se usa al crear el primer evento.</span>
        </label>
        <label class="check"><input type="checkbox" name="active" [(ngModel)]="draft.activo"> Organización activa</label>
        <div class="actions full"><button pButton type="submit" [disabled]="form.invalid || busy()">Guardar organización</button></div>
      </form>
    } @else if (loading()) {
      <p class="alert" role="status">Cargando configuración…</p>
    } @else if (!loaded()) {
      <button pButton type="button" (click)="load()">Reintentar</button>
    } @else if (section() === 'Junta directiva') {
      <form class="surface form-grid" (ngSubmit)="saveOffice()" #appointment="ngForm">
        <h2 class="full">{{officeBefore ? 'Editar período' : 'Registrar integrante'}}</h2>
        <label>Miembro
          <select name="member" [(ngModel)]="office.miembro_id" required>
            <option value="">Selecciona un miembro</option>
            @for (person of memberPeople(); track person.persona_id) { <option [value]="person.persona_id">{{person.nombre}}</option> }
          </select>
        </label>
        <label>Cargo
          <select name="office" [(ngModel)]="office.junta_id" required>
            <option value="">Selecciona un cargo</option>
            @for (role of roles(); track role.junta_id) { <option [value]="role.junta_id">{{role.descripcion}}</option> }
          </select>
        </label>
        <label>Año inicial <input pInputText type="number" min="1900" max="9999" name="startYear" [(ngModel)]="office.anio_inicio" required></label>
        <label>Año final <input pInputText type="number" [min]="office.anio_inicio" max="9999" name="endYear" [(ngModel)]="office.anio_fin"></label>
        <div class="actions full"><button pButton type="submit" [disabled]="busy() || appointment.invalid">Guardar integrante</button>
          @if (officeBefore) { <button pButton type="button" severity="secondary" (click)="editOffice()">Cancelar</button> }
        </div>
      </form>
      <ul class="mobile-rows admin-list">
        @for (row of sortedBoard(); track row.miembro_id + row.junta_id + row.anio_inicio) {
          <li><div><strong>{{memberName(row.miembro_id)}}</strong><p class="muted">{{roleName(row.junta_id)}} / {{row.anio_inicio}} a {{row.anio_fin || 'actualidad'}}</p></div>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editOffice(row)">Editar</button></li>
        } @empty { <li class="muted">Todavía no hay integrantes registrados.</li> }
      </ul>
    } @else {
      <div class="surface"><h2>Usuarios asignados</h2>
        <p class="muted">Las altas y cambios de permisos se gestionan desde la administración de Supabase.</p>
      </div>
      <ul class="mobile-rows admin-list">
        @for (row of accounts(); track row.usuario) {
          <li><div><strong>{{profile(row.usuario)?.nombre || 'Usuario'}}</strong><p class="muted">{{profile(row.usuario)?.correo}}</p></div>
            <div class="actions">
              <span class="status" [class.good]="row.activo">{{row.activo ? 'Activo' : 'Inactivo'}}</span>
              @if (row.es_admin) { <span class="status">Administrador</span> }
              @if (row.gestiona_membresia) { <span class="status">Membresía</span> }
              @if (row.gestiona_eventos || row.gestiona_membresia) { <span class="status">Eventos</span> }
            </div>
          </li>
        } @empty { <li class="muted">No hay usuarios asignados.</li> }
      </ul>
    }
  `
})
export class Settings implements OnInit {
  private readonly db = inject(Database);
  readonly org = input.required<Organization>();
  readonly changed = output<Organization>();
  readonly tabs = ['Organización','Junta directiva','Usuarios'];
  readonly section = signal('Organización');
  readonly days = DAYS;
  readonly error = signal('');
  readonly notice = signal('');
  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly people = signal<Person[]>([]);
  readonly members = signal<Member[]>([]);
  readonly board = signal<Office[]>([]);
  readonly roles = signal<Role[]>([]);
  readonly profiles = signal<Profile[]>([]);
  readonly accounts = signal<Access[]>([]);
  readonly sortedBoard = computed(() => [...this.board()].sort((a,b) => b.anio_inicio - a.anio_inicio));
  readonly memberPeople = computed(() => this.people().filter(person => this.members().some(member => member.miembro_id === person.persona_id)));
  draft!: Organization;
  office: Office = { miembro_id: '', junta_id: '', anio_inicio: 0, anio_fin: null };
  officeBefore: Office | null = null;

  ngOnInit() {
    this.draft = { ...this.org(), hora_reunion: this.org().hora_reunion?.slice(0,5) ?? null };
    this.editOffice();
    void this.load();
  }

  age() {
    const org = this.org();
    if (!org.fecha_inicio) return '';
    const years = Temporal.PlainDate.from(org.fecha_inicio).until(localDate(org.zona_horaria), { largestUnit: 'years' });
    return years.sign >= 0 ? `${years.years} años y ${years.months} meses` : '';
  }

  async load() {
    const org_id = this.org().org_id;
    this.error.set('');
    this.loading.set(true);
    try {
      const [people, members, board, roles, accounts, profiles] = await Promise.all([
        this.db.people(org_id), this.db.members(org_id),
        this.db.rows<Office>('miembros_junta', { org_id }, ['anio_inicio','junta_id','miembro_id']),
        this.db.rows<Role>('junta_directiva_tipo', {}, ['descripcion','junta_id']),
        this.db.rows<Access>('sys_usuario_org', { org_id }, ['usuario']),
        this.db.rows<Profile>('sys_usuario', {}, ['usuario'])
      ]);
      this.people.set(people);
      this.members.set(members);
      this.board.set(board);
      this.roles.set(roles);
      this.accounts.set(accounts);
      this.profiles.set(profiles);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  memberName(id: string) { return this.people().find(person => person.persona_id === id)?.nombre ?? 'Miembro'; }
  roleName(id: string) { return this.roles().find(role => role.junta_id === id)?.descripcion ?? id; }
  profile(id: string) { return this.profiles().find(profile => profile.usuario === id); }

  async saveOrganization() {
    await this.perform(async () => {
      const { org_id, ...values } = this.draft;
      const nombre = values.nombre.trim(), pais = values.pais.trim(), zona_horaria = values.zona_horaria.trim();
      if (!nombre || !pais) throw new Error('Completa el nombre y el país.');
      try { new Intl.DateTimeFormat('es-CR', { timeZone: zona_horaria }); }
      catch { throw new Error('Especifica una zona horaria válida, por ejemplo America/Costa_Rica.'); }
      if (Boolean(values.dia_reunion) !== Boolean(values.hora_reunion)) throw new Error('Indica ambos datos de reunión: día y hora.');
      const updated = await this.db.update<Organization>('organizacion', { ...values, nombre, pais, zona_horaria,
        fecha_inicio: values.fecha_inicio || null, hora_reunion: values.hora_reunion || null }, { org_id });
      this.changed.emit(updated);
      this.notice.set('Organización actualizada.');
    });
  }

  editOffice(before?: Office) {
    this.officeBefore = before ?? null;
    this.office = before ? { ...before } : { miembro_id: '', junta_id: '', anio_inicio: Number(localDate(this.org().zona_horaria).slice(0,4)), anio_fin: null };
  }

  async saveOffice() {
    await this.perform(async () => {
      const org_id = this.org().org_id;
      const previous = this.officeBefore;
      if (this.office.anio_fin && this.office.anio_fin < this.office.anio_inicio) throw new Error('El año final debe ser posterior o igual al inicial.');
      const row = previous
        ? await this.db.update<Office>('miembros_junta', { ...this.office }, { org_id, miembro_id: previous.miembro_id, junta_id: previous.junta_id, anio_inicio: previous.anio_inicio })
        : await this.db.insert<Office>('miembros_junta', { org_id, ...this.office });
      this.board.update(list => [...list.filter(item => item !== previous), row]);
      this.editOffice();
      this.notice.set('Integrante guardado.');
    });
  }

  private async perform(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try { await action(); } catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
