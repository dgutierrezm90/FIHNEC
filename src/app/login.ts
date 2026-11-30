import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonDirective } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Database, errorText } from './data';
import { AppearancePanel } from './appearance';

@Component({
  imports: [FormsModule, InputText, ButtonDirective, AppearancePanel],
  template: `
    <main class="login-layout">
      <section class="login-brand">
        <img src="/fihnec-logo.png" alt="Emblema de FIHNEC" width="112" height="112">
        <h1>Fraternidad Internacional de Hombres de Negocios del Evangelio Completo</h1>
        <p>Gestión de capítulos y avances</p>
      </section>
      <section class="login-panel">
        <form class="login-form" (ngSubmit)="submit()" #form="ngForm">
          <h2>{{ mode() === 'login' ? 'Iniciar sesión' : mode() === 'request' ? 'Recuperar contraseña' : 'Nueva contraseña' }}</h2>
          @if (mode() === 'login') { <p class="muted">Accede a tu capítulo o avance.</p> }
          @if (mode() === 'request') { <p class="muted">Indica tu correo para recibir el enlace de recuperación.</p> }
          @if (mode() !== 'recovery') {
            <label>Correo electrónico
              <input pInputText type="email" name="email" [(ngModel)]="email" autocomplete="username" email required>
            </label>
          }
          @if (mode() !== 'request') {
            <label>{{ mode() === 'recovery' ? 'Nueva contraseña' : 'Contraseña' }}
              <input pInputText type="password" name="password" [(ngModel)]="password" required
                [attr.minlength]="mode() === 'recovery' ? 8 : null"
                [attr.autocomplete]="mode() === 'recovery' ? 'new-password' : 'current-password'">
            </label>
          }
          @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
          @if (notice()) { <p class="alert success" role="status">{{notice()}}</p> }
          <button pButton type="submit" [disabled]="busy() || form.invalid">
            {{ busy() ? 'Procesando…' : mode() === 'login' ? 'Entrar' : mode() === 'request' ? 'Enviar enlace' : 'Guardar contraseña' }}
          </button>
          @if (mode() !== 'recovery') {
            <button class="text-button" type="button" (click)="switchMode()">
              {{ mode() === 'login' ? 'Recuperar contraseña' : 'Volver al inicio de sesión' }}
            </button>
          }
        </form>
        <fihnec-appearance look="plain" />
      </section>
    </main>
  `
})
export class Login {
  private readonly db = inject(Database);
  private readonly router = inject(Router);
  readonly mode = signal<'login' | 'request' | 'recovery'>('login');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  email = '';
  password = '';

  constructor() {
    effect(() => {
      if (this.db.recovery() && this.db.session()) {
        this.mode.set('recovery');
        this.notice.set('');
        this.error.set('');
      }
    });
    void this.db.ready.then(() => {
      if (this.db.recovery() && this.db.session()) {
        this.mode.set('recovery');
      } else if (location.pathname === '/recuperar') {
        this.mode.set('request');
        this.notice.set('Solicita un nuevo enlace si el anterior venció o se abrió en otro navegador.');
      } else if (this.db.session()) {
        void this.router.navigateByUrl('/organizaciones');
      }
    });
  }

  switchMode(): void {
    this.mode.set(this.mode() === 'login' ? 'request' : 'login');
    this.notice.set('');
    this.error.set('');
    this.password = '';
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const auth = this.db.client.auth;
      if (this.mode() === 'login') {
        const { data, error } = await auth.signInWithPassword({ email: this.email.trim(), password: this.password });
        if (error) throw error;
        this.db.session.set(data.session);
        this.password = '';
        await this.router.navigateByUrl('/organizaciones');
      } else if (this.mode() === 'request') {
        const { error } = await auth.resetPasswordForEmail(this.email.trim(), { redirectTo: location.origin + '/recuperar' });
        if (error) throw error;
        this.notice.set('Si el correo está registrado, recibirás un enlace de recuperación.');
      } else {
        const { error } = await auth.updateUser({ password: this.password });
        if (error) throw error;
        this.db.recovery.set(false);
        this.password = '';
        await this.router.navigateByUrl('/organizaciones');
      }
    } catch (error) {
      this.error.set(errorText(error));
    } finally {
      this.busy.set(false);
    }
  }
}
