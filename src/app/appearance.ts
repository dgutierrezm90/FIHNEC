import { Component, effect, inject, Injectable, input, signal } from '@angular/core';
import { Database } from './data';

export const SCALES = [90, 100, 115, 130, 150] as const;
export type Theme = 'claro' | 'oscuro' | 'auto';
interface Settings { escala: number; tema: Theme }

// La misma clave se lee en index.html para pintar el tema antes de que cargue la aplicación.
const KEY = 'fihnec-apariencia';
const THEMES: [Theme, string][] = [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['auto', 'Automático']];

function valid(value: unknown): Settings {
  const data = (value ?? {}) as Partial<Settings>;
  return {
    escala: SCALES.includes(data.escala as typeof SCALES[number]) ? data.escala! : 100,
    tema: THEMES.some(([id]) => id === data.tema) ? data.tema! : 'claro'
  };
}

function stored(): Settings {
  try { return valid(JSON.parse(localStorage.getItem(KEY) ?? 'null')); }
  catch { return valid(null); }
}

// Preferencia de cada persona: se guarda en su cuenta y, antes de entrar, se usa la del dispositivo.
@Injectable({ providedIn: 'root' })
export class Preferences {
  private readonly db = inject(Database);
  private readonly dark = matchMedia('(prefers-color-scheme: dark)');
  readonly settings = signal(stored());
  private loadedFor = '';

  constructor() {
    this.apply();
    this.dark.addEventListener('change', () => this.apply());
    effect(() => {
      const user = this.db.session()?.user;
      if (!user) { this.loadedFor = ''; return; }
      // Solo al entrar: así una respuesta atrasada no deshace una elección reciente.
      if (this.loadedFor === user.id) return;
      this.loadedFor = user.id;
      const saved = user.user_metadata?.['apariencia'];
      if (saved) this.set(valid(saved));
    });
  }

  change(values: Partial<Settings>) {
    const next = { ...this.settings(), ...values };
    this.set(next);
    // Si no se puede guardar en la cuenta, la elección queda en este dispositivo.
    if (this.db.session()) void this.db.client.auth.updateUser({ data: { apariencia: next } }).catch(() => undefined);
  }

  private set(value: Settings) {
    this.settings.set(value);
    this.apply();
    try { localStorage.setItem(KEY, JSON.stringify(value)); }
    catch { /* Sin almacenamiento, dura hasta recargar. */ }
  }

  private apply() {
    const { escala, tema } = this.settings();
    const root = document.documentElement;
    root.style.setProperty('--scale', String(escala / 100));
    root.dataset['theme'] = tema === 'oscuro' || (tema === 'auto' && this.dark.matches) ? 'dark' : 'light';
  }
}

@Component({
  selector: 'fihnec-appearance',
  host: { '[class.open]': 'open()' },
  template: `
    <button type="button" [class]="look()" [attr.aria-expanded]="open()" (click)="open.set(!open())">{{text()}}</button>
    @if (open()) {
      <div class="appearance">
        <p>Tamaño de letra</p>
        <div class="choices" role="group" aria-label="Tamaño de letra">
          <button type="button" class="choice" aria-label="Letra más pequeña" [disabled]="index() === 0" (click)="step(-1)">A −</button>
          <output aria-live="polite">{{preferences.settings().escala}} %</output>
          <button type="button" class="choice" aria-label="Letra más grande" [disabled]="index() === scales.length - 1" (click)="step(1)">A +</button>
        </div>
        <p>Colores</p>
        <div class="choices" role="group" aria-label="Colores">
          @for (theme of themes; track theme[0]) {
            <button type="button" class="choice" [attr.aria-pressed]="preferences.settings().tema === theme[0]"
              (click)="preferences.change({ tema: theme[0] })">{{theme[1]}}</button>
          }
        </div>
      </div>
    }
  `
})
export class AppearancePanel {
  readonly preferences = inject(Preferences);
  readonly look = input<'rail-button' | 'plain'>('rail-button');
  readonly text = input('Letra y colores');
  readonly open = signal(false);
  readonly scales = SCALES;
  readonly themes = THEMES;

  index() { return SCALES.indexOf(this.preferences.settings().escala as typeof SCALES[number]); }
  step(direction: 1 | -1) {
    const next = SCALES[this.index() + direction];
    if (next) this.preferences.change({ escala: next });
  }
}
