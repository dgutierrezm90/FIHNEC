import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, errorText, localDate, money, Organization, result } from './data';
import { Sync } from './sync';

type MovementType = 'ingreso' | 'gasto';
interface CashBalance {
  capital_inicial: number;
  fecha_apertura: string;
  zona_horaria: string;
  ingresos: number;
  gastos: number;
  saldo: number;
  cobros_rifas: number;
  pagos_sael: number;
  movimientos: CashMovement[];
}
interface CashMovement {
  movimiento_id: string;
  fecha: string;
  tipo: MovementType;
  categoria: string;
  concepto: string;
  monto: number;
  sael_id: string | null;
  anulado_en: string | null;
}
interface SaelOption { sael_id: string; nivel: number; fecha: string; lugar: string }

const income = [['aportes', 'Aportes'], ['entradas_cena', 'Entradas de cena'], ['ventas', 'Ventas'], ['otros', 'Otros ingresos']] as const;
const expenses = [['sael', 'Pagos de SAEL'], ['cenas', 'Cenas'], ['financiamientos', 'Financiamientos'], ['compras', 'Compras'], ['otros', 'Otros gastos']] as const;
const dateFormat = new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeZone: 'UTC' });
const maxAmount = 9999999999.99;

@Component({
  selector: 'fihnec-accounting',
  imports: [FormsModule, ButtonDirective, InputText],
  // Los montos pueden ser largos: recuadros más anchos y cifras que se ajustan al teléfono.
  styles: `
    .cash-stats { grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); }
    .cash-stats strong { font-size: clamp(1.1rem, 7vw, 1.9rem); overflow-wrap: anywhere; }
    .cash-stats small { display: block; font-size: .9rem; }
  `,
  template: `
    <div class="page-heading"><div><h1>Contabilidad</h1><p class="muted">Libro de caja de {{org().nombre}}</p></div>
      @if (loaded() && cash() && !editing()) {
        <div class="actions">
          <button pButton type="button" [disabled]="busy() || loading() || !sync.online()" (click)="start('ingreso')">Registrar ingreso</button>
          <button pButton type="button" severity="secondary" [disabled]="busy() || loading() || !sync.online()" (click)="start('gasto')">Registrar gasto</button>
        </div>
      }
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (!sync.online()) { <p class="alert">Conéctate a internet para consultar o registrar movimientos.</p> }
    @if (loading()) { <p class="alert" role="status">Cargando libro de caja…</p> }
    @else if (!loaded()) { <button pButton type="button" [disabled]="!sync.online()" (click)="load()">Reintentar</button> }
    @else if (cash(); as balance) {
      <div class="stats cash-stats">
        <span><strong>{{amount(balance.saldo)}}</strong> saldo</span>
        <span><strong>{{amount(balance.capital_inicial)}}</strong> capital inicial <small>al {{date(balance.fecha_apertura)}}</small></span>
        <span><strong>{{amount(balance.ingresos)}}</strong> ingresos</span>
        <span><strong>{{amount(balance.gastos)}}</strong> gastos</span>
      </div>
      <p class="muted">Cobros netos de rifas: <strong>{{amount(balance.cobros_rifas)}}</strong> · Pagos de SAEL: <strong>{{amount(balance.pagos_sael)}}</strong></p>
      @if (editing(); as type) {
        <form class="surface form-grid inline-form" (ngSubmit)="saveMovement(type)" #movementForm="ngForm">
          <h2 class="full">Registrar {{type}}</h2>
          <label>Categoría
            <select name="category" [(ngModel)]="category" required>
              <option value="">Selecciona una categoría</option>
              @for (item of categories(type); track item[0]) { <option [value]="item[0]">{{item[1]}}</option> }
            </select>
          </label>
          @if (category === 'sael') {
            <label>Convocatoria SAEL
              <select name="sael" [(ngModel)]="selectedSael" required>
                <option value="">{{sael().length ? 'Selecciona la convocatoria' : 'No hay convocatorias SAEL'}}</option>
                @for (item of sael(); track item.sael_id) { <option [value]="item.sael_id">{{saelLabel(item)}}</option> }
              </select>
            </label>
          }
          <label>Fecha <input pInputText type="date" name="date" [(ngModel)]="paidDate"
            [attr.min]="balance.fecha_apertura" [attr.max]="today()" required></label>
          <label>Monto <input pInputText type="number" name="amount" [(ngModel)]="movementAmount" min="0.01" [max]="maxAmount" step="0.01" required></label>
          <label>Concepto <input pInputText name="concept" [(ngModel)]="concept" maxlength="300" required></label>
          <div class="actions full">
            <button pButton type="submit" [disabled]="movementForm.invalid || busy() || !sync.online()">Guardar {{type}}</button>
            <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="editing.set(null)">Volver</button>
          </div>
        </form>
      }
      <section class="surface history">
        <div class="toolbar"><h2>Movimientos</h2>
          <button pButton type="button" severity="secondary" [disabled]="busy() || !!editing() || !sync.online()" (click)="load()">Actualizar libro</button>
        </div>
        <ul class="person-list">
          @for (item of movements(); track item.movimiento_id) {
            <li class="person">
              <div><strong>{{item.concepto}}</strong><p class="muted">{{date(item.fecha)}} · {{categoryLabel(item)}}</p>
                @if (item.sael_id && saelById().get(item.sael_id); as event) { <p class="muted">{{saelLabel(event)}}</p> }
              </div>
              <div class="actions">
                @if (item.anulado_en) { <span class="status">Anulado</span> }
                <strong>{{movementLabel(item)}}</strong>
                @if (!item.anulado_en && item.categoria !== 'rifas') {
                  <button pButton type="button" severity="secondary" [disabled]="busy() || !!editing() || !sync.online()"
                    [attr.aria-label]="'Anular: ' + item.concepto" (click)="annul(item)">Anular</button>
                }
              </div>
            </li>
          } @empty { <li class="muted">Todavía no hay movimientos en esta caja.</li> }
        </ul>
      </section>
    } @else {
      <form class="surface form-grid inline-form" (ngSubmit)="open()" #openingForm="ngForm">
        <h2 class="full">Abrir caja</h2>
          <p class="muted full">Indica el saldo al inicio de esa fecha. La caja incluirá los cobros y reversiones de rifas registrados desde ese día.</p>
        <label>Fecha de apertura <input pInputText type="date" name="openingDate" [(ngModel)]="openingDate" [attr.max]="today()" required></label>
        <label>Capital inicial <input pInputText type="number" name="capital" [(ngModel)]="capital" min="0" [max]="maxAmount" step="0.01" required></label>
        <div class="actions full"><button pButton type="submit" [disabled]="openingForm.invalid || busy() || !sync.online()">Abrir caja</button></div>
      </form>
    }
  `
})
export class Accounting implements OnInit {
  private readonly db = inject(Database);
  readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly cash = signal<CashBalance | null>(null);
  readonly movements = computed(() => this.cash()?.movimientos ?? []);
  readonly sael = signal<SaelOption[]>([]);
  readonly saelById = computed(() => new Map(this.sael().map(event => [event.sael_id, event])));
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly editing = signal<MovementType | null>(null);
  readonly error = signal('');
  readonly notice = signal('');
  readonly maxAmount = maxAmount;
  readonly amount = money;

  openingDate = '';
  capital: number | null = null;
  paidDate = '';
  category = '';
  selectedSael = '';
  concept = '';
  movementAmount: number | null = null;
  private draftId = '';

  ngOnInit() {
    this.openingDate = this.today();
    if (this.sync.online()) void this.load();
  }

  today() { return localDate(this.cash()?.zona_horaria ?? this.org().zona_horaria); }
  date(value: string) { return dateFormat.format(new Date(value + 'T00:00:00Z')); }
  categories(type: MovementType) { return type === 'ingreso' ? income : expenses; }
  saelLabel(event: SaelOption) { return 'SAEL ' + event.nivel + ' · ' + this.date(event.fecha) + ' · ' + event.lugar; }
  categoryLabel(item: CashMovement) {
    return item.categoria === 'rifas' ? 'Rifas' : this.categories(item.tipo).find(([key]) => key === item.categoria)?.[1] ?? item.categoria;
  }
  movementLabel(item: CashMovement) {
    return (item.tipo === 'gasto' || item.monto < 0 ? '−' : '+') + this.amount(Math.abs(item.monto));
  }

  async load() {
    this.loading.set(true);
    this.loaded.set(false);
    this.error.set('');
    try {
      const org_id = this.org().org_id;
      const [balance] = await result<CashBalance[]>(this.db.client.rpc('fihnec_estado_caja', { p_org_id: org_id }));
      if (balance) this.sael.set(await this.db.rows<SaelOption>('sael', { org_id }, ['fecha', 'sael_id'], false));
      this.cash.set(balance ?? null);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  async open() {
    const capital = this.capital;
    const date = this.openingDate;
    if (!this.validAmount(capital, 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > this.today()) {
      this.error.set('Indica una fecha hasta hoy y un capital inicial válido de hasta dos decimales.');
      return;
    }
    await this.perform(async () => {
      await result(this.db.client.rpc('fihnec_abrir_caja', { p_org_id: this.org().org_id, p_fecha: date, p_capital: capital }));
      this.notice.set('Caja abierta.');
      await this.load();
    });
  }

  start(type: MovementType) {
    this.draftId = crypto.randomUUID();
    this.paidDate = this.today();
    this.category = this.selectedSael = this.concept = '';
    this.movementAmount = null;
    this.error.set('');
    this.notice.set('');
    this.editing.set(type);
  }

  async saveMovement(type: MovementType) {
    const balance = this.cash();
    const amount = this.movementAmount;
    const concept = this.concept.trim();
    if (!balance || !this.validAmount(amount, 0.01) || !concept || !this.category ||
        !/^\d{4}-\d{2}-\d{2}$/.test(this.paidDate) || this.paidDate < balance.fecha_apertura || this.paidDate > this.today()) {
      this.error.set('Completa la categoría, el concepto y el monto. Usa una fecha entre la apertura de caja y hoy.');
      return;
    }
    await this.perform(async () => {
      await result(this.db.client.rpc('fihnec_registrar_movimiento_caja', {
        p_org_id: this.org().org_id, p_movimiento_id: this.draftId, p_fecha: this.paidDate,
        p_tipo: type, p_categoria: this.category, p_concepto: concept, p_monto: amount,
        p_sael_id: this.category === 'sael' ? this.selectedSael || null : null
      }));
      this.editing.set(null);
      this.notice.set(type === 'ingreso' ? 'Ingreso registrado.' : 'Gasto registrado.');
      await this.load();
    });
  }

  async annul(item: CashMovement) {
    if (this.busy() || !window.confirm('¿Anular «' + item.concepto + '» y retirarlo del saldo?')) return;
    await this.perform(async () => {
      await result(this.db.client.rpc('fihnec_anular_movimiento_caja', {
        p_org_id: this.org().org_id, p_movimiento_id: item.movimiento_id
      }));
      this.notice.set('Movimiento anulado.');
      await this.load();
    });
  }

  private validAmount(amount: number | null, min: number): amount is number {
    return amount !== null && Number.isFinite(amount) && amount >= min && amount <= maxAmount && Number(amount.toFixed(2)) === amount;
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
