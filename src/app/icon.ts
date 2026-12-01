import { Component, input } from '@angular/core';

// Dibujos simples de trazo; siempre van acompañados de texto.
const PATHS: Record<string, string> = {
  inicio: 'M3 11l9-7 9 7M5.5 9.5V20h13V9.5M10 20v-5h4v5',
  asistencia: 'M4 5.5h16V20H4zM4 10h16M8 3v4M16 3v4M8.5 15l2.5 2.5 4.5-5',
  membresia: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.600 3-5.500 6.500-5.500s5.900 1.900 6.500 5.500M16 4.500a3.500 3.500 0 0 1 0 6.500M17.500 14.700c2.300.600 3.600 2.400 4 5.300',
  eventos: 'M12 3l2.700 5.600 6 .800-4.400 4.200 1.100 6-5.400-2.900-5.400 2.900 1.100-6L3.300 9.400l6-.800z',
  visitas: 'M13 20h6V4h-6M3 12h12m-4-4 4 4-4 4',
  rifas: 'M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 6v2m0 3v2m0 3v2',
  sael: 'M2 9l10-5 10 5-10 5zM6 11v6c3 3 9 3 12 0v-6M22 9v6',
  contabilidad: 'M4 7h16v12H4zM4 11h16M7 15h4M15 15h2M8 7V5h8v2',
  reportes: 'M4 4v16h16M8 16v-4m4 4V8m4 8v-6m4 6V5',
  mas: 'M5 12h.01M12 12h.01M19 12h.01',
  menos: 'M6 9l6 6 6-6',
  configuracion: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5'
};

@Component({
  selector: 'fihnec-icon',
  host: { style: 'display: contents' },
  template: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="paths[name()]" /></svg>`
})
export class Icon {
  readonly name = input.required<string>();
  readonly paths = PATHS;
}
