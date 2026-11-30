import { Component, effect, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { Database } from './data';
import { Preferences } from './appearance';

@Component({
  selector: 'fihnec-root',
  imports: [RouterOutlet],
  template: '<router-outlet />'
})
export class App {
  private readonly db = inject(Database);
  private readonly router = inject(Router);
  // Se crea aquí para que la apariencia se aplique en todas las pantallas.
  protected readonly preferences = inject(Preferences);

  constructor() {
    this.db.client.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') queueMicrotask(() => void this.router.navigateByUrl('/'));
    });
    effect(() => {
      if (this.db.recovery() && this.router.url !== '/recuperar') void this.router.navigateByUrl('/recuperar');
    });
  }
}
