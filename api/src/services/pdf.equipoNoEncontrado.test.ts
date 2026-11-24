import { describe, expect, it } from 'vitest';
import { buildPrintHtml, newRecord, type PrintableConformidad } from '@wara/shared';

// Desinstalación con "No se encontró el equipo": el checklist sale sin tildar y el motivo en su tarjeta.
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

describe('PDF: equipo no encontrado', () => {
  it('con el equipo no encontrado, el checklist sale sin tildar y figura el texto genérico, sin el detalle interno', async () => {
    const html = await buildPrintHtml(hoja({ equipoNoEncontrado: { detalle: 'lo desinstaló un tercero' } }));
    expect(html).toContain('Equipo no encontrado');
    expect(html).toContain('no se encuentra o se extravió');
    expect(html).not.toContain('lo desinstaló un tercero');
    expect(html).toContain('<table class="check-table">');
    expect(html).not.toContain('opt si sel');
    expect(html).not.toContain('opt no sel');
  });
  it('unidad no revisable por "Otro": el recuadro lleva la descripción que escribió el técnico', async () => {
    const html = await buildPrintHtml(hoja({ unidadNoRevisable: { motivo: 'otro', detalle: 'unidad vendida, el cliente no la tiene' } }));
    expect(html).toContain('Checklist no realizado');
    expect(html).toContain('unidad vendida, el cliente no la tiene');
    expect(html).not.toContain('<table class="check-table">');
  });
  it('sin eso, las respuestas del checklist se imprimen como siempre', async () => {
    const html = await buildPrintHtml(hoja());
    expect(html).toContain('opt si sel');
    expect(html).toContain('opt no sel');
  });
});
