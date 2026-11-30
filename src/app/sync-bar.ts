import { Component, effect, inject, input, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { ButtonDirective } from 'primeng/button';
import { Access, Database, dateLabel, errorText, Organization } from './data';
import { Change } from './local';
import { Sync } from './sync';

@Component({
  selector: 'fihnec-sync-bar',
  imports: [ButtonDirective],
  // Sin caja propia, para que el aviso quede fijo mientras se baja por la lista.
  host: { style: 'display: contents' },
  template: `
    @if (newVersion()) {
      <div class="alert actions" role="status"><span>Hay una versión nueva de la aplicación.</span>
        <button pButton type="button" (click)="reload()">Actualizar</button></div>
    }
    @if (!sync.online() || db.unreachable() || sync.pending().length) {
      <div class="sync-strip" role="status">
        <span>
          @if (!sync.online()) { <strong>Sin conexión.</strong> }
          @else if (db.unreachable()) { <strong>Señal débil: el servidor no responde.</strong> }
          @if (sync.pending().length) {
            {{sync.pending().length}} {{sync.pending().length === 1 ? 'cambio guardado' : 'cambios guardados'}} en este equipo, por enviar.
          } @else { Asistencia, cenas, visitantes e ingreso se guardan en este equipo. }
        </span>
        @if (sync.online()) {
          <button pButton type="button" severity="secondary" [disabled]="sync.sending()" (click)="sync.flush()">
            {{sync.sending() ? 'Enviando…' : 'Enviar ahora'}}</button>
        }
      </div>
    }
    @if (sync.review().length) {
      <section class="alert error review" role="alert">
        <h2>Por revisar ({{sync.review().length}})</h2>
        <p>El servidor no aceptó estos cambios. Siguen guardados hasta que decidas.</p>
        <ul>
          @for (change of sync.review(); track change.id) {
            <li><span>{{change.label}}. {{change.error}}</span>
              <span class="actions">
                <button pButton type="button" severity="secondary" [disabled]="!sync.online()" (click)="sync.retry(change)">Reintentar</button>
                <button pButton type="button" severity="secondary" (click)="discard(change)">Descartar</button>
              </span></li>
          }
        </ul>
      </section>
    }
    <div class="prepare">
      <button type="button" class="text-button" [disabled]="busy() || !sync.online()" (click)="prepare()">
        {{busy() ? 'Preparando…' : 'Preparar para usar sin conexión'}}</button>
      <span class="muted" role="status">{{message()}}</span>
    </div>
  `
})
export class SyncBar {
  readonly sync = inject(Sync);
  readonly db = inject(Database);
  private readonly updates = inject(SwUpdate);
  readonly org = input.required<Organization>();
  readonly access = input.required<Access>();
  readonly busy = signal(false);
  readonly message = signal('');
  readonly newVersion = signal(false);

  constructor() {
    if (this.updates.isEnabled) {
      this.updates.versionUpdates.subscribe(event => { if (event.type === 'VERSION_READY') this.newVersion.set(true); });
      void this.updates.checkForUpdate().catch(() => false);
    }
    effect(() => {
      const org = this.org();
      void this.sync.preparedAt(org.org_id).then(when => this.message.set(when ? this.ready(when) : ''));
    });
  }

  async prepare() {
    this.busy.set(true);
    this.message.set('');
    try {
      const access = this.access();
      const when = await this.sync.prepare(this.org().org_id, access.gestiona_eventos || access.gestiona_membresia);
      // La aplicación misma (no solo los datos) debe quedar guardada para abrir sin señal.
      this.message.set(this.updates.isEnabled && navigator.serviceWorker.controller ? this.ready(when)
        : this.ready(when) + ' · Recarga la página una vez, con internet, para que también abra sin señal.');
    } catch (error) { this.message.set('No se pudo preparar. ' + errorText(error)); }
    finally { this.busy.set(false); }
  }

  discard(change: Change) {
    if (window.confirm('¿Descartar este cambio? No se podrá recuperar: ' + change.label)) void this.sync.discard(change);
  }

  reload() { location.reload(); }

  private ready(when: string) { return 'Datos guardados en este equipo el ' + dateLabel(when, this.org().zona_horaria); }
}
