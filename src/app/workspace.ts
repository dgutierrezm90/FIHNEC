import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Access, DAYS, Database, errorText, Organization } from './data';
import { Attendance } from './attendance';
import { Membership } from './membership';
import { Events } from './events';
import { Visits } from './visits';
import { Raffles } from './raffles';
import { Sael } from './sael';
import { Accounting } from './accounting';
import { Indicators } from './indicators';
import { Settings } from './settings';
import { Home } from './home';
import { Guide } from './guide';
import { Icon } from './icon';
import { AppearancePanel } from './appearance';
import { Sync } from './sync';
import { SyncBar } from './sync-bar';

type Assigned = { organization: Organization; access: Access };

@Component({
  imports: [RouterLink, ButtonDirective, InputText, FormsModule, AppearancePanel, Guide],
  template: `
    <div class="shell">
    <header class="rail">
      <div class="rail-head">
        <span class="brand alone"><img src="/fihnec-logo.png" alt="Emblema de FIHNEC" width="48" height="48">
          <span class="brand-text">FIHNEC<small>Gestión de capítulos</small></span></span>
        <fihnec-appearance class="head-appearance" text="Letra" />
      </div>
      <div class="rail-foot">
        <fihnec-appearance />
        <button class="rail-button" type="button" (click)="logout()">Salir</button>
      </div>
    </header>
    <main class="workspace directory">
      <fihnec-guide screen="organizaciones" [admin]="globalAdmin()" />
      <div class="page-heading">
        <h1>{{globalAdmin() ? 'Administración de organizaciones' : 'Mis organizaciones'}}</h1>
        @if (globalAdmin()) {
          <button pButton type="button" [disabled]="saving()" (click)="creating.set(!creating())">Nueva organización</button>
        }
      </div>
      @if (loading()) { <p class="alert" role="status">Cargando tus capítulos y avances…</p> }
      @if (error()) { <p class="alert error" role="alert">{{error()}}</p>
        @if (!creating()) { <button pButton type="button" (click)="load()">Reintentar</button> }
      } @else if (!loading() && !assigned().length) {
        <p class="alert">{{globalAdmin() ? 'Aún no hay organizaciones. Crea un capítulo o avance para comenzar.' : 'Tu cuenta todavía no tiene una organización asignada. Solicita el acceso a la administración.'}}</p>
      }
      @if (creating() && globalAdmin()) {
        <form class="surface form-grid" (ngSubmit)="create()" #creation="ngForm">
          <h2 class="full">Crear capítulo o avance</h2>
          <label>Nombre <input pInputText name="chapterName" [(ngModel)]="chapterName" maxlength="180" required></label>
          <label>Tipo <select name="chapterType" [(ngModel)]="chapterType"><option value="capitulo">Capítulo</option><option value="avance">Avance</option></select></label>
          <label>País <input pInputText name="chapterCountry" [(ngModel)]="chapterCountry" required></label>
          <label>Número inicial de evento <input pInputText type="number" name="chapterInitial" [(ngModel)]="chapterInitial" min="1" step="1" required></label>
          <div class="actions full">
            <button pButton type="submit" [disabled]="creation.invalid || saving()">Crear organización</button>
            <button pButton type="button" severity="secondary" [disabled]="saving()" (click)="creating.set(false); error.set('')">Cancelar</button>
          </div>
        </form>
      }
      <ul class="organization-list">
        @for (item of assigned(); track item.organization.org_id) {
          @let org = item.organization;
          <li><div><h2>{{org.nombre}}</h2>
            <p class="muted">{{org.tipo_id === 'capitulo' ? 'Capítulo' : 'Avance'}}
              @if (org.canton) { / {{ org.canton }} }
              @if (org.dia_reunion && org.hora_reunion) { / {{ days[org.dia_reunion - 1] }}, {{ org.hora_reunion.slice(0,5) }} }
              @if (!org.activo) { / Inactivo }
            </p></div>
            <div class="actions">
              @if (org.activo) { <a pButton [routerLink]="['/org',org.org_id,'inicio']">Abrir</a> }
              @else if (item.access.es_admin) { <a pButton [routerLink]="['/org',org.org_id,'visitas']">Abrir agenda de visitas</a> }
              @if (item.access.es_admin) { <a pButton severity="secondary" [routerLink]="['/org',org.org_id,'configuracion']">Configurar</a> }
            </div>
          </li>
        }
      </ul>
    </main>
    </div>
  `
})
export class Organizations implements OnInit {
  private readonly db = inject(Database);
  private readonly sync = inject(Sync);
  private readonly router = inject(Router);
  readonly assigned = signal<Assigned[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly globalAdmin = signal(false);
  readonly saving = signal(false);
  readonly creating = signal(false);
  readonly days = DAYS;
  chapterName = '';
  chapterType: Organization['tipo_id'] = 'capitulo';
  chapterCountry = 'Costa Rica';
  chapterInitial = 1;
  ngOnInit() { void this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const global = await this.db.isGlobalAdmin();
      this.globalAdmin.set(global);
      this.assigned.set(await this.db.organizations(global));
    }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  async create() {
    if (!this.globalAdmin() || this.saving()) return;
    this.error.set('');
    this.saving.set(true);
    try {
      const nombre = this.chapterName.trim(), pais = this.chapterCountry.trim();
      if (!nombre || !pais || !Number.isSafeInteger(this.chapterInitial) || this.chapterInitial < 1) {
        throw new Error('Completa el nombre y país, y usa un número inicial de evento entero mayor que cero.');
      }
      const org = await this.db.insert<Organization>('organizacion', {
        nombre, pais, tipo_id: this.chapterType, numero_evento_inicial: this.chapterInitial
      });
      await this.router.navigate(['/org',org.org_id,'configuracion']);
    } catch (error) { this.error.set(errorText(error)); }
    finally { this.saving.set(false); }
  }

  async logout() {
    try { if (await this.sync.logout()) await this.router.navigateByUrl('/'); }
    catch (error) { this.error.set(errorText(error)); }
  }
}

@Component({
  imports: [RouterLink, Home, Attendance, Membership, Events, Visits, Raffles, Sael, Accounting, Indicators, Settings, ButtonDirective, AppearancePanel, SyncBar, Icon, Guide],
  template: `
    <div class="shell">
    <header class="rail">
      <div class="rail-head">
        <span class="brand"><img src="/fihnec-logo.png" alt="Emblema de FIHNEC" width="48" height="48">
          <span class="brand-text">FIHNEC<small>Gestión de capítulos</small></span></span>
        @if (current(); as item) {
          <div class="org-switch">
            <select #choice aria-label="Organización" (change)="switchTo(choice.value)">
              @for (entry of assigned(); track entry.organization.org_id) {
                <option [value]="entry.organization.org_id" [selected]="entry.organization.org_id === item.organization.org_id">{{entry.organization.nombre}}</option>
              }
            </select>
          </div>
        }
        <fihnec-appearance class="head-appearance" text="Letra" />
      </div>
      @if (current(); as item) {
        <nav class="rail-nav" [class.open]="more()" aria-label="Módulos de la organización">
          @for (entry of menu(); track entry.path; let index = $index) {
            <a [routerLink]="['/org', item.organization.org_id, entry.path]" [attr.aria-label]="entry.label"
              [class.extra]="overflow() && index >= primary" (click)="more.set(false)"
              [attr.aria-current]="section() === entry.path ? 'page' : null">
              <fihnec-icon [name]="entry.path" /><span class="long">{{entry.label}}</span><span class="short">{{entry.short}}</span></a>
          }
          @if (overflow()) {
            <button type="button" class="rail-more" [class.current]="inExtra()" [attr.aria-expanded]="more()"
              (click)="more.set(!more())"><fihnec-icon [name]="more() ? 'menos' : 'mas'" />{{more() ? 'Menos' : 'Más'}}</button>
          }
        </nav>
      }
      <div class="rail-foot">
        <fihnec-appearance />
        <a routerLink="/organizaciones">Mis organizaciones</a>
        <button class="rail-button" type="button" (click)="logout()">Salir</button>
      </div>
    </header>
    <main class="workspace">
      @if (error()) {
        <p class="alert error" role="alert">{{error()}}</p>
        <button pButton type="button" (click)="load()">Reintentar</button>
      } @else if (loading()) {
        <p class="alert" role="status">Cargando organización…</p>
      } @else if (current(); as item) {
        @if (allowed()) {
          <fihnec-sync-bar [org]="item.organization" [access]="item.access" />
          <fihnec-guide [screen]="section()" />
          @for (screen of screens(); track screen.key) {
            @let org = screen.org;
            @switch (section()) {
              @case ('inicio') { <fihnec-home [org]="org" [access]="item.access" /> }
              @case ('asistencia') { <fihnec-attendance [org]="org" /> }
              @case ('membresia') { <fihnec-membership [org]="org" /> }
              @case ('eventos') { <fihnec-events [org]="org" /> }
              @case ('visitas') { <fihnec-visits [org]="org" /> }
              @case ('rifas') { <fihnec-raffles [org]="org" /> }
              @case ('sael') { <fihnec-sael [org]="org" /> }
              @case ('contabilidad') { <fihnec-accounting [org]="org" /> }
              @case ('reportes') { <fihnec-indicators [org]="org" /> }
              @case ('configuracion') { <fihnec-settings [org]="org" (changed)="replaceOrganization($event)" /> }
            }
          }
        } @else { <p class="alert">Tu cuenta no tiene acceso a este módulo de {{item.organization.nombre}}.</p> }
      } @else {
        <p class="alert">La organización no está disponible para tu cuenta.</p>
        <a routerLink="/organizaciones">Volver a mis organizaciones</a>
      }
    </main>
    </div>
  `
})
export class Workspace implements OnInit {
  private readonly db = inject(Database);
  private readonly sync = inject(Sync);
  private readonly router = inject(Router);
  readonly orgId = input.required<string>();
  readonly section = input.required<string>();
  readonly assigned = signal<Assigned[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly current = computed(() => this.assigned().find(item => item.organization.org_id === this.orgId()));
  // La clave cambia cuando el servidor rechaza algo: la pantalla se vuelve a crear y relee los datos.
  readonly screens = computed(() => {
    const item = this.current();
    return item ? [{ key: item.organization.org_id + '/' + this.sync.rejections(), org: item.organization }] : [];
  });
  readonly menu = computed(() => {
    const item = this.current();
    if (!item) return [];
    const { organization, access } = item;
    return [
      { path: 'inicio', label: 'Inicio', short: 'Inicio', visible: organization.activo },
      { path: 'asistencia', label: 'Asistencia', short: 'Asistencia', visible: organization.activo },
      { path: 'membresia', label: 'Membresía', short: 'Membresía', visible: organization.activo && access.gestiona_membresia },
      { path: 'eventos', label: 'Eventos especiales', short: 'Eventos', visible: organization.activo && (access.gestiona_eventos || access.gestiona_membresia) },
      { path: 'visitas', label: 'Visitas', short: 'Visitas', visible: access.es_admin },
      { path: 'rifas', label: 'Rifas', short: 'Rifas', visible: organization.activo && organization.tipo_id === 'capitulo' && access.es_admin },
      { path: 'sael', label: 'SAEL', short: 'SAEL', visible: organization.activo && organization.tipo_id === 'capitulo' && access.es_admin },
      { path: 'contabilidad', label: 'Contabilidad', short: 'Caja', visible: organization.activo && organization.tipo_id === 'capitulo' && access.es_admin },
      { path: 'reportes', label: 'Reportes', short: 'Reportes', visible: access.es_admin },
      { path: 'configuracion', label: 'Configuración', short: 'Ajustes', visible: access.es_admin }
    ].filter(entry => entry.visible);
  });
  readonly allowed = computed(() => this.menu().some(entry => entry.path === this.section()));
  // En el teléfono caben cinco botones: si hay más módulos, el resto queda bajo "Más".
  readonly primary = 4;
  readonly more = signal(false);
  readonly overflow = computed(() => this.menu().length > this.primary + 1);
  readonly inExtra = computed(() => this.overflow() && this.menu().findIndex(entry => entry.path === this.section()) >= this.primary);
  ngOnInit() { void this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try { this.assigned.set(await this.db.organizations()); }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.loading.set(false); }
  }

  // Mantiene el módulo abierto; si la otra organización no lo tiene, la pantalla lo avisa.
  switchTo(id: string) { this.more.set(false); void this.router.navigate(['/org', id, this.section()]); }

  replaceOrganization(organization: Organization) {
    this.assigned.update(items => items.map(item => item.organization.org_id === organization.org_id ? { ...item, organization } : item));
  }

  async logout() {
    try { if (await this.sync.logout()) await this.router.navigateByUrl('/'); }
    catch (error) { this.error.set(errorText(error)); }
  }
}
