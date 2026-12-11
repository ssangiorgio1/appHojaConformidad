// HTML de la constancia de visita fallida que se adjunta al ticket de Odoo: el técnico llegó dentro del rango horario
// agendado y la visita no pudo hacerse (la unidad no estaba, o se reprogramó). Es el respaldo para facturar VIS.003. Si el
// técnico llegó después de que terminó el rango, NO va esta constancia sino el PDF de reprogramación sin cargo (ver
// reprogramacionPdf.ts). Ver docs-visita-fallida-pdf.md.
import { formatoFechaHora, formatoHora } from './reprogramacionPdf.js';

export interface ConstanciaVisitaFallidaData {
  subtareaNombre: string;
  clienteNombre: string;
  ticketNumero: number;
  tecnicoNombre: string;
  horaAgendada?: Date | null;
  // Fin del rango horario agendado.
  horaFinAgendada?: Date | null;
  // Por qué no se hizo la visita: la unidad no estaba (default), o se canceló el PRE y se reprograma.
  tipo?: 'no_encontrada' | 'pre_cancelado';
  // Cuándo marcó "llegué" el técnico: la prueba de presencia.
  llegadaAt?: Date | null;
  reportadaAt: Date;
  motivo: string;
  // Si ya se reprogramó, para cuándo.
  nuevaInicio?: Date | null;
  // La constancia sale en el momento en que el técnico reporta: la fecha nueva todavía no está confirmada. Con fecha propuesta
  // se imprime como estimada (a confirmar con el cliente y coordinación); sin fecha, se avisa que se va a coordinar.
  alReportar?: boolean;
}

function cajaFecha(data: ConstanciaVisitaFallidaData): string {
  if (data.alReportar) {
    return data.nuevaInicio
      ? `<div class="fecha">Fecha estimada para la nueva visita: <b>${esc(formatoFechaHora(data.nuevaInicio))}</b>. A confirmar con el cliente y con coordinación.</div>`
      : `<div class="fecha">La nueva fecha de la visita se va a coordinar con el cliente.</div>`;
  }
  return data.nuevaInicio ? `<div class="fecha">La visita se reprograma para el <b>${esc(formatoFechaHora(data.nuevaInicio))}</b>.</div>` : '';
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function buildConstanciaVisitaFallidaHtml(data: ConstanciaVisitaFallidaData, logoDataUri?: string): string {
  // "Reprogramar" (el técnico pospone la visita): otro título y sin la leyenda de facturación; "no está" es la visita fallida.
  const reprograma = data.tipo === 'pre_cancelado';
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; margin: 32px; font-size: 14px; }
  header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #1a1a1a; padding-bottom: 12px; }
  header img { height: 44px; }
  h1 { font-size: 20px; margin: 0; }
  .unidad { font-size: 28px; font-weight: bold; margin: 24px 0 4px; }
  .fecha { background: #f1f5f9; border-left: 4px solid #0f766e; padding: 12px 16px; margin: 20px 0; }
  table { border-collapse: collapse; width: 100%; margin-top: 16px; }
  td { padding: 6px 0; vertical-align: top; }
  td:first-child { width: 160px; color: #555; }
  .nota { color: #555; font-size: 12px; margin-top: 24px; }
</style></head><body>
  <header><h1>${reprograma ? 'Constancia de reprogramación de visita' : 'Constancia de visita fallida'}</h1>${logoDataUri ? `<img src="${logoDataUri}" alt="WARA">` : ''}</header>
  <div class="unidad">${esc(data.subtareaNombre || 'Unidad')}</div>
  <div>${esc(data.clienteNombre)} · Ticket #${esc(data.ticketNumero)}</div>
  <table>
    <tr><td>Motivo</td><td>${esc(data.motivo)}</td></tr>
    <tr><td>Técnico</td><td>${esc(data.tecnicoNombre)}</td></tr>
    ${data.horaAgendada ? `<tr><td>Rango agendado</td><td>${esc(formatoFechaHora(data.horaAgendada))}${data.horaFinAgendada ? ` a ${esc(formatoHora(data.horaFinAgendada))}` : ''}</td></tr>` : ''}
  </table>
  ${cajaFecha(data)}
  ${reprograma ? '' : '<p class="nota">Coordinación define si esta visita se factura como visita fallida.</p>'}
</body></html>`;
}
