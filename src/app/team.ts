import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, errorText, EventRecord, Member, Person, result, ROLES, ServiceRole, Team } from './data';

export function teamNotes(team: Team | null, people: Person[]): string[] {
  if (!team) return [];
  const host = people.find(person => person.persona_id === team.host)?.nombre;
  return [
    ...(team.chapter ? ['Visita: ' + team.chapter + ' (' + team.people.length + ' personas)'] : []),
    ...(host ? ['Maestro de ceremonias: ' + host] : []),
    ...ROLES.flatMap(([role, label]) => {
      const assignment = team.roles.find(item => item.funcion === role);
      const person = team.people.find(item => item.numero_persona === assignment?.numero_persona);
      return person ? [label + ': ' + person.nombre] : [];
    })
  ];
}

@Component({
  selector: 'fihnec-team',
  imports: [FormsModule, ButtonDirective, InputText],
  template: `
    <section class="service-team">
      <div class="subheading"><h2>Equipo de servicio</h2>
        @if (!editing() && !loading()) {
          <button pButton severity="secondary" type="button" (click)="edit()">Editar equipo</button>
        }
      </div>
      @if (loading()) { <p class="muted" role="status">Cargando equipo…</p> }
      @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
      @if (!editing() && !loading() && !team()) {
        <button pButton type="button" severity="secondary" (click)="load()">Reintentar</button>
      }
      @if (team(); as saved) {
        <dl class="service-grid">
          <div><dt>Visita</dt><dd>{{saved.chapter || 'Sin visita registrada'}}
            @if (saved.people.length) { <small>{{saved.people.length}} personas</small> }
          </dd></div>
          <div><dt>Maestro de ceremonias</dt><dd>{{name(saved.host) || 'Sin asignar'}}</dd></div>
        </dl>
        @if (saved.chapter) {
          <dl class="service-grid roles">
            @for (role of roles; track role[0]) { <div><dt>{{role[1]}}</dt><dd>{{assigned(saved, role[0]) || 'Sin asignar'}}</dd></div> }
          </dl>
        }
      }
      @if (editing()) {
        <form class="form-grid inline-form" (ngSubmit)="save()" #form="ngForm">
          <label>Maestro de ceremonias
            <select name="host" [(ngModel)]="host">
              <option value="">Sin asignar</option>
              @for (person of hosts(); track person.persona_id) { <option [value]="person.persona_id">{{person.nombre}}</option> }
            </select>
          </label>
          <label>Organización visitante
            <select name="chapterChoice" [(ngModel)]="choice">
              <option value="">Sin visita</option>
              @for (item of otherOrganizations(); track item.org_id) { <option [value]="item.org_id">{{item.nombre}}</option> }
              <option value="other">Otra (escribir)</option>
            </select>
          </label>
          @if (choice === 'other') {
            <label>Nombre de la organización <input pInputText name="chapter" [(ngModel)]="chapter" required maxlength="180"></label>
          }
          @if (choice) {
            <label>Personas en la delegación
              <select name="count" [(ngModel)]="count"><option [ngValue]="2">2 personas</option><option [ngValue]="3">3 personas</option></select>
            </label>
            @for (slot of slots.slice(0,count); track slot) {
              <label>Persona {{slot}} <input pInputText [name]="'person'+slot" [(ngModel)]="names[slot - 1]" required maxlength="180"></label>
            }
            @for (role of roles; track role[0]) {
              <label>{{role[1]}}
                <select [name]="role[0]" [(ngModel)]="assignments[role[0]]" required>
                  <option [ngValue]="0" disabled>Selecciona una persona</option>
                  @for (slot of slots.slice(0,count); track slot) {
                    <option [ngValue]="slot">{{names[slot - 1].trim() || 'Persona ' + slot}}</option>
                  }
                </select>
              </label>
            }
          }
          <div class="actions full">
            <button pButton type="submit" [disabled]="busy() || form.invalid">Guardar equipo</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editing.set(false)">Cancelar</button>
          </div>
        </form>
      }
      @if (notice()) { <p class="muted" role="status">{{notice()}}</p> }
    </section>
  `
})
export class ServiceTeam implements OnInit {
  private readonly db = inject(Database);
  readonly event = input.required<EventRecord>();
  readonly people = input.required<Person[]>();
  readonly members = input.required<Member[]>();
  readonly changed = output<Team>();
  readonly hosts = computed(() => this.people().filter(person => person.persona_id === this.team()?.host ||
    this.members().some(member => member.activo && member.miembro_id === person.persona_id)));
  readonly team = signal<Team | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly roles = ROLES;
  readonly slots = [1, 2, 3];
  readonly organizations = signal<{ org_id: string; nombre: string }[]>([]);
  readonly otherOrganizations = computed(() => this.organizations().filter(item => item.org_id !== this.event().org_id));
  choice = '';
  host = '';
  chapter = '';
  count = 2;
  names = ['', '', ''];
  assignments: Record<ServiceRole, number> = { vision: 0, primer_testimonio: 0, segundo_testimonio: 0 };

  ngOnInit() { void this.load(); }
  name(id: string) { return this.people().find(item => item.persona_id === id)?.nombre; }
  assigned(team: Team, role: ServiceRole) {
    const assignment = team.roles.find(item => item.funcion === role);
    return team.people.find(item => item.numero_persona === assignment?.numero_persona)?.nombre;
  }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [team, organizations] = await Promise.all([this.db.team(this.event()), this.db.organizationCatalog()]);
      this.organizations.set(organizations);
      this.team.set(team);
      this.changed.emit(team);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  edit() {
    const saved = this.team();
    this.host = saved?.host || '';
    this.chapter = saved?.chapter || '';
    // Una organización inactiva o escrita a mano se edita como texto.
    const listed = this.otherOrganizations().some(item => item.org_id === saved?.chapterId);
    this.choice = listed ? saved!.chapterId! : this.chapter ? 'other' : '';
    this.names = this.slots.map(slot => saved?.people.find(person => person.numero_persona === slot)?.nombre || '');
    this.count = saved?.people.length === 3 ? 3 : 2;
    for (const [role] of this.roles) this.assignments[role] = saved?.roles.find(item => item.funcion === role)?.numero_persona || 0;
    this.notice.set('');
    this.editing.set(true);
  }

  async save() {
    if (this.busy()) return;
    const organization = this.otherOrganizations().find(item => item.org_id === this.choice);
    const chapter = organization?.nombre ?? (this.choice === 'other' ? this.chapter.trim() : '');
    const chapterId = organization?.org_id ?? null;
    if (this.choice === 'other' && !chapter) {
      this.error.set('Escribe el nombre de la organización visitante.');
      return;
    }
    const names = this.names.slice(0, this.count).map(name => name.trim());
    const roles = this.roles.map(([funcion]) => ({ funcion, numero_persona: this.assignments[funcion] }));
    if (chapter && (names.some(name => !name) || roles.some(role => !role.numero_persona || role.numero_persona > this.count) ||
      new Set(roles.map(role => role.numero_persona)).size !== this.count)) {
      this.error.set('Completa los nombres y asigna al menos una función a cada persona de la delegación.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const { org_id, id_evento } = this.event();
      const db = this.db;
      const host = this.host;
      await result(db.client.rpc('fihnec_guardar_equipo', {
        p_org_id: org_id, p_id_evento: id_evento, p_maestro: host || null, p_chapter: chapter,
        p_names: chapter ? names : [], p_slots: chapter ? roles.map(role => role.numero_persona) : [], p_org_visitante: chapterId
      }));
      const people = chapter ? names.map((nombre, index) => ({ numero_persona: index + 1, nombre })) : [];
      const team = { chapter, chapterId, host, people, roles: chapter ? roles : [] };
      this.team.set(team);
      this.changed.emit(team);
      this.editing.set(false);
      this.notice.set('Equipo guardado.');
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
