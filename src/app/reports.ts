import { Component, input, signal } from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { errorText } from './data';

type Cell = string | number;
export interface Report {
  title: string;
  chapter: string;
  period: string;
  notes: string[];
  columns: string[];
  rows: Cell[][];
  landscape?: boolean;
}

const logo = () => fetch('/fihnec-logo.png').then(response => {
  if (!response.ok) throw new Error('No se pudo cargar el emblema para el reporte.');
  return response.arrayBuffer();
});

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function excel(report: Report, filename: string) {
  const { default: Excel } = await import('exceljs');
  const workbook = new Excel.Workbook();
  workbook.creator = 'FIHNEC';
  const detail = workbook.addWorksheet('Detalle');
  const summary = workbook.addWorksheet('Resumen');
  const picture = workbook.addImage({ buffer: await logo(), extension: 'png' });
  for (const sheet of [detail, summary]) {
    sheet.addImage(picture, { tl: { col: 0, row: 0 }, ext: { width: 54, height: 54 } });
    sheet.getCell('B1').value = report.title;
    sheet.getCell('B1').font = { bold: true, size: 16, color: { argb: 'FF17324D' } };
    sheet.getCell('B2').value = report.chapter;
    sheet.getCell('B3').value = report.period;
    sheet.getCell('B4').value = 'Emisión: ' + new Date().toLocaleString('es-CR');
  }
  report.notes.forEach((line, index) => { summary.getCell('B' + (6 + index)).value = line; });
  summary.getColumn(2).width = 85;
  detail.addRow([]);
  const header = detail.addRow(report.columns);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17324D' } };
  for (const row of report.rows) detail.addRow(row);
  detail.columns.forEach((column, index) => { column.width = index === 0 ? 30 : Math.max(12, report.columns[index].length + 2); });
  detail.views = [{ state: 'frozen', ySplit: header.number }];
  detail.autoFilter = { from: { row: header.number, column: 1 }, to: { row: header.number, column: report.columns.length } };
  const bytes = await workbook.xlsx.writeBuffer();
  download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename + '.xlsx');
}

async function pdf(report: Report, filename: string) {
  const [{ jsPDF }, { autoTable }, image] = await Promise.all([import('jspdf'), import('jspdf-autotable'), logo()]);
  const doc = new jsPDF({ orientation: report.landscape ? 'landscape' : 'portrait' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const imageData = new Uint8Array(image);
  const properties = doc.getImageProperties(imageData);
  const imageWidth = Math.min(18, 18 * properties.width / properties.height);
  const imageHeight = Math.min(18, 18 * properties.height / properties.width);
  const heading = (page: number) => {
    doc.addImage(imageData, 'PNG', 12, 9, imageWidth, imageHeight);
    doc.setTextColor('#17324d');
    doc.setFontSize(14);
    doc.text(report.title, 34, 14);
    doc.setFontSize(9);
    doc.text(doc.splitTextToSize(report.chapter + ' / ' + report.period, width - 47), 34, 20);
    if (page === 1) {
      doc.text('Emisión: ' + new Date().toLocaleString('es-CR'), 12, 32);
      doc.text(report.notes.flatMap(line => doc.splitTextToSize(line, width - 24)), 12, 38);
    }
    doc.setDrawColor('#a87524');
    doc.line(12, 27, width - 12, 27);
  };
  const noteLines = report.notes.reduce((total, line) => total + doc.splitTextToSize(line, width - 24).length, 0);
  autoTable(doc, {
    head: [report.columns], body: report.rows, startY: 42 + noteLines * 4,
    margin: { left: 12, right: 12, top: 31, bottom: 14 },
    styles: { fontSize: report.landscape ? 8 : 9 },
    headStyles: { fillColor: '#17324d' }, showHead: 'everyPage',
    willDrawPage: ({ pageNumber }) => heading(pageNumber)
  });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFontSize(9);
    doc.setTextColor('#526476');
    doc.text(`Página ${page} de ${pages}`, width - 12, height - 6, { align: 'right' });
  }
  doc.save(filename + '.pdf');
}

@Component({
  selector: 'fihnec-export',
  imports: [ButtonDirective],
  template: `
    <details class="export"><summary>Exportar</summary>
      <div class="export-actions">
        <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="generate('excel')">Excel</button>
        <button pButton type="button" severity="secondary" [disabled]="busy()" (click)="generate('pdf')">PDF</button>
      </div>
    </details>
    @if (error()) { <p class="alert error" role="alert">{{error()}}</p> }
  `
})
export class ExportReport {
  readonly report = input.required<Report>();
  readonly busy = signal(false);
  readonly error = signal('');

  async generate(format: 'excel' | 'pdf') {
    this.busy.set(true);
    this.error.set('');
    const report = this.report();
    const filename = ('FIHNEC ' + report.title + ' ' + report.period).normalize('NFD')
      .replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '').toLowerCase();
    try { await (format === 'excel' ? excel : pdf)(report, filename); }
    catch (error) { this.error.set(errorText(error)); }
    finally { this.busy.set(false); }
  }
}
