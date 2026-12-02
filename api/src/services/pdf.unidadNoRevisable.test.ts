import { describe, expect, it } from 'vitest';
import { buildPrintHtml, newRecord, type PrintableConformidad } from '@wara/shared';

// Desinstalación de una unidad que no se puede revisar: en el PDF del cliente el checklist se reemplaza por un recuadro con el motivo.
function hoja(over: Partial<PrintableConformidad> = {}): PrintableConformidad {
  const r = newRecord('x', new Date('2026-11-24T10:00:00Z'));
  return {
    ...r,
    tipoServicio: 'desinstalacion',
    numero: 'N-2',
    cliente: 'Cliente SA',
    matricula: 'AB 123 CD',
    pre: { ...r.pre, checklist: { ...r.pre.checklist, item1: 'SI', item2: 'NO' } },
    ...over,
  } as PrintableConformidad;
}

describe('PDF: unidad no revisable', () => {
  it('el recuadro lleva el motivo y la descripción que escribió el técnico, y no se imprime el checklist', async () => {
    const html = await buildPrintHtml(hoja({ unidadNoRevisable: { motivo: 'otro', detalle: 'unidad vendida, el cliente no la tiene' } }));
    expect(html).toContain('Checklist no realizado');
    expect(html).toContain('unidad vendida, el cliente no la tiene');
    expect(html).not.toContain('<table class="check-table">');
  });
  it('sin eso, las respuestas del checklist se imprimen como siempre', async () => {
    const html = await buildPrintHtml(hoja());
    expect(html).toContain('opt si sel');
    expect(html).toContain('opt no sel');
    expect(html).not.toContain('Equipo no encontrado');
  });
});
