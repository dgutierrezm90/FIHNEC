import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, errorText, EventRecord, Member, Person, result } from './data';

const PROGRAM = [
  ['maestro_ceremonias', 'Maestro de ceremonias'], ['vision', 'Visión'],
  ['primer_testimonio', 'Primer testimonio'], ['segundo_testimonio', 'Segundo testimonio']
] as const;
type ProgramRole = typeof PROGRAM[number][0];

interface Participant { funcion: ProgramRole; miembro_id: string | null; nombre: string }
// choice: '' sin asignar, 'other' nombre escrito, o el identificador del miembro.
interface Slot { choice: string; name: string }

@Component({
  selector: 'fihnec-participants',
  imports: [FormsModule, ButtonDirective, InputText],
  template: `
    <section class="service-team">
      <div class="subheading"><h2>Programa del evento</h2>
        @if (!editing() && loaded()) { <button pButton severity="secondary" type="button" (click)="edit()">Editar programa</button> }
      </div>
      @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
      @if (!loaded()) {
        @if (error()) { <button pButton type="button" severity="secondary" (click)="load()">Reintentar</button> }
        @else { <p class="muted" role="status">Cargando programa…</p> }
      } @else if (!editing()) {
        <dl class="service-grid">
          @for (role of roles; track role[0]) { <div><dt>{{role[1]}}</dt><dd>{{assigned(role[0]) || 'Sin asignar'}}</dd></div> }
        </dl>
      } @else {
        <form class="form-grid inline-form" (ngSubmit)="save()" #form="ngForm">
          @for (role of roles; track role[0]) {
            <label>{{role[1]}}
              <select [name]="role[0]" [(ngModel)]="slots[role[0]].choice">
                <option value="">Sin asignar</option>
                @for (person of candidates(); track person.persona_id) { <option [value]="person.persona_id">{{person.nombre}}</option> }
                <option value="other">Otra persona (escribir)</option>
              </select>
              @if (slots[role[0]].choice === 'other') {
                <input pInputText [name]="role[0] + 'Name'" [(ngModel)]="slots[role[0]].name" required maxlength="180"
                  [attr.aria-label]="'Nombre: ' + role[1]">
              }
            </label>
          }
          <div class="actions full">
            <button pButton type="submit" [disabled]="busy() || form.invalid">Guardar programa</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editing.set(false)">Cancelar</button>
          </div>
        </form>
      }
    </section>
  `
})
export class Participants implements OnInit {
  private readonly db = inject(Database);
  readonly event = input.required<EventRecord>();
  readonly people = input.required<Person[]>();
  readonly members = input.required<Member[]>();
  readonly changed = output<string[]>();
  readonly roles = PROGRAM;
  readonly saved = signal<Participant[]>([]);
  readonly loaded = signal(false);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly candidates = computed(() => {
    const ids = new Set(this.members().filter(member => member.activo).map(member => member.miembro_id));
    for (const item of this.saved()) if (item.miembro_id) ids.add(item.miembro_id);
    return this.people().filter(person => ids.has(person.persona_id));
  });
  slots = this.emptySlots();

  ngOnInit() { void this.load(); }
  assigned(role: ProgramRole) { return this.saved().find(item => item.funcion === role)?.nombre; }

  async load() {
    this.error.set('');
    try {
      const { org_id, id_evento } = this.event();
      this.publish(await this.db.rows<Participant>('evento_participante', { org_id, id_evento }, ['funcion']));
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
  }

  edit() {
    this.slots = this.emptySlots();
    for (const item of this.saved()) {
      this.slots[item.funcion] = { choice: item.miembro_id ?? 'other', name: item.miembro_id ? '' : item.nombre };
    }
    this.editing.set(true);
  }

  async save() {
    if (this.busy()) return;
    const rows = PROGRAM.flatMap(([funcion]) => {
      const { choice, name } = this.slots[funcion];
      const person = this.people().find(item => item.persona_id === choice);
      const nombre = choice === 'other' ? name.trim() : person?.nombre ?? '';
      return nombre ? [{ funcion, miembro_id: person?.persona_id ?? null, nombre }] : [];
    });
    this.busy.set(true);
    this.error.set('');
    try {
      const { org_id, id_evento } = this.event();
      await result(this.db.client.rpc('fihnec_guardar_participantes', { p_org_id: org_id, p_id_evento: id_evento, p_filas: rows }));
      this.publish(rows);
      this.editing.set(false);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }

  private publish(rows: Participant[]) {
    this.saved.set(rows);
    this.changed.emit(PROGRAM.flatMap(([role, label]) => {
      const name = rows.find(item => item.funcion === role)?.nombre;
      return name ? [label + ': ' + name] : [];
    }));
  }

  private emptySlots(): Record<ProgramRole, Slot> {
    return Object.fromEntries(PROGRAM.map(([role]) => [role, { choice: '', name: '' }])) as Record<ProgramRole, Slot>;
  }
}
