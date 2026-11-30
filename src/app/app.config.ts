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
      50: '#eef2f8', 100: '#d9e2f0', 200: '#b5c6e0', 300: '#8aa3ca',
      400: '#5c7cae', 500: '#3f6094', 600: '#2f4d7d', 700: '#233f69',
      800: '#173059', 900: '#102341', 950: '#09172d'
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
