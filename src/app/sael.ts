import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, errorText, Organization, result } from './data';
import { Sync } from './sync';

interface SaelEvent {
  org_id: string;
  sael_id: string;
  nivel: number;
  fecha: string;
  lugar: string;
  cupos: number;
}

interface SaelEnrollment {
  inscrito_id: string;
  nombre: string;
}

const dateFormat = new Intl.DateTimeFormat('es-CR', { dateStyle: 'long', timeZone: 'UTC' });

@Component({
  selector: 'fihnec-sael',
  imports: [FormsModule, ButtonDirective, InputText],
  template: `
    <div class="page-heading"><div><h1>SAEL</h1><p class="muted">{{org().nombre}}</p></div>
      @if (loaded() && !creating()) {
        <button pButton type="button" [disabled]="busy() || loadingRoster() || !sync.online()" (click)="start()">Programar SAEL</button>
      }
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (!sync.online()) { <p class="alert">Conéctate a internet para gestionar las inscripciones de SAEL.</p> }
    @if (loading()) { <p class="alert" role="status">Cargando convocatorias…</p> }
    @else if (!loaded()) { <button pButton type="button" [disabled]="!sync.online()" (click)="load()">Reintentar</button> }
    @else if (creating()) {
      <form class="surface form-grid inline-form" (ngSubmit)="schedule()" #form="ngForm">
        <h2 class="full">Nueva convocatoria</h2>
        <label>Nivel
          <select name="level" [(ngModel)]="eventLevel">
            @for (level of levels; track level) { <option [ngValue]="level">SAEL {{level}}</option> }
          </select>
        </label>
        <label>Fecha <input pInputText type="date" name="date" [(ngModel)]="eventDate" required></label>
        <label>Lugar <input pInputText name="place" [(ngModel)]="place" maxlength="180" required></label>
        <label>Cupos para el capítulo
          <input pInputText type="number" name="capacity" [(ngModel)]="capacity" min="1" max="2147483647" step="1" required>
        </label>
        <div class="actions full">
          <button pButton type="submit" [disabled]="form.invalid || busy() || !sync.online()">Guardar convocatoria</button>
          <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="creating.set(false)">Volver</button>
        </div>
      </form>
    } @else {
      <div class="toolbar">
        <label>Filtrar por nivel
          <select [ngModel]="filterLevel()" (ngModelChange)="changeLevel($event)" [disabled]="busy() || loadingRoster()">
            <option [ngValue]="null">Todos</option>
            @for (level of levels; track level) { <option [ngValue]="level">SAEL {{level}}</option> }
          </select>
        </label>
        @if (visible().length) {
          <label>Convocatoria
            <select [ngModel]="selectedId()" (ngModelChange)="select($event)" [disabled]="busy() || loadingRoster()">
              @for (item of visible(); track item.sael_id) {
                <option [value]="item.sael_id">SAEL {{item.nivel}} · {{date(item.fecha)}} · {{item.lugar}}</option>
              }
            </select>
          </label>
        }
      </div>
      @if (current(); as item) {
        <section class="surface"><h2>SAEL {{item.nivel}}</h2><p>{{date(item.fecha)}} · {{item.lugar}}</p></section>
        @if (loadingRoster()) { <p class="alert" role="status">Cargando inscritos…</p> }
        @else if (rosterReady()) {
          <div class="stats">
            <span><strong>{{item.cupos}}</strong> cupos del capítulo</span>
            <span><strong>{{roster().length}}</strong> inscritos</span>
            <span><strong>{{available()}}</strong> disponibles</span>
          </div>
          @if (available() > 0) {
            <form class="surface form-grid inline-form" (ngSubmit)="enroll()" #registration="ngForm">
              <label>Nombre completo <input pInputText name="person" [(ngModel)]="name" maxlength="180" required></label>
              <div class="actions"><button pButton type="submit" [disabled]="registration.invalid || busy() || !sync.online()">Inscribir persona</button></div>
            </form>
          } @else { <p class="alert">Todos los cupos están ocupados.</p> }
          <section class="surface" aria-label="Lista de inscritos">
            <div class="toolbar"><h2>Inscritos en SAEL {{item.nivel}}</h2>
              <button pButton type="button" severity="secondary" [disabled]="busy() || !sync.online()" (click)="refreshRoster(item)">Actualizar lista</button>
            </div>
            <ul class="person-list">
              @for (person of roster(); track person.inscrito_id) {
                <li class="person"><strong>{{person.nombre}}</strong>
                  <button pButton type="button" severity="secondary" [disabled]="busy() || !sync.online()"
                    [attr.aria-label]="'Retirar a ' + person.nombre" (click)="withdraw(person)">Retirar</button>
                </li>
              } @empty { <li class="muted">Aún no hay personas inscritas.</li> }
            </ul>
          </section>
        } @else {
          <button pButton type="button" [disabled]="!sync.online()" (click)="refreshRoster(item)">Reintentar lista</button>
        }
      } @else { <p class="alert">No hay convocatorias para el nivel seleccionado.</p> }
    }
  `
})
export class Sael implements OnInit {
  private readonly db = inject(Database);
  readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly levels = [1, 2, 3, 4];
  readonly events = signal<SaelEvent[]>([]);
  readonly filterLevel = signal<number | null>(null);
  readonly visible = computed(() => this.events().filter(item => this.filterLevel() === null || item.nivel === this.filterLevel()));
  readonly selectedId = signal('');
  readonly current = computed(() => this.visible().find(item => item.sael_id === this.selectedId()));
  readonly roster = signal<SaelEnrollment[]>([]);
  readonly available = computed(() => Math.max(0, (this.current()?.cupos ?? 0) - this.roster().length));
  readonly creating = signal(false);
  readonly loading = signal(false);
  readonly loadingRoster = signal(false);
  readonly loaded = signal(false);
  readonly rosterReady = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');

  private draftId = '';
  private enrollmentId = '';
  eventLevel = 1;
  eventDate = '';
  place = '';
  capacity: number | null = null;
  name = '';

  ngOnInit() { if (this.sync.online()) void this.load(); }
  date(value: string) { return dateFormat.format(new Date(value + 'T00:00:00Z')); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const events = await this.db.rows<SaelEvent>('sael', { org_id: this.org().org_id }, ['fecha', 'sael_id'], false);
      this.events.set(events);
      this.loaded.set(true);
      await this.select(this.visible()[0]?.sael_id ?? '');
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  async changeLevel(level: number | null) {
    this.filterLevel.set(level);
    const id = this.current()?.sael_id ?? this.visible()[0]?.sael_id ?? '';
    await this.select(id);
  }

  async select(id: string) {
    this.selectedId.set(id);
    this.enrollmentId = '';
    this.name = '';
    this.error.set('');
    this.notice.set('');
    this.roster.set([]);
    this.rosterReady.set(false);
    const item = this.current();
    if (item) await this.refreshRoster(item);
  }

  async refreshRoster(item: SaelEvent) {
    this.error.set('');
    this.loadingRoster.set(true);
    this.rosterReady.set(false);
    try {
      this.roster.set(await result<SaelEnrollment[]>(this.db.client.rpc('fihnec_lista_sael', {
        p_org_id: item.org_id, p_sael_id: item.sael_id
      })));
      this.rosterReady.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loadingRoster.set(false); }
  }

  start() {
    this.draftId = crypto.randomUUID();
    this.eventLevel = this.filterLevel() ?? 1;
    this.eventDate = this.place = '';
    this.capacity = null;
    this.creating.set(true);
    this.error.set('');
    this.notice.set('');
  }

  async schedule() {
    const capacity = this.capacity;
    const place = this.place.trim();
    if (capacity === null || !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 2147483647 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(this.eventDate) || !place) {
      this.error.set('Completa la fecha, el lugar y una cantidad válida de cupos.');
      return;
    }
    const key = { org_id: this.org().org_id, sael_id: this.draftId };
    const values = { nivel: this.eventLevel, fecha: this.eventDate, lugar: place, cupos: capacity };
    await this.perform(async () => {
      let saved: SaelEvent;
      try {
        saved = await this.db.insert<SaelEvent>('sael', { ...key, ...values });
      } catch (error) {
        if ((error as { code?: string } | null)?.code !== '23505') throw error;
        const [existing] = await this.db.rows<SaelEvent>('sael', key, ['sael_id']);
        if (!existing) throw error;
        saved = existing;
      }
      this.events.update(items => [saved, ...items.filter(item => item.sael_id !== saved.sael_id)]
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.sael_id.localeCompare(a.sael_id)));
      this.filterLevel.set(saved.nivel);
      this.creating.set(false);
      await this.select(saved.sael_id);
      if (saved.nivel !== values.nivel || saved.fecha !== values.fecha || saved.lugar !== values.lugar || saved.cupos !== values.cupos) {
        throw new Error('Se recuperó la convocatoria guardada en el primer intento. Los cambios del reintento quedaron sin aplicar.');
      }
      this.notice.set('Convocatoria de SAEL ' + saved.nivel + ' guardada.');
    });
  }

  async enroll() {
    const item = this.current();
    const name = this.name.trim().replace(/\s+/g, ' ');
    if (this.busy() || !item || !this.rosterReady()) return;
    if (!name) { this.error.set('Escribe el nombre completo de la persona.'); return; }
    if (!this.enrollmentId && this.roster().some(person => person.nombre.toLocaleLowerCase('es-CR') === name.toLocaleLowerCase('es-CR')) &&
        !window.confirm('Ya hay alguien con ese nombre en esta convocatoria. ¿Inscribir a otra persona con el mismo nombre?')) return;
    this.enrollmentId ||= crypto.randomUUID();
    const key = { ...this.key(item), inscrito_id: this.enrollmentId };
    await this.perform(async () => {
      try { await this.db.insert<SaelEnrollment>('sael_inscrito', { ...key, nombre: name }); }
      catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (code === '23514') await this.refreshRoster(item);
        if (code !== '23505') throw error;
        const [saved] = await this.db.rows<SaelEnrollment>('sael_inscrito', key, ['inscrito_id']);
        if (!saved) throw error;
        if (saved.nombre !== name) {
          this.enrollmentId = '';
          await this.refreshRoster(item);
          throw new Error('Se recuperó la inscripción de ' + saved.nombre + ' del primer intento. Revisa la lista antes de enviar otro nombre.');
        }
      }
      this.enrollmentId = '';
      this.name = '';
      this.notice.set(name + ' quedó en la lista de inscritos.');
      await this.refreshRoster(item);
    });
  }

  async withdraw(person: SaelEnrollment) {
    const item = this.current();
    if (this.busy() || !item || !window.confirm('¿Retirar a ' + person.nombre + ' de esta convocatoria?')) return;
    await this.perform(async () => {
      const removed = await result<Pick<SaelEnrollment, 'inscrito_id'> | null>(this.db.client.from('fihnec_sael_inscrito')
        .delete().match({ ...this.key(item), inscrito_id: person.inscrito_id }).select('inscrito_id').maybeSingle());
      this.notice.set(removed ? person.nombre + ' se retiró de la convocatoria.' : 'La inscripción ya no está disponible.');
      await this.refreshRoster(item);
    });
  }

  private key(item: SaelEvent) { return { org_id: item.org_id, sael_id: item.sael_id }; }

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
