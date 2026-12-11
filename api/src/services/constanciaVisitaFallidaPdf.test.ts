import { describe, expect, it } from 'vitest';
import { buildConstanciaVisitaFallidaHtml } from './constanciaVisitaFallidaPdf.js';

const data = {
  subtareaNombre: 'AB123CD',
  clienteNombre: 'Transportes <Sur>',
  ticketNumero: 4321,
  tecnicoNombre: 'Juan',
  horaAgendada: new Date('2026-10-08T17:00:00Z'),
  horaFinAgendada: new Date('2026-10-08T18:00:00Z'),
  llegadaAt: new Date('2026-10-08T17:25:00Z'),
  reportadaAt: new Date('2026-10-08T17:40:00Z'),
  motivo: 'La unidad no estaba',
};

describe('buildConstanciaVisitaFallidaHtml', () => {
  it('deja la facturación a coordinación y no muestra la llegada del técnico ni cuándo se reportó', () => {
    const html = buildConstanciaVisitaFallidaHtml(data);
    expect(html).toContain('Constancia de visita fallida');
    expect(html).not.toContain('Llegada del técnico');
    expect(html).not.toContain('Reportado');
    expect(html).toContain('Coordinación define si esta visita se factura');
    expect(html).toContain('Transportes &lt;Sur&gt;');
  });
  it('muestra la nueva fecha solo si ya se reprogramó', () => {
    expect(buildConstanciaVisitaFallidaHtml(data)).not.toContain('se reprograma para');
    expect(buildConstanciaVisitaFallidaHtml({ ...data, nuevaInicio: new Date('2026-10-09T13:00:00Z') })).toContain('se reprograma para');
    const alReportar = { ...data, alReportar: true };
    expect(buildConstanciaVisitaFallidaHtml({ ...alReportar, nuevaInicio: new Date('2026-10-09T13:00:00Z') })).toContain('Fecha estimada para la nueva visita');
    expect(buildConstanciaVisitaFallidaHtml({ ...alReportar, nuevaInicio: new Date('2026-10-09T13:00:00Z') })).toContain('A confirmar con el cliente y con coordinación');
    expect(buildConstanciaVisitaFallidaHtml({ ...alReportar, nuevaInicio: new Date('2026-10-09T13:00:00Z') })).not.toContain('se reprograma para');
    expect(buildConstanciaVisitaFallidaHtml(alReportar)).toContain('se va a coordinar con el cliente');
  });
});

describe('buildConstanciaVisitaFallidaHtml (rango horario)', () => {
  it('muestra el rango agendado y no lleva el cartel de que el técnico se presentó', () => {
    const html = buildConstanciaVisitaFallidaHtml(data);
    expect(html).toContain('Rango agendado');
    expect(html).not.toContain('El técnico se presentó');
    expect(html).not.toContain('demora');
  });
});

describe('buildConstanciaVisitaFallidaHtml (visita fallida vs reprogramación)', () => {
  it('"no está": título de visita fallida y leyenda de facturación', () => {
    const html = buildConstanciaVisitaFallidaHtml({ ...data, tipo: 'no_encontrada' });
    expect(html).toContain('Constancia de visita fallida');
    expect(html).toContain('Coordinación define si esta visita se factura como visita fallida');
    expect(html).not.toContain('es facturable');
  });
  it('"Reprogramar": título de reprogramación, sin leyenda de facturación ni "PRE cancelado"', () => {
    const html = buildConstanciaVisitaFallidaHtml({ ...data, tipo: 'pre_cancelado', alReportar: true });
    expect(html).toContain('Constancia de reprogramación de visita');
    expect(html).not.toContain('Constancia de visita fallida');
    expect(html).not.toContain('facturable');
    expect(html).not.toContain('PRE cancelado');
  });
});
