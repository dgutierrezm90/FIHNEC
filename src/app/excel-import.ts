import { Component, inject, input, output, signal } from '@angular/core';
import { Temporal } from '@js-temporal/polyfill';
import { FormsModule } from '@angular/forms';
import { ButtonDirective } from 'primeng/button';
import { Database, errorText, MEMBER_STATES, normalized, Organization, result } from './data';

type Kind = 'miembros' | 'pagos';
type NativePolicy = '' | 'solo-activo' | 'activo-e-interno' | 'ninguno';
type ImportedRow =
  | { fila: number; nombre: string; celular: string | null; fecha: string; activo: boolean;
      tipo_estado?: string; fecha_nacimiento?: string; cedula?: string; correo?: string; padrino?: string }
  | { fila: number; celular: string; anio: number; mes: number | null; tipo: 'mensual' | 'nacional'; pagado: boolean; fecha: string | null };
type Validated = { rows: ImportedRow[]; issues: string[]; native: boolean };

const layouts = {
  miembros: { name: 'Miembros', columns: ['Nombre', 'Celular', 'Fecha de ingreso', 'Activo', 'Tipo', 'Fecha de nacimiento', 'Cédula', 'Correo', 'Padrino'] },
  pagos: { name: 'Pagos', columns: ['Celular', 'Año', 'Mes', 'Tipo', 'Estado', 'Fecha de pago'] }
} as const;
const columnKey = (value: string) => normalized(value).replace(/[^a-z0-9]/g, '');

function parseDate(value: Date | string): string {
  const text = value instanceof Date ? value.toISOString().slice(0,10) : value;
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  const iso = local ? `${local[3]}-${local[2].padStart(2,'0')}-${local[1].padStart(2,'0')}` : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error('usa una fecha en formato AAAA-MM-DD o DD/MM/AAAA.');
  try { return Temporal.PlainDate.from(iso).toString(); }
  catch { throw new Error('la fecha no es válida.'); }
}

function parseBoolean(value: string, truthy: string[], falsy: string[]): boolean {
  const key = normalized(value);
  if (truthy.includes(key)) return true;
  if (falsy.includes(key)) return false;
  throw new Error('el estado no es válido.');
}

function readCell(value: unknown, cached = false): string | Date {
  if (value instanceof Date) return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (cached && ('formula' in value || 'sharedFormula' in value) && 'result' in value) return readCell(value.result);
    if ('richText' in value && Array.isArray(value.richText)) return value.richText.map(item => item.text).join('').trim();
    if ('hyperlink' in value && 'text' in value && typeof value.text === 'string') return value.text.trim();
    throw new Error('reemplaza fórmulas o celdas especiales por valores.');
  }
  return String(value).trim();
}

function contact(value: string): string {
  if (!/^\+?[\d ().-]+$/.test(value)) throw new Error('el celular contiene caracteres no válidos.');
  const digits = value.replace(/\D/g, '');
  const phone = digits.length === 11 && digits.startsWith('506') ? digits.slice(-8) : digits;
  if (phone.length < 7 || phone.length > 15) throw new Error('el celular debe tener entre 7 y 15 dígitos.');
  return phone;
}

function parseRow(kind: Kind, fila: number, get: (column: string) => string | Date, native: boolean): ImportedRow {
  const phone = String(get('Celular'));
  const celular = phone || kind === 'pagos' ? contact(phone) : null;
  if (kind === 'miembros') {
    const nombre = String(get('Nombre'));
    if (!nombre || nombre.length > 180) throw new Error('completa el nombre (hasta 180 caracteres).');
    const fecha = parseDate(get('Fecha de ingreso'));
    const activo = !native && parseBoolean(String(get('Activo')), ['si','1','true','activo'], ['no','0','false','inactivo']);
    const tipo = String(get('Tipo'));
    const tipo_estado = tipo ? MEMBER_STATES.find(([, label]) => normalized(label) === normalized(tipo))?.[0] : undefined;
    if (tipo && !tipo_estado) throw new Error('el tipo no coincide con el catálogo de estados.');
    const birth = get('Fecha de nacimiento');
    const cedula = String(get('Cédula'));
    const correo = String(get('Correo'));
    const padrino = String(get('Padrino'));
    if (cedula.length > 40 || padrino.length > 180 || correo.length > 254 || (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo))) {
      throw new Error('revisa la cédula, el correo o el padrino.');
    }
    return { fila, nombre, celular, fecha, activo, ...(tipo_estado ? { tipo_estado } : {}),
      ...(birth ? { fecha_nacimiento: parseDate(birth) } : {}), ...(cedula ? { cedula } : {}),
      ...(correo ? { correo } : {}), ...(padrino ? { padrino } : {}) };
  }
  const tipo = normalized(String(get('Tipo')));
  if (tipo !== 'mensual' && tipo !== 'nacional') throw new Error('el tipo debe ser Mensual o Nacional.');
  const year = String(get('Año'));
  const anio = Number(year);
  if (!/^\d{4}$/.test(year) || anio < 1900) throw new Error('el año debe tener cuatro cifras y ser 1900 o posterior.');
  const month = String(get('Mes'));
  const mes = month ? Number(month) : null;
  if (tipo === 'mensual' ? mes === null || !Number.isInteger(mes) || mes < 1 || mes > 12 : mes !== null) {
    throw new Error('indica un mes de 1 a 12 para una cuota mensual y deja vacío el mes para un aporte nacional.');
  }
  const pagado = parseBoolean(String(get('Estado')), ['pagado','si','true','1'], ['pendiente','no','false','0']);
  const paymentDate = get('Fecha de pago');
  if (pagado !== Boolean(paymentDate)) throw new Error('incluye fecha solo si el pago está marcado como Pagado.');
  return { fila, celular: celular!, anio, mes, tipo, pagado, fecha: paymentDate ? parseDate(paymentDate) : null };
}

export async function parseExcel(file: ArrayBuffer, kind: Kind): Promise<Validated> {
  const { default: Excel } = await import('exceljs');
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(file);
  const layout = layouts[kind];
  const sheet = workbook.getWorksheet(layout.name) ?? workbook.worksheets[0];
  if (!sheet) throw new Error('El archivo no tiene hojas.');
  if (sheet.actualRowCount > 1001 || sheet.columnCount > 100) {
    throw new Error('Usa una plantilla con hasta 1000 filas de datos sin formato en columnas sobrantes.');
  }
  const nativeHeader = kind === 'miembros' ? Array.from({ length: 12 }, (_, index) => index + 1)
    .find(row => columnKey(String(sheet.getCell(row, 1).value ?? '')) === 'noclasif' &&
      columnKey(String(sheet.getCell(row, 5).value ?? '')) === 'nombreyapellidos') : undefined;
  const native = nativeHeader !== undefined;
  const headerRow = nativeHeader ?? 1;
  const aliases: Record<string, string> = { nombreyapellidos: 'nombre', telefono: 'celular', fechaingreso: 'fechadeingreso',
    fechanacimiento: 'fechadenacimiento' };
  const headers = new Map<string, number>();
  sheet.getRow(headerRow).eachCell((cell, index) => {
    if (native && index > 18) return;
    const key = columnKey(String(readCell(cell.value)));
    if (!key) return;
    const mapped = kind === 'miembros' ? aliases[key] ?? key : key;
    // La lista de capítulo contiene dos encabezados "Días" calculados.
    if (!layout.columns.some(column => columnKey(column) === mapped)) return;
    if (headers.has(mapped)) throw new Error('Hay encabezados de importación repetidos.');
    headers.set(mapped, index);
  });
  const required = kind === 'pagos' ? layout.columns : native ? ['Nombre','Fecha de ingreso','Tipo'] : ['Nombre','Fecha de ingreso','Activo'];
  const missing = required.filter(column => !headers.has(columnKey(column)));
  if (missing.length) throw new Error('Faltan columnas: ' + missing.join(', ') + '.');
  const rows: ImportedRow[] = [];
  const issues: string[] = [];
  const used = new Map<string, number>();
  sheet.eachRow((row, index) => {
    if (index <= headerRow) return;
    const get = (label: string) => {
      const col = headers.get(columnKey(label));
      return col ? readCell(row.getCell(col).value, native && label === 'Fecha de nacimiento') : '';
    };
    try {
      if (layout.columns.every(column => get(column) === '')) return;
      const record = parseRow(kind, index, get, native);
      const keys = 'tipo' in record ? [[record.celular, record.anio, record.tipo, record.mes].join('/')]
        : ['nombre:' + normalized(record.nombre).replace(/\s+/g,' ') + '/' + record.fecha,
          ...(record.celular ? ['tel:' + record.celular] : [])];
      const previous = keys.map(key => used.get(key)).find(Boolean);
      if (previous) throw new Error('repite el registro de la fila ' + previous + '.');
      for (const key of keys) used.set(key, index);
      rows.push(record);
    } catch (error) { issues.push('Fila ' + index + ': ' + errorText(error)); }
  });
  if (!rows.length && !issues.length) throw new Error('La hoja no tiene filas con datos.');
  return { rows, issues, native };
}

@Component({
  selector: 'fihnec-excel-import',
  imports: [FormsModule, ButtonDirective],
  template: `
    <section class="surface inline-form import-panel">
      <div class="subheading"><h2>Importar Excel</h2>
        <button pButton severity="secondary" type="button" [disabled]="busy()" (click)="closed.emit()">Cerrar</button>
      </div>
      <p class="muted">Destino: <strong>{{org().nombre}}</strong>. En Miembros, se puede usar nombre y fecha de ingreso si falta el celular.</p>
      <div class="toolbar">
        <label>Datos a importar
          <select [ngModel]="kind()" (ngModelChange)="setKind($event, file)" [disabled]="busy()">
            <option value="miembros">Miembros</option>
            <option value="pagos">Cuotas y aportes nacionales</option>
          </select>
        </label>
        <button pButton severity="secondary" type="button" [disabled]="busy()" (click)="template()">Descargar plantilla</button>
      </div>
      <label>Archivo Excel (.xlsx)
        <input #file class="file-field" type="file" accept=".xlsx" [disabled]="busy()" (change)="choose(file)">
      </label>
      <p class="muted">Hasta 1000 filas y 5 MB. Se actualizarán los registros que coincidan con el archivo.</p>
      @if (busy()) { <p class="muted" role="status">Procesando…</p> }
      @if (message()) { <p class="alert success" role="status">{{message()}}</p> }
      @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
      @if (preview(); as loaded) {
        @if (loaded.native) {
          <label>Miembros que quedarán activos en este archivo
            <select [ngModel]="nativePolicy()" (ngModelChange)="nativePolicy.set($event)" [disabled]="busy()">
              <option value="">Selecciona cómo interpretar el Excel del capítulo</option>
              <option value="solo-activo">Solo ACTIVO</option>
              <option value="activo-e-interno">ACTIVO y ACTIVO INT</option>
              <option value="ninguno">Todos inactivos</option>
            </select>
          </label>
          <p class="muted">Se conserva el valor de la columna Tipo en cada ficha.</p>
        }
        @if (loaded.issues.length) {
          <div class="alert error" role="alert">
            <strong>Corrige {{loaded.issues.length}} {{loaded.issues.length === 1 ? 'fila' : 'filas'}} antes de importar.</strong>
            <ul>@for (issue of loaded.issues.slice(0,20); track issue) { <li>{{issue}}</li> }</ul>
            @if (loaded.issues.length > 20) { <p>Se muestran las primeras 20.</p> }
          </div>
        }
        @if (loaded.rows.length) {
          <p class="muted">{{loaded.rows.length}} filas válidas en el archivo. Vista previa de hasta 8 filas.</p>
          <div class="table-wrap"><table><thead><tr><th scope="col">Fila</th><th scope="col">Celular</th><th scope="col">Registro</th><th scope="col">Estado</th></tr></thead>
            <tbody>@for (row of loaded.rows.slice(0,8); track row.fila) {
              <tr><td>{{row.fila}}</td><td>{{row.celular || '—'}}</td>
                @if ('nombre' in row) { <td>{{row.nombre}} / {{row.fecha}}</td><td>{{memberStatus(row,loaded.native)}}</td> }
                @else { <td>{{row.tipo === 'nacional' ? 'Aporte nacional' : 'Cuota ' + row.mes}} / {{row.anio}}</td><td>{{row.pagado ? 'Pagado' : 'Pendiente'}}</td> }
              </tr>
            }</tbody>
          </table></div>
          <div class="actions inline-form">
            <button pButton type="button" [disabled]="busy() || !!loaded.issues.length || (loaded.native && !nativePolicy())" (click)="apply(file)">Confirmar importación</button>
          </div>
        }
      }
    </section>
  `
})
export class ExcelImport {
  private readonly db = inject(Database);
  readonly org = input.required<Organization>();
  readonly closed = output<void>();
  readonly imported = output<void>();
  readonly kind = signal<Kind>('miembros');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly preview = signal<Validated | null>(null);
  readonly nativePolicy = signal<NativePolicy>('');

  setKind(kind: Kind, input: HTMLInputElement) {
    this.kind.set(kind);
    this.preview.set(null);
    this.nativePolicy.set('');
    this.error.set('');
    this.message.set('');
    input.value = '';
  }

  async choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    this.preview.set(null);
    this.nativePolicy.set('');
    this.message.set('');
    if (!file || this.busy()) return;
    await this.perform(async () => {
      if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 5 * 1024 * 1024) {
        throw new Error('Selecciona un archivo .xlsx de hasta 5 MB.');
      }
      this.preview.set(await parseExcel(await file.arrayBuffer(), this.kind()));
    });
  }

  async apply(input: HTMLInputElement) {
    const loaded = this.preview();
    if (this.busy() || !loaded || loaded.issues.length || (loaded.native && !this.nativePolicy())) return;
    await this.perform(async () => {
      const p_filas = loaded.native ? loaded.rows.map(row => 'nombre' in row
        ? { ...row, activo: this.memberStatus(row,true) === 'Activo' } : row) : loaded.rows;
      const p_org_id = this.org().org_id;
      const count = this.kind() === 'miembros'
        ? await result<number>(this.db.client.rpc('fihnec_guardar_fichas', { p_org_id, p_filas }))
        : await result<number>(this.db.client.rpc('fihnec_importar_excel', { p_org_id, p_tipo: 'pagos', p_filas }));
      this.preview.set(null);
      input.value = '';
      this.message.set('Importación completada. Filas procesadas: ' + count + '.');
      this.imported.emit();
    });
  }

  memberStatus(row: Extract<ImportedRow,{ nombre: string }>, native: boolean): string {
    if (!native) return row.activo ? 'Activo' : 'Inactivo';
    const policy = this.nativePolicy();
    if (!policy) return 'Por definir';
    return (policy !== 'ninguno' && row.tipo_estado === 'activo') ||
      (policy === 'activo-e-interno' && row.tipo_estado === 'activo_int') ? 'Activo' : 'Inactivo';
  }

  async template() {
    await this.perform(async () => {
      const { default: Excel } = await import('exceljs');
      const workbook = new Excel.Workbook();
      const layout = layouts[this.kind()];
      const sheet = workbook.addWorksheet(layout.name);
      sheet.columns = layout.columns.map(label => ({ header: label, width: label === 'Nombre' ? 32 : 20 }));
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17324D' } };
      sheet.getColumn(layout.columns.indexOf('Celular') + 1).numFmt = '@';
      const guide = workbook.addWorksheet('Instrucciones');
      guide.getColumn(1).width = 100;
      guide.addRows(this.kind() === 'miembros' ? [
        ['Completa la hoja Miembros desde la fila 2. Deja intactos los encabezados.'],
        ['Celular opcional. Las fichas sin celular se cruzan por nombre y fecha de ingreso.'],
        ['Fecha de ingreso: AAAA-MM-DD o DD/MM/AAAA. Activo: Sí o No.'],
        ['Tipo, nacimiento, cédula, correo y padrino son opcionales.'],
        ['Tipos admitidos: ' + MEMBER_STATES.map(([,label]) => label).join(', ') + '.']
      ] : [
        ['Completa la hoja Pagos desde la fila 2. Deja intactos los encabezados.'],
        ['Celular: debe coincidir con el de un miembro registrado.'],
        ['Tipo: Mensual (mes 1-12) o Nacional (mes vacío). Año de 4 cifras.'],
        ['Estado: Pagado o Pendiente. Fecha de pago obligatoria solo cuando es Pagado.']
      ]);
      const bytes = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'fihnec-plantilla-' + this.kind() + '.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    });
  }

  private async perform(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try { await action(); }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
