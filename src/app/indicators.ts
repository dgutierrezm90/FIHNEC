import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, errorText, localDate, Organization, ReportMember, result } from './data';
import { ExportReport, Report } from './reports';
import { Sync } from './sync';

interface FirstArrivals { mes: number; regulares: number; especiales: number }
interface OrganizationVisits { id: string; nombre: string; tipo: Organization['tipo_id']; salientes: number; recibidas: number }
interface MemberTrip { miembro_id: string; miembro: string; destino_id: string; destino: string; tipo: Organization['tipo_id']; cantidad: number }
interface IndicatorsData { nuevos: FirstArrivals[]; organizaciones: OrganizationVisits[]; salidas: MemberTrip[] }
interface ChartRow { id: string; label: string; values: number[] }
type ReportView = 'llegadas' | 'visitas' | 'salidas';

const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const views: { id: ReportView; label: string }[] = [
  { id: 'llegadas', label: 'Primeras llegadas' }, { id: 'visitas', label: 'Visitas por organización' }, { id: 'salidas', label: 'Salidas por miembro' }
];
const orgLabel = (name: string, type: Organization['tipo_id']) => name + ' · ' + (type === 'avance' ? 'Avance' : 'Capítulo');

@Component({
  selector: 'fihnec-indicator-chart',
  styles: `
    .chart th, .chart td { padding: .45rem .55rem; border-bottom: 1px solid var(--line); }
    .chart { width: 100%; table-layout: fixed; border-collapse: collapse; text-align: left; }
    .chart th { overflow-wrap: anywhere; }
    .chart th:first-child { width: 31%; }
    .chart .datum { display: flex; align-items: center; gap: .45rem; font-variant-numeric: tabular-nums; }
    .chart .track { flex: 1; height: .58rem; background: var(--mist); border-radius: .4rem; }
    .chart .bar { height: 100%; border-radius: inherit; background: var(--good-ink); }
    .chart .bar.alt { background: var(--flame); }
    @media (max-width: 600px) { .chart .datum { flex-direction: column; align-items: stretch; gap: .2rem; } .chart .track { flex: none; } }
  `,
  template: `
    <table class="chart" [attr.aria-label]="title()">
      <thead><tr><th scope="col">{{rowLabel()}}</th>
        @for (label of labels(); track label) { <th scope="col">{{label}}</th> }
      </tr></thead>
      <tbody>
        @for (row of rows(); track row.id) {
          <tr><th scope="row">{{row.label}}</th>
            @for (value of row.values; track $index) {
              <td><div class="datum"><strong>{{value}}</strong><div class="track" aria-hidden="true">
                <div class="bar" [class.alt]="$index === 1" [style.width.%]="100 * value / largest()"></div>
              </div></div></td>
            }
          </tr>
        }
      </tbody>
    </table>
  `
})
export class IndicatorChart {
  readonly title = input.required<string>();
  readonly rowLabel = input.required<string>();
  readonly labels = input.required<string[]>();
  readonly rows = input.required<ChartRow[]>();
  readonly largest = computed(() => this.rows().reduce((max, row) => Math.max(max, ...row.values), 1));
}

@Component({
  selector: 'fihnec-indicators',
  imports: [FormsModule, ButtonDirective, InputText, IndicatorChart, ExportReport],
  template: `
    <div class="page-heading"><div><h1>Reportes</h1><p class="muted">{{org().nombre}}</p></div></div>
    <form class="toolbar" (ngSubmit)="load()" #filters="ngForm">
      <label>Año <input pInputText type="number" name="year" [(ngModel)]="year" min="1" max="9999" step="1" required></label>
      <label>Mes <select name="month" [(ngModel)]="month">
        <option [ngValue]="null">Todo el año</option>
        @for (label of months; track label; let index = $index) { <option [ngValue]="index + 1">{{label}}</option> }
      </select></label>
      <button pButton type="submit" [disabled]="filters.invalid || loading() || !sync.online()">Consultar</button>
    </form>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (!sync.online()) { <p class="alert">Conéctate a internet para consultar reportes.</p> }
    @if (loading()) { <p class="alert" role="status">Cargando indicadores…</p> }
    @else if (data()) {
      <div class="toolbar" role="group" aria-label="Reportes disponibles">
        @for (item of views; track item.id) {
          <button pButton type="button" [severity]="view() === item.id ? undefined : 'secondary'" [attr.aria-pressed]="view() === item.id"
            (click)="view.set(item.id)">{{item.label}}</button>
        }
      </div>
      <section class="surface">
        <div class="toolbar"><div><h2>{{title()}}</h2><p class="muted">{{period()}}</p></div>
          @if (chartRows().length) { <fihnec-export [report]="exportReport()" /> }
        </div>
        @if (view() === 'salidas') {
          <div class="toolbar"><label>Miembro
            <select [ngModel]="selectedMember()" (ngModelChange)="selectedMember.set($event)">
              <option value="">Todos los miembros</option>
              @for (member of members(); track member.miembro_id) { <option [value]="member.miembro_id">{{member.nombre}}</option> }
            </select>
          </label>@if (selectedMember()) { <p><strong>{{memberTotal()}}</strong> salidas en el periodo</p> }</div>
        }
        @if (chartRows().length) {
          <fihnec-indicator-chart [title]="title()" [rowLabel]="rowLabel()" [labels]="labels()" [rows]="chartRows()" />
          @if (view() === 'salidas' && !selectedMember()) {
            <details class="history"><summary>Detalle por destino</summary>
              <ul class="person-list">
                @for (trip of trips(); track trip.miembro_id + '/' + trip.destino_id) {
                  <li class="person"><div><strong>{{trip.miembro}}</strong><p class="muted">{{destination(trip)}}</p></div>
                    <span>{{trip.cantidad}} {{trip.cantidad === 1 ? 'salida' : 'salidas'}}</span></li>
                }
              </ul>
            </details>
          }
        } @else { <p class="alert">{{view() === 'visitas' ? 'No hay visitas confirmadas en este periodo.' : 'No hay salidas de miembros confirmadas para esta selección.'}}</p> }
        <p class="muted">{{description()}}</p>
      </section>
    }
  `
})
export class Indicators implements OnInit {
  private readonly db = inject(Database);
  readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly data = signal<IndicatorsData | null>(null);
  readonly members = signal<ReportMember[]>([]);
  readonly selectedMember = signal('');
  readonly view = signal<ReportView>('llegadas');
  readonly applied = signal<{ year: number; month: number | null } | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly months = months;
  readonly views = views;
  year: number | null = null;
  month: number | null = null;

  readonly period = computed(() => {
    const selected = this.applied();
    return selected ? (selected.month ? months[selected.month - 1] + ' de ' : '') + selected.year : '';
  });
  readonly title = computed(() => views.find(item => item.id === this.view())!.label);
  readonly description = computed(() => this.view() === 'llegadas'
    ? 'Personas marcadas como primera vez que asistieron, por tipo de reunión. Cada inscripción especial sin vínculo a un miembro cuenta por separado.'
    : 'Incluye las visitas confirmadas como realizadas en la agenda.');
  readonly rowLabel = computed(() => this.view() === 'llegadas' ? 'Mes' : this.view() === 'visitas' ? 'Capítulo o avance' : this.selectedMember() ? 'Destino' : 'Miembro');
  readonly labels = computed(() => this.view() === 'llegadas' ? ['Regulares', 'Especiales'] : this.view() === 'visitas' ? ['Recibidas', 'Salientes'] : ['Salidas']);
  readonly trips = computed(() => (this.data()?.salidas ?? []).filter(trip => !this.selectedMember() || trip.miembro_id === this.selectedMember()));
  readonly memberTotal = computed(() => this.trips().reduce((sum, trip) => sum + trip.cantidad, 0));
  readonly chartRows = computed<ChartRow[]>(() => {
    const data = this.data();
    if (!data) return [];
    if (this.view() === 'llegadas') {
      const month = this.applied()?.month;
      const counts = new Map(data.nuevos.map(row => [row.mes, row]));
      return months.flatMap((label, i) => {
        if (month && month !== i + 1) return [];
        const values = counts.get(i + 1);
        return [{ id: String(i), label, values: [values?.regulares ?? 0, values?.especiales ?? 0] }];
      });
    }
    if (this.view() === 'visitas') {
      return data.organizaciones.map(org => ({ id: org.id, label: orgLabel(org.nombre, org.tipo), values: [org.recibidas, org.salientes] }));
    }
    if (this.selectedMember()) {
      return this.trips().map(trip => ({ id: trip.destino_id, label: this.destination(trip), values: [trip.cantidad] }));
    }
    const counts = new Map<string, ChartRow>();
    for (const trip of this.trips()) {
      const previous = counts.get(trip.miembro_id)?.values[0] ?? 0;
      counts.set(trip.miembro_id, { id: trip.miembro_id, label: trip.miembro, values: [previous + trip.cantidad] });
    }
    return [...counts.values()].sort((a, b) => b.values[0] - a.values[0] || a.label.localeCompare(b.label, 'es'));
  });

  readonly exportReport = computed<Report>(() => {
    const allMembers = this.view() === 'salidas' && !this.selectedMember();
    const member = this.view() === 'salidas' ? this.members().find(item => item.miembro_id === this.selectedMember()) : undefined;
    const totals = new Map(this.chartRows().map(row => [row.id, row.values[0]]));
    return {
      title: this.title(), chapter: this.org().nombre, period: this.period(),
      notes: member ? [this.description(), member.nombre + ' · ' + this.memberTotal() + ' salidas'] : [this.description()],
      columns: allMembers ? ['Miembro', 'Destino', 'Salidas al destino', 'Total del miembro'] : [this.rowLabel(), ...this.labels()],
      rows: allMembers ? this.trips().map(trip => [trip.miembro, this.destination(trip), trip.cantidad, totals.get(trip.miembro_id) ?? 0])
        : this.chartRows().map(row => [row.label, ...row.values])
    };
  });

  ngOnInit() {
    this.year = Number(localDate(this.org().zona_horaria).slice(0, 4));
    if (this.sync.online()) void this.load();
  }

  destination(trip: MemberTrip) { return orgLabel(trip.destino, trip.tipo); }

  async load() {
    if (this.loading()) return;
    const year = this.year;
    const month = this.month;
    if (!year || !Number.isInteger(year) || year < 1 || year > 9999) {
      this.error.set('Selecciona un año válido.');
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.data.set(null);
    try {
      const orgId = this.org().org_id;
      const [data, members] = await Promise.all([
        result<IndicatorsData>(this.db.client.rpc('fihnec_indicadores_reportes', { p_org_id: orgId, p_anio: year, p_mes: month })),
        this.db.reportMembers(orgId)
      ]);
      this.applied.set({ year, month });
      this.members.set(members);
      this.data.set(data);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }
}
