import { ApplicationConfig, inject } from '@angular/core';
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
      50: '#eaf1f7', 100: '#d2e0ec', 200: '#afc6db', 300: '#8caac4',
      400: '#6488aa', 500: '#456885', 600: '#325574', 700: '#25435f',
      800: '#17324d', 900: '#10273d', 950: '#0c2032'
    },
    colorScheme: {
      light: { primary: { color: '{primary.800}', hoverColor: '{primary.900}', activeColor: '{primary.950}', contrastColor: '#ffffff' } }
    }
  }
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes, withComponentInputBinding()),
    providePrimeNG({
      theme: { preset: Fraternity, options: { darkModeSelector: false } },
      ...(runtimeConfig.primeLicense ? { license: runtimeConfig.primeLicense } : {})
    })
  ]
};
