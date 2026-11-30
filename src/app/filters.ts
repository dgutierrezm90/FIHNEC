import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

export type FilterValues = Record<string, string>;

export interface Filter<T> {
  key: string;
  label: string;
  options: readonly (readonly [string, string])[];
  test: (item: T, value: string) => boolean;
}

// Un valor que ya no está entre las opciones (p. ej. un padrino que cambió) no filtra.
function chosen<T>(filter: Filter<T>, values: FilterValues) {
  return filter.options.find(([value]) => value === values[filter.key]);
}

export function applyFilters<T>(items: T[], filters: Filter<T>[], values: FilterValues): T[] {
  const active = filters.flatMap(filter => {
    const option = chosen(filter, values);
    return option ? [{ filter, value: option[0] }] : [];
  });
  return items.filter(item => active.every(({ filter, value }) => filter.test(item, value)));
}

// Para que los reportes digan con qué filtros se generaron.
export function filterNotes<T>(filters: Filter<T>[], values: FilterValues): string[] {
  const parts = filters.flatMap(filter => {
    const option = chosen(filter, values);
    return option ? [filter.label + ': ' + option[1]] : [];
  });
  return parts.length ? ['Filtros: ' + parts.join('. ') + '.'] : [];
}

@Component({
  selector: 'fihnec-filters',
  imports: [FormsModule],
  template: `
    <div class="filters" role="group" aria-label="Filtros">
      @for (filter of filters(); track filter.key) {
        <label>{{filter.label}}
          <select [class.chosen]="selected(filter)" [ngModel]="selected(filter)" (ngModelChange)="choose(filter.key, $event)">
            <option value="">Todos</option>
            @for (option of filter.options; track option[0]) { <option [value]="option[0]">{{option[1]}}</option> }
          </select>
        </label>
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
  readonly any = computed(() => this.filters().some(filter => chosen(filter, this.values())));

  selected(filter: Filter<any>) { return chosen(filter, this.values())?.[0] ?? ''; }
  choose(key: string, value: string) { this.values.update(values => ({ ...values, [key]: value })); }
}
