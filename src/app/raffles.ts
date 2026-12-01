import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, dateLabel, errorText, money, Organization, Raffle, RaffleTicket, toInstant } from './data';
import { Sync } from './sync';

@Component({
  selector: 'fihnec-raffles',
  imports: [FormsModule, ButtonDirective, InputText],
  styles: `
    .raffle-prize { display: grid; grid-template-columns: minmax(0, 16rem) minmax(0, 1fr); gap: 1rem; align-items: center; }
    .raffle-prize img { width: 100%; max-height: 15rem; object-fit: contain; border-radius: var(--field); background: var(--mist); }
    .ticket-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 5rem), 1fr)); gap: .4rem; }
    .ticket-grid button { display: grid; place-items: center; min-height: 3.25rem; gap: .15rem; padding: .3rem .1rem;
      border: 1px solid var(--line); border-radius: var(--field); background: var(--card); color: var(--ink); font: inherit; cursor: pointer; }
    .ticket-grid button:hover { border-color: currentColor; }
    .ticket-grid button[aria-pressed='true'] { outline: 2px solid currentColor; outline-offset: -3px; }
    .ticket-grid .due { background: var(--flame-soft); color: var(--due-ink); }
    .ticket-grid .good { background: var(--good-soft); color: var(--good-ink); }
    .ticket-grid small { font-size: .9rem; max-width: 100%; overflow-wrap: anywhere; }
    @media (max-width: 520px) { .raffle-prize { grid-template-columns: minmax(0, 1fr); } }
  `,
  template: `
    <div class="page-heading"><div><h1>Rifas</h1><p class="muted">{{org().nombre}}</p></div>
      @if (loaded() && !creating()) {
        <button pButton type="button" [disabled]="busy() || loading() || !sync.online()" (click)="start()">Nueva rifa</button>
      }
    </div>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
    @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
    @if (!sync.online()) { <p class="alert">Conéctate a internet para gestionar rifas.</p> }
    @if (loading()) { <p class="alert" role="status">Cargando rifas…</p> }
    @else if (!loaded()) { <button pButton type="button" [disabled]="!sync.online()" (click)="load()">Reintentar</button> }
    @else if (creating()) {
      <form class="surface form-grid inline-form" (ngSubmit)="saveRaffle()" #raffleForm="ngForm">
        <h2 class="full">Nueva rifa</h2>
        <label>Premio <input pInputText name="prize" [(ngModel)]="prize" required maxlength="180"></label>
        <label>Precio por número <input pInputText type="number" name="price" [(ngModel)]="price" min="0.01" max="9999999999.99" step="0.01" required></label>
        <label>Fecha y hora del sorteo
          <input pInputText type="datetime-local" name="date" [(ngModel)]="planned" required>
          <small>{{org().zona_horaria}}</small>
        </label>
        <label>Foto del premio
          <input pInputText type="file" accept="image/jpeg,image/png,image/webp" required (change)="choosePhoto($event)">
          <small>JPG, PNG o WebP. Hasta 10 MB.</small>
        </label>
        <div class="actions full">
          <button pButton type="submit" [disabled]="raffleForm.invalid || !photoFile || busy() || !sync.online()">Guardar rifa</button>
          <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="creating.set(false)">Volver</button>
        </div>
      </form>
    } @else if (raffle(); as item) {
      <div class="toolbar">
        <label>Rifa
          <select [ngModel]="item.rifa_id" (ngModelChange)="select($event)" [disabled]="busy() || loadingDetails() || !sync.online()">
            @for (option of raffles(); track option.rifa_id) { <option [value]="option.rifa_id">{{option.premio}} · {{date(option.fecha_sorteo)}}</option> }
          </select>
        </label>
        <button pButton type="button" severity="secondary" [disabled]="busy() || loadingDetails() || !sync.online()" (click)="select(item.rifa_id)">Actualizar números</button>
      </div>
      <section class="surface raffle-prize">
        @if (photoUrl(); as url) { <img [src]="url" [alt]="'Foto del premio: ' + item.premio" (error)="missingPhoto()"> }
        @else if (photoError()) { <p class="muted" role="status">No se pudo cargar la foto del premio.</p> }
        @else { <p class="muted" role="status">Cargando foto del premio…</p> }
        <div><h2>{{item.premio}}</h2><p>{{date(item.fecha_sorteo)}}</p><p><strong>{{amount(item.precio_numero)}}</strong> por número</p></div>
      </section>
      @if (loadingDetails()) { <p class="alert" role="status">Cargando números…</p> }
      @else if (ticketsReady()) {
        <div class="stats">
          <span><strong>{{100 - tickets().size}}</strong> disponibles</span>
          <span><strong>{{tickets().size - paid()}}</strong> pendientes de pago</span>
          <span><strong>{{paid()}}</strong> pagados</span>
        </div>
        @if (chosen(); as number) {
          <form class="surface form-grid inline-form" (ngSubmit)="saveTicket()" #ticketForm="ngForm">
            <h2 class="full">Número {{number}}</h2>
            <label>Nombre <input pInputText #ticketName name="buyer" [(ngModel)]="buyer" required maxlength="180"></label>
            <label>Teléfono <input pInputText name="phone" type="tel" [(ngModel)]="phone" required maxlength="35"></label>
            <label>Estado del pago
              <select name="paid" [(ngModel)]="settled">
                <option [ngValue]="false">Pendiente</option><option [ngValue]="true">Pagado</option>
              </select>
            </label>
            @if (tickets().get(number)?.pagado && !settled) {
              <p class="muted full">Al guardar el número como pendiente se registra una reversión en Contabilidad.</p>
            }
            <div class="actions full">
              <button pButton type="submit" [disabled]="ticketForm.invalid || busy() || !sync.online()">Guardar número</button>
              <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="chosen.set(null)">Cerrar edición</button>
            </div>
          </form>
        }
        <section class="surface" aria-labelledby="raffle-numbers">
          <h2 id="raffle-numbers">Números de la rifa</h2>
          <div class="ticket-grid">
            @for (number of numbers; track number) {
              @let ticket = tickets().get(number);
              <button type="button" [class.good]="ticket?.pagado" [class.due]="ticket && !ticket.pagado"
                [attr.aria-label]="number + ', ' + status(ticket) + (ticket ? ', ' + ticket.nombre : '')"
                [attr.aria-pressed]="chosen() === number" [disabled]="busy()" (click)="editTicket(number)">
                <strong>{{number}}</strong><small>{{status(ticket)}}</small>
              </button>
            }
          </div>
        </section>
      }
    } @else { <p class="alert">Todavía no hay rifas registradas.</p> }
  `
})
export class Raffles implements OnInit {
  private readonly db = inject(Database);
  private readonly injector = inject(Injector);
  private readonly ticketName = viewChild<ElementRef<HTMLInputElement>>('ticketName');
  readonly sync = inject(Sync);
  readonly org = input.required<Organization>();
  readonly raffles = signal<Raffle[]>([]);
  readonly raffle = signal<Raffle | null>(null);
  readonly tickets = signal(new Map<number, RaffleTicket>());
  readonly paid = computed(() => [...this.tickets().values()].filter(ticket => ticket.pagado).length);
  readonly numbers = Array.from({ length: 100 }, (_, index) => index + 1);
  readonly loading = signal(false);
  readonly loadingDetails = signal(false);
  readonly loaded = signal(false);
  readonly ticketsReady = signal(false);
  readonly creating = signal(false);
  readonly busy = signal(false);
  readonly chosen = signal<number | null>(null);
  readonly photoUrl = signal('');
  readonly photoError = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly amount = money;

  private draftId = '';
  private photoRequest = 0;
  prize = '';
  price: number | null = null;
  planned = '';
  photoFile: File | null = null;
  buyer = '';
  phone = '';
  settled = false;

  ngOnInit() { if (this.sync.online()) void this.load(); }

  date(value: string) { return dateLabel(value, this.org().zona_horaria); }
  status(ticket?: RaffleTicket) { return ticket ? (ticket.pagado ? 'Pagado' : 'Pendiente') : 'Disponible'; }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const list = await this.db.rows<Raffle>('rifa', { org_id: this.org().org_id }, ['fecha_sorteo', 'rifa_id'], false);
      this.raffles.set(list);
      this.loaded.set(true);
      if (list[0]) await this.select(list[0].rifa_id);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  async select(id: string) {
    const item = this.raffles().find(value => value.rifa_id === id);
    if (!item) return;
    this.raffle.set(item);
    this.chosen.set(null);
    this.error.set('');
    this.notice.set('');
    this.photoUrl.set('');
    this.photoError.set(false);
    this.ticketsReady.set(false);
    this.loadingDetails.set(true);
    const photoRequest = ++this.photoRequest;
    void this.db.rafflePhoto(item.foto).then(url => {
      if (photoRequest === this.photoRequest) this.photoUrl.set(url);
    }).catch(() => {
      if (photoRequest === this.photoRequest) this.missingPhoto();
    });
    try { await this.loadTickets(item); }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.loadingDetails.set(false); }
  }

  missingPhoto() { this.photoUrl.set(''); this.photoError.set(true); }

  start() {
    this.draftId = crypto.randomUUID();
    this.prize = this.planned = '';
    this.price = null;
    this.photoFile = null;
    this.error.set('');
    this.notice.set('');
    this.creating.set(true);
  }

  choosePhoto(event: Event) {
    this.photoFile = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  async saveRaffle() {
    if (this.busy()) return;
    const premio = this.prize.trim();
    const price = this.price;
    const file = this.photoFile;
    if (!premio || !file || !this.planned || price === null || !Number.isFinite(price) || price < 0.01 ||
        price > 9999999999.99 || Number(price.toFixed(2)) !== price) {
      this.error.set('Completa el premio, un precio positivo de hasta dos decimales, la fecha, la hora y la foto.');
      return;
    }
    await this.perform(async () => {
      const saved = await this.db.createRaffle({ org_id: this.org().org_id, rifa_id: this.draftId, premio,
        precio_numero: price, fecha_sorteo: toInstant(this.planned, this.org().zona_horaria) }, file);
      this.raffles.update(items => [saved, ...items.filter(item => item.rifa_id !== saved.rifa_id)]);
      this.creating.set(false);
      await this.select(saved.rifa_id);
      this.notice.set('Rifa guardada con 100 números.');
    });
  }

  editTicket(number: number) {
    const ticket = this.tickets().get(number);
    this.buyer = ticket?.nombre ?? '';
    this.phone = ticket?.telefono ?? '';
    this.settled = ticket?.pagado ?? false;
    this.error.set('');
    this.notice.set('');
    this.chosen.set(number);
    afterNextRender(() => this.ticketName()?.nativeElement.focus(), { injector: this.injector });
  }

  async saveTicket() {
    const raffle = this.raffle();
    const numero = this.chosen();
    if (!raffle || !numero || this.busy()) return;
    const nombre = this.buyer.trim();
    const telefono = this.phone.trim();
    if (!nombre || !/[0-9]/.test(telefono)) {
      this.error.set('Escribe el nombre de la persona y un teléfono con al menos un dígito.');
      return;
    }
    const existing = this.tickets().get(numero);
    const key = { org_id: raffle.org_id, rifa_id: raffle.rifa_id, numero };
    const values = { nombre, telefono, pagado: this.settled };
    await this.perform(async () => {
      try {
        const saved = existing
          ? await this.db.update<RaffleTicket>('rifa_numero', values, { ...key, revision: existing.revision })
          : await this.db.insert<RaffleTicket>('rifa_numero', { ...key, ...values });
        this.tickets.update(items => new Map(items).set(numero, saved));
        this.notice.set('Número ' + numero + ' guardado como ' + this.status(saved).toLowerCase() + '.');
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (code !== '23505' && code !== 'PGRST116') throw error;
        this.chosen.set(null);
        this.ticketsReady.set(false);
        await this.loadTickets(raffle);
        throw new Error('Otra sesión actualizó el número ' + numero + '. Revisa su estado antes de volver a editarlo.');
      }
    });
  }

  private async loadTickets(item: Raffle) {
    const tickets = await this.db.rows<RaffleTicket>('rifa_numero', { org_id: item.org_id, rifa_id: item.rifa_id }, ['numero']);
    this.tickets.set(new Map(tickets.map(ticket => [ticket.numero, ticket])));
    this.ticketsReady.set(true);
  }

  private async perform(action: () => Promise<void>) {
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try { await action(); }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
