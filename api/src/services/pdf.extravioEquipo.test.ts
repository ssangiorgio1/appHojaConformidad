import { describe, expect, it } from 'vitest';
import { buildPrintHtml, newRecord, type PrintableConformidad } from '@wara/shared';

// Extravío del equipo: el técnico fue a intervenir el equipo y no lo encontró. La hoja es un acta, sin checklist ni fotos.
function hoja(over: Partial<PrintableConformidad> = {}): PrintableConformidad {
  const r = newRecord('x', new Date('2026-11-30T10:00:00Z'));
  return {
    ...r,
    tipoServicio: 'desinstalacion',
    numero: 'N-3',
    cliente: 'Cliente SA',
    matricula: 'AB 123 CD',
    instalador: 'Juan Técnico',
    ...over,
  } as PrintableConformidad;
}

describe('PDF: extravío del equipo', () => {
  it('es un acta: dice que no se encontró el equipo y lleva el detalle, sin checklist', async () => {
    const html = await buildPrintHtml(hoja({ extravioEquipo: { detalle: 'el cliente dice que lo retiró un tercero' } }));
    expect(html).toContain('Acta de equipo no encontrado');
    expect(html).toContain('no se encontró el equipo');
    expect(html).toContain('desinstalar el equipo');
    expect(html).toContain('AB 123 CD');
    expect(html).toContain('el cliente dice que lo retiró un tercero');
    expect(html).not.toContain('check-table"');
    expect(html).not.toContain('Datos de equipamiento');
  });
  it('el texto sigue el tipo de servicio', async () => {
    expect(await buildPrintHtml(hoja({ tipoServicio: 'cambio_unidad', extravioEquipo: { detalle: 'x' } }))).toContain('realizar el cambio de unidad');
    expect(await buildPrintHtml(hoja({ tipoServicio: 'reparacion', extravioEquipo: { detalle: 'x' } }))).toContain('intervenir el equipo');
  });
  it('sin extravío, la hoja sale como siempre', async () => {
    const html = await buildPrintHtml(hoja());
    expect(html).toContain('Hoja de Conformidad');
    expect(html).toContain('Datos de equipamiento');
  });
});

describe('PDF: firma del acta de extravío', () => {
  const base = hoja({ extravioEquipo: { detalle: 'x' } });
  it('con firma lleva nombre, DNI y cargo', async () => {
    const html = await buildPrintHtml({ ...base, pre: { ...base.pre, firma: { dataUrl: 'data:image/png;base64,AAA', nombreFirmante: 'Ana Pérez', dniFirmante: '123', cargoFirmante: 'Titular' } } });
    expect(html).toContain('Ana Pérez');
    expect(html).toContain('DNI 123');
  });
  it('si el cliente no quiere firmar, queda asentado con el motivo', async () => {
    const html = await buildPrintHtml({ ...base, pre: { ...base.pre, firma: { satisfaccion: 'no_firma_insatisfecho', motivo: 'dice que no le corresponde' } } });
    expect(html).toContain('El cliente se negó a firmar');
    expect(html).toContain('dice que no le corresponde');
  });
  it('cliente ausente', async () => {
    const html = await buildPrintHtml({ ...base, pre: { ...base.pre, firma: { clienteAusente: true, motivo: 'No había nadie' } } });
    expect(html).toContain('Cliente ausente');
  });
});

describe('PDF: formato de fecha y hora', () => {
  it('sale "dd/mm/aaaa HH:mm"', async () => {
    const html = await buildPrintHtml(hoja({ fecha: '2026-11-30', hora: '11:34' }));
    expect(html).toContain('30/11/2026 11:34');
  });
});

describe('PDF: equipo que figura en la unidad', () => {
  it('con equipo vinculado lleva N° de serie e IMEI', async () => {
    const html = await buildPrintHtml(hoja({ extravioEquipo: { detalle: 'x', equipo: { modelo: '1907017', imei: '8650001' } } }));
    expect(html).toContain('Equipo que figura en la unidad');
    expect(html).toContain('1907017');
    expect(html).toContain('8650001');
  });
  it('sin equipo dice que no se pudo determinar', async () => {
    expect(await buildPrintHtml(hoja({ extravioEquipo: { detalle: 'x' } }))).toContain('no se pudo determinar');
  });
});
