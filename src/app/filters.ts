import { Component, computed, inject, Injectable, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Database } from './data';

// Un texto en los filtros de una opción; una lista en los de varias.
export type FilterValues = Record<string, string | string[]>;

export interface Filter<T> {
  key: string;
  label: string;
  options: readonly (readonly [string, string])[];
  test: (item: T, value: string) => boolean;
  multiple?: boolean;
}

// Un valor que ya no está entre las opciones (p. ej. un padrino que cambió) no filtra.
function chosen<T>(filter: Filter<T>, values: FilterValues) {
  const wanted = ([] as string[]).concat(values[filter.key] ?? []);
  return filter.options.filter(([value]) => wanted.includes(value));
}

// Dentro de un filtro basta con cumplir una opción; entre filtros hay que cumplirlos todos.
export function applyFilters<T>(items: T[], filters: Filter<T>[], values: FilterValues): T[] {
  const active = filters.flatMap(filter => {
    const options = chosen(filter, values);
    return options.length ? [{ filter, options }] : [];
  });
  return items.filter(item => active.every(({ filter, options }) => options.some(([value]) => filter.test(item, value))));
}

// Para que los reportes digan con qué filtros se generaron.
export function filterNotes<T>(filters: Filter<T>[], values: FilterValues): string[] {
  const parts = filters.flatMap(filter => {
    const options = chosen(filter, values);
    return options.length ? [filter.label + ': ' + options.map(option => option[1]).join(', ')] : [];
  });
  return parts.length ? ['Filtros: ' + parts.join('. ') + '.'] : [];
}

interface Saved { values: FilterValues; at: number }

// Filtros que cada persona deja puestos: en su cuenta y, para usarlos sin conexión, en el equipo.
@Injectable({ providedIn: 'root' })
export class SavedFilters {
  private readonly db = inject(Database);

  load(name: string): FilterValues {
    const user = this.db.session()?.user;
    if (!user) return {};
    let device: Saved | undefined;
    try { device = JSON.parse(localStorage.getItem(this.key(user.id, name)) ?? 'null') ?? undefined; }
    catch { /* Sin almacenamiento, queda la copia de la cuenta. */ }
    const account = user.user_metadata?.['filtro_' + name] as Saved | undefined;
    // Gana el cambio más reciente, venga de este equipo o de otro.
    const latest = (account?.at ?? 0) > (device?.at ?? 0) ? account : device;
    return latest?.values && typeof latest.values === 'object' ? latest.values : {};
  }

  save(name: string, values: FilterValues) {
    const user = this.db.session()?.user;
    if (!user) return;
    const saved: Saved = { values, at: Date.now() };
    try { localStorage.setItem(this.key(user.id, name), JSON.stringify(saved)); }
    catch { /* Sin almacenamiento, queda la copia de la cuenta. */ }
    if (navigator.onLine) void this.db.client.auth.updateUser({ data: { ['filtro_' + name]: saved } }).catch(() => undefined);
  }

  private key(user: string, name: string) { return 'fihnec-filtros:' + user + ':' + name; }
}

@Component({
  selector: 'fihnec-filters',
  imports: [FormsModule],
  template: `
    <div class="filters" role="group" aria-label="Filtros">
      @for (filter of filters(); track filter.key) {
        @if (filter.multiple) {
          <details class="multi" name="fihnec-filtro">
            <summary [class.chosen]="picked(filter).length"><strong>{{filter.label}}</strong> <span>{{summary(filter)}}</span></summary>
            <div class="multi-options" role="group" [attr.aria-label]="filter.label">
              @for (option of filter.options; track option[0]) {
                <label class="check"><input type="checkbox" [checked]="picked(filter).includes(option[0])"
                  (change)="toggle(filter, option[0])"> {{option[1]}}</label>
              }
            </div>
          </details>
        } @else {
          <label>{{filter.label}}
            <select [class.chosen]="selected(filter)" [ngModel]="selected(filter)" (ngModelChange)="choose(filter.key, $event)">
              <option value="">Todos</option>
              @for (option of filter.options; track option[0]) { <option [value]="option[0]">{{option[1]}}</option> }
            </select>
          </label>
        }
      }
    </div>
    <p class="filter-count" role="status">Mostrando {{shown()}} de {{total()}}
      @if (any()) { <button type="button" class="text-button" (click)="values.set({})">Quitar filtros</button> }
    </p>
  `
})
export class Filters {
  readonly filters = input.required<Filter<any>[]>();
  readonly values = model.required<FilterValues>();
  readonly shown = input.required<number>();
  readonly total = input.required<number>();
  readonly any = computed(() => this.filters().some(filter => chosen(filter, this.values()).length));

  picked(filter: Filter<any>) { return chosen(filter, this.values()).map(option => option[0]); }
  selected(filter: Filter<any>) { return this.picked(filter)[0] ?? ''; }
  summary(filter: Filter<any>) {
    const options = chosen(filter, this.values());
    return options.length > 1 ? options.length + ' elegidos' : options[0]?.[1] ?? 'Todos';
  }
  choose(key: string, value: string) { this.values.update(values => ({ ...values, [key]: value })); }
  toggle(filter: Filter<any>, value: string) {
    const picked = this.picked(filter);
    const next = picked.includes(value) ? picked.filter(item => item !== value) : [...picked, value];
    this.values.update(values => ({ ...values, [filter.key]: next }));
  }
}
