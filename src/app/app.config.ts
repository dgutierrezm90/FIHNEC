import { ApplicationConfig, inject, isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { CanActivateFn, provideRouter, Router, Routes, withComponentInputBinding } from '@angular/router';
import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';
import { providePrimeNG } from 'primeng/config';
import { Database } from './data';
import { runtimeConfig } from './runtime-config';

const signedIn: CanActivateFn = async () => {
  const db = inject(Database);
  const router = inject(Router);
  await db.ready;
  return db.session() && !db.recovery() ? true : router.createUrlTree([db.recovery() ? '/recuperar' : '/']);
};

const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./login').then(m => m.Login) },
  { path: 'recuperar', loadComponent: () => import('./login').then(m => m.Login) },
  { path: 'organizaciones', canActivate: [signedIn], loadComponent: () => import('./workspace').then(m => m.Organizations) },
  { path: 'org/:orgId/:section', canActivate: [signedIn], loadComponent: () => import('./workspace').then(m => m.Workspace) },
  { path: '**', redirectTo: '' }
];

const Fraternity = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#e1ece7', 100: '#c6dbd3', 200: '#9dc0b3', 300: '#74a393',
      400: '#4b8573', 500: '#2f6a58', 600: '#215747', 700: '#17493c',
      800: '#0f3d33', 900: '#092a23', 950: '#051b16'
    },
    colorScheme: {
      light: { primary: { color: '{primary.800}', hoverColor: '{primary.900}', activeColor: '{primary.950}', contrastColor: '#ffffff' } }
    }
  }
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes, withComponentInputBinding()),
    // Guarda la aplicación en el equipo para que abra sin conexión.
    provideServiceWorker('ngsw-worker.js', { enabled: !isDevMode(), registrationStrategy: 'registerImmediately' }),
    providePrimeNG({
      theme: { preset: Fraternity, options: { darkModeSelector: false } },
      ...(runtimeConfig.primeLicense ? { license: runtimeConfig.primeLicense } : {})
    })
  ]
};
