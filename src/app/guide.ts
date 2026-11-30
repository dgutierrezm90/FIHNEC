import { Component, computed, effect, inject, Injectable, input, signal } from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Database } from './data';
import { GUIDES, GuideStep } from './guide-content';

interface Progress { vistas: string[]; oculta?: boolean }

const key = (user: string) => 'fihnec-guia-' + user;

function valid(value: unknown): Progress {
  const data = (value ?? {}) as Partial<Progress>;
  return {
    vistas: Array.isArray(data.vistas) ? data.vistas.filter(item => typeof item === 'string') : [],
    ...(typeof data.oculta === 'boolean' ? { oculta: data.oculta } : {})
  };
}

// Qué ayudas ya vio cada persona: se guarda en su cuenta y en el dispositivo.
@Injectable({ providedIn: 'root' })
export class GuideProgress {
  private readonly db = inject(Database);
  readonly progress = signal<Progress | null>(null);
  private loadedFor = '';

  constructor() {
    effect(() => {
      const user = this.db.session()?.user;
      if (!user) { this.loadedFor = ''; this.progress.set(null); return; }
      if (this.loadedFor === user.id) return;
      this.loadedFor = user.id;
      const account = valid(user.user_metadata?.['guia']);
      let device = valid(null);
      try { device = valid(JSON.parse(localStorage.getItem(key(user.id)) ?? 'null')); }
      catch { /* Sin almacenamiento, cuenta lo guardado en la cuenta. */ }
      this.progress.set({ ...account, ...device, vistas: [...new Set([...account.vistas, ...device.vistas])] });
    });
  }

  pending(screen: string) {
    const progress = this.progress();
    return !!progress && !progress.oculta && !progress.vistas.includes(screen);
  }

  change(update: (current: Progress) => Progress) {
    const user = this.db.session()?.user.id;
    const current = this.progress();
    if (!user || !current) return;
    const next = update(current);
    this.progress.set(next);
    try { localStorage.setItem(key(user), JSON.stringify(next)); }
    catch { /* Dura hasta recargar. */ }
    void this.db.client.auth.updateUser({ data: { guia: next } }).catch(() => undefined);
  }
}

@Component({
  selector: 'fihnec-guide',
  imports: [ButtonDirective],
  template: `
    @if (topic(); as topic) {
      @if (!open()) {
        <button type="button" class="help-button" (click)="opened.set(screen())"><span aria-hidden="true">?</span> Ayuda</button>
      } @else {
        @if (away() === screen()) { <button type="button" class="guide-back" (click)="back()">↑ Volver a la ayuda</button> }
        <section class="guide card" aria-labelledby="guide-title">
          <h2 id="guide-title">Cómo usar {{topic.name}}</h2>
          <p>{{topic.intro}}</p>
          <ol>
            @for (step of steps(); track step.title) {
              <li>
                <div><strong>{{step.title}}</strong><p>{{step.detail}}</p></div>
                @if (step.show || step.css) {
                  <button pButton type="button" severity="secondary" [attr.aria-label]="'Muéstrame: ' + step.title"
                    (click)="point(step)">Muéstrame</button>
                }
              </li>
            }
          </ol>
          <p class="guide-note" role="status">{{note()}}</p>
          <div class="actions">
            <button pButton type="button" (click)="close()">Entendido, cerrar</button>
            @if (progress.progress()?.oculta) {
              <button type="button" class="text-button" (click)="automatic(true)">Volver a abrir la ayuda sola</button>
            } @else {
              <button type="button" class="text-button" (click)="automatic(false)">No abrir la ayuda sola</button>
            }
          </div>
          <p class="muted">Puedes volver a verla con el botón "Ayuda".</p>
        </section>
      }
    }
  `
})
export class Guide {
  readonly progress = inject(GuideProgress);
  readonly screen = input.required<string>();
  readonly admin = input(false);
  readonly opened = signal('');
  readonly note = signal('');
  // Tras "Muéstrame" la persona queda lejos de los pasos: se ofrece regresar.
  readonly away = signal('');
  readonly topic = computed(() => GUIDES[this.screen()]);
  readonly steps = computed(() => this.topic()?.steps.filter(step => !step.adminOnly || this.admin()) ?? []);
  readonly open = computed(() => this.opened() === this.screen() || this.progress.pending(this.screen()));
  private timer = 0;

  close() {
    const screen = this.screen();
    this.opened.set('');
    this.note.set('');
    this.away.set('');
    this.progress.change(current => ({ ...current, vistas: [...new Set([...current.vistas, screen])] }));
  }

  automatic(on: boolean) {
    // Se mantiene abierta hasta que la persona la cierre.
    this.opened.set(this.screen());
    this.progress.change(current => ({ ...current, oculta: !on }));
    this.note.set(on ? 'La ayuda volverá a abrirse en las pantallas que no has visto.' : 'La ayuda ya no se abrirá sola.');
  }

  back() {
    this.away.set('');
    document.querySelector('.guide')?.scrollIntoView({ block: 'start' });
  }

  // Lleva hasta el botón o la zona del paso y la resalta unos segundos.
  point(step: GuideStep) {
    const target = this.find(step);
    document.querySelectorAll('.guide-spot').forEach(item => item.classList.remove('guide-spot'));
    window.clearTimeout(this.timer);
    if (!target) {
      this.note.set('"' + step.title + '" no está a la vista ahora. Revisa el paso anterior o espera a que cargue la pantalla.');
      return;
    }
    this.note.set('');
    this.away.set(this.screen());
    target.classList.add('guide-spot');
    target.scrollIntoView({ block: 'center' });
    if (target.matches('button, a, input')) target.focus({ preventScroll: true });
    this.timer = window.setTimeout(() => target.classList.remove('guide-spot'), 6000);
  }

  private find(step: GuideStep): HTMLElement | undefined {
    const area = document.querySelector('main.workspace');
    if (!area) return;
    const matches = [...area.querySelectorAll<HTMLElement>(step.css ?? 'button, a')]
      .filter(item => !item.closest('.guide') && item.getClientRects().length);
    return step.css ? matches[0] : matches.find(item => item.textContent?.trim() === step.show);
  }
}
