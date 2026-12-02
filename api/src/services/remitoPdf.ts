// HTML del remito del depósito, con el mismo estilo que la hoja de conformidad (packages/shared/src/printHtml.ts): cabecera con el logo y
// el N°, banner con el título, tabla de datos, secciones con banner y la firma de quien recibe al pie. Un remito sin firmar sale marcado
// como borrador.
import { formatoFechaHora } from './reprogramacionPdf.js';
import type { CargaDia } from './preparacion.js';

export interface RemitoPdfData {
  // 'R-000001'; null si todavía no se firmó (borrador).
  numero: string | null;
  // 'YYYY-MM-DD'.
  fechaRemito: string;
  // Título del documento ('Remito de entrega' por defecto; 'Recibo de devolución' en un recibo).
  titulo?: string;
  // Textos ya armados de cada lado (con el vínculo): 'Fernando Correa (Cliente)', 'Pendiente de firma'...
  entrega: string;
  recibe: string;
  // Quién firma: el que recibe en un remito, el que entrega en un recibo.
  firmaDe?: 'recibe' | 'entrega';
  // Solo firmado: nombre y vínculo de quien firmó (para el pie de la firma).
  firmante?: string | null;
  vinculo?: string | null;
  firmadoAt?: Date | null;
  firmaDataUrl?: string | null;
  // Filas extra de la tabla de datos (ej. adónde van los equipos de un recibo, notas).
  extra?: { k: string; v: string }[];
  carga: CargaDia;
}

export const VINCULO: Record<string, string> = { tecnico: 'Técnico', cliente: 'Cliente', laboratorio: 'Laboratorio', otro: 'Otro' };

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export const formatoNumeroRemito = (n: number) => `R-${String(n).padStart(6, '0')}`;
export const formatoNumeroRecibo = (n: number) => `RC-${String(n).padStart(6, '0')}`;

const fechaCorta = (f: string) => f.split('-').reverse().join('/');

export interface FilaRemito {
  cantidad: number;
  nombre: string;
  serie?: string;
}
export interface GrupoRemito {
  titulo: string;
  filas: FilaRemito[];
}

const TITULO_CATEGORIA: Record<string, string> = { equipo: 'Equipos', pantalla: 'Pantallas', sensor_modulo: 'Sensores y módulos' };

// Agrupa lo que lleva el remito por categoría. Cada equipo con N° de serie va en su fila; lo que no tiene serie se junta por nombre.
export function gruposRemito(c: CargaDia): GrupoRemito[] {
  const grupos: GrupoRemito[] = [];
  for (const [cat, titulo] of Object.entries(TITULO_CATEGORIA)) {
    const filas: FilaRemito[] = [];
    const sinSerie = new Map<string, number>();
    for (const i of c.items.filter((x) => x.categoria === cat)) {
      if (i.serie?.trim()) filas.push({ cantidad: i.cantidad, nombre: i.nombre, serie: i.serie.trim() });
      else sinSerie.set(i.nombre, (sinSerie.get(i.nombre) ?? 0) + i.cantidad);
    }
    for (const [nombre, cantidad] of sinSerie) filas.push({ cantidad, nombre });
    if (filas.length) grupos.push({ titulo, filas });
  }
  if (c.materiales.length) grupos.push({ titulo: 'Materiales', filas: c.materiales.map((m) => ({ cantidad: m.cantidad, nombre: m.nombre })) });
  return grupos;
}

const suma = (c: CargaDia, cat: string) => c.items.filter((i) => i.categoria === cat).reduce((n, i) => n + i.cantidad, 0);

const CSS = `
  :root { --primary: #AD1838; --secondary: #9D273C; --dark: #22293F; --tint: #FBEFF1; --border: #DCD4D6; --ok: #1f7a3d; --okBg: #e6f4ea; --warn: #b45309; --warnBg: #fff4e0; }
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { background: #fff; }
  body { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: var(--dark); font-size: 11.5px; margin: 0; padding: 16px; }

  .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .logo-img { height: 30px; display: block; }
  .logo-fallback { font-weight: 800; color: var(--primary); font-size: 17px; }
  .numero-badge { background: var(--dark); color: #fff; font-weight: 700; font-size: 12.5px; padding: 6px 14px; border-radius: 4px; letter-spacing: 0.3px; }

  .title-banner { background: var(--primary); color: #fff; border-radius: 6px; padding: 9px 14px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .title-banner .t { font-weight: 800; font-size: 15px; letter-spacing: 0.3px; text-transform: uppercase; }
  .status-pill { background: rgba(255,255,255,0.18); border: 1px solid rgba(255,255,255,0.5); border-radius: 20px; padding: 3px 11px; font-size: 10.5px; font-weight: 600; }

  .info-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 11.5px; page-break-inside: avoid; break-inside: avoid; }
  .info-table td { border: 1px solid var(--border); padding: 6px 9px; }
  .info-table .k { background: var(--tint); font-weight: 700; color: var(--secondary); width: 15%; white-space: nowrap; }
  .info-table .v { width: 35%; }

  .section-banner { background: var(--secondary); color: #fff; font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.3px; padding: 6px 10px; border-radius: 4px; margin: 10px 0 6px; page-break-after: avoid; break-after: avoid; }

  table.items { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 4px; }
  .items th { background: var(--tint); color: var(--dark); border: 1px solid var(--border); padding: 6px 8px; text-align: left; }
  .items th.c, .items td.c { width: 70px; text-align: center; }
  .items td { border: 1px solid var(--border); padding: 5px 8px; vertical-align: top; }
  .items tr { page-break-inside: avoid; break-inside: avoid; }
  .items .subhead td { background: #f4eef0; font-weight: 700; color: var(--secondary); font-size: 10.5px; padding: 5px 8px; }
  .items .serie { font-family: 'Courier New', monospace; font-weight: 700; }
  .vacio { border: 1px solid var(--border); border-radius: 5px; padding: 10px; color: #6b6367; }
  .total { font-size: 10.5px; color: #6b6367; font-weight: 600; margin: 6px 0 10px; }


  .sig-row { display: flex; gap: 20px; margin: 14px 0 4px; page-break-inside: avoid; break-inside: avoid; }
  .sig-block { flex: 1; text-align: center; }
  .sig-block img.sig { max-width: 100%; max-height: 72px; border-bottom: 1px solid var(--dark); display: block; margin: 0 auto 4px; }
  .sig-line { border-bottom: 1px solid var(--dark); height: 50px; margin-bottom: 4px; }
  .sig-caption { font-size: 10px; color: #6b6367; font-weight: 600; }
  .keep-together { display: flow-root; page-break-inside: avoid; break-inside: avoid; }
`;

export function buildRemitoHtml(d: RemitoPdfData, logoDataUri?: string): string {
  const firmado = !!d.firmaDataUrl;
  const firmaDe = d.firmaDe ?? 'recibe';
  const vinculo = d.vinculo ? (VINCULO[d.vinculo] ?? d.vinculo) : '';
  const grupos = gruposRemito(d.carga);
  const sinContenido = grupos.length === 0;
  const filas = grupos
    .map(
      (g) =>
        `<tr class="subhead"><td colspan="3">${esc(g.titulo)}</td></tr>` +
        g.filas
          .map((f) => `<tr><td class="c">${esc(f.cantidad)}</td><td>${esc(f.nombre)}</td><td>${f.serie ? `<span class="serie">${esc(f.serie)}</span>` : '—'}</td></tr>`)
          .join(''),
    )
    .join('');
  const total = `Total: ${suma(d.carga, 'equipo')} equipos · ${suma(d.carga, 'pantalla')} pantallas · ${suma(d.carga, 'sensor_modulo')} sensores y módulos · ${d.carga.materiales.reduce((n, m) => n + m.cantidad, 0)} materiales`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>${CSS}</style></head>
<body>
  <div class="header">
    ${logoDataUri ? `<img class="logo-img" src="${esc(logoDataUri)}">` : '<div class="logo-fallback">WARA · Seguimiento y Control</div>'}
    <div class="numero-badge">${d.numero ? `N° ${esc(d.numero)}` : 'BORRADOR'}</div>
  </div>
  <div class="title-banner">
    <span class="t">${esc(d.titulo ?? 'Remito de entrega')}</span>
    <span class="status-pill">${firmado ? 'Firmado · cerrado' : 'Borrador · sin firmar'}</span>
  </div>

  <div class="keep-together">
    <table class="info-table">
      <tr><td class="k">Entrega</td><td class="v">${esc(d.entrega) || '—'}</td><td class="k">Recibe</td><td class="v">${esc(d.recibe) || '—'}</td></tr>
      <tr><td class="k">Fecha del remito</td><td class="v">${esc(fechaCorta(d.fechaRemito))}</td><td class="k">Firmado</td><td class="v">${d.firmadoAt ? esc(formatoFechaHora(d.firmadoAt)) : '—'}</td></tr>
      ${(d.extra ?? []).map((e) => `<tr><td class="k">${esc(e.k)}</td><td class="v" colspan="3">${esc(e.v)}</td></tr>`).join('')}
      <tr><td class="k">${(d.titulo ?? '').includes('Recibo') ? 'N° de recibo' : 'N° de remito'}</td><td class="v" colspan="3" style="font-weight: 700; color: var(--secondary);">${esc(d.numero ?? '—')}</td></tr>
    </table>
  </div>

  <div class="section-banner">Detalle de lo entregado</div>
  ${
    sinContenido
      ? `<div class="vacio">${d.carga.sinCarga ? 'No lleva nada.' : 'Remito vacío.'}</div>`
      : `<table class="items"><tr><th class="c">Cantidad</th><th>Descripción</th><th>N° de serie</th></tr>${filas}</table><div class="total">${esc(total)}</div>`
  }

  <div class="keep-together">
    <div class="sig-row">
      <div class="sig-block">
        ${firmado ? `<img class="sig" src="${esc(d.firmaDataUrl)}">` : '<div class="sig-line"></div>'}
        <div class="sig-caption">Firma de quien ${firmaDe}${firmado && d.firmante ? ` — ${esc(d.firmante)}${vinculo ? ` — ${esc(vinculo)}` : ''}` : ''}</div>
      </div>
    </div>
  </div>
</body></html>`;
}
